import { matchingMask, popcount, TILES, tileLabel, VALUE_MASK } from '../models/tile';
import type { Direction, Mode, PlayerIndex, WinKind } from '../models/types';
import { USER } from '../models/types';
import { connectsBothEnds, type PlacementSide } from '../game-engine/board';
import { DistributionSpace } from '../constraint-solver/distribution-space';
import { createRng } from '../constraint-solver/rng';
import { FINISH_LABEL } from '../domain/scoring';
import { nextPlayer, partnerOf, sideOf } from '../domain/seating';
import { POLICY_DESCRIPTION } from './policy';
import { rollout, solveExact } from './search';
import { legalMoves, step, utility, type SimContext, type SimMove, type SimOutcome, type SimState } from './simulator';

/** Requisição serializável (enviada ao Web Worker). */
export interface AnalysisRequest {
  mode: Mode;
  direction: Direction;
  tieBonus: boolean;
  scores: number[];
  target: number;
  names: string[];
  userHand: number;
  left: number | null;
  right: number | null;
  counts: number[];
  knowledge: { tiles: number[]; players: PlayerIndex[]; counts: number[]; allowed: number[] };
  budgetMs?: number;
  maxWorlds?: number;
  seed?: number;
}

export type Risk = 'baixo' | 'medio' | 'alto';

export interface Recommendation {
  rank: number;
  label: string;
  tile: number;
  side: PlacementSide;
  newLeft: number;
  newRight: number;
  risk: Risk;
  /** Probabilidade de o seu lado vencer a mão. */
  pWin: number;
  /** Probabilidade de outro lado vencer a mão. */
  pLose: number;
  /** Probabilidade de a mão terminar em fechamento (com ou sem vencedor). */
  pClosure: number;
  /** Meia-largura do IC 95% de pWin (0 quando exato). */
  ciWin: number;
  /** Pontos esperados ganhos pelo seu lado e cedidos aos adversários nesta mão. */
  expectedGain: number;
  expectedLoss: number;
  /** Maior pontuação de vitória observada com esta jogada. */
  potentialPoints: number;
  /** Índice de vantagem (utilidade média ponderada pelo placar), usado no ranking. */
  equity: number;
  reasons: string[];
  immediate?: { kind: WinKind; points: number };
}

export type AnalysisMethod = 'exata' | 'monte-carlo-busca' | 'monte-carlo-rollout';

export interface AnalysisResult {
  status: 'ok' | 'sem-jogada' | 'inconsistente';
  method: AnalysisMethod;
  methodLabel: string;
  worlds: number;
  totalDistributions: number;
  legalMoves: number;
  durationMs: number;
  recommendations: Recommendation[];
  assumptions: string[];
}

export const EXACT_TILE_LIMIT = 12;
export const ENUMERATION_LIMIT = 4000;

interface Stats {
  move: SimMove;
  n: number;
  wins: number;
  losses: number;
  closures: number;
  gain: number;
  loss: number;
  equity: number;
  maxWinPoints: number;
}

function shuffleInPlace<T>(arr: T[], rng: () => number): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function analyzePosition(
  req: AnalysisRequest,
  onProgress?: (done: number, planned: number) => void,
): AnalysisResult {
  const t0 = Date.now();
  const budget = req.budgetMs ?? 2500;
  const maxWorlds = req.maxWorlds ?? 20000;
  const rng = createRng(req.seed ?? 0x5eed);
  const ctx: SimContext = {
    mode: req.mode,
    direction: req.direction,
    tieBonus: req.tieBonus,
    scores: req.scores,
    target: req.target,
  };
  const userSide = sideOf(USER, req.mode);
  const base: SimState = {
    hands: [req.userHand, 0, 0, 0],
    left: req.left ?? -1,
    right: req.right ?? -1,
    current: USER,
    passStreak: 0,
  };
  const moves = legalMoves(base, USER);
  const assumptions = [
    'Todas as distribuições de pedras compatíveis com o histórico são consideradas igualmente prováveis.',
    POLICY_DESCRIPTION,
  ];
  const empty = (status: AnalysisResult['status']): AnalysisResult => ({
    status,
    method: 'exata',
    methodLabel: '',
    worlds: 0,
    totalDistributions: 0,
    legalMoves: moves.length,
    durationMs: Date.now() - t0,
    recommendations: [],
    assumptions,
  });
  if (moves.length === 0) return empty('sem-jogada');

  const space = new DistributionSpace(req.knowledge);
  if (space.total === 0) return empty('inconsistente');

  const tilesInPlay = popcount(req.userHand) + req.counts.reduce((a, b) => a + b, 0) - req.counts[USER];
  const useSearch = tilesInPlay <= EXACT_TILE_LIMIT;
  const enumerated = useSearch ? space.enumerate(ENUMERATION_LIMIT) : null;
  if (enumerated) shuffleInPlace(enumerated, rng);

  const stats: Stats[] = moves.map((move) => ({
    move,
    n: 0,
    wins: 0,
    losses: 0,
    closures: 0,
    gain: 0,
    loss: 0,
    equity: 0,
    maxWinPoints: 0,
  }));

  const planned = enumerated ? enumerated.length : maxWorlds;
  let worlds = 0;
  const record = (s: Stats, o: SimOutcome) => {
    s.n++;
    if (o.kind === 'fechamento' || o.kind === 'empate') s.closures++;
    if (o.winnerSide === userSide) {
      s.wins++;
      s.gain += o.points;
      s.maxWinPoints = Math.max(s.maxWinPoints, o.points);
    } else if (o.winnerSide !== null) {
      s.losses++;
      s.loss += o.points;
    }
    s.equity += utility(userSide, o, ctx);
  };

  while (worlds < planned) {
    if (worlds >= 200 && Date.now() - t0 > budget) break;
    const assignment = enumerated ? enumerated[worlds] : space.sample(rng);
    const hands = [req.userHand, 0, 0, 0];
    req.knowledge.players.forEach((p, j) => (hands[p] = assignment[j]));
    const worldSeed = Math.floor(rng() * 2 ** 31);
    const memo = new Map<string, SimOutcome>();
    for (const s of stats) {
      const r = step({ ...base, hands }, s.move, ctx);
      let o: SimOutcome;
      if (r.outcome) o = r.outcome;
      else if (useSearch) o = solveExact(r.state, ctx, memo);
      else o = rollout(r.state, ctx, createRng(worldSeed)); // números aleatórios comuns entre jogadas
      record(s, o);
    }
    worlds++;
    if (onProgress && worlds % 250 === 0) onProgress(worlds, planned);
  }

  const exact = Boolean(enumerated) && worlds === enumerated!.length;
  const method: AnalysisMethod = exact ? 'exata' : useSearch ? 'monte-carlo-busca' : 'monte-carlo-rollout';
  const methodLabel = exact
    ? `Exata: todas as ${worlds.toLocaleString('pt-BR')} distribuições possíveis avaliadas com busca completa até o fim da mão.`
    : useSearch
      ? `Estimada por simulação: ${worlds.toLocaleString('pt-BR')} distribuições amostradas, cada uma resolvida por busca completa.`
      : `Estimada por simulação Monte Carlo: ${worlds.toLocaleString('pt-BR')} distribuições amostradas × ${moves.length} jogadas, simuladas até o fim da mão.`;
  if (useSearch) {
    assumptions.push(
      'Na busca completa de fim de mão, cada jogador escolhe a melhor jogada para o próprio lado conhecendo todas as mãos daquele cenário (hipótese otimista sobre os adversários).',
    );
  }

  const ranked = stats
    .map((s) => ({ s, eq: s.equity / s.n, pWin: s.wins / s.n }))
    .sort((a, b) => b.eq - a.eq || b.pWin - a.pWin);

  const nextP = nextPlayer(USER, req.direction);
  const labels = ['Melhor jogada', 'Segunda alternativa', 'Terceira alternativa'];
  const recommendations = ranked.slice(0, 3).map(({ s, eq }, i): Recommendation => {
    const pWin = s.wins / s.n;
    const pLose = s.losses / s.n;
    const ciWin = exact ? 0 : 1.96 * Math.sqrt(Math.max(pWin * (1 - pWin), 0.25 / s.n) / s.n);
    const r = step({ ...base, hands: [req.userHand, 0, 0, 0] }, s.move, ctx);
    const immediate = r.outcome ? { kind: r.outcome.kind, points: r.outcome.points } : undefined;
    return {
      rank: i + 1,
      label: labels[i],
      tile: s.move.tile,
      side: s.move.side,
      newLeft: s.move.newLeft,
      newRight: s.move.newRight,
      risk: pLose < 0.2 ? 'baixo' : pLose < 0.45 ? 'medio' : 'alto',
      pWin,
      pLose,
      pClosure: s.closures / s.n,
      ciWin,
      expectedGain: s.gain / s.n,
      expectedLoss: s.loss / s.n,
      potentialPoints: immediate ? immediate.points : s.maxWinPoints,
      equity: eq,
      immediate,
      reasons: explain(req, s, space, nextP, immediate),
    };
  });

  return {
    status: 'ok',
    method,
    methodLabel,
    worlds,
    totalDistributions: space.total,
    legalMoves: moves.length,
    durationMs: Date.now() - t0,
    recommendations,
    assumptions,
  };
}

/** Justificativas baseadas em fatos calculados (nada inventado). */
function explain(
  req: AnalysisRequest,
  s: Stats,
  space: DistributionSpace,
  nextP: PlayerIndex,
  immediate?: { kind: WinKind; points: number },
): string[] {
  const out: string[] = [];
  const m = s.move;
  const tile = TILES[m.tile];
  if (immediate) {
    out.push(
      `Bate agora${immediate.kind === 'batida' ? '' : ` com ${FINISH_LABEL[immediate.kind as keyof typeof FINISH_LABEL]}`}: ${immediate.points} ponto(s) garantido(s).`,
    );
    return out;
  }
  const ends = matchingMask(m.newLeft, m.newRight);
  const name = req.names[nextP];
  const j = req.knowledge.players.indexOf(nextP);
  if (j >= 0 && req.counts[nextP] > 0) {
    const extra = req.knowledge.players.map((_, idx) => (idx === j ? ends : 0));
    const pPass = space.restrict(extra).total / space.total;
    const endsTxt = m.newLeft === m.newRight ? `${m.newLeft}` : `${m.newLeft} nem ${m.newRight}`;
    const isPartner = req.mode === 'duplas' && nextP === partnerOf(USER);
    if (!isPartner) {
      if (pPass > 1 - 1e-9) out.push(`${name} (próximo) certamente não tem ${endsTxt}: será obrigado a passar.`);
      else if (pPass >= 0.4) out.push(`${name} (próximo) passa com probabilidade de ${pct(pPass)} (cálculo exato).`);
      else if (pPass < 1e-9) out.push(`${name} (próximo) certamente tem pedra para as pontas ${m.newLeft} e ${m.newRight}.`);
    }
  }
  const rest = req.userHand & ~(1 << m.tile);
  if (popcount(rest) === 1) {
    const last = Math.log2(rest);
    if (connectsBothEnds(last, m.newLeft, m.newRight)) {
      out.push(
        `Prepara ${TILES[last].isDouble ? 'Lá e Lô de Bucha' : 'Lá e Lô'} com ${tileLabel(TILES[last])} se as pontas se mantiverem.`,
      );
    }
  }
  const follow = popcount(rest & (VALUE_MASK[m.newLeft] | VALUE_MASK[m.newRight]));
  if (follow > 0) out.push(`Você mantém ${follow} pedra(s) que encaixam nas novas pontas.`);
  else if (rest !== 0) out.push('Atenção: nenhuma pedra sua encaixa nas novas pontas.');
  if (tile.isDouble) out.push(`Livra a bucha ${tileLabel(tile)}.`);
  else if (tile.pips >= 9) out.push(`Livra pedra pesada (${tile.pips} pontos), o que protege num eventual fechamento.`);
  const closure = s.closures / s.n;
  if (closure >= 0.25) out.push(`A mão tende a fechar (${pct(closure)} dos cenários).`);
  return out;
}
