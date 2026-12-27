import { dbToLinear, qFunction } from './math';

export type ModulationId = 'BPSK' | 'QPSK' | '8PSK' | '16QAM' | '4PAM';

export interface ConstellationPoint {
  index: number;
  bits: string; // binary string of length k
  bitValue: number; // integer representation of bits
  i: number;
  q: number;
  phaseDeg: number;
  amplitude: number;
}

export interface ModulationSpec {
  id: ModulationId;
  name: string;
  shortName: string;
  m: number; // constellation size M
  k: number; // bits per symbol log2(M)
  realOnly: boolean;
  grayMapped: true;
  color: string;
  theoryBerLabel: 'exact' | 'approximation';
  theorySerLabel: 'exact' | 'approximation';
  berFormulaNote: string;
  serFormulaNote: string;
  defaultComplexity: number; // 1–5 reasoned estimate, not an AWGN output
  points: ConstellationPoint[];
  /** Lookup from bitValue (0..M-1) to index in points[] */
  bitValueToPointIndex: number[];
}

export interface TheoryResult {
  pb: number;
  ps: number;
  pbLabel: 'exact' | 'approximation';
  psLabel: 'exact' | 'approximation';
}

export interface GeometryMetrics {
  dMin: number;
  es: number;
  eb: number;
  dMinSqOverEb: number;
  halfAngleDeg: number | null; // defined for PSK schemes
  halfAngleRad: number | null;
  nearestNeighborCountAvg: number;
}

export interface SpectralMetrics {
  rbKbps: number;
  rsKbaud: number;
  bandwidthKhz: number;
  etaBpsHz: number;
  alpha: number;
}

export interface ScenarioInput {
  id: 'rural' | 'campus_wifi' | 'short_range';
  title: string;
  summary: string;
  ebn0Db: number;
  availableBandwidthKhz: number;
  targetBer: number;
  requiredRbKbps: number;
  alpha: number;
}

export interface ScenarioRecommendation {
  recommended: ModulationSpec | null;
  candidates: Array<{
    spec: ModulationSpec;
    theoryBer: number;
    bandwidthKhz: number;
    etaBpsHz: number;
    requiredEbn0Db: number;
    meetsBer: boolean;
    meetsBw: boolean;
    eligible: boolean;
  }>;
  justification: string;
}

function makePoint(index: number, bits: string, i: number, q: number): ConstellationPoint {
  const cleanI = Math.abs(i) < 1e-15 ? 0 : i;
  const cleanQ = Math.abs(q) < 1e-15 ? 0 : q;
  let phaseDeg = (Math.atan2(cleanQ, cleanI) * 180) / Math.PI;
  if (phaseDeg < 0) phaseDeg += 360;
  return {
    index,
    bits,
    bitValue: parseInt(bits, 2),
    i: cleanI,
    q: cleanQ,
    phaseDeg: Math.abs(phaseDeg - 360) < 1e-9 ? 0 : phaseDeg,
    amplitude: Math.hypot(cleanI, cleanQ),
  };
}

function buildLookup(points: ConstellationPoint[]): number[] {
  const table = new Array<number>(points.length).fill(0);
  for (const pt of points) {
    table[pt.bitValue] = pt.index;
  }
  return table;
}

function normalizeEsToOne(raw: Array<{ bits: string; i: number; q: number }>): ConstellationPoint[] {
  const avgEnergy = raw.reduce((acc, p) => acc + p.i * p.i + p.q * p.q, 0) / raw.length;
  const scale = 1 / Math.sqrt(avgEnergy);
  return raw.map((p, idx) => makePoint(idx, p.bits, p.i * scale, p.q * scale));
}

// BPSK: Gray trivial (1 bit). 0 -> +1, 1 -> -1
const bpskPoints = normalizeEsToOne([
  { bits: '0', i: 1, q: 0 },
  { bits: '1', i: -1, q: 0 },
]);

// QPSK: Gray around circle
const qpskPoints = normalizeEsToOne([
  { bits: '00', i: 1, q: 1 },
  { bits: '01', i: -1, q: 1 },
  { bits: '11', i: -1, q: -1 },
  { bits: '10', i: 1, q: -1 },
]);

// 8-PSK: Gray code g(m) = m ^ (m >> 1) around unit circle
const psk8Raw = Array.from({ length: 8 }, (_, m) => {
  const gray = m ^ (m >> 1);
  const angle = (2 * Math.PI * m) / 8;
  return {
    bits: gray.toString(2).padStart(3, '0'),
    i: Math.cos(angle),
    q: Math.sin(angle),
  };
});
const psk8Points = normalizeEsToOne(psk8Raw);

// 16-QAM: Gray 2-bit per axis: 00 -> -3, 01 -> -1, 11 -> +1, 10 -> +3
const grayAxisLevels: Array<{ bits: string; val: number }> = [
  { bits: '00', val: -3 },
  { bits: '01', val: -1 },
  { bits: '11', val: 1 },
  { bits: '10', val: 3 },
];
const qam16Raw: Array<{ bits: string; i: number; q: number }> = [];
for (const qi of grayAxisLevels) {
  for (const ii of grayAxisLevels) {
    qam16Raw.push({
      bits: ii.bits + qi.bits,
      i: ii.val,
      q: qi.val,
    });
  }
}
const qam16Points = normalizeEsToOne(qam16Raw);

// 4-PAM: real-only Gray levels -3, -1, +1, +3 normalized to Es = 1
const pam4Raw = grayAxisLevels.map((lvl) => ({
  bits: lvl.bits,
  i: lvl.val,
  q: 0,
}));
const pam4Points = normalizeEsToOne(pam4Raw);

export const MODULATIONS: Record<ModulationId, ModulationSpec> = {
  BPSK: {
    id: 'BPSK',
    name: 'BPSK (Binary Phase-Shift Keying)',
    shortName: 'BPSK',
    m: 2,
    k: 1,
    realOnly: false,
    grayMapped: true,
    color: '#1d4ed8', // cobalt
    theoryBerLabel: 'exact',
    theorySerLabel: 'exact',
    berFormulaNote: 'Pb = Q(sqrt(2 * gamma_b))',
    serFormulaNote: 'Ps = Pb = Q(sqrt(2 * gamma_b))',
    defaultComplexity: 1,
    points: bpskPoints,
    bitValueToPointIndex: buildLookup(bpskPoints),
  },
  QPSK: {
    id: 'QPSK',
    name: 'QPSK (Quadrature Phase-Shift Keying)',
    shortName: 'QPSK',
    m: 4,
    k: 2,
    realOnly: false,
    grayMapped: true,
    color: '#0d9488', // teal
    theoryBerLabel: 'exact',
    theorySerLabel: 'exact',
    berFormulaNote: 'Pb = Q(sqrt(2 * gamma_b))',
    serFormulaNote: 'Ps = 2*Q(sqrt(2 * gamma_b)) - Q^2(sqrt(2 * gamma_b))',
    defaultComplexity: 2,
    points: qpskPoints,
    bitValueToPointIndex: buildLookup(qpskPoints),
  },
  '8PSK': {
    id: '8PSK',
    name: '8-PSK (8-ary Phase-Shift Keying)',
    shortName: '8-PSK',
    m: 8,
    k: 3,
    realOnly: false,
    grayMapped: true,
    color: '#d97706', // amber
    theoryBerLabel: 'approximation',
    theorySerLabel: 'approximation',
    berFormulaNote: 'Pb ≈ Ps / 3 (Gray approx.)',
    serFormulaNote: 'Ps ≈ 2*Q(sqrt(2*k*gamma_b) * sin(pi/8))',
    defaultComplexity: 3,
    points: psk8Points,
    bitValueToPointIndex: buildLookup(psk8Points),
  },
  '16QAM': {
    id: '16QAM',
    name: '16-QAM (16-ary Quadrature Amplitude Modulation)',
    shortName: '16-QAM',
    m: 16,
    k: 4,
    realOnly: false,
    grayMapped: true,
    color: '#dc2626', // crimson
    theoryBerLabel: 'approximation',
    theorySerLabel: 'exact',
    berFormulaNote: 'Pb ≈ Ps / 4 (Gray approx.)',
    serFormulaNote: 'Pse = 2(1 - 1/sqrt(M))*Q(sqrt(3*k*gamma_b/(M-1))); Ps = 1 - (1 - Pse)^2',
    defaultComplexity: 4,
    points: qam16Points,
    bitValueToPointIndex: buildLookup(qam16Points),
  },
  '4PAM': {
    id: '4PAM',
    name: '4-PAM (4-ary Pulse Amplitude Modulation)',
    shortName: '4-PAM',
    m: 4,
    k: 2,
    realOnly: true,
    grayMapped: true,
    color: '#7c3aed', // violet
    theoryBerLabel: 'approximation',
    theorySerLabel: 'exact',
    berFormulaNote: 'Pb ≈ Ps / 2 (Gray approx.)',
    serFormulaNote: 'Ps = 2(1 - 1/M)*Q(sqrt(6*k*gamma_b/(M^2 - 1)))',
    defaultComplexity: 2,
    points: pam4Points,
    bitValueToPointIndex: buildLookup(pam4Points),
  },
};

export const PRIMARY_MODULATION_IDS: ModulationId[] = ['BPSK', 'QPSK', '8PSK', '16QAM'];
export const ALL_MODULATION_IDS: ModulationId[] = ['BPSK', 'QPSK', '8PSK', '16QAM', '4PAM'];

/**
 * Compute theoretical SER and BER for a given modulation at Eb/N0 (in dB).
 */
export function computeTheory(modId: ModulationId, ebn0Db: number): TheoryResult {
  const spec = MODULATIONS[modId];
  const gammaB = dbToLinear(ebn0Db);
  const { m, k } = spec;

  if (modId === 'BPSK') {
    const pb = qFunction(Math.sqrt(2 * gammaB));
    return { pb, ps: pb, pbLabel: 'exact', psLabel: 'exact' };
  }

  if (modId === 'QPSK') {
    const q = qFunction(Math.sqrt(2 * gammaB));
    const ps = 2 * q - q * q;
    return { pb: q, ps, pbLabel: 'exact', psLabel: 'exact' };
  }

  if (modId === '8PSK') {
    const ps = Math.min(1, 2 * qFunction(Math.sqrt(2 * k * gammaB) * Math.sin(Math.PI / m)));
    const pb = ps / k;
    return { pb, ps, pbLabel: 'approximation', psLabel: 'approximation' };
  }

  if (modId === '16QAM') {
    const sqrtM = Math.sqrt(m);
    const pse = 2 * (1 - 1 / sqrtM) * qFunction(Math.sqrt((3 * k * gammaB) / (m - 1)));
    const ps = 1 - Math.pow(1 - pse, 2);
    const pb = ps / k;
    return { pb, ps, pbLabel: 'approximation', psLabel: 'exact' };
  }

  // 4-PAM
  const ps = 2 * (1 - 1 / m) * qFunction(Math.sqrt((6 * k * gammaB) / (m * m - 1)));
  const pb = ps / k;
  return { pb, ps, pbLabel: 'approximation', psLabel: 'exact' };
}

/**
 * Solve for the required Eb/N0 (in dB) to achieve a given target BER using bisection.
 */
export function solveRequiredEbn0Db(
  modId: ModulationId,
  targetBer: number,
  minDb = -10,
  maxDb = 35,
  iterations = 80
): number {
  const clampedTarget = Math.min(Math.max(targetBer, 1e-12), 0.499);
  let lo = minDb;
  let hi = maxDb;
  for (let i = 0; i < iterations; i++) {
    const mid = 0.5 * (lo + hi);
    const ber = computeTheory(modId, mid).pb;
    if (ber > clampedTarget) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return 0.5 * (lo + hi);
}

/**
 * Compute constellation geometry directly from the constellation points.
 */
export function computeGeometry(modId: ModulationId): GeometryMetrics {
  const spec = MODULATIONS[modId];
  const pts = spec.points;
  const es = pts.reduce((acc, p) => acc + p.i * p.i + p.q * p.q, 0) / pts.length;
  const eb = es / spec.k;

  let dMin = Infinity;
  for (let a = 0; a < pts.length; a++) {
    for (let b = a + 1; b < pts.length; b++) {
      const dist = Math.hypot(pts[a].i - pts[b].i, pts[a].q - pts[b].q);
      if (dist < dMin) {
        dMin = dist;
      }
    }
  }

  const tol = dMin * 1e-5 + 1e-9;
  let totalNeighbors = 0;
  for (let a = 0; a < pts.length; a++) {
    for (let b = 0; b < pts.length; b++) {
      if (a === b) continue;
      const dist = Math.hypot(pts[a].i - pts[b].i, pts[a].q - pts[b].q);
      if (Math.abs(dist - dMin) <= tol) {
        totalNeighbors++;
      }
    }
  }

  // Half-angle of decision region computed from sorted constellation phase angles (for constant-envelope PSK)
  const radii = pts.map((p) => Math.hypot(p.i, p.q));
  const isConstantEnvelope = radii.every((r) => Math.abs(r - radii[0]) < 1e-6);
  let halfAngleRad: number | null = null;
  let halfAngleDeg: number | null = null;
  if (isConstantEnvelope && pts.length >= 2) {
    const angles = pts
      .map((p) => {
        let ang = Math.atan2(p.q, p.i);
        if (ang < 0) ang += 2 * Math.PI;
        return ang;
      })
      .sort((x, y) => x - y);
    let minSep = Infinity;
    for (let i = 0; i < angles.length; i++) {
      const next = i + 1 < angles.length ? angles[i + 1] : angles[0] + 2 * Math.PI;
      const sep = next - angles[i];
      if (sep < minSep) minSep = sep;
    }
    halfAngleRad = minSep / 2;
    halfAngleDeg = (halfAngleRad * 180) / Math.PI;
  }

  return {
    dMin,
    es,
    eb,
    dMinSqOverEb: (dMin * dMin) / eb,
    halfAngleRad,
    halfAngleDeg,
    nearestNeighborCountAvg: totalNeighbors / pts.length,
  };
}

/**
 * Idealized root-raised-cosine (RRC) spectral metrics.
 */
export function computeSpectral(modId: ModulationId, rbKbps: number, alpha: number): SpectralMetrics {
  const { k } = MODULATIONS[modId];
  const rsKbaud = rbKbps / k;
  const bandwidthKhz = (1 + alpha) * rsKbaud;
  const etaBpsHz = bandwidthKhz > 0 ? rbKbps / bandwidthKhz : 0;
  return {
    rbKbps,
    rsKbaud,
    bandwidthKhz,
    etaBpsHz,
    alpha,
  };
}

/**
 * Achievable bit rate for a fixed bandwidth B (kHz) and roll-off alpha.
 */
export function computeAchievableRate(
  modId: ModulationId,
  bandwidthKhz: number,
  alpha: number
): { rsKbaud: number; rbKbps: number; etaBpsHz: number } {
  const { k } = MODULATIONS[modId];
  const rsKbaud = bandwidthKhz / (1 + alpha);
  const rbKbps = k * rsKbaud;
  const etaBpsHz = bandwidthKhz > 0 ? rbKbps / bandwidthKhz : 0;
  return { rsKbaud, rbKbps, etaBpsHz };
}

/**
 * Annual illustrative spectrum charge: B_kHz * monthlyPricePerKhz * 12
 */
export function computeAnnualSpectrumCharge(bandwidthKhz: number, pricePerKhzPerMonth: number): number {
  return bandwidthKhz * pricePerKhzPerMonth * 12;
}

/**
 * Hamming distance between two equal-length binary strings.
 */
export function hammingDistance(a: string, b: string): number {
  let d = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) d++;
  }
  return d;
}

/**
 * Verify that all nearest-neighbor constellation points satisfy Gray labeling (Hamming distance = 1).
 */
export function verifyGrayMapping(modId: ModulationId): boolean {
  const pts = MODULATIONS[modId].points;
  const { dMin } = computeGeometry(modId);
  const tol = dMin * 1e-4 + 1e-9;
  for (let a = 0; a < pts.length; a++) {
    for (let b = a + 1; b < pts.length; b++) {
      const dist = Math.hypot(pts[a].i - pts[b].i, pts[a].q - pts[b].q);
      if (Math.abs(dist - dMin) <= tol) {
        if (hammingDistance(pts[a].bits, pts[b].bits) !== 1) {
          return false;
        }
      }
    }
  }
  return true;
}

export function generateTheoryCurve(
  modId: ModulationId,
  minDb = 0,
  maxDb = 16,
  stepDb = 0.25
): Array<{ ebn0Db: number; pb: number; ps: number }> {
  const curve: Array<{ ebn0Db: number; pb: number; ps: number }> = [];
  for (let db = minDb; db <= maxDb + 1e-9; db += stepDb) {
    const cleanDb = Number(db.toFixed(4));
    const t = computeTheory(modId, cleanDb);
    curve.push({ ebn0Db: cleanDb, pb: t.pb, ps: t.ps });
  }
  return curve;
}

export const DEFAULT_SCENARIOS: ScenarioInput[] = [
  {
    id: 'rural',
    title: 'Low-SNR rural link',
    summary: 'Long-distance power-limited link where Eb/N0 is scarce and generous spectrum is available.',
    ebn0Db: 7.0,
    availableBandwidthKhz: 350,
    targetBer: 1e-3,
    requiredRbKbps: 240,
    alpha: 0.25,
  },
  {
    id: 'campus_wifi',
    title: 'Congested campus Wi-Fi link',
    summary: 'Bandwidth-scarce channel with decent SNR where spectral efficiency matters most.',
    ebn0Db: 11.5,
    availableBandwidthKhz: 160,
    targetBer: 1e-3,
    requiredRbKbps: 360,
    alpha: 0.25,
  },
  {
    id: 'short_range',
    title: 'High-throughput short-range link',
    summary: 'High-SNR indoor hop prioritizing maximum bit rate inside a narrow channel allocation.',
    ebn0Db: 15.0,
    availableBandwidthKhz: 150,
    targetBer: 1e-4,
    requiredRbKbps: 480,
    alpha: 0.25,
  },
];

export function evaluateScenario(scenario: ScenarioInput): ScenarioRecommendation {
  const candidates = ALL_MODULATION_IDS.map((modId) => {
    const spec = MODULATIONS[modId];
    const theoryBer = computeTheory(modId, scenario.ebn0Db).pb;
    const spectral = computeSpectral(modId, scenario.requiredRbKbps, scenario.alpha);
    const requiredEbn0Db = solveRequiredEbn0Db(modId, scenario.targetBer);
    const meetsBer = theoryBer <= scenario.targetBer;
    const meetsBw = spectral.bandwidthKhz <= scenario.availableBandwidthKhz;
    return {
      spec,
      theoryBer,
      bandwidthKhz: spectral.bandwidthKhz,
      etaBpsHz: spectral.etaBpsHz,
      requiredEbn0Db,
      meetsBer,
      meetsBw,
      eligible: meetsBer && meetsBw,
    };
  });

  const eligible = candidates.filter((c) => c.eligible);
  let recommended: ModulationSpec | null = null;
  let justification = '';

  if (eligible.length > 0) {
    // Choose strategy by scenario priority:
    // rural -> lowest required Eb/N0 (most energy-efficient / robust)
    // campus_wifi -> lowest bandwidth (highest spectral efficiency) with tie-break on BER margin
    // short_range -> highest spectral efficiency (max bit rate in fixed bandwidth)
    const sorted = [...eligible].sort((a, b) => {
      if (scenario.id === 'rural') {
        if (Math.abs(a.requiredEbn0Db - b.requiredEbn0Db) > 1e-6) {
          return a.requiredEbn0Db - b.requiredEbn0Db;
        }
        return a.bandwidthKhz - b.bandwidthKhz;
      }
      if (Math.abs(b.etaBpsHz - a.etaBpsHz) > 1e-6) {
        return b.etaBpsHz - a.etaBpsHz;
      }
      return a.requiredEbn0Db - b.requiredEbn0Db;
    });
    const best = sorted[0];
    recommended = best.spec;
    const listNames = eligible.map((e) => e.spec.shortName).join(', ');
    const priorityText =
      scenario.id === 'rural'
        ? `lowest required Eb/N0 (${best.requiredEbn0Db.toFixed(2)} dB) to conserve link energy`
        : `highest spectral efficiency (${best.etaBpsHz.toFixed(2)} b/s/Hz, using ${best.bandwidthKhz.toFixed(1)} kHz)`;
    justification =
      `Assumptions: Eb/N0 = ${scenario.ebn0Db.toFixed(1)} dB, available bandwidth = ${scenario.availableBandwidthKhz.toFixed(1)} kHz, ` +
      `target BER <= ${scenario.targetBer.toExponential(1)}, required Rb = ${scenario.requiredRbKbps.toFixed(1)} kb/s, alpha = ${scenario.alpha.toFixed(2)}. ` +
      `Eligible schemes meeting both BER and bandwidth constraints: ${listNames}. ` +
      `${best.spec.shortName} is recommended because it offers the ${priorityText}, achieving a theoretical BER of ${best.theoryBer.toExponential(2)} ` +
      `under an idealized root-raised-cosine AWGN link (uncoded, coherent detection).`;
  } else {
    const failsBer = candidates.filter((c) => !c.meetsBer).length;
    const failsBw = candidates.filter((c) => !c.meetsBw).length;
    justification =
      `Assumptions: Eb/N0 = ${scenario.ebn0Db.toFixed(1)} dB, available bandwidth = ${scenario.availableBandwidthKhz.toFixed(1)} kHz, ` +
      `target BER <= ${scenario.targetBer.toExponential(1)}, required Rb = ${scenario.requiredRbKbps.toFixed(1)} kb/s, alpha = ${scenario.alpha.toFixed(2)}. ` +
      `No uncoded scheme satisfies both constraints simultaneously (${failsBer} fail target BER, ${failsBw} exceed available bandwidth). ` +
      `Consider raising Eb/N0, relaxing target BER, increasing available bandwidth, or lowering required Rb.`;
  }

  return {
    recommended,
    candidates,
    justification,
  };
}
