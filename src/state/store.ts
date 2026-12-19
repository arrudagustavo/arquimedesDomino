import { useSyncExternalStore } from 'react';
import type { GameEvent, HandRecord, Match, MatchConfig, PlayerIndex } from '../models/types';
import * as M from '../domain/match';
import { browserStorage, loadState, saveState, type AppState } from './persistence';

export type Screen = 'home' | 'setup' | 'tiles' | 'table' | 'history';

export interface UiState extends AppState {
  screen?: Screen;
  /** Configuração em edição na tela de nova partida. */
  draft?: MatchConfig;
}

const storage = browserStorage();
let state: UiState = loadState(storage) as UiState;
const listeners = new Set<() => void>();

function set(next: UiState) {
  state = next;
  saveState(storage, state);
  listeners.forEach((l) => l());
}

export function getState(): UiState {
  return state;
}

export function useStore<T>(selector: (s: UiState) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => selector(state),
  );
}

export function activeMatch(s: UiState = state): Match | undefined {
  return s.matches.find((m) => m.id === s.activeMatchId);
}

function updateActive(fn: (m: Match) => Match, extra: Partial<UiState> = {}) {
  const m = activeMatch();
  if (!m) return;
  const updated = fn(m);
  set({ ...state, ...extra, matches: state.matches.map((x) => (x.id === m.id ? updated : x)) });
}

function updateHand(fn: (h: HandRecord) => HandRecord) {
  updateActive((m) => {
    const h = M.currentHand(m);
    if (!h) return m;
    return { ...m, hands: [...m.hands.slice(0, -1), fn(h)] };
  });
}

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export const actions = {
  goto(screen: Screen) {
    set({ ...state, screen });
  },
  openSetup(draft: MatchConfig = M.defaultConfig()) {
    set({ ...state, screen: 'setup', draft });
  },
  updateDraft(patch: Partial<MatchConfig>) {
    set({ ...state, draft: { ...(state.draft ?? M.defaultConfig()), ...patch } });
  },
  createMatch(config: MatchConfig) {
    const match = M.createMatch(config, newId(), Date.now());
    set({ ...state, matches: [match, ...state.matches], activeMatchId: match.id, screen: 'tiles', draft: undefined });
  },
  continueMatch(id: string) {
    const m = state.matches.find((x) => x.id === id);
    if (!m) return;
    set({ ...state, activeMatchId: id, screen: m.awaitingTiles ? 'tiles' : 'table' });
  },
  startHand(userTiles: number, starter: PlayerIndex) {
    updateActive((m) => M.startHand(m, userTiles, starter), { screen: 'table' });
  },
  addEvent(event: GameEvent) {
    updateHand((h) => ({ ...h, events: [...h.events, event], turnOverride: undefined }));
  },
  undo() {
    updateHand((h) => {
      if (h.turnOverride !== undefined) return { ...h, turnOverride: undefined };
      return { ...h, events: h.events.slice(0, -1), closureReveal: undefined, tieDecision: undefined };
    });
  },
  replaceEvents(events: GameEvent[]) {
    updateHand((h) => ({ ...h, events, turnOverride: undefined, closureReveal: undefined, tieDecision: undefined }));
  },
  setTurn(p: PlayerIndex | undefined) {
    updateHand((h) => ({ ...h, turnOverride: p }));
  },
  setReveal(reveal: Record<number, PlayerIndex>) {
    updateHand((h) => ({ ...h, closureReveal: reveal }));
  },
  setTieDecision(d: 'igual-duplas' | 'sem-pontos') {
    updateHand((h) => ({ ...h, tieDecision: d }));
  },
  finalizeHand() {
    updateActive((m) => M.finalizeHand(m));
    const m = activeMatch();
    if (m && !m.finished) set({ ...state, screen: 'tiles' });
  },
  updateConfig(patch: Partial<MatchConfig>) {
    updateActive((m) => ({ ...m, config: { ...m.config, ...patch } }));
  },
  deleteMatch(id: string) {
    set({
      ...state,
      matches: state.matches.filter((m) => m.id !== id),
      activeMatchId: state.activeMatchId === id ? null : state.activeMatchId,
    });
  },
  /** Recomeça a mão atual (volta ao cadastro das pedras), mantendo as mãos anteriores. */
  restartHand() {
    updateActive((m) => (M.currentHand(m) ? { ...m, hands: m.hands.slice(0, -1), awaitingTiles: true } : m), {
      screen: 'tiles',
    });
  },
};
