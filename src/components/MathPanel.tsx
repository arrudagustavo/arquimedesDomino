import { TILES, tileLabel } from '../models/tile';
import type { MatchConfig } from '../models/types';
import type { ProbabilityReport } from '../probability-engine/probabilities';
import { Domino } from './Domino';
import { pct, probInt } from './ui';

function heat(p: number) {
  if (p <= 1e-12) return 'cell cell--zero';
  if (p >= 1 - 1e-12) return 'cell cell--one';
  return 'cell';
}

/** Painel matemático: distribuições válidas, números ausentes e probabilidades de posse (exatas). */
export function MathPanel({ report, config, counts }: { report: ProbabilityReport; config: MatchConfig; counts: number[] }) {
  if (!report.consistent) {
    return (
      <div className="alert alert--error">
        Movimentação inconsistente: não existe distribuição de pedras compatível com o histórico registrado.
        {report.contradictions[0] ? <p>{report.contradictions[0].message}</p> : null}
        <p>Revise o histórico e corrija o registro.</p>
      </div>
    );
  }
  const players = report.players;
  const sortedTiles = [...report.tiles].sort((x, y) => {
    const mx = Math.max(...report.owner.get(x)!);
    const my = Math.max(...report.owner.get(y)!);
    return my - mx;
  });
  return (
    <div className="math">
      <div className="math-total">
        <b>{report.totalDistributions.toLocaleString('pt-BR')}</b>
        <span>distribuições válidas das pedras desconhecidas</span>
        <span className="method method--exact">EXATO</span>
      </div>

      <h4>Chance de ter cada número</h4>
      <div className="value-table" role="table">
        <div className="vt-row vt-head" role="row">
          <span />
          {[0, 1, 2, 3, 4, 5, 6].map((v) => (
            <span key={v} className="vt-num">
              {v}
            </span>
          ))}
        </div>
        {players.map((p) => (
          <div className="vt-row" role="row" key={p}>
            <span className="vt-name">
              {config.names[p]} <small>{counts[p]}</small>
            </span>
            {report.hasValue[p].map((x, v) => (
              <span key={v} className={heat(x)} title={`${config.names[p]} tem ${v}: ${pct(x, 1)}`}>
                {counts[p] === 0 ? '' : x <= 1e-12 ? '✕' : x >= 1 - 1e-12 ? '✓' : probInt(x)}
              </span>
            ))}
          </div>
        ))}
      </div>
      <p className="hint">✕ = certeza de que não tem (deduzido dos passes) · ✓ = certeza de que tem.</p>

      {report.certainOwners.length ? (
        <>
          <h4>Certezas</h4>
          <ul className="certain">
            {report.certainOwners.map((c) => (
              <li key={c.tile}>
                <Domino a={TILES[c.tile].a} b={TILES[c.tile].b} orientation="h" size={14} /> {tileLabel(TILES[c.tile])} está com{' '}
                <b>{config.names[c.player]}</b>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <details className="owner-details">
        <summary>Probabilidade de posse por pedra ({report.tiles.length} desconhecidas)</summary>
        <div className="owner-table" role="table">
          <div className="ot-row ot-head" role="row">
            <span>Pedra</span>
            {players.map((p) => (
              <span key={p}>{config.names[p]}</span>
            ))}
          </div>
          {sortedTiles.map((t) => {
            const row = report.owner.get(t)!;
            const max = Math.max(...players.map((p) => row[p]));
            return (
              <div className="ot-row" role="row" key={t}>
                <span>{tileLabel(TILES[t])}</span>
                {players.map((p) => (
                  <span key={p} className={row[p] === max && max > 0 ? 'ot-max' : row[p] === 0 ? 'ot-zero' : ''}>
                    <i style={{ width: `${row[p] * 100}%` }} />
                    {probInt(row[p])}%
                  </span>
                ))}
              </div>
            );
          })}
        </div>
      </details>
      <p className="hint">Modelo: todas as distribuições compatíveis com o histórico são igualmente prováveis.</p>
    </div>
  );
}
