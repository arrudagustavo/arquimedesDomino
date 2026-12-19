import { GRID_ROWS, hasBit, type Tile } from '../models/tile';
import { Domino } from './Domino';

export type TileVisualState = 'mine' | 'played' | 'unknown' | 'selected';

interface Props {
  stateOf: (tile: Tile) => TileVisualState;
  onTap: (tile: Tile) => void;
  /** Pedras que podem ser registradas agora (as demais ficam esmaecidas). */
  playableMask?: number;
  /** Marcação de recomendação (índice → posição no ranking). */
  ranks?: Map<number, number>;
  /** Selo pequeno por pedra (ex.: dono provável). */
  badge?: (tile: Tile) => string | undefined;
  compact?: boolean;
}

/**
 * Grade com as 28 pedras em 4 linhas de 7, agrupadas por famílias
 * (0 · 1+6|6 · 2+5 · 3+4). Estados: sua, na mesa, desconhecida, selecionada.
 */
export function TileGrid({ stateOf, onTap, playableMask, ranks, badge, compact }: Props) {
  return (
    <div className={`tile-grid${compact ? ' tile-grid--compact' : ''}`} role="group" aria-label="Pedras">
      {GRID_ROWS.map((row, r) => (
        <div className="tile-row" key={r}>
          {row.map((tile, i) => {
            const st = stateOf(tile);
            const familyBreak = i > 0 && row[i - 1].a !== tile.a;
            const dim = playableMask !== undefined && st !== 'played' && !hasBit(playableMask, tile.index);
            const rank = ranks?.get(tile.index);
            const b = badge?.(tile);
            return (
              <button
                key={tile.id}
                type="button"
                className={[
                  'tile-btn',
                  `tile-btn--${st}`,
                  dim ? 'tile-btn--dim' : '',
                  familyBreak ? 'tile-btn--family' : '',
                  rank ? `tile-btn--rank tile-btn--rank${rank}` : '',
                ].join(' ')}
                aria-pressed={st === 'selected'}
                aria-disabled={st === 'played'}
                aria-label={`${tile.a}|${tile.b}${st === 'mine' ? ', sua' : st === 'played' ? ', na mesa' : ''}`}
                onClick={() => onTap(tile)}
              >
                <Domino a={tile.a} b={tile.b} variant={st === 'played' ? 'played' : st === 'mine' ? 'mine' : 'unknown'} size={40} />
                {rank ? <span className="tile-rank">{rank}</span> : null}
                {b ? <span className="tile-badge">{b}</span> : null}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
