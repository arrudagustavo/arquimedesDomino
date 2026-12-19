import { TILES, tileLabel } from '../models/tile';
import type { Recommendation } from '../strategy-engine/analyze';
import type { AnalysisStatus } from '../hooks/useAnalysis';
import { Domino } from './Domino';
import { pct } from './ui';

const RISK_LABEL = { baixo: 'Risco baixo', medio: 'Risco médio', alto: 'Risco alto' } as const;
const SIDE_LABEL = { first: 'Abrir a mesa', left: 'Esquerda', right: 'Direita', both: 'Lá e Lô (duas pontas)' } as const;

function num(x: number) {
  return x.toFixed(2).replace('.', ',');
}

function RecCard({ rec, onRegister }: { rec: Recommendation; onRegister?: (r: Recommendation) => void }) {
  const t = TILES[rec.tile];
  return (
    <article className={`rec rec--${rec.rank === 1 ? 'best' : 'alt'}`}>
      <header className="rec-head">
        <span className="rec-rank">{rec.rank}</span>
        <span className="rec-label">{rec.label}</span>
        <span className={`risk risk--${rec.risk}`}>{RISK_LABEL[rec.risk]}</span>
      </header>
      <div className="rec-move">
        <Domino a={t.a} b={t.b} orientation="h" size={26} variant="mine" />
        <div>
          <div className="rec-tile">
            {tileLabel(t)} <span>→ {SIDE_LABEL[rec.side]}</span>
          </div>
          {!rec.immediate ? (
            <div className="rec-ends">
              Pontas ficam {rec.newLeft} · {rec.newRight}
            </div>
          ) : null}
        </div>
      </div>
      <dl className="rec-metrics">
        <div>
          <dt>Vitória da mão</dt>
          <dd className="good">
            {pct(rec.pWin)}
            {rec.ciWin > 0 ? <small> ±{Math.round(rec.ciWin * 100)}</small> : null}
          </dd>
        </div>
        <div>
          <dt>Risco de derrota</dt>
          <dd className={rec.pLose >= 0.45 ? 'bad' : rec.pLose >= 0.2 ? 'warn' : ''}>{pct(rec.pLose)}</dd>
        </div>
        <div>
          <dt>Pontos esperados</dt>
          <dd>
            +{num(rec.expectedGain)} / −{num(rec.expectedLoss)}
          </dd>
        </div>
        <div>
          <dt>Potencial</dt>
          <dd>{rec.potentialPoints > 0 ? `até ${rec.potentialPoints} pt` : '—'}</dd>
        </div>
      </dl>
      {rec.reasons.length ? (
        <ul className="rec-reasons">
          {rec.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      ) : null}
      {onRegister ? (
        <button className="btn btn--small" onClick={() => onRegister(rec)}>
          Joguei esta · registrar
        </button>
      ) : null}
    </article>
  );
}

export function AnalysisPanel({
  status,
  onRegister,
}: {
  status: AnalysisStatus;
  onRegister?: (r: Recommendation) => void;
}) {
  if (status.phase === 'idle') {
    return <p className="hint">Quando for a sua vez, toque em “Analisar melhor jogada”.</p>;
  }
  if (status.phase === 'running') {
    const p = status.planned > 0 ? Math.min(1, status.done / status.planned) : 0;
    return (
      <div className="analysis-running" aria-live="polite">
        <div className="spinner" />
        <div>
          <b>Calculando…</b>
          <p className="hint">
            {status.done > 0 ? `${status.done.toLocaleString('pt-BR')} cenários simulados` : 'Montando o espaço de distribuições'}
          </p>
          <div className="progress">
            <span style={{ width: `${Math.max(4, p * 100)}%` }} />
          </div>
        </div>
      </div>
    );
  }
  if (status.phase === 'error') {
    return (
      <p className="alert alert--warn">
        Não foi possível concluir a análise desta jogada. Toque em “Analisar melhor jogada” novamente.
        <small className="alert-detail">{status.message}</small>
      </p>
    );
  }

  const r = status.result;
  if (r.status === 'sem-jogada') {
    return <p className="alert alert--warn">Você não tem pedra que encaixe nas pontas: registre PASSOU.</p>;
  }
  if (r.status === 'inconsistente') {
    return <p className="alert alert--error">Histórico inconsistente: corrija o registro antes de analisar.</p>;
  }
  return (
    <div className="analysis">
      {r.legalMoves === 1 ? <p className="alert alert--info">Você só tem uma jogada legal.</p> : null}
      {r.recommendations.map((rec) => (
        <RecCard key={`${rec.tile}-${rec.side}`} rec={rec} onRegister={onRegister} />
      ))}
      <footer className="analysis-foot">
        <span className={`method method--${r.method === 'exata' ? 'exact' : 'mc'}`}>
          {r.method === 'exata' ? 'EXATA' : 'ESTIMADA'}
        </span>
        <p>
          {r.methodLabel} {r.totalDistributions.toLocaleString('pt-BR')} distribuições válidas no total ·{' '}
          {(r.durationMs / 1000).toFixed(1).replace('.', ',')} s.
        </p>
        <details>
          <summary>Premissas do modelo</summary>
          <ul>
            {r.assumptions.map((a) => (
              <li key={a}>{a}</li>
            ))}
            <li>Ordenação pelo índice de vantagem: pontos esperados ponderados pelo que falta para cada lado fechar a partida.</li>
            <li>Risco: baixo (&lt;20% de derrota), médio (20–45%), alto (≥45%).</li>
          </ul>
        </details>
      </footer>
    </div>
  );
}
