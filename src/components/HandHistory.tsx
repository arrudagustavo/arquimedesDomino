import { useState } from 'react';
import { TILES, tileLabel } from '../models/tile';
import type { GameEvent, HandRecord, MatchConfig, PlayerIndex } from '../models/types';
import { validateHistory } from '../domain/validation';
import { turnOrder } from '../domain/seating';
import { actions } from '../state/store';
import { Domino } from './Domino';
import { TileGrid } from './TileGrid';
import { Icon, Segmented } from './ui';

const SIDE_SHORT = { first: 'abriu', left: 'esquerda', right: 'direita', both: 'Lá e Lô' } as const;

export function describeEvent(e: GameEvent, names: readonly string[]): string {
  if (e.kind === 'pass') return `${names[e.player]} passou${e.unconstrained ? ' (sem restrição)' : ''}`;
  return `${names[e.player]} jogou ${tileLabel(TILES[e.tile])} · ${SIDE_SHORT[e.side]}`;
}

/** Histórico completo da mão com correção de qualquer movimentação. */
export function HandHistory({ hand, config, readOnly }: { hand: HandRecord; config: MatchConfig; readOnly?: boolean }) {
  const [editing, setEditing] = useState<number | null>(null);
  if (editing !== null) {
    return <EventEditor hand={hand} config={config} index={editing} onDone={() => setEditing(null)} />;
  }
  if (hand.events.length === 0) return <p className="hint">Nenhuma movimentação registrada ainda.</p>;
  return (
    <ol className="history-list">
      {hand.events.map((e, i) => (
        <li key={i} className={`hist hist--${e.kind}`}>
          <span className="hist-n">{i + 1}</span>
          {e.kind === 'play' ? <Domino a={TILES[e.tile].a} b={TILES[e.tile].b} orientation="h" size={13} /> : <span className="hist-pass">—</span>}
          <span className="hist-text">{describeEvent(e, config.names)}</span>
          {!readOnly ? (
            <button className="icon-btn icon-btn--small" onClick={() => setEditing(i)} aria-label={`Corrigir movimentação ${i + 1}`}>
              <Icon name="edit" size={16} />
            </button>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

function EventEditor({ hand, config, index, onDone }: { hand: HandRecord; config: MatchConfig; index: number; onDone: () => void }) {
  const original = hand.events[index];
  const [ev, setEv] = useState<GameEvent>(original);
  const [error, setError] = useState<string | null>(null);

  const apply = (events: GameEvent[]) => {
    const v = validateHistory({ ...hand, events });
    if (!v.ok) {
      setError(`Correção recusada — movimentação ${v.eventIndex + 1}: ${v.message}`);
      return;
    }
    actions.replaceEvents(events);
    onDone();
  };
  const save = () => apply(hand.events.map((x, i) => (i === index ? ev : x)));
  const remove = () => apply(hand.events.filter((_, i) => i !== index));

  return (
    <div className="editor">
      <p className="sub">
        Corrigindo #{index + 1}: {describeEvent(original, config.names)}
      </p>
      <h4>Jogador</h4>
      <div className="chip-row">
        {turnOrder(0, config.direction).map((p) => (
          <button key={p} className={`chip${ev.player === p ? ' chip--on' : ''}`} onClick={() => setEv({ ...ev, player: p as PlayerIndex })}>
            {config.names[p]}
          </button>
        ))}
      </div>
      <h4>Movimentação</h4>
      <Segmented
        label="Tipo"
        value={ev.kind}
        onChange={(kind) =>
          setEv(
            kind === 'pass'
              ? { kind: 'pass', player: ev.player, at: ev.at }
              : { kind: 'play', player: ev.player, tile: original.kind === 'play' ? original.tile : 0, side: index === 0 ? 'first' : 'left', at: ev.at },
          )
        }
        options={[
          { value: 'play', label: 'Jogou' },
          { value: 'pass', label: 'Passou' },
        ]}
      />
      {ev.kind === 'play' ? (
        <>
          <h4>Extremidade</h4>
          <Segmented
            label="Extremidade"
            value={ev.side}
            onChange={(side) => setEv({ ...ev, side })}
            options={
              index === 0
                ? [{ value: 'first', label: 'Abertura' }]
                : [
                    { value: 'left', label: 'Esquerda' },
                    { value: 'right', label: 'Direita' },
                    { value: 'both', label: 'Lá e Lô' },
                  ]
            }
          />
          <h4>Pedra: {tileLabel(TILES[ev.tile])}</h4>
          <TileGrid compact stateOf={(t) => (t.index === ev.tile ? 'selected' : 'unknown')} onTap={(t) => setEv({ ...ev, tile: t.index })} />
        </>
      ) : null}
      {error ? <p className="alert alert--error">{error}</p> : null}
      <div className="btn-row">
        <button className="btn btn--danger" onClick={remove}>
          <Icon name="trash" size={16} /> Excluir
        </button>
        <button className="btn btn--ghost" onClick={onDone}>
          Cancelar
        </button>
        <button className="btn btn--primary" onClick={save}>
          Salvar
        </button>
      </div>
      <p className="hint">Após salvar, todas as restrições e probabilidades são recalculadas desde o início da mão.</p>
    </div>
  );
}
