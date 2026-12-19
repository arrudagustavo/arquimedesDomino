import { scores } from '../domain/match';
import { sideShortName } from '../domain/seating';
import { actions, useStore } from '../state/store';
import { Domino } from '../components/Domino';
import { Icon } from '../components/ui';

export function Home() {
  const matches = useStore((s) => s.matches);
  const ongoing = matches.find((m) => !m.finished);

  return (
    <main className="page home">
      <div className="home-hero">
        <div className="logo-mark" aria-hidden="true">
          <Domino a={3} b={1} size={34} />
          <Domino a={4} b={1} size={34} />
          <Domino a={5} b={6} size={34} />
        </div>
        <h1>
          ARQUIMEDES <span>DOMINÓ</span>
        </h1>
        <p className="tagline">A matemática por trás de cada jogada.</p>
      </div>

      <div className="home-actions">
        {ongoing ? (
          <button className="btn btn--primary btn--xl" onClick={() => actions.continueMatch(ongoing.id)}>
            Continuar partida
            <small>
              {ongoing.config.mode === 'duplas' ? 'Duplas' : 'Individual'} ·{' '}
              {scores(ongoing)
                .map((v, i) => `${sideShortName(i, ongoing.config)} ${v}`)
                .join(' × ')}
            </small>
          </button>
        ) : null}
        <button className={`btn btn--xl ${ongoing ? 'btn--ghost' : 'btn--primary'}`} onClick={() => actions.openSetup()}>
          Nova partida
        </button>
        <button className="btn btn--ghost btn--xl" onClick={() => actions.goto('history')} disabled={matches.length === 0}>
          <Icon name="history" /> Histórico de partidas
        </button>
      </div>
      <p className="home-foot">Funciona offline · dados salvos neste dispositivo</p>
    </main>
  );
}
