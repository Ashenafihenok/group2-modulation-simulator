import { createGaussianGenerator, createRng, dbToLinear } from './math';
import { computeTheory, MODULATIONS, ModulationId } from './modulations';

export interface SimSamplePoint {
  txI: number;
  txQ: number;
  rxI: number;
  rxQ: number;
  txIndex: number;
  detIndex: number;
  isError: boolean;
}

export interface SymbolTraceRow {
  seq: number;
  txBits: string;
  txI: number;
  txQ: number;
  rxI: number;
  rxQ: number;
  detBits: string;
  detI: number;
  detQ: number;
  bitErrors: number;
  symbolError: boolean;
}

export interface SimulationParams {
  modId: ModulationId;
  ebn0Db: number;
  numBits: number;
  seed: number;
  maxScatterPoints?: number;
  traceCount?: number;
}

export interface SimulationResult {
  modId: ModulationId;
  k: number;
  m: number;
  ebn0Db: number;
  gammaB: number;
  n0: number;
  sigma: number;
  seed: number;
  numBitsRequested: number;
  numBits: number; // rounded down to multiple of k (or forceMultiple)
  numSymbols: number;
  bitErrors: number;
  symbolErrors: number;
  measuredBer: number;
  measuredSer: number;
  detectionLimit95: number; // 3 / N
  theoryBer: number;
  theorySer: number;
  theoryBerLabel: 'exact' | 'approximation';
  theorySerLabel: 'exact' | 'approximation';
  ratioBer: number | null; // measured / theory
  zeroErrorNotice: boolean;
  scatterPoints: SimSamplePoint[];
  traceRows: SymbolTraceRow[];
  elapsedMs: number;
}

export interface ValidationRow {
  modId: ModulationId;
  ebn0Db: number;
  numBits: number;
  numSymbols: number;
  bitErrors: number;
  symbolErrors: number;
  measuredBer: number;
  theoryBer: number;
  theoryBerLabel: 'exact' | 'approximation';
  ratio: number | null;
  capped: boolean;
  zeroErrors: boolean;
  detectionLimit95: number;
  withinTwoSigma: boolean | null; // |measured/theory - 1| <= 2/sqrt(errors)
  boundHalfWidth: number | null; // 2/sqrt(errors)
}

/**
 * Round requested bit count down to a multiple of `multiple` (at least `multiple`).
 */
export function alignBitCount(numBits: number, multiple: number): number {
  const clamped = Math.min(Math.max(Math.floor(numBits), multiple), 1e7);
  return Math.max(multiple, Math.floor(clamped / multiple) * multiple);
}

/**
 * Compute bit count N needed to expect `targetErrors` (default 100) bit errors,
 * capped at `maxBits` (default 1e7) and rounded down to a multiple of `multiple`.
 */
export function computeAutoBitCount(
  modId: ModulationId,
  ebn0Db: number,
  targetErrors = 100,
  minBits = 3000,
  maxBits = 1e7,
  multiple?: number
): { numBits: number; capped: boolean; idealBits: number } {
  const { k } = MODULATIONS[modId];
  const step = multiple ?? k;
  const theoryPb = computeTheory(modId, ebn0Db).pb;
  if (theoryPb <= 0) {
    return { numBits: Math.floor(maxBits / step) * step, capped: true, idealBits: Infinity };
  }
  const idealBits = Math.ceil(targetErrors / theoryPb);
  const capped = idealBits > maxBits;
  const raw = Math.max(minBits, Math.min(maxBits, idealBits));
  const numBits = Math.max(step, Math.floor(raw / step) * step);
  return { numBits, capped, idealBits };
}

/**
 * Minimum-distance Euclidean detector index against a constellation.
 * Fast specialized paths preserve exact Euclidean semantics for high-N sweeps.
 */
function detectSymbol(
  rxI: number,
  rxQ: number,
  modId: ModulationId,
  pts: Array<{ i: number; q: number }>
): number {
  if (modId === 'BPSK') {
    // points[0] is +1, points[1] is -1
    return rxI >= 0 ? 0 : 1;
  }

  let bestIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const di = rxI - pts[i].i;
    const dq = modId === '4PAM' ? 0 : rxQ - pts[i].q;
    const dSq = di * di + dq * dq;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Precomputed Hamming distance table between all constellation symbol pairs.
 */
function buildBitDiffTable(modId: ModulationId): Uint8Array {
  const spec = MODULATIONS[modId];
  const m = spec.m;
  const table = new Uint8Array(m * m);
  for (let a = 0; a < m; a++) {
    const ba = spec.points[a].bitValue;
    for (let b = 0; b < m; b++) {
      let x = ba ^ spec.points[b].bitValue;
      let count = 0;
      while (x > 0) {
        count += x & 1;
        x >>>= 1;
      }
      table[a * m + b] = count;
    }
  }
  return table;
}

const BIT_DIFF_TABLES: Record<ModulationId, Uint8Array> = {
  BPSK: buildBitDiffTable('BPSK'),
  QPSK: buildBitDiffTable('QPSK'),
  '8PSK': buildBitDiffTable('8PSK'),
  '16QAM': buildBitDiffTable('16QAM'),
  '4PAM': buildBitDiffTable('4PAM'),
};

/**
 * Core real Monte Carlo AWGN simulation.
 * Generates uniform random bits, maps to Gray-coded normalized symbols (Es=1),
 * adds independent Box-Muller Gaussian noise (variance N0/2 per real dimension;
 * real axis only for 4-PAM), detects via minimum Euclidean distance, and counts errors.
 */
export function runMonteCarloSimulation(
  params: SimulationParams,
  onProgress?: (fraction: number) => void
): SimulationResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const spec = MODULATIONS[params.modId];
  const { m, k, points, bitValueToPointIndex, realOnly } = spec;
  const numBits = alignBitCount(params.numBits, k);
  const numSymbols = numBits / k;

  const gammaB = dbToLinear(params.ebn0Db);
  const es = 1.0;
  const n0 = es / (k * gammaB);
  const sigma = Math.sqrt(n0 / 2);

  const rng = createRng(params.seed);
  const gauss = createGaussianGenerator(rng);
  const diffTable = BIT_DIFF_TABLES[params.modId];

  const maxScatter = params.maxScatterPoints ?? 5000;
  const traceCount = params.traceCount ?? 20;
  const scatterStride = numSymbols <= maxScatter ? 1 : numSymbols / maxScatter;
  let nextScatter = 0;

  const scatterPoints: SimSamplePoint[] = [];
  const traceRows: SymbolTraceRow[] = [];

  // Flatten coordinates for tight loop speed
  const ptI = new Float64Array(m);
  const ptQ = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    ptI[i] = points[i].i;
    ptQ[i] = points[i].q;
  }

  let bitErrors = 0;
  let symbolErrors = 0;

  const progressInterval = Math.max(25000, Math.floor(numSymbols / 20));

  for (let s = 0; s < numSymbols; s++) {
    // Generate k uniform random bits
    let bitVal = 0;
    for (let b = 0; b < k; b++) {
      bitVal = (bitVal << 1) | (rng() < 0.5 ? 0 : 1);
    }

    const txIdx = bitValueToPointIndex[bitVal];
    const txI = ptI[txIdx];
    const txQ = ptQ[txIdx];

    // Add independent Gaussian noise (Box-Muller)
    const rxI = txI + sigma * gauss();
    const rxQ = realOnly ? 0 : txQ + sigma * gauss();

    // Detect minimum Euclidean distance symbol
    const detIdx = detectSymbol(rxI, rxQ, params.modId, points);

    const isErr = detIdx !== txIdx;
    const bErr = isErr ? diffTable[txIdx * m + detIdx] : 0;
    if (isErr) {
      symbolErrors++;
      bitErrors += bErr;
    }

    if (s < traceCount) {
      traceRows.push({
        seq: s + 1,
        txBits: points[txIdx].bits,
        txI,
        txQ,
        rxI,
        rxQ,
        detBits: points[detIdx].bits,
        detI: ptI[detIdx],
        detQ: ptQ[detIdx],
        bitErrors: bErr,
        symbolError: isErr,
      });
    }

    if (scatterPoints.length < maxScatter && s >= nextScatter) {
      scatterPoints.push({
        txI,
        txQ,
        rxI,
        rxQ,
        txIndex: txIdx,
        detIndex: detIdx,
        isError: isErr,
      });
      nextScatter += scatterStride;
    }

    if (onProgress && (s + 1) % progressInterval === 0) {
      onProgress((s + 1) / numSymbols);
    }
  }

  const measuredBer = bitErrors / numBits;
  const measuredSer = symbolErrors / numSymbols;
  const detectionLimit95 = 3 / numBits;
  const theory = computeTheory(params.modId, params.ebn0Db);
  const ratioBer = theory.pb > 0 && bitErrors > 0 ? measuredBer / theory.pb : null;

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    modId: params.modId,
    k,
    m,
    ebn0Db: params.ebn0Db,
    gammaB,
    n0,
    sigma,
    seed: params.seed,
    numBitsRequested: params.numBits,
    numBits,
    numSymbols,
    bitErrors,
    symbolErrors,
    measuredBer,
    measuredSer,
    detectionLimit95,
    theoryBer: theory.pb,
    theorySer: theory.ps,
    theoryBerLabel: theory.pbLabel,
    theorySerLabel: theory.psLabel,
    ratioBer,
    zeroErrorNotice: bitErrors === 0,
    scatterPoints,
    traceRows,
    elapsedMs: Math.max(0, t1 - t0),
  };
}

/**
 * Evaluate a single validation row against theory and the +/- 2/sqrt(errors) criterion.
 */
export function toValidationRow(result: SimulationResult, capped: boolean): ValidationRow {
  const zeroErrors = result.bitErrors === 0;
  const boundHalfWidth = zeroErrors ? null : 2 / Math.sqrt(result.bitErrors);
  const ratio = !zeroErrors && result.theoryBer > 0 ? result.measuredBer / result.theoryBer : null;
  const withinTwoSigma =
    ratio !== null && boundHalfWidth !== null ? Math.abs(ratio - 1) <= boundHalfWidth : null;
  return {
    modId: result.modId,
    ebn0Db: result.ebn0Db,
    numBits: result.numBits,
    numSymbols: result.numSymbols,
    bitErrors: result.bitErrors,
    symbolErrors: result.symbolErrors,
    measuredBer: result.measuredBer,
    theoryBer: result.theoryBer,
    theoryBerLabel: result.theoryBerLabel,
    ratio,
    capped,
    zeroErrors,
    detectionLimit95: result.detectionLimit95,
    withinTwoSigma,
    boundHalfWidth,
  };
}
