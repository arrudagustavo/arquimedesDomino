import { useCallback, useEffect, useMemo, useState } from 'react';
import { hasBit, matchingMask, TILES, tileLabel, type Tile } from '../models/tile';
import type { GameEvent, PlayerIndex } from '../models/types';
import { USER } from '../models/types';
import { distinctPlacements, placementOptions, type Placement } from '../game-engine/board';
import { sideLabel, userPlayable } from '../domain/hand';
import { validateEvent } from '../domain/validation';
import { areAllies, sideShortName, turnOrder } from '../domain/seating';
import type { AnalysisRequest, Recommendation } from '../strategy-engine/analyze';
import { actions, activeMatch, useStore } from '../state/store';
import { useHandView } from '../hooks/useHandView';
import { useAnalysis } from '../hooks/useAnalysis';
import { Board } from '../components/Board';
import { TileGrid } from '../components/TileGrid';
import { Domino } from '../components/Domino';
import { AnalysisPanel } from '../components/AnalysisPanel';
import { MathPanel } from '../components/MathPanel';
import { HandHistory, describeEvent } from '../components/HandHistory';
import { HandEnd, MatchEnd } from '../components/HandEnd';
import { Icon, Segmented, Sheet, useToast } from '../components/ui';

type Panel = null | 'analysis' | 'math' | 'history' | 'settings';
type Pending =
  | null
  | { kind: 'side'; tile: number; player: PlayerIndex; options: Placement[] }
  | { kind: 'inconsistent'; event: GameEvent; message: string; detail: string; canForce: boolean }
  | { kind: 'user-pass'; playable: { tile: number; sides: string[] }[] };

function useIsDesktop() {
  const q = '(min-width: 1024px)';
  const [d, setD] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setD(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return d;
}

export function Table() {
  const match = useStore((s) => activeMatch(s));
  const { hand, analysis, report, current, outcome, score } = useHandView(match);
  const [panel, setPanel] = useState<Panel>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [confirmAbandon, setConfirmAbandon] = useState(false);
  const toast = useToast();
  const desktop = useIsDesktop();
  const positionKey = hand ? `${match?.id}:${hand.number}:${hand.events.length}:${JSON.stringify(hand.events.at(-1) ?? null)}` : '';
  const { status: aStatus, run } = useAnalysis(positionKey);

  const cfg = match?.config;
  const state = analysis?.state;
  const live = Boolean(hand && !hand.result && state?.status === 'em-andamento');
  const userTurn = live && current === USER;

  /** Pedras que o jogador da vez pode registrar agora. */
  const playableMask = useMemo(() => {
    if (!state || !live) return 0;
    const fit = matchingMask(state.left, state.right) & ~state.played;
    return current === USER ? fit & state.userHand : fit & ~state.userHand & ~(hand?.userTiles ?? 0);
  }, [state, live, current, hand]);

  const commit = useCallback(
    (event: GameEvent, force = false) => {
      if (!hand || !cfg) return;
      const ev = force && event.kind === 'pass' ? { ...event, unconstrained: true } : event;
      const v = validateEvent(hand, ev);
      if (!v.ok) {
        if (v.kind === 'regra') {
          if (v.error.code === 'passe-irregular' && v.error.playable) {
            setPending({ kind: 'user-pass', playable: v.error.playable });
          } else toast.show({ text: v.error.message, tone: 'error' });
        } else {
          setPending({ kind: 'inconsistent', event: ev, message: v.message, detail: v.detail, canForce: v.canForceUnconstrained });
        }
        return;
      }
      setPending(null);
      actions.addEvent(ev);
      if (!desktop) setPanel(null);
      toast.show({ text: describeEvent(ev, cfg.names), action: { label: 'Desfazer', run: () => actions.undo() } });
    },
    [hand, cfg, toast, desktop],
  );

  if (!match || !hand || !cfg || !state || !analysis || !report) return null;

  const registerPlay = (tileIdx: number, placement: Placement, player: PlayerIndex = current) =>
    commit({ kind: 'play', player, tile: tileIdx, side: placement.side, at: Date.now() });

  const onTileTap = (tile: Tile) => {
    if (!live) return;
    if (hasBit(state.played, tile.index)) {
      toast.show({ text: `${tileLabel(tile)} já está na mesa.`, tone: 'warn' });
      return;
    }
    const mine = hasBit(hand.userTiles, tile.index);
    if (current === USER && !mine) {
      toast.show({ text: `É a sua vez: toque numa pedra sua (azul). Se outro jogador jogou, toque no nome dele.`, tone: 'warn' });
      return;
    }
    if (current !== USER && mine) {
      toast.show({ text: `${tileLabel(tile)} é sua. A vez é de ${cfg.names[current]} — toque em “Você” para corrigir.`, tone: 'warn' });
      return;
    }
    const opts = distinctPlacements(placementOptions(tile.index, state.left, state.right, state.counts[current] === 1));
    if (opts.length === 0) {
      toast.show({ text: `${tileLabel(tile)} não encaixa nas pontas ${state.left} e ${state.right}.`, tone: 'warn' });
      return;
    }
    if (opts.length === 1) registerPlay(tile.index, opts[0]);
    else setPending({ kind: 'side', tile: tile.index, player: current, options: opts });
  };

  const onPass = () => live && commit({ kind: 'pass', player: current, at: Date.now() });

  const analyze = () => {
    const k = analysis.knowledge;
    const req: AnalysisRequest = {
      mode: cfg.mode,
      direction: cfg.direction,
      tieBonus: hand.tieBonus,
      scores: score,
      target: cfg.targetPoints,
      names: [...cfg.names],
      userHand: state.userHand,
      left: state.left,
      right: state.right,
      counts: state.counts,
      knowledge: { tiles: k.tiles, players: k.players, counts: k.counts, allowed: k.allowed },
      budgetMs: 2500,
      maxWorlds: 20000,
      seed: hand.events.length * 7919 + hand.number,
    };
    run(req);
    if (!desktop) setPanel('analysis');
  };

  const onRegisterRec = (r: Recommendation) => {
    const opt = placementOptions(r.tile, state.left, state.right, state.counts[USER] === 1).find((o) => o.side === r.side);
    if (opt) registerPlay(r.tile, opt, USER);
  };

  const ranks = new Map<number, number>();
  if (aStatus.phase === 'done' && aStatus.result.status === 'ok') {
    aStatus.result.recommendations.forEach((r) => !ranks.has(r.tile) && ranks.set(r.tile, r.rank));
  }

  const order = turnOrder(USER, cfg.direction);
  const lastEvent = hand.events.at(-1);
  const lastPlayIndex = [...hand.events.keys()].reverse().find((i) => hand.events[i].kind === 'play') ?? -1;
  /** Jogadas legais distintas do usuário (pedra + extremidade que muda as pontas). */
  const userMoves = userTurn
    ? userPlayable(state).flatMap((x) =>
        distinctPlacements(placementOptions(x.tile, state.left, state.right, state.counts[USER] === 1)).map((o) => ({ tile: x.tile, placement: o })),
      )
    : [];
  const noMove = userTurn && userMoves.length === 0;
  /** Só existe uma jogada possível: não há o que analisar. */
  const singleMove = userTurn && userMoves.length === 1 ? userMoves[0] : null;
  /** Certeza matemática (não probabilidade) de que o adversário da vez não tem pedra jogável. */
  const certainPass =
    live &&
    current !== USER &&
    report.consistent &&
    state.left !== null &&
    state.right !== null &&
    report.hasValue[current][state.left] <= 1e-12 &&
    report.hasValue[current][state.right] <= 1e-12;

  const header = (
    <header className="table-head">
      <div className="brand">
        <b>ARQUIMEDES</b>
        <span className="pill">{cfg.mode === 'duplas' ? 'Duplas' : 'Individual'}</span>
      </div>
      <div className={`score score--${cfg.mode}`} aria-label="Placar">
        {score.map((v, i) => (
          <span key={i} className={`score-item${cfg.mode === 'duplas' ? (i === 0 ? ' us' : ' them') : ''}`}>
            <small>{sideShortName(i, cfg)}</small>
            <b>{v}</b>
          </span>
        ))}
      </div>
      <span className="dir" title={cfg.direction === 'anti-horario' ? 'Anti-horário' : 'Horário'}>
        <Icon name={cfg.direction === 'anti-horario' ? 'ccw' : 'cw'} size={18} />
      </span>
      <button className="icon-btn" onClick={() => setPanel('settings')} aria-label="Configurações">
        <Icon name="gear" />
      </button>
    </header>
  );

  const players = (
    <nav className="players" aria-label="Jogadores (toque para corrigir a vez)">
      {order.map((p) => (
        <button
          key={p}
          className={[
            'player',
            p === current && live ? 'player--turn' : '',
            cfg.mode === 'duplas' ? (areAllies(p, USER, 'duplas') ? 'player--us' : 'player--them') : '',
            state.counts[p] === 0 ? 'player--out' : '',
          ].join(' ')}
          onClick={() => live && actions.setTurn(p === current ? undefined : p)}
          aria-current={p === current && live ? 'true' : undefined}
        >
          <span className="player-name">{p === USER ? 'Você' : cfg.names[p]}</span>
          <span className="player-count">
            <b>{state.counts[p]}</b>
            <small>{state.counts[p] === 1 ? 'pedra' : 'pedras'}</small>
          </span>
          {p === current && live ? <span className="turn-tag">VEZ</span> : null}
        </button>
      ))}
    </nav>
  );

  const statusLine = (
    <div className="status-line" aria-live="polite">
      {!analysis.consistent ? (
        <button className="alert alert--error alert--inline" onClick={() => setPanel('history')}>
          <Icon name="alert" size={16} /> Histórico inconsistente — toque para revisar
        </button>
      ) : live ? (
        <span>
          {userTurn ? (
            noMove ? (
              <>
                <b>Sua vez</b> · nenhuma pedra encaixa: toque em PASSOU
              </>
            ) : singleMove ? (
              <>
                <b>Sua vez</b> · jogada única: {tileLabel(TILES[singleMove.tile])}{' '}
                {singleMove.placement.side === 'first' ? '' : `(${sideLabel(singleMove.placement.side)})`}
              </>
            ) : (
              <>
                <b>Sua vez</b> · toque na pedra que você jogou
              </>
            )
          ) : certainPass ? (
            <>
              Vez de <b>{cfg.names[current]}</b> · <span className="warn">certamente sem jogada: deve passar</span>
            </>
          ) : (
            <>
              Vez de <b>{cfg.names[current]}</b> · toque na pedra jogada
            </>
          )}
        </span>
      ) : null}
      <span className="status-tags">
        {state.passStreak > 0 ? <span className="tag tag--warn">{state.passStreak} passe{state.passStreak > 1 ? 's' : ''}</span> : null}
        {hand.tieBonus ? <span className="tag tag--info">Batida vale 2</span> : null}
      </span>
    </div>
  );

  const lastLine = lastEvent ? (
    <button className="last-line" onClick={() => setPanel('history')}>
      <span>Último: {describeEvent(lastEvent, cfg.names)}</span>
      <span className="link">
        <Icon name="history" size={16} /> Histórico ({hand.events.length})
      </span>
    </button>
  ) : null;

  const actionBar = (
    <div className="action-bar">
      {userTurn && !noMove ? (
        <button
          className="btn btn--analyze"
          onClick={analyze}
          disabled={Boolean(singleMove) || !analysis.consistent || aStatus.phase === 'running'}
          title={singleMove ? 'Só existe uma jogada possível' : undefined}
        >
          <span className="btn-main">
            <Icon name="spark" /> {aStatus.phase === 'running' ? 'Analisando…' : 'ANALISAR MELHOR JOGADA'}
          </span>
          {singleMove ? <small className="btn-note">só existe uma jogada possível</small> : null}
        </button>
      ) : null}
      <div className="action-row">
        <button className="btn btn--undo" onClick={() => actions.undo()} disabled={hand.events.length === 0 && hand.turnOverride === undefined} aria-label="Desfazer">
          <Icon name="undo" />
          <span>Desfazer</span>
        </button>
        <button className={`btn btn--pass${noMove ? ' btn--pulse' : ''}`} onClick={onPass} disabled={!live || state.chain.length === 0}>
          PASSOU
          <small>{live ? (current === USER ? 'Você' : cfg.names[current]) : ''}</small>
        </button>
        {!desktop ? (
          <button className="btn btn--math" onClick={() => setPanel('math')} aria-label="Matemática">
            <Icon name="chart" />
            <span>Matemática</span>
          </button>
        ) : null}
      </div>
    </div>
  );

  const grid = (
    <TileGrid
      stateOf={(t) => (hasBit(state.played, t.index) ? 'played' : hasBit(hand.userTiles, t.index) ? 'mine' : 'unknown')}
      onTap={onTileTap}
      playableMask={live ? playableMask : undefined}
      ranks={userTurn ? ranks : undefined}
    />
  );

  const analysisBlock = <AnalysisPanel status={aStatus} onRegister={userTurn ? onRegisterRec : undefined} />;
  const mathBlock = <MathPanel report={report} config={cfg} counts={state.counts} />;

  return (
    <main className={`page table${desktop ? ' table--desktop' : ''}`}>
      {header}
      <div className="table-main">
        {players}
        <Board
          chain={state.chain}
          left={state.left}
          right={state.right}
          lastEventIndex={lastPlayIndex}
          emptyHint={`Mesa vazia · ${hand.starter === USER ? 'você começa' : `${cfg.names[hand.starter]} começa`}`}
        />
        {statusLine}
        {grid}
        {lastLine}
        {actionBar}
      </div>

      {desktop ? (
        <aside className="table-side">
          <section className="side-card">
            <h3>Análise estratégica</h3>
            {analysisBlock}
          </section>
          <section className="side-card">
            <h3>Matemática da mão</h3>
            {mathBlock}
          </section>
          <section className="side-card">
            <h3>Histórico da mão {hand.number}</h3>
            <HandHistory hand={hand} config={cfg} />
          </section>
        </aside>
      ) : null}

      {/* ── painéis (mobile) ── */}
      <Sheet open={!desktop && panel === 'analysis'} onClose={() => setPanel(null)} title="Análise estratégica">
        {analysisBlock}
      </Sheet>
      <Sheet open={!desktop && panel === 'math'} onClose={() => setPanel(null)} title="Matemática da mão">
        {mathBlock}
      </Sheet>
      <Sheet open={panel === 'history' && (!desktop || !analysis.consistent)} onClose={() => setPanel(null)} title={`Histórico da mão ${hand.number}`}>
        {!analysis.consistent ? (
          <p className="alert alert--error">
            Movimentação inconsistente: não existe distribuição de pedras compatível com o histórico registrado. Corrija o
            registro abaixo.
          </p>
        ) : null}
        <HandHistory hand={hand} config={cfg} />
      </Sheet>
      <Sheet open={panel === 'settings'} onClose={() => setPanel(null)} title="Configurações">
        <div className="settings">
          <h4>Sentido do jogo</h4>
          <Segmented
            label="Sentido"
            value={cfg.direction}
            onChange={(direction) => actions.updateConfig({ direction })}
            options={[
              { value: 'anti-horario', label: 'Anti-horário' },
              { value: 'horario', label: 'Horário' },
            ]}
          />
          {cfg.mode === 'individual' ? (
            <>
              <h4>Empate no fechamento (individual)</h4>
              <Segmented
                label="Regra de empate"
                value={cfg.individualTieRule}
                onChange={(individualTieRule) => actions.updateConfig({ individualTieRule })}
                options={[
                  { value: 'perguntar', label: 'Perguntar' },
                  { value: 'igual-duplas', label: 'Como duplas' },
                  { value: 'sem-pontos', label: 'Sem bônus' },
                ]}
              />
            </>
          ) : null}
          <div className="btn-col">
            <button className="btn btn--ghost" onClick={() => actions.goto('history')}>
              <Icon name="history" size={18} /> Histórico de partidas
            </button>
            <button className="btn btn--ghost" onClick={() => actions.goto('home')}>
              <Icon name="home" size={18} /> Início (a partida fica salva)
            </button>
            {!confirmAbandon ? (
              <button className="btn btn--danger" onClick={() => setConfirmAbandon(true)}>
                Recadastrar pedras desta mão
              </button>
            ) : (
              <div className="confirm">
                <p>Apagar todas as movimentações desta mão e voltar ao cadastro das suas pedras? As mãos anteriores ficam.</p>
                <div className="btn-row">
                  <button className="btn btn--ghost" onClick={() => setConfirmAbandon(false)}>
                    Cancelar
                  </button>
                  <button
                    className="btn btn--danger"
                    onClick={() => {
                      setConfirmAbandon(false);
                      setPanel(null);
                      actions.restartHand();
                    }}
                  >
                    Apagar mão
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </Sheet>

      {/* ── escolha da extremidade ── */}
      <Sheet open={pending?.kind === 'side'} onClose={() => setPending(null)} title="Em qual ponta?">
        {pending?.kind === 'side' ? (
          <div className="side-pick">
            <div className="side-pick-tile">
              <Domino a={TILES[pending.tile].a} b={TILES[pending.tile].b} orientation="h" size={34} />
              <span>
                {cfg.names[pending.player]} · {tileLabel(TILES[pending.tile])}
              </span>
            </div>
            <div className="side-buttons">
              {pending.options.map((o) => (
                <button key={o.side} className="btn btn--side" onClick={() => registerPlay(pending.tile, o, pending.player)}>
                  {o.side === 'left' ? 'ESQUERDA' : o.side === 'right' ? 'DIREITA' : sideLabel(o.side).toUpperCase()}
                  <small>
                    encosta no {o.side === 'left' ? state.left : state.right} · pontas ficam {o.newLeft} · {o.newRight}
                  </small>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </Sheet>

      {/* ── passe irregular do usuário ── */}
      <Sheet open={pending?.kind === 'user-pass'} onClose={() => setPending(null)} title="Você não pode passar" tone="warn">
        {pending?.kind === 'user-pass' ? (
          <div>
            <p>Passar é proibido quando há pedra jogável. Você pode jogar:</p>
            <ul className="playable-list">
              {pending.playable.map((x) => (
                <li key={x.tile}>
                  <Domino a={TILES[x.tile].a} b={TILES[x.tile].b} orientation="h" size={22} variant="mine" />
                  <b>{tileLabel(TILES[x.tile])}</b>
                  <span>na {x.sides.map((s) => sideLabel(s as Placement['side'])).join(' ou ')}</span>
                </li>
              ))}
            </ul>
            <button className="btn btn--primary btn--grow" onClick={() => setPending(null)}>
              Entendi
            </button>
          </div>
        ) : null}
      </Sheet>

      {/* ── inconsistência matemática ── */}
      <Sheet open={pending?.kind === 'inconsistent'} onClose={() => setPending(null)} title="Movimentação inconsistente" tone="danger">
        {pending?.kind === 'inconsistent' ? (
          <div>
            <p>
              <b>{pending.message}</b>
            </p>
            <p className="sub">
              {describeEvent(pending.event, cfg.names)}: {pending.detail}
            </p>
            <p className="hint">
              Isso é uma certeza matemática, não uma suspeita. Normalmente indica um registro anterior errado.
            </p>
            <div className="btn-col">
              <button
                className="btn btn--primary"
                onClick={() => {
                  setPending(null);
                  setPanel('history');
                }}
              >
                Revisar histórico
              </button>
              {pending.canForce ? (
                <button className="btn btn--ghost" onClick={() => commit(pending.event, true)}>
                  Registrar passe sem gerar restrição
                </button>
              ) : null}
              <button className="btn btn--ghost" onClick={() => setPending(null)}>
                Cancelar
              </button>
            </div>
          </div>
        ) : null}
      </Sheet>

      {outcome && !match.finished ? <HandEnd match={match} hand={hand} outcome={outcome} /> : null}
      {match.finished ? <MatchEnd match={match} /> : null}
      {toast.node}
    </main>
  );
}
