import type { IndividualTieRule, MatchConfig, PlayerIndex } from '../models/types';
import { defaultConfig } from '../domain/match';
import { SEAT_LABELS, turnOrder } from '../domain/seating';
import { actions, useStore } from '../state/store';
import { Icon, Segmented } from '../components/ui';

/** Configuração da partida numa única tela: modalidade, assentos, sentido e quem começa. */
export function Setup() {
  const draft = useStore((s) => s.draft) ?? defaultConfig();
  const set = (patch: Partial<MatchConfig>) => actions.updateDraft(patch);
  const setName = (p: PlayerIndex, name: string) => {
    const names = [...draft.names] as MatchConfig['names'];
    names[p] = name;
    set({ names });
  };
  const display = (p: PlayerIndex) => draft.names[p].trim() || SEAT_LABELS[p];
  const valid = draft.names.every((n) => n.trim().length > 0);
  const order = turnOrder(0, draft.direction);

  const seat = (p: PlayerIndex, cls: string) => (
    <label className={`seat ${cls}${draft.mode === 'duplas' ? (p % 2 === 0 ? ' seat--us' : ' seat--them') : ''}`}>
      <span className="seat-label">
        {SEAT_LABELS[p]}
        {draft.mode === 'duplas' && p === 2 ? ' · parceiro' : ''}
      </span>
      <input
        value={draft.names[p]}
        maxLength={14}
        onChange={(e) => setName(p, e.target.value)}
        onFocus={(e) => e.target.select()}
        aria-label={`Nome: ${SEAT_LABELS[p]}`}
      />
      <span className="seat-order">{order.indexOf(p) + 1}º</span>
    </label>
  );

  return (
    <main className="page setup">
      <header className="page-head">
        <button className="icon-btn" onClick={() => actions.goto('home')} aria-label="Voltar">
          <Icon name="home" />
        </button>
        <h1>Nova partida</h1>
      </header>

      <section className="field">
        <h3>Modalidade</h3>
        <Segmented
          label="Modalidade"
          value={draft.mode}
          onChange={(mode) => set({ mode })}
          options={[
            { value: 'duplas', label: 'Duplas' },
            { value: 'individual', label: 'Individual' },
          ]}
        />
      </section>

      <section className="field">
        <h3>Mesa · toque para editar os nomes</h3>
        <div className="seat-table">
          {seat(2, 'seat--top')}
          {seat(3, 'seat--left')}
          <div className="seat-center" aria-hidden="true">
            <Icon name={draft.direction === 'anti-horario' ? 'ccw' : 'cw'} size={34} />
          </div>
          {seat(1, 'seat--right')}
          {seat(0, 'seat--bottom')}
        </div>
        <p className="hint">
          O assento <b>Você</b> identifica quem usa o aplicativo.
          {draft.mode === 'duplas' ? (
            <>
              {' '}Parceiros ficam frente a frente: <b>{display(0)}</b> & <b>{display(2)}</b> contra <b>{display(1)}</b> &{' '}
              <b>{display(3)}</b>.
            </>
          ) : null}
        </p>
      </section>

      <section className="field">
        <h3>Sentido</h3>
        <Segmented
          label="Sentido"
          value={draft.direction}
          onChange={(direction) => set({ direction })}
          options={[
            { value: 'anti-horario', label: <><Icon name="ccw" size={16} /> Anti-horário</> },
            { value: 'horario', label: <><Icon name="cw" size={16} /> Horário</> },
          ]}
        />
        <p className="hint">
          Ordem: {order.map((p) => display(p)).join(' → ')}
        </p>
      </section>

      <section className="field">
        <h3>Quem começa</h3>
        <div className="chip-row">
          {order.map((p) => (
            <button key={p} className={`chip${draft.firstStarter === p ? ' chip--on' : ''}`} onClick={() => set({ firstStarter: p })}>
              {display(p)}
            </button>
          ))}
        </div>
      </section>

      {draft.mode === 'individual' ? (
        <section className="field">
          <h3>Empate no fechamento (individual)</h3>
          <Segmented<IndividualTieRule>
            label="Regra de empate no individual"
            value={draft.individualTieRule}
            onChange={(individualTieRule) => set({ individualTieRule })}
            options={[
              { value: 'perguntar', label: 'Perguntar' },
              { value: 'igual-duplas', label: 'Como duplas' },
              { value: 'sem-pontos', label: 'Sem bônus' },
            ]}
          />
          <p className="hint">
            A especificação não define esta regra. “Perguntar” decide na hora; “Como duplas”: ninguém pontua e a próxima
            batida normal vale 2; “Sem bônus”: ninguém pontua.
          </p>
        </section>
      ) : null}

      <div className="sticky-cta">
        <button className="btn btn--primary btn--xl" disabled={!valid} onClick={() => actions.createMatch({ ...draft, names: draft.names.map((n) => n.trim()) as MatchConfig['names'] })}>
          Continuar · minhas pedras
        </button>
      </div>
    </main>
  );
}
