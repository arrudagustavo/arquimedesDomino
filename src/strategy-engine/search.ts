import type { Rng } from '../constraint-solver/rng';
import { sideOf } from '../domain/seating';
import { chooseMove } from './policy';
import { legalMoves, step, utility, type SimContext, type SimOutcome, type SimState } from './simulator';

/** Simula a mão até o fim com a política heurística para todos os jogadores. */
export function rollout(start: SimState, ctx: SimContext, rng: Rng): SimOutcome {
  let state = start;
  for (let guard = 0; guard < 200; guard++) {
    const moves = legalMoves(state, state.current);
    const move = moves.length === 0 ? null : chooseMove(state, state.current, moves, ctx, rng);
    const r = step(state, move, ctx);
    if (r.outcome) return r.outcome;
    state = r.state;
  }
  throw new Error('Simulação não terminou.');
}

/**
 * Busca completa (max^n) num mundo de informação perfeita: cada jogador escolhe a
 * jogada que maximiza a utilidade do próprio lado. Nas duplas equivale a minimax.
 * Com transposições memoizadas, é viável no fim da mão (poucas pedras).
 */
export function solveExact(start: SimState, ctx: SimContext, memo: Map<string, SimOutcome> = new Map()): SimOutcome {
  const rec = (state: SimState): SimOutcome => {
    const key = `${state.hands[0]},${state.hands[1]},${state.hands[2]},${state.hands[3]},${state.left},${state.right},${state.current},${state.passStreak}`;
    const hit = memo.get(key);
    if (hit) return hit;
    const moves = legalMoves(state, state.current);
    let best: SimOutcome | undefined;
    if (moves.length === 0) {
      const r = step(state, null, ctx);
      best = r.outcome ?? rec(r.state);
    } else {
      const side = sideOf(state.current, ctx.mode);
      let bestU = -Infinity;
      for (const m of moves) {
        const r = step(state, m, ctx);
        const o = r.outcome ?? rec(r.state);
        const u = utility(side, o, ctx);
        if (u > bestU) {
          bestU = u;
          best = o;
        }
      }
    }
    memo.set(key, best!);
    return best!;
  };
  return rec(start);
}
