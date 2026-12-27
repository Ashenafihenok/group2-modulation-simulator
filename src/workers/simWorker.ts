import { runMonteCarloSimulation, SimulationParams, SimulationResult } from '../lib/simulation';

export type WorkerRequest =
  | {
      id: number;
      type: 'single';
      params: SimulationParams;
    }
  | {
      id: number;
      type: 'batch';
      jobs: SimulationParams[];
    };

export type WorkerResponse =
  | {
      id: number;
      type: 'progress';
      fraction: number;
      label?: string;
    }
  | {
      id: number;
      type: 'single_done';
      result: SimulationResult;
    }
  | {
      id: number;
      type: 'batch_done';
      results: SimulationResult[];
    }
  | {
      id: number;
      type: 'error';
      message: string;
    };

interface WorkerScopeLike {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse) => void;
}

const ctx = self as unknown as WorkerScopeLike;

ctx.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'single') {
      const result = runMonteCarloSimulation(msg.params, (fraction) => {
        ctx.postMessage({ id: msg.id, type: 'progress', fraction } satisfies WorkerResponse);
      });
      ctx.postMessage({ id: msg.id, type: 'single_done', result } satisfies WorkerResponse);
    } else if (msg.type === 'batch') {
      const results: SimulationResult[] = [];
      const total = msg.jobs.length;
      for (let i = 0; i < total; i++) {
        const job = msg.jobs[i];
        const res = runMonteCarloSimulation(job, (jobFrac) => {
          ctx.postMessage({
            id: msg.id,
            type: 'progress',
            fraction: (i + jobFrac) / total,
            label: `${job.modId} @ ${job.ebn0Db} dB (${i + 1}/${total})`,
          } satisfies WorkerResponse);
        });
        results.push(res);
      }
      ctx.postMessage({ id: msg.id, type: 'batch_done', results } satisfies WorkerResponse);
    }
  } catch (err) {
    ctx.postMessage({
      id: msg.id,
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    } satisfies WorkerResponse);
  }
};
