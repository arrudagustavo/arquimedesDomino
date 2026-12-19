import { it } from 'vitest';
import type { GameEvent, PlayerIndex } from '../models/types';
import { createRng } from '../constraint-solver/rng';
import { analyzeHand } from '../domain/validation';
import { analyzePosition } from '../strategy-engine/analyze';
import { chooseMove } from '../strategy-engine/policy';
import { legalMoves, step, type SimContext, type SimState } from '../strategy-engine/simulator';
import { deal } from './helpers';

const ctx: SimContext = { mode: 'duplas', direction: 'anti-horario', tieBonus: false, scores: [0, 0], target: 4 };

function playHand(seed: number, useEngine: boolean, starter: PlayerIndex) {
  const rng = createRng(seed);
  const hands = deal(rng);
  const policyRng = createRng(seed * 31 + 7);
  let state: SimState = { hands: hands.slice(), left: -1, right: -1, current: starter, passStreak: 0 };
  const events: GameEvent[] = [];
  for (;;) {
    const p = state.current;
    const moves = legalMoves(state, p);
    let move = moves.length ? chooseMove(state, p, moves, ctx, policyRng) : null;
    if (useEngine && p === 0 && moves.length > 1) {
      const a = analyzeHand({ userTiles: hands[0], events, tieBonus: false });
      const r = analyzePosition({
        mode: 'duplas', direction: 'anti-horario', tieBonus: false, scores: [0, 0], target: 4, names: ['a', 'b', 'c', 'd'],
        userHand: a.state.userHand, left: a.state.left, right: a.state.right, counts: a.state.counts,
        knowledge: { tiles: a.knowledge.tiles, players: a.knowledge.players, counts: a.knowledge.counts, allowed: a.knowledge.allowed },
        maxWorlds: 250, budgetMs: 400, seed,
      });
      const best = r.recommendations[0];
      move = moves.find((m) => m.tile === best.tile && m.side === best.side) ?? move;
    }
    events.push(move ? { kind: 'play', player: p, tile: move.tile, side: move.side, at: 0 } : { kind: 'pass', player: p, at: 0 });
    const res = step(state, move, ctx);
    state = res.state;
    if (res.outcome) return res.outcome;
  }
}

it('benchmark: Arquimedes vs heurística', () => {
  const N = Number((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.BENCH_N ?? 300);
  let base = 0, eng = 0, basePts = 0, engPts = 0;
  for (let s = 1; s <= N; s++) {
    const starter = (s % 4) as PlayerIndex;
    const a = playHand(s, false, starter);
    const b = playHand(s, true, starter);
    const sign = (o: { winnerSide: number | null; points: number }) => (o.winnerSide === 0 ? o.points : o.winnerSide === 1 ? -o.points : 0);
    if (a.winnerSide === 0) base++;
    if (b.winnerSide === 0) eng++;
    basePts += sign(a);
    engPts += sign(b);
  }
  console.log(`N=${N} | vitória da dupla — heurística: ${(100 * base / N).toFixed(1)}% | Arquimedes: ${(100 * eng / N).toFixed(1)}% | saldo de pontos/mão: ${(basePts / N).toFixed(3)} → ${(engPts / N).toFixed(3)}`);
}, 3_600_000);
