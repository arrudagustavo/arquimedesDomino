import { useCallback, useEffect, useRef, useState } from 'react';
import { analyzePosition, type AnalysisRequest, type AnalysisResult } from '../strategy-engine/analyze';

export type AnalysisStatus =
  | { phase: 'idle' }
  | { phase: 'running'; key: string; done: number; planned: number }
  | { phase: 'done'; key: string; result: AnalysisResult }
  | { phase: 'error'; key: string; message: string };

/** Orçamento menor quando a análise precisa rodar na própria página. */
const FALLBACK_BUDGET_MS = 1500;

/**
 * Executa a análise estratégica num Web Worker: a interface continua responsiva
 * e uma análise em curso é cancelada quando a mesa muda.
 *
 * Se o navegador não conseguir iniciar o worker (ex.: navegadores sem suporte a
 * workers em módulo), a mesma análise roda na própria página, com orçamento
 * menor — o usuário recebe a recomendação em vez de uma mensagem de erro.
 */
export function useAnalysis(positionKey: string) {
  const [status, setStatus] = useState<AnalysisStatus>({ phase: 'idle' });
  const worker = useRef<Worker | null>(null);
  const seq = useRef(0);

  const stop = useCallback(() => {
    worker.current?.terminate();
    worker.current = null;
  }, []);

  useEffect(() => stop, [stop]);

  // posição mudou: descarta análise antiga e cancela a que estiver rodando
  useEffect(() => {
    seq.current++;
    setStatus((s) => (s.phase !== 'idle' && s.key !== positionKey ? { phase: 'idle' } : s));
    stop();
  }, [positionKey, stop]);

  const run = useCallback(
    (request: AnalysisRequest) => {
      stop();
      const id = ++seq.current;
      const key = positionKey;
      const alive = () => seq.current === id;

      const runInPage = (reason: unknown) => {
        console.warn('[Arquimedes] Web Worker indisponível; analisando na própria página.', reason);
        stop();
        // deixa o indicador de processamento aparecer antes do cálculo
        window.setTimeout(() => {
          if (!alive()) return;
          try {
            const result = analyzePosition({ ...request, budgetMs: Math.min(request.budgetMs ?? FALLBACK_BUDGET_MS, FALLBACK_BUDGET_MS) });
            if (alive()) setStatus({ phase: 'done', key, result });
          } catch (err) {
            console.error('[Arquimedes] Falha na análise.', err);
            if (alive()) setStatus({ phase: 'error', key, message: err instanceof Error ? err.message : String(err) });
          }
        }, 50);
      };

      setStatus({ phase: 'running', key, done: 0, planned: request.maxWorlds ?? 1 });
      let w: Worker;
      try {
        w = new Worker(new URL('../strategy-engine/analysis.worker.ts', import.meta.url), { type: 'module' });
      } catch (err) {
        runInPage(err);
        return;
      }
      worker.current = w;
      w.onmessage = (e) => {
        const msg = e.data;
        if (msg.id !== id || !alive()) return;
        if (msg.type === 'progress') setStatus({ phase: 'running', key, done: msg.done, planned: msg.planned });
        else if (msg.type === 'result') {
          setStatus({ phase: 'done', key, result: msg.result });
          w.terminate();
        } else if (msg.type === 'error') {
          console.error('[Arquimedes] Falha na análise.', msg.message);
          setStatus({ phase: 'error', key, message: msg.message });
          w.terminate();
        }
      };
      // o worker não carregou ou caiu: não é um erro do jogo — refaz a análise na página
      w.onerror = (e) => {
        e.preventDefault();
        if (alive()) runInPage(e.message || e);
      };
      w.onmessageerror = (e) => {
        if (alive()) runInPage(e);
      };
      w.postMessage({ id, request });
    },
    [positionKey, stop],
  );

  return { status: status.phase !== 'idle' && status.key !== positionKey ? ({ phase: 'idle' } as const) : status, run };
}
