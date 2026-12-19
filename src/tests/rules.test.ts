import { describe, expect, it } from 'vitest';
import { bit, FULL_MASK, popcount, TILES, tileById, tileOf, VALUE_MASK } from '../models/tile';
import type { HandRecord, Match, MatchConfig, PlayerIndex } from '../models/types';
import { canPlay, placementOptions } from '../game-engine/board';
import { applyEvent, currentPlayer, initialHandState, replayHand, type HandState } from '../domain/hand';
import { closureOutcome } from '../domain/scoring';
import { nextPlayer, sideOf, turnOrder } from '../domain/seating';
import {
  createMatch,
  defaultConfig,
  finalizeHand,
  handOutcome,
  scores,
  startHand,
  validateUserTiles,
} from '../domain/match';
import { validateEvent } from '../domain/validation';
import type { SimContext } from '../strategy-engine/simulator';
import { hand, mask, pass, play, randomGame, t } from './helpers';

const USER_TILES = mask('6-6', '5-6', '5-5', '1-2', '0-3', '3-4', '2-4');

function stateWith(partial: Partial<HandState>): HandState {
  return { ...initialHandState(USER_TILES), ...partial };
}

describe('1. Universo de 28 pedras', () => {
  it('gera 28 pedras únicas, normalizadas, com 7 buchas', () => {
    expect(TILES).toHaveLength(28);
    expect(new Set(TILES.map((x) => x.id)).size).toBe(28);
    expect(TILES.every((x) => x.a <= x.b)).toBe(true);
    expect(TILES.filter((x) => x.isDouble)).toHaveLength(7);
    expect(TILES.reduce((s, x) => s + x.pips, 0)).toBe(168);
    expect(tileOf(6, 3)).toBe(tileById('3-6'));
    expect(TILES.map((x) => x.index)).toEqual([...Array(28).keys()]);
  });
  it('cada número aparece em exatamente 7 pedras', () => {
    for (let v = 0; v <= 6; v++) expect(popcount(VALUE_MASK[v])).toBe(7);
  });
});

describe('2. Seleção das sete pedras', () => {
  it('exige exatamente 7 pedras; bitmask impede duplicidade', () => {
    expect(validateUserTiles(USER_TILES)).toBeNull();
    expect(validateUserTiles(mask('0-0', '0-1'))).not.toBeNull();
    expect(validateUserTiles(USER_TILES | bit(t('0-0')))).not.toBeNull();
    expect(USER_TILES | bit(t('6-6'))).toBe(USER_TILES); // selecionar de novo não duplica
    const m = createMatch(defaultConfig(), 'x', 0);
    expect(() => startHand(m, mask('0-0'), 0)).toThrow();
    expect(startHand(m, USER_TILES, 0).hands).toHaveLength(1);
  });
});

describe('3–6. Encaixe e extremidades', () => {
  it('3. valida compatibilidade com as pontas', () => {
    expect(canPlay(t('3-5'), 3, 1)).toBe(true);
    expect(canPlay(t('2-4'), 3, 1)).toBe(false);
    expect(canPlay(t('2-4'), null, null)).toBe(true);
  });
  it('4. colocação à esquerda', () => {
    const s = stateWith({ left: 3, right: 1, played: mask('1-3'), counts: [7, 6, 7, 7] });
    const r = applyEvent(s, play(1, '2-3', 'left'), 0, false);
    expect(r.ok && [r.state.left, r.state.right]).toEqual([2, 1]);
  });
  it('5. colocação à direita', () => {
    const s = stateWith({ left: 3, right: 1, played: mask('1-3'), counts: [7, 6, 7, 7] });
    const r = applyEvent(s, play(1, '1-5', 'right'), 0, false);
    expect(r.ok && [r.state.left, r.state.right]).toEqual([3, 5]);
    expect(applyEvent(s, play(1, '1-5', 'left'), 0, false).ok).toBe(false);
  });
  it('6. pedra compatível com as duas pontas oferece as duas opções', () => {
    const opts = placementOptions(t('3-4'), 3, 4, false);
    expect(opts.map((o) => o.side)).toEqual(['left', 'right']);
    expect(opts[0]).toMatchObject({ newLeft: 4, newRight: 4 });
    expect(opts[1]).toMatchObject({ newLeft: 3, newRight: 3 });
  });
});

describe('7–9. Batidas', () => {
  it('7. Lá e Lô vale 2', () => {
    const s = stateWith({ left: 6, right: 1, counts: [7, 1, 7, 7] });
    expect(placementOptions(t('1-6'), 6, 1, true).map((o) => o.side)).toEqual(['both']);
    const r = applyEvent(s, play(1, '1-6', 'both'), 0, false);
    expect(r.ok && r.state.finish).toMatchObject({ kind: 'la-e-lo', points: 2, player: 1 });
    // após empate continua valendo 2
    const r2 = applyEvent(s, play(1, '1-6', 'both'), 0, true);
    expect(r2.ok && r2.state.finish?.points).toBe(2);
  });
  it('8. Lá e Lô de Bucha vale 4 (qualquer bucha)', () => {
    const s = stateWith({ left: 2, right: 2, counts: [7, 7, 1, 7] });
    const r = applyEvent(s, play(2, '2-2', 'both'), 0, false);
    expect(r.ok && r.state.finish).toMatchObject({ kind: 'la-e-lo-bucha', points: 4 });
  });
  it('8b. bucha colocada numa ponta só NÃO é Lá e Lô de Bucha', () => {
    const s = stateWith({ left: 2, right: 3, counts: [7, 7, 1, 7] });
    expect(placementOptions(t('2-2'), 2, 3, true).map((o) => o.side)).toEqual(['left']);
    const r = applyEvent(s, play(2, '2-2', 'left'), 0, false);
    expect(r.ok && r.state.finish).toMatchObject({ kind: 'batida', points: 1 });
    expect(applyEvent(s, play(2, '2-2', 'both'), 0, false).ok).toBe(false);
  });
  it('8c. Lá e Lô só existe com a última pedra', () => {
    expect(placementOptions(t('1-6'), 6, 1, false).map((o) => o.side)).toEqual(['left', 'right']);
  });
  it('9. batida normal vale 1', () => {
    const s = stateWith({ left: 6, right: 1, counts: [7, 1, 7, 7] });
    const r = applyEvent(s, play(1, '3-6', 'left'), 0, false);
    expect(r.ok && r.state.status).toBe('batida');
    expect(r.ok && r.state.finish).toMatchObject({ kind: 'batida', points: 1 });
  });
});

describe('10–14. Passes', () => {
  const opening = [play(0, '6-6', 'first')];
  it('10. passe legal de adversário é aceito', () => {
    const h = hand(USER_TILES, opening);
    const v = validateEvent(h, pass(1));
    expect(v.ok).toBe(true);
  });
  it('11. passe irregular do usuário é bloqueado com a pedra e a ponta', () => {
    const h = hand(USER_TILES, [...opening, play(1, '3-6', 'left'), pass(2), pass(3)]);
    const v = validateEvent(h, pass(0));
    expect(v.ok).toBe(false);
    if (!v.ok && v.kind === 'regra') {
      expect(v.error.code).toBe('passe-irregular');
      const tiles = v.error.playable!.map((x) => x.tile);
      expect(tiles).toContain(t('5-6')); // encaixa no 6 (direita)
      expect(tiles).toContain(t('0-3')); // encaixa no 3 (esquerda)
    }
  });
  it('não se passa com a mesa vazia', () => {
    expect(validateEvent(hand(USER_TILES), pass(1)).ok).toBe(false);
  });
  it('13. quatro passes consecutivos fecham a mão', () => {
    // mesa 6|6; quatro passes são registráveis por regras (consistência testada no solver)
    let s = replayHand(hand(USER_TILES, opening)).state;
    for (const p of [1, 2, 3] as PlayerIndex[]) {
      const r = applyEvent(s, pass(p), 0, false);
      if (!r.ok) throw new Error(r.error.message);
      s = r.state;
    }
    expect(s.passStreak).toBe(3);
    expect(s.status).toBe('em-andamento');
    const r = applyEvent({ ...s, userHand: mask('1-2') }, pass(0), 0, false);
    expect(r.ok && r.state.status).toBe('fechada');
  });
  it('14. uma jogada zera o contador de passes', () => {
    const s = replayHand(hand(USER_TILES, [...opening, pass(1), pass(2)])).state;
    expect(s.passStreak).toBe(2);
    const r = applyEvent(s, play(3, '4-6', 'left'), 3, false);
    expect(r.ok && r.state.passStreak).toBe(0);
  });
  it('quantidade de pedras não muda no passe e decrementa na jogada', () => {
    const s = replayHand(hand(USER_TILES, [...opening, pass(1), play(2, '1-6', 'left')])).state;
    expect(s.counts).toEqual([6, 7, 6, 7]);
  });
});

describe('15–18. Fechamento, empate e fim da partida', () => {
  it('15. fechamento: menor soma vence, 1 ponto fixo', () => {
    expect(closureOutcome([10, 3, 4, 20], 'duplas')).toMatchObject({ sideSums: [14, 23], winnerSide: 0 });
    expect(closureOutcome([10, 3, 4, 20], 'individual')).toMatchObject({ winnerSide: 1 });
  });
  it('16. empate na menor soma não tem vencedor', () => {
    expect(closureOutcome([5, 6, 7, 6], 'duplas')).toMatchObject({ winnerSide: null, tiedSides: [0, 1] });
    expect(closureOutcome([5, 3, 3, 9], 'individual')).toMatchObject({ winnerSide: null, tiedSides: [1, 2] });
  });

  const ctx: SimContext = { mode: 'duplas', direction: 'anti-horario', tieBonus: false, scores: [0, 0], target: 4 };
  function findGame(pred: (g: ReturnType<typeof randomGame>) => boolean, c = ctx, from = 1) {
    for (let seed = from; seed < from + 20000; seed++) {
      const g = randomGame(seed, c);
      if (pred(g)) return { ...g, seed };
    }
    throw new Error('cenário não encontrado');
  }
  function handFromGame(g: ReturnType<typeof randomGame>, tieBonus = false): HandRecord {
    const last = g.snapshots[g.snapshots.length - 1];
    const reveal: Record<number, PlayerIndex> = {};
    for (const p of [1, 2, 3] as PlayerIndex[]) for (let i = 0; i < 28; i++) if (last[p] & bit(i)) reveal[i] = p;
    return { number: 1, starter: 0, userTiles: g.initial[0], tieBonus, events: g.events, closureReveal: reveal };
  }

  it('15b. fechamento real: somas calculadas a partir das pedras reveladas', () => {
    const g = findGame((x) => x.outcome.kind === 'fechamento');
    const m0 = startHand(createMatch(defaultConfig(), 'm', 0), g.initial[0], 0);
    const m: Match = { ...m0, hands: [handFromGame(g)] };
    const out = handOutcome(m, m.hands[0]);
    expect(out.status).toBe('pronto');
    if (out.status === 'pronto') {
      expect(out.result.kind).toBe('fechamento');
      expect(out.result.points).toBe(1);
      expect(out.result.winnerSide).toBe(g.outcome.winnerSide);
    }
    // sem a revelação, o sistema pede as pedras
    expect(handOutcome(m, { ...m.hands[0], closureReveal: undefined }).status).toBe('precisa-revelar');
  });

  it('16b/17. empate nas duplas: ninguém pontua e a próxima batida normal vale 2', () => {
    const tie = findGame((x) => x.outcome.kind === 'empate');
    let m: Match = startHand(createMatch(defaultConfig(), 'm', 0), tie.initial[0], 0);
    m = { ...m, hands: [handFromGame(tie)] };
    const out = handOutcome(m, m.hands[0]);
    expect(out.status === 'pronto' && out.result).toMatchObject({ kind: 'empate', points: 0, setsTieBonus: true });
    m = finalizeHand(m);
    expect(scores(m)).toEqual([0, 0]);

    const bonusCtx = { ...ctx, tieBonus: true };
    const normal = findGame((x) => x.outcome.kind === 'batida', bonusCtx);
    m = startHand(m, normal.initial[0], 0);
    expect(m.hands[1].tieBonus).toBe(true);
    m = { ...m, hands: [m.hands[0], { ...m.hands[1], events: normal.events }] };
    const o2 = handOutcome(m, m.hands[1]);
    expect(o2.status === 'pronto' && o2.result.points).toBe(2);
    m = finalizeHand(m);
    expect(scores(m)[normal.outcome.winnerSide!]).toBe(2);
    // regra consumida: a mão seguinte não tem bônus
    const after = findGame((x) => x.outcome.kind === 'batida', ctx, normal.seed + 1);
    m = startHand(m, after.initial[0], 0);
    expect(m.hands[2].tieBonus).toBe(false);
  });

  it('18. partida termina ao alcançar 4 pontos', () => {
    let m = createMatch(defaultConfig(), 'm', 0);
    let seed = 1;
    while (!m.finished) {
      const g = findGame((x) => x.outcome.kind === 'batida' || x.outcome.kind.startsWith('la'), ctx, seed);
      seed = g.seed + 1;
      m = startHand(m, g.initial[0], 0);
      m = { ...m, hands: [...m.hands.slice(0, -1), { ...m.hands[m.hands.length - 1], events: g.events }] };
      m = finalizeHand(m);
    }
    const s = scores(m);
    expect(Math.max(...s)).toBeGreaterThanOrEqual(4);
    expect(m.winnerSide).toBe(s.findIndex((v) => v >= 4));
    expect(() => startHand(m, USER_TILES, 0)).toThrow();
  });
});

describe('19–22. Turnos e modalidades', () => {
  it('19. sentido horário: você → esquerda → frente → direita', () => {
    expect(turnOrder(0, 'horario')).toEqual([0, 3, 2, 1]);
  });
  it('20. sentido anti-horário: você → direita → frente → esquerda', () => {
    expect(turnOrder(0, 'anti-horario')).toEqual([0, 1, 2, 3]);
    expect(nextPlayer(3, 'anti-horario')).toBe(0);
  });
  it('turno avança após passes e respeita correção manual', () => {
    const h = hand(USER_TILES, [play(0, '6-6', 'first'), pass(1)]);
    const s = replayHand(h).state;
    expect(currentPlayer(h, s, 'anti-horario')).toBe(2);
    expect(currentPlayer({ ...h, turnOverride: 3 }, s, 'anti-horario')).toBe(3);
    expect(currentPlayer(hand(USER_TILES, [], 2), replayHand(hand(USER_TILES)).state, 'horario')).toBe(2);
  });
  it('21. individual: cada jogador é um lado', () => {
    expect([0, 1, 2, 3].map((p) => sideOf(p as PlayerIndex, 'individual'))).toEqual([0, 1, 2, 3]);
    const cfg: MatchConfig = { ...defaultConfig(), mode: 'individual' };
    expect(scores(createMatch(cfg, 'i', 0))).toEqual([0, 0, 0, 0]);
  });
  it('22. duplas: parceiros frente a frente', () => {
    expect([0, 1, 2, 3].map((p) => sideOf(p as PlayerIndex, 'duplas'))).toEqual([0, 1, 0, 1]);
  });
  it('21b. empate no individual com regra "perguntar" exige decisão do usuário', () => {
    const ictx: SimContext = { mode: 'individual', direction: 'anti-horario', tieBonus: false, scores: [0, 0, 0, 0], target: 4 };
    let g: ReturnType<typeof randomGame> | undefined;
    for (let seed = 1; seed < 40000 && !g; seed++) {
      const x = randomGame(seed, ictx);
      if (x.outcome.kind === 'empate') g = x;
    }
    expect(g).toBeDefined();
    const last = g!.snapshots[g!.snapshots.length - 1];
    const reveal: Record<number, PlayerIndex> = {};
    for (const p of [1, 2, 3] as PlayerIndex[]) for (let i = 0; i < 28; i++) if (last[p] & bit(i)) reveal[i] = p;
    const cfg: MatchConfig = { ...defaultConfig(), mode: 'individual', individualTieRule: 'perguntar' };
    const m = createMatch(cfg, 'i', 0);
    const h: HandRecord = { number: 1, starter: 0, userTiles: g!.initial[0], tieBonus: false, events: g!.events, closureReveal: reveal };
    expect(handOutcome(m, h).status).toBe('precisa-decidir-empate');
    const decided = handOutcome(m, { ...h, tieDecision: 'sem-pontos' });
    expect(decided.status === 'pronto' && decided.result).toMatchObject({ points: 0, setsTieBonus: false });
    const cfg2 = { ...cfg, individualTieRule: 'igual-duplas' as const };
    const o = handOutcome(createMatch(cfg2, 'i', 0), h);
    expect(o.status === 'pronto' && o.result.setsTieBonus).toBe(true);
  });
});

describe('23. Desfazer', () => {
  it('remover o último evento restaura exatamente o estado anterior', () => {
    const events = [play(0, '6-6', 'first'), play(1, '3-6', 'left'), pass(2)];
    const before = replayHand(hand(USER_TILES, events.slice(0, 2))).state;
    const after = replayHand(hand(USER_TILES, events)).state;
    expect(after.passStreak).toBe(1);
    const undone = replayHand(hand(USER_TILES, events.slice(0, -1))).state;
    expect(undone).toEqual(before);
  });
  it('jogada inválida não altera o estado', () => {
    const s = replayHand(hand(USER_TILES, [play(0, '6-6', 'first')])).state;
    const copy = structuredClone({ ...s, playedBy: [...s.playedBy] });
    const r = applyEvent(s, play(1, '1-2', 'left'), 1, false); // 1-2 é do usuário
    expect(r.ok).toBe(false);
    expect({ ...s, playedBy: [...s.playedBy] }).toEqual(copy);
    expect(FULL_MASK).toBe(2 ** 28 - 1);
  });
});
