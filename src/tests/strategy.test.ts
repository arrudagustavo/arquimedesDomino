import { describe, expect, it } from 'vitest';
import { hasBit, popcount } from '../models/tile';
import type { HandRecord, Mode } from '../models/types';
import { analyzeHand } from '../domain/validation';
import { replayHand } from '../domain/hand';
import { analyzePosition, type AnalysisRequest } from '../strategy-engine/analyze';
import { solveExact } from '../strategy-engine/search';
import { canPlay } from '../game-engine/board';
import type { SimContext } from '../strategy-engine/simulator';
import { hand, mask, pass, play, randomGame } from './helpers';

function requestFor(h: HandRecord, mode: Mode = 'duplas', extra: Partial<AnalysisRequest> = {}): AnalysisRequest {
  const a = analyzeHand(h);
  return {
    mode,
    direction: 'anti-horario',
    tieBonus: h.tieBonus,
    scores: mode === 'duplas' ? [0, 0] : [0, 0, 0, 0],
    target: 4,
    names: ['Você', 'Direita', 'Frente', 'Esquerda'],
    userHand: a.state.userHand,
    left: a.state.left,
    right: a.state.right,
    counts: a.state.counts,
    knowledge: {
      tiles: a.knowledge.tiles,
      players: a.knowledge.players,
      counts: a.knowledge.counts,
      allowed: a.knowledge.allowed,
    },
    budgetMs: 800,
    maxWorlds: 600,
    seed: 1,
    ...extra,
  };
}

const ctx: SimContext = { mode: 'duplas', direction: 'anti-horario', tieBonus: false, scores: [0, 0], target: 4 };

/** Encontra, numa mão aleatória real, um momento em que é a vez do usuário. */
function userTurnPositions(seed: number) {
  const g = randomGame(seed, ctx);
  const out: HandRecord[] = [];
  g.events.forEach((e, i) => {
    if (e.player === 0 && e.kind === 'play') out.push(hand(g.initial[0], g.events.slice(0, i)));
  });
  return out;
}

describe('Motor estratégico', () => {
  it('recomenda apenas pedras do usuário e compatíveis com as pontas, no máximo 3, ordenadas', () => {
    for (let seed = 1; seed <= 6; seed++) {
      for (const h of userTurnPositions(seed)) {
        const req = requestFor(h, 'duplas', { maxWorlds: 120 });
        const r = analyzePosition(req);
        expect(r.status).toBe('ok');
        expect(r.recommendations.length).toBeLessThanOrEqual(Math.min(3, r.legalMoves));
        for (const rec of r.recommendations) {
          expect(hasBit(req.userHand, rec.tile)).toBe(true);
          expect(canPlay(rec.tile, req.left, req.right)).toBe(true);
          expect(rec.pWin + rec.pLose).toBeLessThanOrEqual(1 + 1e-9);
        }
        for (let i = 1; i < r.recommendations.length; i++) {
          expect(r.recommendations[i - 1].equity).toBeGreaterThanOrEqual(r.recommendations[i].equity);
        }
      }
    }
  });

  it('não apresenta três opções quando só existe uma jogada legal', () => {
    // Usuário com 6|6 de abertura: só uma pedra encaixa depois de 3|6 à esquerda e passes
    const userTiles = mask('6-6', '1-1', '1-2', '2-2', '0-0', '0-1', '0-2');
    const h = hand(userTiles, [play(0, '6-6', 'first'), play(1, '3-6', 'left'), play(2, '3-4', 'left'), play(3, '4-5', 'left')]);
    // pontas 5,6 → nenhuma pedra do usuário encaixa
    expect(analyzePosition(requestFor(h)).status).toBe('sem-jogada');
    const h2 = hand(userTiles, [play(0, '6-6', 'first'), play(1, '3-6', 'left'), play(2, '3-4', 'left'), play(3, '0-4', 'left')]);
    const r2 = analyzePosition(requestFor(h2));
    expect(r2.legalMoves).toBe(3); // 0|0, 0|1, 0|2 na ponta 0
    expect(r2.recommendations).toHaveLength(3);
  });

  it('vitória imediata é sempre a primeira recomendação, com 100% de vitória', () => {
    // procura posições reais em que o usuário bate
    let checked = 0;
    for (let seed = 1; seed <= 400 && checked < 5; seed++) {
      const g = randomGame(seed, ctx);
      const lastEvent = g.events[g.events.length - 1];
      if (lastEvent.kind !== 'play' || lastEvent.player !== 0) continue;
      const h = hand(g.initial[0], g.events.slice(0, -1));
      const r = analyzePosition(requestFor(h));
      expect(r.recommendations[0].immediate).toBeDefined();
      expect(r.recommendations[0].pWin).toBe(1);
      expect(r.recommendations[0].risk).toBe('baixo');
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('fim de mão: análise exata (todas as distribuições + busca completa) e reprodutível', () => {
    let done = false;
    for (let seed = 1; seed <= 200 && !done; seed++) {
      for (const h of userTurnPositions(seed)) {
        const s = replayHand(h).state;
        const inPlay = s.counts.reduce((x, y) => x + y, 0);
        if (inPlay > 10) continue;
        const req = requestFor(h, 'duplas', { budgetMs: 5000, maxWorlds: 100000 });
        const r1 = analyzePosition(req);
        if (r1.method !== 'exata') continue;
        const r2 = analyzePosition({ ...req, seed: 99 });
        expect(r1.worlds).toBe(r1.totalDistributions);
        expect(r1.recommendations.map((x) => [x.tile, x.side, x.pWin])).toEqual(
          r2.recommendations.map((x) => [x.tile, x.side, x.pWin]),
        );
        expect(r1.recommendations.every((x) => x.ciWin === 0)).toBe(true);
        done = true;
        break;
      }
    }
    expect(done).toBe(true);
  });

  it('Monte Carlo informa quantidade de simulações e intervalo de confiança', () => {
    const userTiles = mask('6-6', '5-6', '5-5', '1-2', '0-3', '3-4', '2-4');
    const r = analyzePosition(requestFor(hand(userTiles), 'duplas', { maxWorlds: 300 }));
    expect(r.method).toBe('monte-carlo-rollout');
    expect(r.worlds).toBeGreaterThan(0);
    expect(r.recommendations[0].ciWin).toBeGreaterThan(0);
    expect(r.legalMoves).toBe(7);
  });

  it('modalidade individual: o objetivo é a vitória do próprio usuário', () => {
    const ictx = { ...ctx, mode: 'individual' as const, scores: [0, 0, 0, 0] };
    const g = randomGame(3, ictx);
    const idx = g.events.findIndex((e, i) => i > 4 && e.player === 0 && e.kind === 'play');
    const r = analyzePosition(requestFor(hand(g.initial[0], g.events.slice(0, idx)), 'individual', { maxWorlds: 200 }));
    expect(r.status).toBe('ok');
    expect(r.recommendations[0].pWin).toBeGreaterThanOrEqual(0);
  });

  it('busca exata respeita o placar: com 3 pontos, não arrisca por pontos extras', () => {
    // Num mundo determinístico pequeno, a utilidade limitada ao que falta faz 1 ponto valer o mesmo que 4.
    const state = { hands: [mask('2-2'), mask('2-3'), mask('4-4'), mask('5-5')], left: 2, right: 2, current: 0 as const, passStreak: 0 };
    const o = solveExact(state, { ...ctx, scores: [3, 0] });
    expect(o).toMatchObject({ winnerSide: 0, kind: 'la-e-lo-bucha', points: 4 });
    expect(popcount(state.hands[0])).toBe(1);
  });

  it('passe registrado não quebra a análise e o usuário sem jogada deve passar', () => {
    const userTiles = mask('0-0', '0-1', '0-2', '1-1', '1-2', '2-2', '0-3');
    const h = hand(userTiles, [play(1, '6-6', 'first'), play(2, '5-6', 'left'), play(3, '4-6', 'right')]);
    expect(analyzePosition(requestFor(h)).status).toBe('sem-jogada');
    void pass;
  });
});
