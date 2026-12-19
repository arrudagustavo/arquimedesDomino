import type { Direction, MatchConfig, Mode, PlayerIndex } from '../models/types';

/**
 * Estrutura lógica dos assentos (vista de cima da mesa, com você embaixo):
 *
 *            2 · frente
 *   3 · esquerda      1 · direita
 *            0 · você
 *
 * Anti-horário: você → direita → frente → esquerda.
 * Horário:      você → esquerda → frente → direita.
 */
export const SEAT_LABELS = ['Você', 'À direita', 'À frente', 'À esquerda'] as const;

export function nextPlayer(p: PlayerIndex, direction: Direction): PlayerIndex {
  return (direction === 'anti-horario' ? (p + 1) % 4 : (p + 3) % 4) as PlayerIndex;
}

export function previousPlayer(p: PlayerIndex, direction: Direction): PlayerIndex {
  return nextPlayer(nextPlayer(nextPlayer(p, direction), direction), direction);
}

/** Ordem de turnos começando em `from`. */
export function turnOrder(from: PlayerIndex, direction: Direction): PlayerIndex[] {
  const out: PlayerIndex[] = [from];
  while (out.length < 4) out.push(nextPlayer(out[out.length - 1], direction));
  return out;
}

/** Lado de pontuação: equipe (0 = você+frente, 1 = direita+esquerda) nas duplas; o próprio jogador no individual. */
export function sideOf(p: PlayerIndex, mode: Mode): number {
  return mode === 'duplas' ? p % 2 : p;
}

export function sideCount(mode: Mode): number {
  return mode === 'duplas' ? 2 : 4;
}

export function partnerOf(p: PlayerIndex): PlayerIndex {
  return ((p + 2) % 4) as PlayerIndex;
}

export function areAllies(p: PlayerIndex, q: PlayerIndex, mode: Mode): boolean {
  return sideOf(p, mode) === sideOf(q, mode);
}

export function sideName(side: number, config: MatchConfig): string {
  if (config.mode === 'individual') return config.names[side];
  const [a, b] = side === 0 ? [0, 2] : [1, 3];
  return `${config.names[a]} & ${config.names[b]}`;
}

export function sideShortName(side: number, config: MatchConfig): string {
  if (config.mode === 'individual') return config.names[side];
  return side === 0 ? 'Nós' : 'Eles';
}

export function playersOfSide(side: number, mode: Mode): PlayerIndex[] {
  if (mode === 'individual') return [side as PlayerIndex];
  return side === 0 ? [0, 2] : [1, 3];
}
