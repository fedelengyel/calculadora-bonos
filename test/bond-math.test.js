const test = require('node:test');
const assert = require('node:assert/strict');
const BM = require('../js/bond-math.js');

const close = (actual, expected, tol = 1e-8) =>
  assert.ok(Math.abs(actual - expected) <= tol, `esperado ${expected}, obtenido ${actual}`);

test('yearFraction: convenciones de días', () => {
  close(BM.yearFraction('2026-03-01', '2027-03-01', 'ACT/365'), 1);
  close(BM.yearFraction('2026-01-01', '2026-07-01', 'ACT/360'), 181 / 360);
  close(BM.yearFraction('2026-01-31', '2026-03-31', '30/360'), 60 / 360);
  close(BM.yearFraction('2026-06-01', '2026-09-01', '30/360'), 0.25);
});

test('addMonths ajusta al último día del mes', () => {
  assert.equal(BM.addMonths('2026-08-31', -6), '2026-02-28');
  assert.equal(BM.addMonths('2027-06-01', -6), '2026-12-01');
});

test('bono cupón cero: precio, Macaulay = plazo y duration modificada', () => {
  const r = BM.valueBond({
    face: 100, couponRate: 0, frequency: 1, settlement: '2026-03-01', convention: '30/360',
    schedule: [{ date: '2028-03-01', residual: 1, amort: 1 }], ytm: 0.10,
  });
  close(r.dirtyPrice, 100 / 1.21);
  close(r.macaulay, 2);
  close(r.modified, 2 / 1.1);
  close(r.accruedInterest, 0);
});

test('bono a la par: cupón = TIR en fecha de pago da precio 100 y paridad 100%', () => {
  const r = BM.valueBond({
    face: 100, couponRate: 0.10, frequency: 1, settlement: '2026-03-01', convention: '30/360',
    schedule: [
      { date: '2027-03-01', residual: 1, amort: 0 },
      { date: '2028-03-01', residual: 1, amort: 0 },
      { date: '2029-03-01', residual: 1, amort: 1 },
    ],
    ytm: 0.10,
  });
  close(r.dirtyPrice, 100);
  close(r.cleanPrice, 100);
  close(r.parity, 1);
});

const amortizing = {
  face: 100, couponRate: 0.08, frequency: 2, settlement: '2026-09-01', convention: '30/360',
  schedule: [
    { date: '2026-12-01', residual: 1, amort: 0 },
    { date: '2027-06-01', residual: 1, amort: 0 },
    { date: '2027-12-01', residual: 1, amort: 0.5 },
    { date: '2028-06-01', residual: 0.5, amort: 0.5 },
  ],
};

test('intereses corridos a mitad de período y precio limpio = sucio - corridos', () => {
  const r = BM.valueBond({ ...amortizing, ytm: 0.09 });
  // Período 2026-06-01 → 2026-12-01; liquidación 2026-09-01 = mitad del período (30/360).
  assert.equal(r.previousCouponDate, '2026-06-01');
  close(r.accruedInterest, 100 * 0.08 / 2 * 0.5);
  close(r.cleanPrice, r.dirtyPrice - r.accruedInterest);
  close(r.technicalValue, 100 + 2);
});

test('la amortización reduce el cupón del período siguiente', () => {
  const flows = BM.buildCashflows(amortizing);
  close(flows[2].flow, 4 + 50); // cupón sobre 100% + amortiza 50
  close(flows[3].flow, 2 + 50); // cupón sobre 50% residual + amortiza 50
});

test('cupón step-up por fila', () => {
  const flows = BM.buildCashflows({
    face: 100, couponRate: 0.05, frequency: 1,
    schedule: [
      { date: '2027-01-01', residual: 1, amort: 0 },
      { date: '2028-01-01', residual: 1, amort: 1, coupon: 0.07 },
    ],
  });
  close(flows[0].interest, 5);
  close(flows[1].interest, 7);
});

test('TIR desde precio sucio y desde precio limpio recupera la TIR original', () => {
  const base = BM.valueBond({ ...amortizing, ytm: 0.09 });
  close(BM.valueBond({ ...amortizing, dirtyPrice: base.dirtyPrice }).ytm, 0.09, 1e-8);
  close(BM.valueBond({ ...amortizing, cleanPrice: base.cleanPrice }).ytm, 0.09, 1e-8);
});

test('aproximación duration + convexidad cercana al precio exacto ante ±1 pp', () => {
  const r = BM.valueBond({ ...amortizing, ytm: 0.09 });
  for (const s of BM.sensitivity(r.flows, r.ytm, [-0.01, 0.01])) {
    close(s.approxChange, s.change, 1e-4);
  }
});

test('precio imposible devuelve error', () => {
  assert.throws(() => BM.valueBond({ ...amortizing, dirtyPrice: 0.01 }), /No hay una TIR/);
});

test('spread bid/ask', () => {
  close(BM.bidAskSpread(99, 101), 0.02);
  assert.equal(BM.bidAskSpread(null, 101), null);
});
