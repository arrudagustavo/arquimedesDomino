import { FULL_MASK, hasBit, maskToIndices, TILES, tileLabel, VALUE_MASK } from '../models/tile';
import type { PlayerIndex } from '../models/types';
import { USER } from '../models/types';
import type { Observation } from '../domain/hand';

/**
 * Conhecimento matemático extraído do histórico público da mão.
 *
 * Toda restrição é "unária" (pedra × jogador): um passe com pontas (l, r) implica
 * que nenhuma pedra contendo l ou r estava na mão do jogador naquele momento.
 * Como não existe compra, uma pedra que não estava na mão nunca entra depois —
 * logo a restrição vale para a mão atual, para sempre. Pedras que o jogador
 * já tivesse e jogasse depois tornariam o histórico impossível (contradição).
 */
export interface PassConstraint {
  eventIndex: number;
  left: number;
  right: number;
  /** Pedras proibidas por esse passe. */
  mask: number;
}

export interface Contradiction {
  eventIndex: number;
  player: PlayerIndex;
  tile: number;
  passEventIndex: number;
  message: string;
}

export interface Knowledge {
  /** Pedras de dono desconhecido (nem do usuário, nem jogadas). */
  unknownMask: number;
  tiles: number[];
  /** Jogadores cujas mãos são desconhecidas (todos menos o usuário). */
  players: PlayerIndex[];
  /** Quantidade de pedras restantes de cada jogador em `players`. */
  counts: number[];
  /** Pedras que cada jogador em `players` ainda pode ter. */
  allowed: number[];
  /** Restrições por passe, por jogador (índice do assento). */
  passConstraints: PassConstraint[][];
  contradictions: Contradiction[];
}

export function buildKnowledge(
  observations: readonly Observation[],
  userInitialTiles: number,
  counts: readonly number[],
  user: PlayerIndex = USER,
): Knowledge {
  let played = 0;
  const forbidden = [0, 0, 0, 0];
  const passConstraints: PassConstraint[][] = [[], [], [], []];
  const contradictions: Contradiction[] = [];

  for (const ob of observations) {
    if (ob.kind === 'play') {
      played |= 1 << ob.tile;
      if (ob.player !== user && hasBit(forbidden[ob.player], ob.tile)) {
        const pass = passConstraints[ob.player].find((c) => hasBit(c.mask, ob.tile))!;
        contradictions.push({
          eventIndex: ob.eventIndex,
          player: ob.player,
          tile: ob.tile,
          passEventIndex: pass.eventIndex,
          message: `Jogou ${tileLabel(TILES[ob.tile])}, mas havia passado com pontas ${pass.left} e ${pass.right} — nessa hora a pedra já era jogável.`,
        });
      }
    } else if (!ob.unconstrained && ob.player !== user) {
      const mask = VALUE_MASK[ob.left] | VALUE_MASK[ob.right];
      forbidden[ob.player] |= mask;
      passConstraints[ob.player].push({ eventIndex: ob.eventIndex, left: ob.left, right: ob.right, mask });
    }
  }

  const unknownMask = FULL_MASK & ~userInitialTiles & ~played;
  const players = ([0, 1, 2, 3] as PlayerIndex[]).filter((p) => p !== user);
  return {
    unknownMask,
    tiles: maskToIndices(unknownMask),
    players,
    counts: players.map((p) => counts[p]),
    allowed: players.map((p) => unknownMask & ~forbidden[p]),
    passConstraints,
    contradictions,
  };
}
