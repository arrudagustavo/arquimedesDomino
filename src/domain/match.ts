import { hasBit, popcount, sumPips, TILES_PER_PLAYER } from '../models/tile';
import type { HandRecord, HandResult, Match, MatchConfig, PlayerIndex } from '../models/types';
import { USER } from '../models/types';
import { analyzeHand, type HandAnalysis } from './validation';
import { closureOutcome, FINISH_LABEL } from './scoring';
import { sideCount, sideName, sideOf } from './seating';

export const DEFAULT_TARGET = 4;

export function defaultConfig(): MatchConfig {
  return {
    mode: 'duplas',
    names: ['Você', 'Jogador 2', 'Jogador 3', 'Jogador 4'],
    direction: 'anti-horario',
    firstStarter: USER,
    individualTieRule: 'perguntar',
    targetPoints: DEFAULT_TARGET,
  };
}

export function createMatch(config: MatchConfig, id: string, now: number): Match {
  return { id, createdAt: now, config, hands: [], awaitingTiles: true, finished: false };
}

export function currentHand(match: Match): HandRecord | undefined {
  const h = match.hands[match.hands.length - 1];
  return h && !h.result ? h : undefined;
}

export function scores(match: Match): number[] {
  const s = new Array(sideCount(match.config.mode)).fill(0);
  for (const h of match.hands) {
    if (h.result && h.result.winnerSide !== null) s[h.result.winnerSide] += h.result.points;
  }
  return s;
}

/** A regra especial do empate vale para a mão seguinte a um empate e é consumida quando ela termina. */
export function pendingTieBonus(match: Match): boolean {
  const last = match.hands[match.hands.length - 1];
  return Boolean(last?.result?.setsTieBonus);
}

export function validateUserTiles(userTiles: number): string | null {
  const n = popcount(userTiles);
  if (n !== TILES_PER_PLAYER) return `Selecione exatamente ${TILES_PER_PLAYER} pedras (${n} selecionadas).`;
  return null;
}

export function startHand(match: Match, userTiles: number, starter: PlayerIndex): Match {
  const err = validateUserTiles(userTiles);
  if (err) throw new Error(err);
  if (match.finished) throw new Error('A partida já terminou.');
  const hand: HandRecord = {
    number: match.hands.length + 1,
    starter,
    userTiles,
    tieBonus: pendingTieBonus(match),
    events: [],
  };
  return { ...match, hands: [...match.hands, hand], awaitingTiles: false };
}

// ───────────────────────────── encerramento da mão ─────────────────────────────

export type HandOutcome =
  | { status: 'em-andamento' }
  | { status: 'precisa-revelar'; analysis: HandAnalysis }
  | { status: 'precisa-decidir-empate'; analysis: HandAnalysis; preview: HandResult }
  | { status: 'pronto'; analysis: HandAnalysis; result: HandResult };

/** Validação da revelação das mãos no fechamento. */
export function checkReveal(
  analysis: HandAnalysis,
  reveal: Record<number, PlayerIndex> | undefined,
): { complete: boolean; countErrors: string[]; constraintWarnings: string[]; remaining: number[] } {
  const remaining = [analysis.state.userHand, 0, 0, 0];
  const countErrors: string[] = [];
  const constraintWarnings: string[] = [];
  let complete = true;
  for (const t of analysis.knowledge.tiles) {
    const p = reveal?.[t];
    if (p === undefined || p === USER) {
      complete = false;
      continue;
    }
    remaining[p] |= 1 << t;
    const j = analysis.knowledge.players.indexOf(p);
    if (!hasBit(analysis.knowledge.allowed[j], t)) constraintWarnings.push(`${p}:${t}`);
  }
  for (const p of [1, 2, 3] as PlayerIndex[]) {
    const have = popcount(remaining[p]);
    if (have !== analysis.state.counts[p]) countErrors.push(`${p}:${have}/${analysis.state.counts[p]}`);
  }
  return { complete, countErrors, constraintWarnings, remaining };
}

/** Preenchimento automático: distribuição única, ou apenas as posses certas. */
export function suggestedReveal(analysis: HandAnalysis): Record<number, PlayerIndex> {
  const out: Record<number, PlayerIndex> = {};
  const all = analysis.space.enumerate(1);
  if (all && all.length === 1) {
    all[0].forEach((mask, j) => {
      for (const t of analysis.knowledge.tiles) if (hasBit(mask, t)) out[t] = analysis.knowledge.players[j];
    });
    return out;
  }
  if (analysis.space.total > 0) {
    const m = analysis.space.marginals();
    analysis.knowledge.tiles.forEach((t, i) => {
      m[i].forEach((pr, j) => {
        if (pr > 1 - 1e-12) out[t] = analysis.knowledge.players[j];
      });
    });
  }
  return out;
}

export function handOutcome(match: Match, hand: HandRecord): HandOutcome {
  const analysis = analyzeHand(hand);
  const { state } = analysis;
  const cfg = match.config;

  if (state.status === 'batida' && state.finish) {
    const f = state.finish;
    const side = sideOf(f.player, cfg.mode);
    return {
      status: 'pronto',
      analysis,
      result: {
        kind: f.kind,
        winnerSide: side,
        winnerPlayer: f.player,
        points: f.points,
        setsTieBonus: false,
        remaining: [state.userHand, 0, 0, 0],
        reason: `${cfg.names[f.player]} bateu${f.kind === 'batida' ? '' : ` com ${FINISH_LABEL[f.kind]}`}${
          f.kind === 'batida' && hand.tieBonus ? ' (vale 2 pela regra do empate anterior)' : ''
        }.`,
      },
    };
  }
  if (state.status !== 'fechada') return { status: 'em-andamento' };

  const check = checkReveal(analysis, hand.closureReveal);
  if (!check.complete || check.countErrors.length > 0) return { status: 'precisa-revelar', analysis };

  const playerSums = check.remaining.map(sumPips);
  const outcome = closureOutcome(playerSums, cfg.mode);
  if (outcome.winnerSide !== null) {
    return {
      status: 'pronto',
      analysis,
      result: {
        kind: 'fechamento',
        winnerSide: outcome.winnerSide,
        points: 1,
        playerSums,
        sideSums: outcome.sideSums,
        remaining: check.remaining,
        setsTieBonus: false,
        reason: `Jogo fechado: ${sideName(outcome.winnerSide, cfg)} com a menor soma (${
          outcome.sideSums[outcome.winnerSide]
        } pontos).`,
      },
    };
  }

  // empate na menor soma
  let setsTieBonus: boolean;
  let decisionNeeded = false;
  if (cfg.mode === 'duplas') setsTieBonus = true;
  else if (cfg.individualTieRule === 'igual-duplas') setsTieBonus = true;
  else if (cfg.individualTieRule === 'sem-pontos') setsTieBonus = false;
  else if (hand.tieDecision) setsTieBonus = hand.tieDecision === 'igual-duplas';
  else {
    setsTieBonus = false;
    decisionNeeded = true;
  }
  const result: HandResult = {
    kind: 'empate',
    winnerSide: null,
    points: 0,
    playerSums,
    sideSums: outcome.sideSums,
    remaining: check.remaining,
    setsTieBonus,
    reason: `Jogo fechado com empate na menor soma (${Math.min(...outcome.sideSums)} pontos). Ninguém pontua${
      setsTieBonus ? '; a próxima batida normal vale 2 pontos' : ''
    }.`,
  };
  if (decisionNeeded) return { status: 'precisa-decidir-empate', analysis, preview: result };
  return { status: 'pronto', analysis, result };
}

/** Confirma o resultado da mão, atualiza o placar e verifica o fim da partida. */
export function finalizeHand(match: Match): Match {
  const hand = currentHand(match);
  if (!hand) throw new Error('Não há mão em andamento.');
  const out = handOutcome(match, hand);
  if (out.status !== 'pronto') throw new Error('A mão ainda não pode ser encerrada.');
  const hands = match.hands.slice();
  hands[hands.length - 1] = { ...hand, result: out.result, turnOverride: undefined };
  const next: Match = { ...match, hands };
  const s = scores(next);
  const winner = s.findIndex((v) => v >= match.config.targetPoints);
  if (winner >= 0) return { ...next, finished: true, winnerSide: winner, awaitingTiles: false };
  return { ...next, awaitingTiles: true };
}

/**
 * Configuração sugerida para a próxima partida.
 * Duplas: a dupla vencedora permanece; os assentos da dupla perdedora ficam para a próxima dupla.
 */
export function nextMatchConfig(match: Match): MatchConfig {
  const cfg = match.config;
  if (cfg.mode !== 'duplas' || match.winnerSide === undefined) return { ...cfg, names: [...cfg.names] };
  const names = [...cfg.names] as MatchConfig['names'];
  const losers: PlayerIndex[] = match.winnerSide === 0 ? [1, 3] : [0, 2];
  let n = 1;
  for (const p of losers) if (p !== USER) names[p] = `Desafiante ${n++}`;
  return { ...cfg, names };
}

export const FINISH_KIND_LABEL = FINISH_LABEL;
