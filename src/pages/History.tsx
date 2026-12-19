import { useState } from 'react';
import { scores } from '../domain/match';
import { FINISH_LABEL } from '../domain/scoring';
import { sideName, sideShortName } from '../domain/seating';
import { actions, useStore } from '../state/store';
import { HandHistory } from '../components/HandHistory';
import { Icon } from '../components/ui';

/** Histórico: partidas, mãos, vencedores, pontuação, jogadas, passes e fechamentos. */
export function History() {
  const matches = useStore((s) => s.matches);
  const [open, setOpen] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  return (
    <main className="page history">
      <header className="page-head">
        <button className="icon-btn" onClick={() => actions.goto('home')} aria-label="Início">
          <Icon name="home" />
        </button>
        <h1>Histórico</h1>
      </header>
      {matches.length === 0 ? <p className="hint">Nenhuma partida registrada.</p> : null}
      {matches.map((m) => {
        const s = scores(m);
        const cfg = m.config;
        return (
          <section key={m.id} className="hist-match">
            <header>
              <div>
                <b>{new Date(m.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</b>
                <span className="pill">{cfg.mode === 'duplas' ? 'Duplas' : 'Individual'}</span>
                {m.finished ? <span className="pill pill--ok">Encerrada</span> : <span className="pill pill--warn">Em andamento</span>}
              </div>
              <p className="sub">
                {s.map((v, i) => `${sideShortName(i, cfg)} ${v}`).join(' × ')}
                {m.finished && m.winnerSide !== undefined ? ` · vitória: ${sideName(m.winnerSide, cfg)}` : ''}
              </p>
              <p className="hint">{cfg.names.join(' · ')}</p>
            </header>
            <ol className="hist-hands">
              {m.hands.map((h) => (
                <li key={h.number}>
                  <button className="hist-hand" onClick={() => setOpen(open === `${m.id}:${h.number}` ? null : `${m.id}:${h.number}`)}>
                    <span>Mão {h.number}</span>
                    <span>
                      {h.result
                        ? `${FINISH_LABEL[h.result.kind]} · ${
                            h.result.winnerSide === null ? 'sem pontos' : `${sideShortName(h.result.winnerSide, cfg)} +${h.result.points}`
                          }`
                        : 'em andamento'}
                    </span>
                    <small>
                      {h.events.filter((e) => e.kind === 'play').length} jogadas · {h.events.filter((e) => e.kind === 'pass').length} passes
                    </small>
                  </button>
                  {open === `${m.id}:${h.number}` ? (
                    <div className="hist-detail">
                      {h.result ? <p className="sub">{h.result.reason}</p> : null}
                      <HandHistory hand={h} config={cfg} readOnly />
                    </div>
                  ) : null}
                </li>
              ))}
            </ol>
            <div className="btn-row">
              {!m.finished ? (
                <button className="btn btn--primary" onClick={() => actions.continueMatch(m.id)}>
                  Continuar
                </button>
              ) : null}
              {confirmDelete === m.id ? (
                <>
                  <span className="sub">Apagar definitivamente esta partida?</span>
                  <button className="btn btn--ghost" onClick={() => setConfirmDelete(null)}>
                    Cancelar
                  </button>
                  <button
                    className="btn btn--danger"
                    onClick={() => {
                      actions.deleteMatch(m.id);
                      setConfirmDelete(null);
                    }}
                  >
                    Apagar
                  </button>
                </>
              ) : (
                <button className="btn btn--ghost" onClick={() => setConfirmDelete(m.id)}>
                  <Icon name="trash" size={16} /> Apagar
                </button>
              )}
            </div>
          </section>
        );
      })}
    </main>
  );
}
