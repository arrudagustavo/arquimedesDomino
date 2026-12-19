import type { Match } from '../models/types';

/**
 * Persistência local (sem servidor, sem login, funciona offline).
 * O histórico de eventos é a fonte da verdade: ao recarregar a página, todo o
 * estado da mesa, restrições e probabilidades é recalculado a partir dele.
 */
export interface AppState {
  version: 1;
  matches: Match[];
  activeMatchId: string | null;
}

export const STORAGE_KEY = 'arquimedes-domino:v1';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function emptyState(): AppState {
  return { version: 1, matches: [], activeMatchId: null };
}

export function loadState(storage: KeyValueStorage | undefined): AppState {
  if (!storage) return emptyState();
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw) as AppState;
    if (parsed?.version !== 1 || !Array.isArray(parsed.matches)) return emptyState();
    return parsed;
  } catch {
    return emptyState();
  }
}

export function saveState(storage: KeyValueStorage | undefined, state: AppState): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // armazenamento cheio ou indisponível: a partida continua em memória
  }
}

export function browserStorage(): KeyValueStorage | undefined {
  try {
    return typeof window !== 'undefined' ? window.localStorage : undefined;
  } catch {
    return undefined;
  }
}
