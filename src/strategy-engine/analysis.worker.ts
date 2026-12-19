/// <reference lib="webworker" />
import { analyzePosition, type AnalysisRequest } from './analyze';

/** Web Worker: executa a análise estratégica fora da thread da interface. */
self.onmessage = (e: MessageEvent<{ id: number; request: AnalysisRequest }>) => {
  const { id, request } = e.data;
  try {
    const result = analyzePosition(request, (done, planned) => {
      self.postMessage({ id, type: 'progress', done, planned });
    });
    self.postMessage({ id, type: 'result', result });
  } catch (err) {
    self.postMessage({ id, type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
