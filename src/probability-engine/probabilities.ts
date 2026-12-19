import { MAX_PIP, VALUE_MASK } from '../models/tile';
import type { PlayerIndex } from '../models/types';
import { DistributionSpace } from '../constraint-solver/distribution-space';
import type { Contradiction, Knowledge } from '../constraint-solver/knowledge';

/**
 * Probabilidades de posse derivadas exclusivamente das distribuições válidas.
 * Modelo: todas as distribuições compatíveis com o histórico são igualmente
 * prováveis (não assume nada sobre como os humanos escolhem suas pedras).
 * Como a contagem é feita por programação dinâmica, todos os números são EXATOS.
 */
export interface ProbabilityReport {
  consistent: boolean;
  totalDistributions: number;
  method: 'exata';
  players: PlayerIndex[];
  tiles: number[];
  /** owner[tile] = probabilidade por assento (0..3); o usuário fica com 0. */
  owner: Map<number, number[]>;
  /** hasValue[assento][v] = P(jogador tem ao menos uma pedra com o número v). */
  hasValue: number[][];
  /** Números que o jogador certamente NÃO tem (probabilidade exatamente 0). */
  missingValues: number[][];
  /** Pedras cujo dono é conhecido com certeza (probabilidade 1). */
  certainOwners: { tile: number; player: PlayerIndex }[];
  contradictions: Contradiction[];
}

export function spaceOf(k: Knowledge): DistributionSpace {
  if (k.contradictions.length > 0) {
    return new DistributionSpace({ tiles: k.tiles, counts: k.counts, allowed: k.allowed.map(() => 0) });
  }
  return new DistributionSpace({ tiles: k.tiles, counts: k.counts, allowed: k.allowed });
}

/** P(jogador não possui nenhuma pedra de `mask`) — exata. */
export function probNoneOf(space: DistributionSpace, k: Knowledge, player: PlayerIndex, mask: number): number {
  if (space.total === 0) return 0;
  const j = k.players.indexOf(player);
  if (j < 0) return 1;
  const extra = k.players.map((_, idx) => (idx === j ? mask : 0));
  return space.restrict(extra).total / space.total;
}

export function buildProbabilityReport(k: Knowledge, space: DistributionSpace = spaceOf(k)): ProbabilityReport {
  const consistent = k.contradictions.length === 0 && space.total > 0;
  const owner = new Map<number, number[]>();
  const hasValue = [0, 1, 2, 3].map(() => new Array(MAX_PIP + 1).fill(0));
  const missingValues: number[][] = [[], [], [], []];
  const certainOwners: { tile: number; player: PlayerIndex }[] = [];

  if (consistent) {
    const m = space.marginals();
    k.tiles.forEach((t, i) => {
      const row = [0, 0, 0, 0];
      k.players.forEach((p, j) => {
        row[p] = m[i][j];
        if (m[i][j] > 1 - 1e-12) certainOwners.push({ tile: t, player: p });
      });
      owner.set(t, row);
    });
    k.players.forEach((p, j) => {
      for (let v = 0; v <= MAX_PIP; v++) {
        const extra = k.players.map((_, idx) => (idx === j ? VALUE_MASK[v] : 0));
        const pNone = space.restrict(extra).total / space.total;
        hasValue[p][v] = 1 - pNone;
        if (k.counts[j] > 0 && pNone > 1 - 1e-12) missingValues[p].push(v);
      }
    });
  }

  return {
    consistent,
    totalDistributions: consistent ? space.total : 0,
    method: 'exata',
    players: k.players,
    tiles: k.tiles,
    owner,
    hasValue,
    missingValues,
    certainOwners,
    contradictions: k.contradictions,
  };
}
