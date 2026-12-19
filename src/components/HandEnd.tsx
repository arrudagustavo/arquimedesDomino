import { useEffect, useState } from 'react';
import { hasBit, maskToIndices, popcount, sumPips, TILES } from '../models/tile';
import type { HandRecord, HandResult, Match, PlayerIndex } from '../models/types';
import { checkReveal, nextMatchConfig as nextConfig, scores, suggestedReveal, type HandOutcome } from '../domain/match';
import { FINISH_LABEL } from '../domain/scoring';
import { sideName, sideShortName, turnOrder } from '../domain/seating';
import { actions } from '../state/store';
import { Domino } from './Domino';
import { Icon } from './ui';

function RemainingTiles({ mask }: { mask: number }) {
  return (
    <span className="mini-tiles">
      {maskToIndices(mask).map((i) => (
        <Domino key={i} a={TILES[i].a} b={TILES[i].b} orientation="h" size={12} />
      ))}
    </span>
  );
}

function ResultSummary({ match, result }: { match: Match; result: HandResult }) {
  const cfg = match.config;
  const before = scores(match);
  const after = before.map((v, i) => (i === result.winnerSide ? v + result.points : v));
  return (
    <div className="result">
      <div className={`result-badge result-badge--${result.kind}`}>{FINISH_LABEL[result.kind]}</div>
      <h2>
        {result.winnerSide === null
          ? 'Ninguém pontua'
          : `${sideName(result.winnerSide, cfg)} ${cfg.mode === 'duplas' ? 'vencem' : 'vence'}`}
      </h2>
      <p className="result-reason">{result.reason}</p>
      {result.winnerSide !== null ? <p className="result-points">+{result.points} {result.points === 1 ? 'ponto' : 'pontos'}</p> : null}
      <div className="scoreline">
        {after.map((v, i) => (
          <div key={i} className={`score-cell${i === result.winnerSide ? ' score-cell--win' : ''}`}>
            <span>{sideShortName(i, cfg)}</span>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <h4>Pedras restantes</h4>
      <ul className="remaining">
        {turnOrder(0, cfg.direction).map((p) => {
          const known = result.remaining && (p === 0 || result.kind === 'fechamento' || result.kind === 'empate');
          return (
            <li key={p}>
              <span>{cfg.names[p]}</span>
              {known ? (
                <>
                  <RemainingTiles mask={result.remaining![p]} />
                  <b>{result.playerSums ? result.playerSums[p] : sumPips(result.remaining![p])} pts</b>
                </>
              ) : (
                <span className="hint">não revelado</span>
              )}
            </li>
          );
        })}
      </ul>
      {result.sideSums && cfg.mode === 'duplas' ? (
        <p className="hint">
          Somas: Nós {result.sideSums[0]} × {result.sideSums[1]} Eles
        </p>
      ) : null}
      {result.setsTieBonus ? <p className="alert alert--warn">Regra especial: a próxima batida normal vale 2 pontos.</p> : null}
    </div>
  );
}

function RevealPanel({ match, hand, outcome }: { match: Match; hand: HandRecord; outcome: Extract<HandOutcome, { analysis: unknown }> }) {
  const cfg = match.config;
  const { analysis } = outcome;
  const others = turnOrder(0, cfg.direction).filter((p) => p !== 0) as PlayerIndex[];
  const [who, setWho] = useState<PlayerIndex>(others[0]);
  const reveal = hand.closureReveal ?? {};
  const check = checkReveal(analysis, reveal);

  useEffect(() => {
    if (!hand.closureReveal) actions.setReveal(suggestedReveal(analysis));
  }, [hand.closureReveal, analysis]);

  const toggle = (t: number) => {
    const next = { ...reveal };
    if (next[t] === who) delete next[t];
    else next[t] = who;
    actions.setReveal(next);
  };
  const unassigned = analysis.knowledge.tiles.filter((t) => reveal[t] === undefined).length;

  return (
    <div className="reveal">
      <p>
        Quatro passes seguidos: <b>jogo fechado</b>. Informe as pedras que cada jogador mostrou.
        {analysis.space.total === 1 ? ' O motor deduziu a única distribuição possível.' : ''}
      </p>
      <div className="chip-row">
        {others.map((p) => {
          const have = popcount(check.remaining[p]);
          const need = analysis.state.counts[p];
          return (
            <button key={p} className={`chip${who === p ? ' chip--on' : ''}${have === need ? ' chip--ok' : ''}`} onClick={() => setWho(p)}>
              {cfg.names[p]} {have}/{need}
            </button>
          );
        })}
      </div>
      <div className="reveal-grid">
        {analysis.knowledge.tiles.map((t) => {
          const owner = reveal[t];
          const j = analysis.knowledge.players.indexOf(who);
          const impossible = !hasBit(analysis.knowledge.allowed[j], t);
          return (
            <button
              key={t}
              className={`reveal-tile${owner === who ? ' reveal-tile--on' : owner !== undefined ? ' reveal-tile--other' : ''}${impossible ? ' reveal-tile--impossible' : ''}`}
              onClick={() => toggle(t)}
            >
              <Domino a={TILES[t].a} b={TILES[t].b} size={22} />
              <small>{owner !== undefined ? cfg.names[owner].slice(0, 6) : ''}</small>
            </button>
          );
        })}
      </div>
      <p className="hint">
        Suas pedras: <RemainingTiles mask={analysis.state.userHand} /> ({sumPips(analysis.state.userHand)} pts) ·{' '}
        {unassigned > 0 ? `${unassigned} pedra(s) sem dono` : 'todas atribuídas'}
      </p>
      {check.constraintWarnings.length ? (
        <p className="alert alert--warn">
          Atenção: pelo histórico, alguma pedra atribuída não poderia estar com esse jogador (ele passou quando ela era jogável).
          Confira a revelação ou o histórico.
        </p>
      ) : null}
    </div>
  );
}

export function HandEnd({ match, hand, outcome }: { match: Match; hand: HandRecord; outcome: HandOutcome }) {
  if (outcome.status === 'em-andamento') return null;
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Encerramento da mão">
      <div className="overlay-card">
        <h1 className="overlay-title">Fim da mão {hand.number}</h1>
        {outcome.status === 'precisa-revelar' ? <RevealPanel match={match} hand={hand} outcome={outcome} /> : null}
        {outcome.status !== 'precisa-revelar' && outcome.analysis.state.status === 'fechada' ? (
          <details className="reveal-edit">
            <summary>Corrigir pedras reveladas</summary>
            <RevealPanel match={match} hand={hand} outcome={outcome} />
          </details>
        ) : null}
        {outcome.status === 'precisa-decidir-empate' ? (
          <>
            <ResultSummary match={match} result={outcome.preview} />
            <p className="alert alert--info">Empate no individual: escolha a regra combinada na mesa.</p>
            <div className="btn-row">
              <button className="btn" onClick={() => actions.setTieDecision('sem-pontos')}>
                Ninguém pontua
              </button>
              <button className="btn btn--primary" onClick={() => actions.setTieDecision('igual-duplas')}>
                Próxima batida vale 2
              </button>
            </div>
          </>
        ) : null}
        {outcome.status === 'pronto' ? <ResultSummary match={match} result={outcome.result} /> : null}
        <div className="btn-row overlay-actions">
          <button className="btn btn--ghost" onClick={() => actions.undo()}>
            <Icon name="undo" size={18} /> Desfazer última
          </button>
          {outcome.status === 'pronto' ? (
            <button className="btn btn--primary btn--grow" onClick={() => actions.finalizeHand()}>
              {(() => {
                const s = scores(match);
                const w = outcome.result.winnerSide;
                const final = w !== null && s[w] + outcome.result.points >= match.config.targetPoints;
                return final ? 'Confirmar · fim da partida' : 'Confirmar · próxima mão';
              })()}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function MatchEnd({ match }: { match: Match }) {
  const cfg = match.config;
  const s = scores(match);
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Fim da partida">
      <div className="overlay-card">
        <div className="result-badge result-badge--match">Partida encerrada</div>
        <h1 className="overlay-title">
          {sideName(match.winnerSide!, cfg)} {cfg.mode === 'duplas' ? 'venceram' : 'venceu'}!
        </h1>
        <div className="scoreline">
          {s.map((v, i) => (
            <div key={i} className={`score-cell${i === match.winnerSide ? ' score-cell--win' : ''}`}>
              <span>{sideShortName(i, cfg)}</span>
              <b>{v}</b>
            </div>
          ))}
        </div>
        <p className="hint">{match.hands.length} mãos jogadas. O histórico fica salvo.</p>
        <div className="btn-col">
          <button className="btn btn--primary btn--xl" onClick={() => actions.openSetup(nextConfig(match))}>
            {cfg.mode === 'duplas' ? 'Nova partida · vencedores ficam' : 'Nova partida · reorganizar'}
          </button>
          <button className="btn btn--ghost" onClick={() => actions.goto('history')}>
            Ver histórico
          </button>
          <button className="btn btn--ghost" onClick={() => actions.goto('home')}>
            Início
          </button>
        </div>
      </div>
    </div>
  );
}

