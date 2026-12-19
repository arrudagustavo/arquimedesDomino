import { useEffect, useRef } from 'react';
import type { PlacedTile } from '../domain/hand';
import { Domino } from './Domino';

interface Props {
  chain: PlacedTile[];
  left: number | null;
  right: number | null;
  lastEventIndex: number;
  emptyHint: string;
}

function EndBox({ label, value, active }: { label: string; value: number | null; active: boolean }) {
  return (
    <div className={`end-box${active ? ' end-box--fresh' : ''}`} aria-label={`Extremidade ${label}: ${value ?? 'vazia'}`}>
      <span className="end-label">{label}</span>
      <span className="end-value">{value ?? '–'}</span>
    </div>
  );
}

/** Mesa: extremidades em destaque + sequência das pedras jogadas (buchas atravessadas). */
export function Board({ chain, left, right, lastEventIndex, emptyHint }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const lastRef = useRef<HTMLDivElement>(null);
  const last = chain.find((p) => p.eventIndex === lastEventIndex);

  useEffect(() => {
    const el = lastRef.current;
    const sc = scroller.current;
    if (!el || !sc) return;
    const target = el.offsetLeft - sc.clientWidth / 2 + el.clientWidth / 2;
    sc.scrollTo({ left: target, behavior: 'smooth' });
  }, [lastEventIndex, chain.length]);

  return (
    <section className="board" aria-label="Mesa">
      <EndBox label="ESQ" value={left} active={last?.side === 'left' || last?.side === 'first'} />
      <div className="chain" ref={scroller}>
        {chain.length === 0 ? (
          <span className="chain-empty">{emptyHint}</span>
        ) : (
          <div className="chain-inner">
            {chain.map((p) => {
              const isDouble = p.leftValue === p.rightValue;
              const isLast = p.eventIndex === lastEventIndex;
              return (
                <div key={p.tile} ref={isLast ? lastRef : undefined} className={`chain-tile${isLast ? ' chain-tile--last' : ''}`}>
                  <Domino a={p.leftValue} b={p.rightValue} orientation={isDouble ? 'v' : 'h'} size={22} />
                </div>
              );
            })}
          </div>
        )}
      </div>
      <EndBox label="DIR" value={right} active={last?.side === 'right' || last?.side === 'both' || last?.side === 'first'} />
    </section>
  );
}
