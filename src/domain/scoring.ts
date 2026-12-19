import { TILES } from '../models/tile';
import type { Mode, PlayerIndex } from '../models/types';
import type { PlacementSide } from '../game-engine/board';
import { sideCount, sideOf } from './seating';

export type FinishKind = 'batida' | 'la-e-lo' | 'la-e-lo-bucha';

export const POINTS = {
  batida: 1,
  batidaAposEmpate: 2,
  laELo: 2,
  laELoBucha: 4,
  fechamento: 1,
} as const;

/** Classifica a batida pela última pedra e pela forma de colocação. */
export function classifyFinish(tileIndex: number, side: PlacementSide): FinishKind {
  if (side !== 'both') return 'batida';
  return TILES[tileIndex].isDouble ? 'la-e-lo-bucha' : 'la-e-lo';
}

/** Pontos de uma batida; `tieBonus` = mão iniciada após empate no fechamento. */
export function finishPoints(kind: FinishKind, tieBonus: boolean): number {
  switch (kind) {
    case 'la-e-lo-bucha':
      return POINTS.laELoBucha;
    case 'la-e-lo':
      return POINTS.laELo;
    default:
      return tieBonus ? POINTS.batidaAposEmpate : POINTS.batida;
  }
}

export const FINISH_LABEL: Record<FinishKind | 'fechamento' | 'empate', string> = {
  batida: 'Jogo',
  'la-e-lo': 'Lá e Lô',
  'la-e-lo-bucha': 'Lá e Lô de Bucha',
  fechamento: 'Fechamento',
  empate: 'Empate no fechamento',
};

export interface ClosureOutcome {
  sideSums: number[];
  /** Lado com a menor soma; null quando há empate na menor soma. */
  winnerSide: number | null;
  tiedSides: number[];
}

/**
 * Fechamento: soma das pedras restantes por equipe (duplas) ou jogador (individual).
 * Menor soma vence. A pontuação é fixa (1 ponto), nunca a diferença das somas.
 */
export function closureOutcome(playerSums: readonly number[], mode: Mode): ClosureOutcome {
  const sideSums = new Array(sideCount(mode)).fill(0);
  playerSums.forEach((s, p) => {
    sideSums[sideOf(p as PlayerIndex, mode)] += s;
  });
  const min = Math.min(...sideSums);
  const tiedSides = sideSums.map((s, i) => (s === min ? i : -1)).filter((i) => i >= 0);
  return { sideSums, winnerSide: tiedSides.length === 1 ? tiedSides[0] : null, tiedSides };
}
