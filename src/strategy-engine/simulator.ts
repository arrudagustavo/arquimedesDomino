import { maskToIndices, popcount, sumPips, VALUE_MASK } from '../models/tile';
import type { Direction, Mode, PlayerIndex, WinKind } from '../models/types';
import { distinctPlacements, placementOptions, type PlacementSide } from '../game-engine/board';
import { classifyFinish, closureOutcome, finishPoints } from '../domain/scoring';
import { nextPlayer, sideOf } from '../domain/seating';

/**
 * Simulador rápido de uma mão com informação completa (um "mundo" amostrado).
 * Usa exatamente as mesmas regras de colocação e pontuação do domínio.
 */
export interface SimContext {
  mode: Mode;
  direction: Direction;
  tieBonus: boolean;
  /** Placar atual por lado. */
  scores: number[];
  target: number;
}

export interface SimState {
  hands: number[];
  /** -1 = mesa vazia */
  left: number;
  right: number;
  current: PlayerIndex;
  passStreak: number;
}

export interface SimOutcome {
  winnerSide: number | null;
  winnerPlayer?: PlayerIndex;
  points: number;
  kind: WinKind;
}

export interface SimMove {
  tile: number;
  side: PlacementSide;
  newLeft: number;
  newRight: number;
}

export function legalMoves(state: SimState, p: PlayerIndex): SimMove[] {
  const hand = state.hands[p];
  const empty = state.left < 0;
  const candidates = empty ? hand : hand & (VALUE_MASK[state.left] | VALUE_MASK[state.right]);
  if (candidates === 0) return [];
  const last = popcount(hand) === 1;
  const out: SimMove[] = [];
  for (const t of maskToIndices(candidates)) {
    const opts = placementOptions(t, empty ? null : state.left, empty ? null : state.right, last);
    for (const o of distinctPlacements(opts)) out.push({ tile: t, side: o.side, newLeft: o.newLeft, newRight: o.newRight });
  }
  return out;
}

/** Aplica jogada (ou passe quando move = null). Retorna o resultado quando a mão termina. */
export function step(
  state: SimState,
  move: SimMove | null,
  ctx: SimContext,
): { state: SimState; outcome?: SimOutcome } {
  const p = state.current;
  if (move === null) {
    const passStreak = state.passStreak + 1;
    const next: SimState = { ...state, passStreak, current: nextPlayer(p, ctx.direction) };
    if (passStreak >= 4) return { state: next, outcome: closureResult(state.hands, ctx) };
    return { state: next };
  }
  const hands = state.hands.slice();
  hands[p] &= ~(1 << move.tile);
  const next: SimState = {
    hands,
    left: move.newLeft,
    right: move.newRight,
    current: nextPlayer(p, ctx.direction),
    passStreak: 0,
  };
  if (hands[p] === 0) {
    const kind = classifyFinish(move.tile, move.side);
    return {
      state: next,
      outcome: { winnerSide: sideOf(p, ctx.mode), winnerPlayer: p, points: finishPoints(kind, ctx.tieBonus), kind },
    };
  }
  return { state: next };
}

export function closureResult(hands: readonly number[], ctx: SimContext): SimOutcome {
  const sums = hands.map(sumPips);
  const out = closureOutcome(sums, ctx.mode);
  if (out.winnerSide === null) return { winnerSide: null, points: 0, kind: 'empate' };
  return { winnerSide: out.winnerSide, points: 1, kind: 'fechamento' };
}

/**
 * Utilidade de um resultado para um lado, ponderada pelo placar:
 * pontos ganhos limitados ao que falta para fechar a partida, divididos pelo que falta.
 * Vencer a partida = +1, perder a partida = −1. Uma jogada de 4 pontos não vale
 * mais que uma de 1 se 1 ponto já basta — e uma derrota que encerra a partida pesa o máximo.
 */
export function utility(side: number, outcome: SimOutcome, ctx: SimContext): number {
  if (outcome.winnerSide === null) return 0;
  const w = outcome.winnerSide;
  const need = Math.max(1, ctx.target - ctx.scores[w]);
  const value = Math.min(outcome.points, need) / need;
  return w === side ? value : -value;
}
