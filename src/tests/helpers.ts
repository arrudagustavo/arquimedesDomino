import { indicesToMask, tileOf, TILES } from '../models/tile';
import type { GameEvent, HandRecord, PlayerIndex } from '../models/types';
import { createRng, type Rng } from '../constraint-solver/rng';
import { chooseMove } from '../strategy-engine/policy';
import { legalMoves, step, type SimContext, type SimState } from '../strategy-engine/simulator';

/** mask('0-0', '3-6') → bitmask */
export function mask(...ids: string[]): number {
  return indicesToMask(
    ids.map((id) => {
      const [a, b] = id.split('-').map(Number);
      return tileOf(a, b).index;
    }),
  );
}

export function t(id: string): number {
  const [a, b] = id.split('-').map(Number);
  return tileOf(a, b).index;
}

export function hand(userTiles: number, events: GameEvent[] = [], starter: PlayerIndex = 0, tieBonus = false): HandRecord {
  return { number: 1, starter, userTiles, tieBonus, events };
}

export function play(player: PlayerIndex, id: string, side: 'first' | 'left' | 'right' | 'both'): GameEvent {
  return { kind: 'play', player, tile: t(id), side, at: 0 };
}

export function pass(player: PlayerIndex): GameEvent {
  return { kind: 'pass', player, at: 0 };
}

/** Distribui as 28 pedras aleatoriamente (7 para cada). */
export function deal(rng: Rng): number[] {
  const idx = TILES.map((x) => x.index);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return [0, 1, 2, 3].map((p) => indicesToMask(idx.slice(p * 7, p * 7 + 7)));
}

/**
 * Joga uma mão completa e aleatória com regras reais, devolvendo as mãos verdadeiras
 * e os eventos — usado em testes de propriedade (o motor nunca pode excluir a realidade).
 */
export function randomGame(seed: number, ctx: SimContext, starter: PlayerIndex = 0) {
  const rng = createRng(seed);
  const hands = deal(rng);
  const events: GameEvent[] = [];
  const snapshots: number[][] = [hands.slice()];
  let state: SimState = { hands: hands.slice(), left: -1, right: -1, current: starter, passStreak: 0 };
  for (let guard = 0; guard < 200; guard++) {
    const p = state.current;
    const moves = legalMoves(state, p);
    const move = moves.length ? chooseMove(state, p, moves, ctx, rng) : null;
    events.push(move ? { kind: 'play', player: p, tile: move.tile, side: move.side, at: 0 } : { kind: 'pass', player: p, at: 0 });
    const r = step(state, move, ctx);
    state = r.state;
    snapshots.push(state.hands.slice());
    if (r.outcome) return { initial: hands, events, snapshots, outcome: r.outcome };
  }
  throw new Error('jogo não terminou');
}
