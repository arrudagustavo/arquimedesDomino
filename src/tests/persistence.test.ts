import { describe, expect, it } from 'vitest';
import { createMatch, defaultConfig, startHand } from '../domain/match';
import { analyzeHand } from '../domain/validation';
import { emptyState, loadState, saveState, STORAGE_KEY, type KeyValueStorage } from '../state/persistence';
import { mask, pass, play } from './helpers';

class MemoryStorage implements KeyValueStorage {
  private data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

describe('25. Persistência após atualizar o navegador', () => {
  it('salva e restaura a partida em andamento; estado e probabilidades são recalculados iguais', () => {
    const storage = new MemoryStorage();
    const userTiles = mask('6-6', '5-6', '5-5', '1-2', '0-3', '3-4', '2-4');
    let match = startHand(createMatch(defaultConfig(), 'm1', 123), userTiles, 0);
    match = {
      ...match,
      hands: [{ ...match.hands[0], events: [play(0, '6-6', 'first'), play(1, '3-6', 'left'), pass(2)], turnOverride: 3 }],
    };
    const state = { ...emptyState(), matches: [match], activeMatchId: 'm1' };
    saveState(storage, state);

    // "recarrega a página"
    const restored = loadState(storage);
    expect(restored).toEqual(state);
    const before = analyzeHand(match.hands[0]);
    const after = analyzeHand(restored.matches[0].hands[0]);
    expect(after.state.left).toBe(before.state.left);
    expect(after.state.counts).toEqual(before.state.counts);
    expect(after.space.total).toBe(before.space.total);
    expect(after.space.marginals()).toEqual(before.space.marginals());
    expect(restored.matches[0].hands[0].turnOverride).toBe(3);
  });

  it('dados corrompidos não derrubam o aplicativo', () => {
    const storage = new MemoryStorage();
    storage.setItem(STORAGE_KEY, '{quebrado');
    expect(loadState(storage)).toEqual(emptyState());
    storage.setItem(STORAGE_KEY, JSON.stringify({ version: 99 }));
    expect(loadState(storage)).toEqual(emptyState());
    expect(loadState(undefined)).toEqual(emptyState());
  });
});
