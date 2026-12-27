import test from 'node:test';
import assert from 'node:assert/strict';
import { dbToLinear, erfc, linearToDb, qFunction } from './math';
import {
  ALL_MODULATION_IDS,
  computeAchievableRate,
  computeAnnualSpectrumCharge,
  computeGeometry,
  computeSpectral,
  computeTheory,
  evaluateScenario,
  DEFAULT_SCENARIOS,
  MODULATIONS,
  solveRequiredEbn0Db,
  verifyGrayMapping,
} from './modulations';
import {
  alignBitCount,
  computeAutoBitCount,
  runMonteCarloSimulation,
  toValidationRow,
} from './simulation';

test('Q-function and erfc match high-precision reference values', () => {
  assert.ok(Math.abs(erfc(0) - 1) < 1e-12);
  assert.ok(Math.abs(qFunction(0) - 0.5) < 1e-12);
  assert.ok(Math.abs(qFunction(1) - 0.15865525393145705) < 1e-10);
  assert.ok(Math.abs(qFunction(3) - 0.0013498980316300933) < 1e-10);
  assert.ok(Math.abs(qFunction(5) - 2.866515718791933e-7) < 1e-10);
  const relErr7 = Math.abs(qFunction(7) - 1.279812543885835e-12) / 1.279812543885835e-12;
  assert.ok(relErr7 < 1e-6, `Expected relErr7 < 1e-6, got ${relErr7}`);
  assert.ok(Math.abs(qFunction(-1) - (1 - qFunction(1))) < 1e-12);
});

test('all constellations are normalized to Es = 1 and strictly Gray mapped', () => {
  for (const modId of ALL_MODULATION_IDS) {
    const geom = computeGeometry(modId);
    assert.ok(Math.abs(geom.es - 1) < 1e-12, `${modId} Es should be 1, got ${geom.es}`);
    assert.equal(verifyGrayMapping(modId), true, `${modId} should satisfy Gray mapping`);
    assert.equal(MODULATIONS[modId].grayMapped, true);
    // All bit strings must be unique and have length k
    const bitsSet = new Set(MODULATIONS[modId].points.map((p) => p.bits));
    assert.equal(bitsSet.size, MODULATIONS[modId].m);
    for (const p of MODULATIONS[modId].points) {
      assert.equal(p.bits.length, MODULATIONS[modId].k);
    }
  }
});

test('geometry metrics match exact analytical values for BPSK and 8-PSK', () => {
  const bpsk = computeGeometry('BPSK');
  assert.ok(Math.abs(bpsk.dMin - 2) < 1e-12);
  assert.ok(Math.abs(bpsk.eb - 1) < 1e-12);
  assert.ok(Math.abs(bpsk.dMinSqOverEb - 4) < 1e-12);
  assert.ok(bpsk.halfAngleDeg !== null && Math.abs(bpsk.halfAngleDeg - 90) < 1e-9);

  const psk8 = computeGeometry('8PSK');
  const expectedDmin = 2 * Math.sin(Math.PI / 8);
  assert.ok(Math.abs(psk8.dMin - expectedDmin) < 1e-12);
  assert.ok(Math.abs(psk8.eb - 1 / 3) < 1e-12);
  assert.ok(Math.abs(psk8.dMinSqOverEb - 3 * expectedDmin * expectedDmin) < 1e-12);
  assert.ok(psk8.halfAngleDeg !== null && Math.abs(psk8.halfAngleDeg - 22.5) < 1e-9);
});

test('bisection solver accurately inverts theory BER for BPSK and 8-PSK', () => {
  const bpsk1e3 = solveRequiredEbn0Db('BPSK', 1e-3);
  const psk81e3 = solveRequiredEbn0Db('8PSK', 1e-3);
  // BPSK exact Eb/N0 at BER = 1e-3 is ~6.789 dB
  assert.ok(Math.abs(bpsk1e3 - 6.789) < 0.01, `BPSK 1e-3 got ${bpsk1e3}`);
  assert.ok(Math.abs(computeTheory('BPSK', bpsk1e3).pb - 1e-3) < 1e-7);
  assert.ok(Math.abs(computeTheory('8PSK', psk81e3).pb - 1e-3) < 1e-7);
  assert.ok(psk81e3 > bpsk1e3 + 3.0 && psk81e3 < bpsk1e3 + 4.0);

  const bpsk1e5 = solveRequiredEbn0Db('BPSK', 1e-5);
  assert.ok(Math.abs(bpsk1e5 - 9.588) < 0.02, `BPSK 1e-5 got ${bpsk1e5}`);
  const psk81e5 = solveRequiredEbn0Db('8PSK', 1e-5);
  assert.ok(psk81e5 > bpsk1e5 + 3.2);
});

test('dB and linear conversion helpers are consistent', () => {
  assert.ok(Math.abs(dbToLinear(0) - 1) < 1e-12);
  assert.ok(Math.abs(dbToLinear(10) - 10) < 1e-12);
  assert.ok(Math.abs(linearToDb(dbToLinear(6.79)) - 6.79) < 1e-12);
});

test('spectral efficiency, achievable rate, and annual spectrum charge', () => {
  const specBpsk = computeSpectral('BPSK', 240, 0.25);
  assert.equal(specBpsk.rsKbaud, 240);
  assert.equal(specBpsk.bandwidthKhz, 300);
  assert.ok(Math.abs(specBpsk.etaBpsHz - 0.8) < 1e-12);

  const spec8Psk = computeSpectral('8PSK', 240, 0.25);
  assert.equal(spec8Psk.rsKbaud, 80);
  assert.equal(spec8Psk.bandwidthKhz, 100);
  assert.ok(Math.abs(spec8Psk.etaBpsHz - 2.4) < 1e-12);

  const sameBw = computeAchievableRate('8PSK', 300, 0.25);
  assert.equal(sameBw.rsKbaud, 240);
  assert.equal(sameBw.rbKbps, 720);

  assert.equal(computeAnnualSpectrumCharge(100, 80), 96000);
});

test('Monte Carlo simulation is deterministic with fixed seed and matches theory', () => {
  const r1 = runMonteCarloSimulation({ modId: 'QPSK', ebn0Db: 4, numBits: 200000, seed: 42 });
  const r2 = runMonteCarloSimulation({ modId: 'QPSK', ebn0Db: 4, numBits: 200000, seed: 42 });
  assert.equal(r1.bitErrors, r2.bitErrors);
  assert.equal(r1.symbolErrors, r2.symbolErrors);
  assert.equal(r1.traceRows.length, 20);
  assert.ok(r1.scatterPoints.length <= 5000);

  const row = toValidationRow(r1, false);
  assert.equal(row.withinTwoSigma, true, `QPSK 4 dB ratio ${row.ratio} outside ±2/sqrt(errors)`);

  // Zero-error flag check at very high SNR
  const highSnr = runMonteCarloSimulation({ modId: 'BPSK', ebn0Db: 18, numBits: 1000, seed: 7 });
  assert.equal(highSnr.bitErrors, 0);
  assert.equal(highSnr.zeroErrorNotice, true);
  assert.ok(Math.abs(highSnr.detectionLimit95 - 3 / 1000) < 1e-12);
});

test('bit alignment and auto bit count respect multiples and caps', () => {
  assert.equal(alignBitCount(1000, 3), 999);
  assert.equal(alignBitCount(1000, 4), 1000);
  const auto = computeAutoBitCount('BPSK', 12, 100, 3000, 1e7, 3);
  assert.equal(auto.capped, true);
  assert.equal(auto.numBits % 3, 0);
  assert.ok(auto.numBits <= 1e7);
});

test('4-PAM simulation adds noise on real axis only (Q === 0)', () => {
  const res = runMonteCarloSimulation({ modId: '4PAM', ebn0Db: 8, numBits: 100000, seed: 99 });
  assert.ok(res.scatterPoints.every((p) => p.rxQ === 0 && p.txQ === 0));
  const row = toValidationRow(res, false);
  assert.ok(row.ratio !== null && row.ratio > 0.6 && row.ratio < 1.5, `4-PAM ratio ${row.ratio}`);
});

test('scenario evaluator recommends eligible schemes with justification', () => {
  for (const sc of DEFAULT_SCENARIOS) {
    const rec = evaluateScenario(sc);
    assert.ok(rec.recommended !== null, `Scenario ${sc.id} should recommend a modulation`);
    assert.ok(rec.justification.includes('Assumptions:'));
  }
});
