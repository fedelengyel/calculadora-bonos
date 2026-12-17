/**
 * bond-calculator.js
 * Interfaz de la calculadora: lee el formulario, llama a BondMath y muestra resultados.
 */
document.addEventListener('DOMContentLoaded', () => {
  const BM = window.BondMath;
  const form = document.getElementById('bondCalculatorForm');
  const rowsBox = document.getElementById('scheduleRows');
  const errorBox = document.getElementById('calculatorError');
  if (!form || !rowsBox || !BM) return;

  const nf = (digits = 2) => new Intl.NumberFormat('es-AR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const fmt = (v, d = 2) => (Number.isFinite(v) ? nf(d).format(v) : '—');
  const pct = (v, d = 2) => (Number.isFinite(v) ? nf(d).format(v * 100) + '%' : '—');
  const num = (id) => {
    const raw = document.getElementById(id).value.trim();
    return raw === '' ? null : Number(raw);
  };

  function addRow(date = '', residual = '1', amort = '0', coupon = '') {
    const row = document.createElement('div');
    row.className = 'schedule-row';
    row.innerHTML = `
      <input type="date" class="flow-date" aria-label="Fecha">
      <input type="number" step="0.0001" min="0" max="1" class="flow-residual" aria-label="Residual">
      <input type="number" step="0.0001" min="0" max="1" class="flow-amort" aria-label="Amortización">
      <input type="number" step="0.0001" class="flow-coupon" placeholder="General" aria-label="Cupón (%)">
      <button type="button" class="mini-btn" aria-label="Eliminar fila">×</button>`;
    row.querySelector('.flow-date').value = date;
    row.querySelector('.flow-residual').value = residual;
    row.querySelector('.flow-amort').value = amort;
    row.querySelector('.flow-coupon').value = coupon;
    row.querySelector('.mini-btn').addEventListener('click', () => row.remove());
    rowsBox.appendChild(row);
  }

  // Ejemplo: bono semestral al 8%, que amortiza en dos cuotas del 50%.
  function loadExample() {
    document.getElementById('faceValue').value = 100;
    document.getElementById('couponRate').value = 8;
    document.getElementById('frequency').value = 2;
    document.getElementById('settlementDate').value = '2026-09-01';
    document.getElementById('dayCount').value = '30/360';
    document.getElementById('nominalAmount').value = 5000;
    document.getElementById('ytm').value = 9;
    document.getElementById('cleanPrice').value = '';
    document.getElementById('dirtyPrice').value = '';
    rowsBox.innerHTML = '';
    addRow('2026-12-01', '1', '0');
    addRow('2027-06-01', '1', '0');
    addRow('2027-12-01', '1', '0.5');
    addRow('2028-06-01', '0.5', '0.5');
  }

  function readSchedule() {
    return [...rowsBox.querySelectorAll('.schedule-row')]
      .map((r) => ({
        date: r.querySelector('.flow-date').value,
        residual: Number(r.querySelector('.flow-residual').value || 0),
        amort: Number(r.querySelector('.flow-amort').value || 0),
        coupon: r.querySelector('.flow-coupon').value === '' ? null : Number(r.querySelector('.flow-coupon').value) / 100,
      }))
      .filter((r) => r.date);
  }

  const card = (label, value, main = false) =>
    `<article class="result-card${main ? ' result-main' : ''}"><span>${label}</span><strong>${value}</strong></article>`;

  const table = (head, rows) =>
    `<div class="table-wrap"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;

  function calculate() {
    errorBox.textContent = '';
    const face = num('faceValue');
    const ytmPct = num('ytm');
    const result = BM.valueBond({
      face,
      couponRate: (num('couponRate') || 0) / 100,
      frequency: num('frequency'),
      settlement: document.getElementById('settlementDate').value,
      convention: document.getElementById('dayCount').value,
      schedule: readSchedule(),
      ytm: ytmPct == null ? null : ytmPct / 100,
      cleanPrice: num('cleanPrice'),
      dirtyPrice: num('dirtyPrice'),
    });

    const nominal = num('nominalAmount') || face;
    document.getElementById('resultsPanel').hidden = false;

    document.getElementById('bondResults').innerHTML =
      card('TIR efectiva anual', pct(result.ytm), true) +
      card('Precio sucio', fmt(result.dirtyPrice)) +
      card('Precio limpio', fmt(result.cleanPrice)) +
      card('Intereses corridos', fmt(result.accruedInterest, 4)) +
      card('Valor técnico', fmt(result.technicalValue)) +
      card('Paridad', pct(result.parity)) +
      card('Duration Macaulay (años)', fmt(result.macaulay)) +
      card('Duration modificada', fmt(result.modified)) +
      card('Convexidad', fmt(result.convexity)) +
      card('Valor de la posición', fmt((result.dirtyPrice / face) * nominal));

    document.getElementById('flowResults').innerHTML = table(
      ['Fecha', 'Años', 'Cupón (%)', 'Interés', 'Amortización', 'Flujo total', 'Valor presente'],
      result.flows.map((f) => `<tr><td>${f.date}</td><td>${fmt(f.t, 3)}</td><td>${pct(f.coupon)}</td><td>${fmt(f.interest)}</td><td>${fmt(f.principal)}</td><td>${fmt(f.flow)}</td><td>${fmt(f.pv)}</td></tr>`)
    );

    document.getElementById('sensitivityResults').innerHTML = table(
      ['Shock de tasa', 'TIR', 'Precio sucio', 'Variación', 'Aprox. duration + convexidad'],
      BM.sensitivity(result.flows, result.ytm).map((s) =>
        `<tr class="${s.shock === 0 ? 'actual-row' : ''}"><td>${s.shock > 0 ? '+' : ''}${fmt(s.shock * 100, 0)} pp</td><td>${pct(s.ytm)}</td><td>${fmt(s.price)}</td><td>${pct(s.change)}</td><td>${pct(s.approxChange)}</td></tr>`)
    );

    const spread = BM.bidAskSpread(num('bidPrice'), num('askPrice'));
    const volume = num('volume');
    document.getElementById('liquidityResults').innerHTML =
      card('Volumen', volume ? fmt(volume, 0) : 'Sin dato') +
      card('Spread bid/ask', spread == null ? 'Sin dato' : pct(spread)) +
      card('Liquidez (según spread)', spread == null ? 'No calculada' : spread < 0.01 ? 'Alta' : spread < 0.03 ? 'Media' : 'Baja');

    document.getElementById('resultsPanel').scrollIntoView({ behavior: 'smooth' });
  }

  document.getElementById('addScheduleRow').addEventListener('click', () => addRow());
  document.getElementById('loadExample').addEventListener('click', loadExample);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    try {
      calculate();
    } catch (err) {
      errorBox.textContent = err.message;
    }
  });

  loadExample();
});
