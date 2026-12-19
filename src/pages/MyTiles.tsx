import { useState } from 'react';
import { bit, hasBit, maskToIndices, popcount, TILES, TILES_PER_PLAYER, tileLabel } from '../models/tile';
import type { PlayerIndex } from '../models/types';
import { scores } from '../domain/match';
import { sideShortName, turnOrder } from '../domain/seating';
import { actions, activeMatch, useStore } from '../state/store';
import { TileGrid } from '../components/TileGrid';
import { Domino } from '../components/Domino';
import { Icon } from '../components/ui';

/** Cadastro visual das 7 pedras do usuário (obrigatório antes de cada mão). */
export function MyTiles() {
  const match = useStore((s) => activeMatch(s));
  const [selected, setSelected] = useState(0);
  const isFirst = (match?.hands.length ?? 0) === 0;
  const [starter, setStarter] = useState<PlayerIndex | null>(isFirst ? (match?.config.firstStarter ?? 0) : null);
  if (!match) return null;
  const n = popcount(selected);
  const full = n === TILES_PER_PLAYER;
  const cfg = match.config;
  const s = scores(match);
  const bonus = match.hands[match.hands.length - 1]?.result?.setsTieBonus;

  const toggle = (index: number) =>
    setSelected((prev) => {
      if (hasBit(prev, index)) return prev & ~bit(index);
      return popcount(prev) < TILES_PER_PLAYER ? prev | bit(index) : prev;
    });

  return (
    <main className="page tiles-page">
      <header className="page-head">
        <button className="icon-btn" onClick={() => actions.goto('home')} aria-label="Início">
          <Icon name="home" />
        </button>
        <div>
          <h1>Minhas pedras · mão {match.hands.length + 1}</h1>
          <p className="sub">
            {s.map((v, i) => `${sideShortName(i, cfg)} ${v}`).join(' × ')}
            {bonus ? ' · batida normal vale 2 (empate anterior)' : ''}
          </p>
        </div>
      </header>

      <div className="pick-status" aria-live="polite">
        <div className={`counter${full ? ' counter--full' : ''}`}>
          <b>{n}</b>/7
        </div>
        <div className="picked">
          {maskToIndices(selected).map((i) => (
            <button key={i} className="picked-tile" onClick={() => toggle(i)} aria-label={`Remover ${tileLabel(TILES[i])}`}>
              <Domino a={TILES[i].a} b={TILES[i].b} size={15} variant="mine" />
            </button>
          ))}
          {n === 0 ? <span className="hint">Toque nas suas 7 pedras</span> : null}
        </div>
      </div>

      <TileGrid
        stateOf={(t) => (hasBit(selected, t.index) ? 'selected' : 'unknown')}
        onTap={(t) => toggle(t.index)}
        playableMask={full ? selected : undefined}
      />

      <section className="field">
        <h3>Quem começa esta mão</h3>
        <div className="chip-row">
          {turnOrder(0, cfg.direction).map((p) => (
            <button key={p} className={`chip${starter === p ? ' chip--on' : ''}`} onClick={() => setStarter(p)}>
              {cfg.names[p]}
            </button>
          ))}
        </div>
      </section>

      <div className="sticky-cta">
        <button
          className="btn btn--primary btn--xl"
          disabled={!full || starter === null}
          onClick={() => starter !== null && actions.startHand(selected, starter)}
        >
          {!full ? `Selecione mais ${7 - n}` : starter === null ? 'Escolha quem começa' : 'Iniciar mão'}
        </button>
      </div>
    </main>
  );
}
