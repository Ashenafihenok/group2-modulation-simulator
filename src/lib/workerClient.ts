import { runMonteCarloSimulation, SimulationParams, SimulationResult } from './simulation';
import type { WorkerRequest, WorkerResponse } from '../workers/simWorker';

interface PendingJob {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  onProgress?: (fraction: number, label?: string) => void;
}

class SimulationWorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingJob>();

  private getWorker(): Worker | null {
    if (typeof Worker === 'undefined') return null;
    if (!this.worker) {
      try {
        this.worker = new Worker(new URL('../workers/simWorker.ts', import.meta.url), {
          type: 'module',
        });
        this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
          const msg = event.data;
          const job = this.pending.get(msg.id);
          if (!job) return;
          if (msg.type === 'progress') {
            job.onProgress?.(msg.fraction, msg.label);
          } else if (msg.type === 'single_done') {
            this.pending.delete(msg.id);
            job.resolve(msg.result);
          } else if (msg.type === 'batch_done') {
            this.pending.delete(msg.id);
            job.resolve(msg.results);
          } else if (msg.type === 'error') {
            this.pending.delete(msg.id);
            job.reject(new Error(msg.message));
          }
        };
        this.worker.onerror = (err) => {
          for (const [, job] of this.pending) {
            job.reject(new Error(err.message || 'Simulation worker error'));
          }
          this.pending.clear();
          this.worker?.terminate();
          this.worker = null;
        };
      } catch {
        this.worker = null;
      }
    }
    return this.worker;
  }

  runSingle(
    params: SimulationParams,
    onProgress?: (fraction: number) => void
  ): Promise<SimulationResult> {
    const worker = this.getWorker();
    if (!worker) {
      return new Promise((resolve) => {
        setTimeout(() => {
          const res = runMonteCarloSimulation(params, onProgress);
          resolve(res);
        }, 0);
      });
    }
    const id = this.nextId++;
    return new Promise<SimulationResult>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        onProgress: onProgress ? (f) => onProgress(f) : undefined,
      });
      worker.postMessage({ id, type: 'single', params } satisfies WorkerRequest);
    });
  }

  runBatch(
    jobs: SimulationParams[],
    onProgress?: (fraction: number, label?: string) => void
  ): Promise<SimulationResult[]> {
    if (jobs.length === 0) return Promise.resolve([]);
    const worker = this.getWorker();
    if (!worker) {
      return new Promise((resolve) => {
        const results: SimulationResult[] = [];
        let idx = 0;
        const step = () => {
          if (idx >= jobs.length) {
            resolve(results);
            return;
          }
          const job = jobs[idx];
          onProgress?.(idx / jobs.length, `${job.modId} @ ${job.ebn0Db} dB (${idx + 1}/${jobs.length})`);
          results.push(runMonteCarloSimulation(job));
          idx++;
          setTimeout(step, 0);
        };
        step();
      });
    }
    const id = this.nextId++;
    return new Promise<SimulationResult[]>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        onProgress,
      });
      worker.postMessage({ id, type: 'batch', jobs } satisfies WorkerRequest);
    });
  }
}

export const simWorkerClient = new SimulationWorkerClient();
