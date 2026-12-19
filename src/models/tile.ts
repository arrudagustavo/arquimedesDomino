/**
 * Universo de pedras do conjunto duplo-seis.
 *
 * Cada pedra é uma entidade única, normalizada (a <= b) para que 3|6 e 6|3
 * sejam a mesma pedra. O campo `index` (0..27) é usado como posição de bit
 * nas bitmasks do motor matemático.
 */
export interface Tile {
  /** Identificador normalizado, ex.: "3-6". */
  readonly id: string;
  /** Posição de bit (0..27). */
  readonly index: number;
  readonly a: number;
  readonly b: number;
  readonly isDouble: boolean;
  /** Soma dos pontos. */
  readonly pips: number;
}

export const MAX_PIP = 6;
export const TILE_COUNT = 28;
export const TILES_PER_PLAYER = 7;

export function tileId(x: number, y: number): string {
  const a = Math.min(x, y);
  const b = Math.max(x, y);
  return `${a}-${b}`;
}

function buildTiles(): Tile[] {
  const list: Tile[] = [];
  for (let a = 0; a <= MAX_PIP; a++) {
    for (let b = a; b <= MAX_PIP; b++) {
      list.push({ id: tileId(a, b), index: list.length, a, b, isDouble: a === b, pips: a + b });
    }
  }
  return list;
}

/** As 28 pedras, ordenadas por família: 0|0..0|6, 1|1..1|6, ..., 6|6. */
export const TILES: readonly Tile[] = Object.freeze(buildTiles());

const BY_ID = new Map(TILES.map((t) => [t.id, t]));

export function tileById(id: string): Tile {
  const t = BY_ID.get(id);
  if (!t) throw new Error(`Pedra inexistente: ${id}`);
  return t;
}

export function tileOf(x: number, y: number): Tile {
  return tileById(tileId(x, y));
}

export function tileHas(tile: Tile, value: number): boolean {
  return tile.a === value || tile.b === value;
}

/** Valor da outra metade quando a pedra encosta em `value`. */
export function otherHalf(tile: Tile, value: number): number {
  return tile.a === value ? tile.b : tile.a;
}

export function tileLabel(tile: Tile): string {
  return `${tile.a}|${tile.b}`;
}

// ───────────── bitmasks (28 bits cabem com folga em inteiros de 32 bits) ─────────────

export const FULL_MASK = (1 << TILE_COUNT) - 1;

export function bit(index: number): number {
  return 1 << index;
}

export function hasBit(mask: number, index: number): boolean {
  return (mask & (1 << index)) !== 0;
}

export function popcount(mask: number): number {
  let m = mask >>> 0;
  m = m - ((m >>> 1) & 0x55555555);
  m = (m & 0x33333333) + ((m >>> 2) & 0x33333333);
  return (((m + (m >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export function maskToIndices(mask: number): number[] {
  const out: number[] = [];
  let m = mask;
  while (m !== 0) {
    const low = m & -m;
    out.push(31 - Math.clz32(low));
    m &= m - 1;
  }
  return out;
}

export function indicesToMask(indices: Iterable<number>): number {
  let m = 0;
  for (const i of indices) m |= 1 << i;
  return m;
}

/** VALUE_MASK[v] = pedras que contêm o número v. */
export const VALUE_MASK: readonly number[] = Object.freeze(
  Array.from({ length: MAX_PIP + 1 }, (_, v) =>
    TILES.reduce((m, t) => (tileHas(t, v) ? m | bit(t.index) : m), 0),
  ),
);

/** Pedras compatíveis com ao menos uma das extremidades. */
export function matchingMask(left: number | null, right: number | null): number {
  if (left === null || right === null) return FULL_MASK;
  return VALUE_MASK[left] | VALUE_MASK[right];
}

export function sumPips(mask: number): number {
  return maskToIndices(mask).reduce((s, i) => s + TILES[i].pips, 0);
}

/**
 * Layout compacto em 4 linhas de 7 (agrupamento por famílias), usado nas grades:
 * linha 1: família 0 · linha 2: família 1 + 6|6 · linha 3: família 2 + família 5
 * linha 4: família 3 + família 4.
 */
export const GRID_ROWS: readonly (readonly Tile[])[] = (() => {
  const fam = (a: number) => TILES.filter((t) => t.a === a);
  return [fam(0), [...fam(1), ...fam(6)], [...fam(2), ...fam(5)], [...fam(3), ...fam(4)]];
})();
