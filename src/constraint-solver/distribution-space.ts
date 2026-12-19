import { hasBit } from '../models/tile';
import type { Rng } from './rng';

/**
 * Espaço de distribuições válidas: atribuições das pedras desconhecidas aos
 * jogadores que respeitam (1) a quantidade exata de pedras de cada um e
 * (2) as pedras permitidas a cada jogador.
 *
 * Em vez de enumerar as até 399.072.960 distribuições iniciais (21!/(7!·7!·7!)),
 * usa programação dinâmica sobre as pedras com estado = quantas pedras já foram
 * atribuídas a cada jogador (no máximo 8·8 = 64 estados por pedra). Isso dá:
 *   - contagem EXATA em O(n · 64 · k);
 *   - probabilidades marginais EXATAS (forward × backward);
 *   - amostragem uniforme EXATA (sem rejeição) para Monte Carlo;
 *   - enumeração completa com poda quando o espaço é pequeno.
 * Todos os números cabem com folga em double (< 2^53).
 */
export interface CountingProblem {
  tiles: readonly number[];
  counts: readonly number[];
  allowed: readonly number[];
}

export class DistributionSpace {
  readonly tiles: readonly number[];
  readonly counts: readonly number[];
  readonly allowed: readonly number[];
  readonly total: number;
  private readonly k: number;
  private readonly strides: number[];
  private readonly stateCount: number;
  /** backward[i * S + s] = formas de distribuir as pedras i..n-1 a partir do estado s. */
  private readonly backward: Float64Array;
  private forwardCache?: Float64Array;

  constructor(problem: CountingProblem) {
    this.tiles = problem.tiles;
    this.counts = problem.counts;
    this.allowed = problem.allowed;
    this.k = problem.counts.length;
    this.strides = [];
    let S = 1;
    for (let j = 0; j < this.k - 1; j++) {
      this.strides.push(S);
      S *= problem.counts[j] + 1;
    }
    this.stateCount = S;
    const n = this.tiles.length;
    this.backward = new Float64Array((n + 1) * S);
    const sumCounts = problem.counts.reduce((a, b) => a + b, 0);
    if (this.k === 0 || sumCounts !== n || problem.counts.some((c) => c < 0)) {
      this.total = this.k === 0 && n === 0 ? 1 : 0;
      return;
    }
    this.fillBackward();
    this.total = this.backward[0];
  }

  /** Decodifica o estado em quantidades atribuídas (o último jogador é derivado). */
  private decode(s: number, i: number, out: number[]): boolean {
    let rest = s;
    let sum = 0;
    for (let j = this.k - 2; j >= 0; j--) {
      out[j] = Math.floor(rest / this.strides[j]);
      rest -= out[j] * this.strides[j];
      sum += out[j];
    }
    out[this.k - 1] = i - sum;
    return out[this.k - 1] >= 0 && out[this.k - 1] <= this.counts[this.k - 1];
  }

  private canTake(j: number, tileIdx: number, assigned: number[]): boolean {
    return assigned[j] < this.counts[j] && hasBit(this.allowed[j], this.tiles[tileIdx]);
  }

  private nextState(s: number, j: number): number {
    return j < this.k - 1 ? s + this.strides[j] : s;
  }

  private fillBackward(): void {
    const n = this.tiles.length;
    const S = this.stateCount;
    const a = new Array(this.k).fill(0);
    for (let s = 0; s < S; s++) {
      if (!this.decode(s, n, a)) continue;
      let full = true;
      for (let j = 0; j < this.k; j++) if (a[j] !== this.counts[j]) full = false;
      this.backward[n * S + s] = full ? 1 : 0;
    }
    for (let i = n - 1; i >= 0; i--) {
      for (let s = 0; s < S; s++) {
        if (!this.decode(s, i, a)) continue;
        let ways = 0;
        for (let j = 0; j < this.k; j++) {
          if (this.canTake(j, i, a)) ways += this.backward[(i + 1) * S + this.nextState(s, j)];
        }
        this.backward[i * S + s] = ways;
      }
    }
  }

  private forward(): Float64Array {
    if (this.forwardCache) return this.forwardCache;
    const n = this.tiles.length;
    const S = this.stateCount;
    const f = new Float64Array((n + 1) * S);
    f[0] = 1;
    const a = new Array(this.k).fill(0);
    for (let i = 0; i < n; i++) {
      for (let s = 0; s < S; s++) {
        const w = f[i * S + s];
        if (w === 0 || !this.decode(s, i, a)) continue;
        for (let j = 0; j < this.k; j++) {
          if (this.canTake(j, i, a)) f[(i + 1) * S + this.nextState(s, j)] += w;
        }
      }
    }
    this.forwardCache = f;
    return f;
  }

  /**
   * Probabilidade exata de cada pedra estar com cada jogador, assumindo todas as
   * distribuições válidas igualmente prováveis. Retorna [pedra][jogador].
   */
  marginals(): number[][] {
    const n = this.tiles.length;
    const out = Array.from({ length: n }, () => new Array(this.k).fill(0));
    if (this.total === 0) return out;
    const S = this.stateCount;
    const f = this.forward();
    const a = new Array(this.k).fill(0);
    for (let i = 0; i < n; i++) {
      for (let s = 0; s < S; s++) {
        const w = f[i * S + s];
        if (w === 0 || !this.decode(s, i, a)) continue;
        for (let j = 0; j < this.k; j++) {
          if (this.canTake(j, i, a)) out[i][j] += w * this.backward[(i + 1) * S + this.nextState(s, j)];
        }
      }
      for (let j = 0; j < this.k; j++) out[i][j] /= this.total;
    }
    return out;
  }

  /** Amostra uma distribuição uniformemente entre as válidas. Retorna a mão (bitmask) de cada jogador. */
  sample(rng: Rng): number[] {
    if (this.total === 0) throw new Error('Não há distribuição válida para amostrar.');
    const n = this.tiles.length;
    const S = this.stateCount;
    const hands = new Array(this.k).fill(0);
    const a = new Array(this.k).fill(0);
    let s = 0;
    for (let i = 0; i < n; i++) {
      this.decode(s, i, a);
      const here = this.backward[i * S + s];
      let r = rng() * here;
      let pick = -1;
      for (let j = 0; j < this.k; j++) {
        if (!this.canTake(j, i, a)) continue;
        const w = this.backward[(i + 1) * S + this.nextState(s, j)];
        if (w === 0) continue;
        pick = j;
        if (r < w) break;
        r -= w;
      }
      hands[pick] |= 1 << this.tiles[i];
      s = this.nextState(s, pick);
    }
    return hands;
  }

  /** Enumera todas as distribuições (somente quando total <= limit). */
  enumerate(limit: number): number[][] | null {
    if (this.total > limit) return null;
    const n = this.tiles.length;
    const S = this.stateCount;
    const out: number[][] = [];
    const hands = new Array(this.k).fill(0);
    const a = new Array(this.k).fill(0);
    const rec = (i: number, s: number) => {
      if (i === n) {
        out.push(hands.slice());
        return;
      }
      this.decode(s, i, a);
      const can = Array.from({ length: this.k }, (_, j) => this.canTake(j, i, a));
      for (let j = 0; j < this.k; j++) {
        if (!can[j]) continue;
        const ns = this.nextState(s, j);
        if (this.backward[(i + 1) * S + ns] === 0) continue;
        hands[j] |= 1 << this.tiles[i];
        rec(i + 1, ns);
        hands[j] &= ~(1 << this.tiles[i]);
      }
    };
    if (this.total > 0) rec(0, 0);
    return out;
  }

  /** Novo espaço com restrições adicionais (pedras proibidas por jogador). */
  restrict(extraForbidden: readonly number[]): DistributionSpace {
    return new DistributionSpace({
      tiles: this.tiles,
      counts: this.counts,
      allowed: this.allowed.map((m, j) => m & ~(extraForbidden[j] ?? 0)),
    });
  }
}
