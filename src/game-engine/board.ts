import { otherHalf, TILES, tileHas } from '../models/tile';

/**
 * Regras de colocação, compartilhadas pelo domínio (registro de partidas reais)
 * e pelo simulador do motor estratégico. Trabalha só com números.
 */
export type PlacementSide = 'first' | 'left' | 'right' | 'both';

export interface Placement {
  side: PlacementSide;
  /** Extremidades resultantes (irrelevantes quando side = 'both', pois a mão termina). */
  newLeft: number;
  newRight: number;
}

/** Lá e Lô: a pedra conecta simultaneamente as duas extremidades (multiconjunto igual). */
export function connectsBothEnds(tileIndex: number, left: number | null, right: number | null): boolean {
  if (left === null || right === null) return false;
  const t = TILES[tileIndex];
  return (t.a === left && t.b === right) || (t.a === right && t.b === left);
}

/**
 * Todas as colocações legais de uma pedra.
 *
 * - Mesa vazia: única opção 'first'.
 * - Última pedra do jogador que conecta as duas pontas: única opção 'both'
 *   (Lá e Lô / Lá e Lô de Bucha), pois ela encerra a mão com a maior pontuação.
 * - Caso contrário: 'left' e/ou 'right', conforme compatibilidade.
 */
export function placementOptions(
  tileIndex: number,
  left: number | null,
  right: number | null,
  isLastTile: boolean,
): Placement[] {
  const t = TILES[tileIndex];
  if (left === null || right === null) return [{ side: 'first', newLeft: t.a, newRight: t.b }];
  if (isLastTile && connectsBothEnds(tileIndex, left, right)) {
    return [{ side: 'both', newLeft: left, newRight: right }];
  }
  const out: Placement[] = [];
  if (tileHas(t, left)) out.push({ side: 'left', newLeft: otherHalf(t, left), newRight: right });
  if (tileHas(t, right)) out.push({ side: 'right', newLeft: left, newRight: otherHalf(t, right) });
  return out;
}

/** Remove colocações que produzem exatamente as mesmas pontas (ex.: pontas iguais). */
export function distinctPlacements(options: Placement[]): Placement[] {
  const seen = new Set<string>();
  return options.filter((o) => {
    const key = o.side === 'both' ? 'both' : `${Math.min(o.newLeft, o.newRight)}-${Math.max(o.newLeft, o.newRight)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function canPlay(tileIndex: number, left: number | null, right: number | null): boolean {
  if (left === null || right === null) return true;
  const t = TILES[tileIndex];
  return tileHas(t, left) || tileHas(t, right);
}
