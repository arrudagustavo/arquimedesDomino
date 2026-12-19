import { defineConfig } from 'vitest/config';

/** Benchmark estratégico (lento): `npm run bench`. Tamanho via BENCH_N (padrão 300). */
export default defineConfig({
  test: { include: ['src/tests/**/*.benchmark.ts'], environment: 'node' },
});
