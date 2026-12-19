import { memo } from 'react';

/** Posições dos pontos numa metade (quadrado unitário, orientação vertical). */
const L = 0.26,
  C = 0.5,
  R = 0.74;
const PIPS: Record<number, [number, number][]> = {
  0: [],
  1: [[C, C]],
  2: [
    [L, L],
    [R, R],
  ],
  3: [
    [L, L],
    [C, C],
    [R, R],
  ],
  4: [
    [L, L],
    [R, L],
    [L, R],
    [R, R],
  ],
  5: [
    [L, L],
    [R, L],
    [C, C],
    [L, R],
    [R, R],
  ],
  6: [
    [L, L],
    [R, L],
    [L, C],
    [R, C],
    [L, R],
    [R, R],
  ],
};

export type DominoVariant = 'unknown' | 'mine' | 'played' | 'ghost';

interface Props {
  a: number;
  b: number;
  orientation?: 'v' | 'h';
  /** Tamanho do lado curto, em px. */
  size?: number;
  variant?: DominoVariant;
  title?: string;
}

/** Pedra de dominó em SVG: alto contraste, pontos nítidos em qualquer tamanho. */
export const Domino = memo(function Domino({ a, b, orientation = 'v', size = 40, variant = 'unknown', title }: Props) {
  const vertical = orientation === 'v';
  const w = vertical ? 50 : 100;
  const h = vertical ? 100 : 50;
  const pip = (value: number, half: 0 | 1) =>
    PIPS[value].map(([x, y], i) => {
      const px = vertical ? x * 50 : half * 50 + y * 50;
      const py = vertical ? half * 50 + y * 50 : x * 50;
      return <circle key={`${half}-${i}`} cx={px} cy={py} r={5.4} className="pip" />;
    });
  return (
    <svg
      className={`domino domino--${variant}`}
      viewBox={`0 0 ${w} ${h}`}
      width={vertical ? size : size * 2}
      height={vertical ? size * 2 : size}
      role="img"
      aria-label={title ?? `${a}|${b}`}
    >
      <rect x={1.5} y={1.5} width={w - 3} height={h - 3} rx={8} className="face" />
      {vertical ? (
        <line x1={9} y1={50} x2={41} y2={50} className="divider" />
      ) : (
        <line x1={50} y1={9} x2={50} y2={41} className="divider" />
      )}
      {pip(a, 0)}
      {pip(b, 1)}
    </svg>
  );
});
