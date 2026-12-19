import { describe, expect, it } from 'vitest';
import { bit, hasBit, maskToIndices, popcount, VALUE_MASK } from '../models/tile';
import type { PlayerIndex } from '../models/types';
import { DistributionSpace } from '../constraint-solver/distribution-space';
import { buildKnowledge } from '../constraint-solver/knowledge';
import { createRng } from '../constraint-solver/rng';
import { replayHand } from '../domain/hand';
import { analyzeHand, validateEvent, validateHistory } from '../domain/validation';
import { buildProbabilityReport, probNoneOf } from '../probability-engine/probabilities';
import type { SimContext } from '../strategy-engine/simulator';
import { hand, mask, pass, play, randomGame, t } from './helpers';

/** Força bruta de referência: enumera k^n atribuições (só para problemas pequenos). */
function bruteForce(tiles: number[], counts: number[], allowed: number[]) {
  const k = counts.length;
  let total = 0;
  const marg = tiles.map(() => new Array(k).fill(0));
  const assign = new Array(tiles.length).fill(0);
  const rec = (i: number) => {
    if (i === tiles.length) {
      const c = new Array(k).fill(0);
      assign.forEach((j) => c[j]++);
      if (c.every((x, j) => x === counts[j])) {
        total++;
        assign.forEach((j, idx) => marg[idx][j]++);
      }
      return;
    }
    for (let j = 0; j < k; j++) {
      if (!hasBit(allowed[j], tiles[i])) continue;
      assign[i] = j;
      rec(i + 1);
    }
  };
  rec(0);
  return { total, marg: marg.map((r) => r.map((x) => (total ? x / total : 0))) };
}

function factorial(n: number): number {
  return n <= 1 ? 1 : n * factorial(n - 1);
}

describe('Referência matemática do espaço de distribuições', () => {
  it('sem restrições: 21 pedras entre 3 jogadores = 21!/(7!·7!·7!) = 399.072.960', () => {
    const tiles = [...Array(21).keys()];
    const full = (1 << 21) - 1;
    const s = new DistributionSpace({ tiles, counts: [7, 7, 7], allowed: [full, full, full] });
    expect(s.total).toBe(399072960);
    expect(s.total).toBe(factorial(21) / factorial(7) ** 3);
    for (const row of s.marginals()) for (const p of row) expect(p).toBeCloseTo(1 / 3, 12);
  });

  it('contagens desiguais: multinomial n!/(a!b!c!)', () => {
    const tiles = [...Array(12).keys()];
    const full = (1 << 12) - 1;
    const s = new DistributionSpace({ tiles, counts: [5, 4, 3], allowed: [full, full, full] });
    expect(s.total).toBe(factorial(12) / (factorial(5) * factorial(4) * factorial(3)));
    // P(pedra com o jogador) = quantidade / total de pedras
    expect(s.marginals()[0][0]).toBeCloseTo(5 / 12, 12);
  });

  it('confere com força bruta em 300 problemas aleatórios com restrições', () => {
    const rng = createRng(42);
    for (let trial = 0; trial < 300; trial++) {
      const n = 3 + Math.floor(rng() * 7);
      const tiles = [...Array(28).keys()].sort(() => rng() - 0.5).slice(0, n).sort((a, b) => a - b);
      const k = 1 + Math.floor(rng() * 3);
      const counts = new Array(k).fill(0);
      for (let i = 0; i < n; i++) counts[Math.floor(rng() * k)]++;
      const allowed = counts.map(() => tiles.reduce((m, x) => (rng() < 0.7 ? m | bit(x) : m), 0));
      const s = new DistributionSpace({ tiles, counts, allowed });
      const ref = bruteForce(tiles, counts, allowed);
      expect(s.total).toBe(ref.total);
      const m = s.marginals();
      ref.marg.forEach((row, i) => row.forEach((p, j) => expect(m[i][j]).toBeCloseTo(p, 10)));
      const all = s.enumerate(100000)!;
      expect(all.length).toBe(ref.total);
    }
  });

  it('amostragem é uniforme entre as distribuições válidas', () => {
    const tiles = [0, 1, 2, 3, 4, 5];
    const allowed = [0b111111, 0b011111, 0b111110];
    const s = new DistributionSpace({ tiles, counts: [2, 2, 2], allowed });
    const all = s.enumerate(1000)!;
    const freq = new Map(all.map((d) => [d.join(','), 0]));
    const rng = createRng(7);
    const N = 30000;
    for (let i = 0; i < N; i++) {
      const key = s.sample(rng).join(',');
      expect(freq.has(key)).toBe(true);
      freq.set(key, freq.get(key)! + 1);
    }
    const expected = N / all.length;
    for (const f of freq.values()) expect(Math.abs(f - expected) / expected).toBeLessThan(0.15);
  });

  it('quantidades incompatíveis resultam em zero distribuições', () => {
    const s = new DistributionSpace({ tiles: [0, 1, 2], counts: [1, 1], allowed: [7, 7] });
    expect(s.total).toBe(0);
  });
});

const USER_TILES = mask('6-6', '5-6', '5-5', '1-2', '0-3', '3-4', '2-4');
/** 6|6 · direita 3|6 (pontas 3,6) · frente passa · esquerda 1|6 · você 0|3 · direita 1|5 → pontas 0,5 */
const CONTRA_PREFIX = [
  play(0, '6-6', 'first'),
  play(1, '3-6', 'left'),
  pass(2),
  play(3, '1-6', 'right'),
  play(0, '0-3', 'left'),
  play(1, '1-5', 'right'),
];

describe('12. Inferência por passes (estado histórico da mesa)', () => {
  it('passe com pontas 3 e 5 proíbe todas as pedras com 3 ou 5 para aquele jogador', () => {
    // 6|6, direita joga 3|6 (pontas 3,6) , frente joga 5|6 → pontas 3,5 ... 5-6 é do usuário; usar 6-1
    const h = hand(USER_TILES, [play(0, '6-6', 'first'), play(1, '3-6', 'left'), play(2, '1-6', 'right'), pass(3)]);
    const a = analyzeHand(h);
    const j = a.knowledge.players.indexOf(3);
    const forbidden = VALUE_MASK[3] | VALUE_MASK[1];
    expect(a.knowledge.allowed[j] & forbidden).toBe(0);
    const report = buildProbabilityReport(a.knowledge, a.space);
    expect(report.missingValues[3]).toEqual([1, 3]);
    for (const x of maskToIndices(a.knowledge.unknownMask & forbidden)) expect(report.owner.get(x)![3]).toBe(0);
  });

  it('a restrição usa as pontas do MOMENTO do passe, não as atuais', () => {
    const h = hand(USER_TILES, [
      play(0, '6-6', 'first'),
      play(1, '3-6', 'left'), // pontas 3,6
      pass(2), // frente não tem 3 nem 6
      play(3, '0-6', 'right'), // pontas 3,0
    ]);
    const a = analyzeHand(h);
    const j = a.knowledge.players.indexOf(2);
    expect(a.knowledge.allowed[j] & (VALUE_MASK[3] | VALUE_MASK[6])).toBe(0);
    // 0 não estava nas pontas no momento do passe → continua permitido
    expect(hasBit(a.knowledge.allowed[j], t('0-1'))).toBe(true);
  });

  it('jogar depois uma pedra que já era jogável no passe é contradição com certeza', () => {
    // frente passa com pontas 3 e 6; depois tenta jogar 3|5 → já era jogável no passe
    const h = hand(USER_TILES, CONTRA_PREFIX);
    expect(analyzeHand(h).consistent).toBe(true);
    const v = validateEvent(h, play(2, '3-5', 'right'));
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.kind).toBe('inconsistente');
  });

  it('passe impossível de adversário é detectado (zero distribuições) e pode ser forçado sem restrição', () => {
    // Usuário tem 5|5,5|6,6|6 — sobram 4 pedras com 6 desconhecidas e 5 com 5.
    // Construímos um cenário onde todos os 6 restantes estão forçados para um jogador.
    const events = [play(0, '6-6', 'first'), pass(1), pass(2)];
    const h = hand(USER_TILES, events);
    // Após dois passes (pontas 6,6), as pedras com 6 desconhecidas (0-6,1-6,2-6,3-6,4-6)
    // só podem estar com o jogador 3. Se ele também passar, não há distribuição válida.
    const v = validateEvent(h, pass(3));
    expect(v.ok).toBe(false);
    if (!v.ok && v.kind === 'inconsistente') {
      expect(v.message).toBe('Movimentação inconsistente: não existe distribuição de pedras compatível com o histórico registrado.');
      expect(v.canForceUnconstrained).toBe(true);
    }
    const forced = validateEvent(h, { kind: 'pass', player: 3, at: 0, unconstrained: true });
    expect(forced.ok).toBe(true);
  });

  it('não acusa passe apenas improvável', () => {
    const h = hand(USER_TILES, [play(0, '6-6', 'first'), pass(1)]);
    expect(validateEvent(h, pass(2)).ok).toBe(true); // só o jogador 3 fica obrigado a ter 6s
  });
});

describe('Propriedade: o motor nunca exclui a realidade', () => {
  const ctx: SimContext = { mode: 'duplas', direction: 'anti-horario', tieBonus: false, scores: [0, 0], target: 4 };
  it('em 150 mãos aleatórias completas, a distribuição verdadeira é sempre válida', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const g = randomGame(seed, ctx);
      for (let e = 0; e <= g.events.length; e++) {
        const h = hand(g.initial[0], g.events.slice(0, e));
        const a = analyzeHand(h);
        expect(a.replayError).toBeUndefined();
        expect(a.consistent).toBe(true);
        const truth = g.snapshots[e];
        a.knowledge.players.forEach((p, j) => {
          expect(truth[p] & ~a.knowledge.allowed[j]).toBe(0);
          expect(popcount(truth[p])).toBe(a.knowledge.counts[j]);
        });
      }
    }
  });
});

describe('24. Recalcular probabilidades após correções', () => {
  it('editar o jogador de um passe recalcula restrições e probabilidades', () => {
    const events = [play(0, '6-6', 'first'), play(1, '3-6', 'left'), pass(2)];
    const h = hand(USER_TILES, events);
    const a1 = analyzeHand(h);
    const p2NoneOf3 = probNoneOf(a1.space, a1.knowledge, 2, VALUE_MASK[3]);
    expect(p2NoneOf3).toBe(1);

    // correção: quem passou foi o jogador 3, não o 2
    const fixed = { ...h, events: [...events.slice(0, 2), pass(3)] };
    const v = validateHistory(fixed);
    expect(v.ok).toBe(true);
    const a2 = analyzeHand(fixed);
    expect(probNoneOf(a2.space, a2.knowledge, 2, VALUE_MASK[3])).toBeLessThan(1);
    expect(probNoneOf(a2.space, a2.knowledge, 3, VALUE_MASK[3])).toBe(1);
    expect(a2.space.total).toBe(a1.space.total);
  });

  it('edição que torna o histórico impossível é informada', () => {
    const h = hand(USER_TILES, [...CONTRA_PREFIX, play(2, '0-1', 'left')]);
    expect(validateHistory(h).ok).toBe(true);
    const broken = { ...h, events: [...CONTRA_PREFIX, play(2, '3-5', 'right')] }; // 3|5 era jogável quando passou
    const v = validateHistory(broken);
    expect(v.ok).toBe(false);
  });

  it('conhecimento é recalculado do zero a partir do histórico', () => {
    const events = [play(0, '6-6', 'first'), pass(1)];
    const s = replayHand(hand(USER_TILES, events)).state;
    const k = buildKnowledge(s.observations, USER_TILES, s.counts);
    expect(k.tiles.length).toBe(21);
    expect(k.counts).toEqual([7, 7, 7]);
    expect(k.allowed[0] & VALUE_MASK[6]).toBe(0);
    void (0 as PlayerIndex);
  });
});
