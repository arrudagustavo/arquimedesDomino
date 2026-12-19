import { popcount, TILES, VALUE_MASK } from '../models/tile';
import type { PlayerIndex } from '../models/types';
import { randomInt, type Rng } from '../constraint-solver/rng';
import { finishPoints, classifyFinish } from '../domain/scoring';
import type { SimContext, SimMove, SimState } from './simulator';

/**
 * Política básica e transparente de decisão dos jogadores simulados.
 * Usa SOMENTE informação que o jogador teria na vida real: a própria mão e a mesa.
 *
 *  1. Se pode bater, bate (preferindo a colocação de maior pontuação).
 *  2. Caso contrário, pontua cada jogada:
 *     + soma dos pontos da pedra (livrar pedras pesadas protege no fechamento)
 *     + 4 se for bucha (buchas têm menos chances de encaixe depois)
 *     + 1,5 por pedra que continuará na mão e encaixa nas novas pontas (manter jogo)
 *  3. Escolhe a melhor pontuação, com 15% de variação aleatória entre as jogadas legais
 *     — o modelo não assume um adversário perfeito nem totalmente aleatório.
 */
export const POLICY = {
  pipWeight: 1,
  doubleBonus: 4,
  followWeight: 1.5,
  exploration: 0.15,
} as const;

export const POLICY_DESCRIPTION =
  'Jogadores simulados: batem quando podem; senão preferem livrar pedras pesadas e buchas e manter pedras que encaixam nas novas pontas (15% de variação aleatória). Usam só a própria mão e a mesa.';

export function scoreMove(state: SimState, p: PlayerIndex, m: SimMove, ctx: SimContext): number {
  const hand = state.hands[p];
  const rest = hand & ~(1 << m.tile);
  if (rest === 0) return 1000 + 10 * finishPoints(classifyFinish(m.tile, m.side), ctx.tieBonus);
  const t = TILES[m.tile];
  const follow = popcount(rest & (VALUE_MASK[m.newLeft] | VALUE_MASK[m.newRight]));
  return POLICY.pipWeight * t.pips + (t.isDouble ? POLICY.doubleBonus : 0) + POLICY.followWeight * follow;
}

export function chooseMove(state: SimState, p: PlayerIndex, moves: SimMove[], ctx: SimContext, rng: Rng): SimMove {
  if (moves.length === 1) return moves[0];
  let best = moves[0];
  let bestScore = -Infinity;
  for (const m of moves) {
    const s = scoreMove(state, p, m, ctx);
    if (s > bestScore) {
      best = m;
      bestScore = s;
    }
  }
  if (bestScore >= 1000) return best; // nunca deixa de bater
  if (rng() < POLICY.exploration) return moves[randomInt(rng, moves.length)];
  return best;
}
