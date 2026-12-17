/**
 * bond-math.js
 * Funciones puras de valuación de bonos: flujos, precio, TIR, intereses corridos,
 * duration, convexidad y sensibilidad. No dependen del DOM, por lo que se usan
 * tanto en el navegador como en los tests de Node.
 *
 * Convenciones:
 *  - Las fechas son strings ISO "AAAA-MM-DD".
 *  - Residual y amortización se expresan como proporción del valor nominal (0.25 = 25%).
 *  - La TIR es efectiva anual y descuenta cada flujo como CF / (1 + y)^t,
 *    con t en años según la convención de días elegida.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BondMath = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MS_PER_DAY = 24 * 3600 * 1000;

  function parseDate(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) throw new Error(`Fecha inválida: "${iso}"`);
    const [y, m, d] = iso.split('-').map(Number);
    return { y, m, d, time: Date.UTC(y, m - 1, d) };
  }

  function toIso(time) {
    return new Date(time).toISOString().slice(0, 10);
  }

  /** Fracción de año entre dos fechas según la convención de días. */
  function yearFraction(startIso, endIso, convention = 'ACT/365') {
    const a = parseDate(startIso);
    const b = parseDate(endIso);
    switch (convention) {
      case 'ACT/365':
        return (b.time - a.time) / MS_PER_DAY / 365;
      case 'ACT/360':
        return (b.time - a.time) / MS_PER_DAY / 360;
      case '30/360': {
        // 30/360 US (Bond Basis)
        let d1 = a.d;
        let d2 = b.d;
        if (d1 === 31) d1 = 30;
        if (d2 === 31 && d1 === 30) d2 = 30;
        return ((b.y - a.y) * 360 + (b.m - a.m) * 30 + (d2 - d1)) / 360;
      }
      default:
        throw new Error(`Convención de días no soportada: ${convention}`);
    }
  }

  /** Resta meses a una fecha ISO, ajustando al último día del mes si hace falta. */
  function addMonths(iso, months) {
    const { y, m, d } = parseDate(iso);
    const target = new Date(Date.UTC(y, m - 1 + months, 1));
    const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    target.setUTCDate(Math.min(d, lastDay));
    return toIso(target.getTime());
  }

  /**
   * Arma el cronograma de flujos.
   * @param {object} bond { face, couponRate (decimal), frequency, schedule: [{date, residual, amort, coupon?}] }
   *   - residual: proporción del nominal vigente durante el período que termina en `date`
   *     (sobre ella se calcula el cupón).
   *   - amort: proporción del nominal original que se amortiza en `date`.
   *   - coupon: tasa anual (decimal) específica de ese período; si falta, usa couponRate (step-up).
   */
  function buildCashflows(bond) {
    const { face, couponRate, frequency, schedule } = bond;
    if (!(face > 0)) throw new Error('El valor nominal tiene que ser mayor a cero.');
    if (!(frequency >= 1)) throw new Error('La frecuencia anual tiene que ser al menos 1.');
    return schedule
      .map((row) => {
        const residual = Number(row.residual);
        const amort = Number(row.amort) || 0;
        const coupon = row.coupon === undefined || row.coupon === null || row.coupon === '' ? couponRate : Number(row.coupon);
        if (residual < 0 || residual > 1) throw new Error(`Residual fuera de rango en ${row.date}: usá valores entre 0 y 1.`);
        if (amort < 0 || amort > 1) throw new Error(`Amortización fuera de rango en ${row.date}: usá valores entre 0 y 1.`);
        const interest = face * residual * coupon / frequency;
        const principal = face * amort;
        return { date: row.date, residual, amort, coupon, interest, principal, flow: interest + principal };
      })
      .sort((x, y) => parseDate(x.date).time - parseDate(y.date).time);
  }

  /**
   * Intereses corridos al día de liquidación: proporción del cupón del período en curso
   * devengada desde la última fecha de pago (o la fecha teórica de inicio del período).
   */
  function accruedInterest(cashflows, settlement, frequency, convention) {
    const s = parseDate(settlement).time;
    const idx = cashflows.findIndex((c) => parseDate(c.date).time > s);
    if (idx === -1) return { accrued: 0, previousDate: null, nextDate: null, outstanding: 0 };
    const next = cashflows[idx];
    const previousDate = idx > 0 ? cashflows[idx - 1].date : addMonths(next.date, -Math.round(12 / frequency));
    const period = yearFraction(previousDate, next.date, convention);
    const elapsed = Math.max(0, Math.min(yearFraction(previousDate, settlement, convention), period));
    const accrued = period > 0 ? next.interest * (elapsed / period) : 0;
    return { accrued, previousDate, nextDate: next.date, outstanding: next.residual };
  }

  /** Flujos futuros (posteriores a la liquidación) con su plazo en años. */
  function futureFlows(cashflows, settlement, convention) {
    return cashflows
      .map((c) => ({ ...c, t: yearFraction(settlement, c.date, convention) }))
      .filter((c) => c.t > 0 && c.flow > 0);
  }

  /** Precio sucio (valor presente de los flujos futuros) para una TIR efectiva anual. */
  function priceFromYield(flows, y) {
    if (y <= -1) throw new Error('La TIR tiene que ser mayor a -100%.');
    return flows.reduce((sum, f) => sum + f.flow / Math.pow(1 + y, f.t), 0);
  }

  /** TIR que iguala el precio sucio objetivo (bisección; el precio es decreciente en la tasa). */
  function yieldFromPrice(flows, targetPrice, { lo = -0.99, hi = 10, tol = 1e-10, maxIter = 200 } = {}) {
    if (!(targetPrice > 0)) throw new Error('El precio tiene que ser mayor a cero.');
    const pLo = priceFromYield(flows, lo);
    const pHi = priceFromYield(flows, hi);
    if (targetPrice > pLo || targetPrice < pHi) {
      throw new Error('No hay una TIR entre -99% y 1000% que explique ese precio. Revisá el precio y los flujos.');
    }
    for (let i = 0; i < maxIter; i++) {
      const mid = (lo + hi) / 2;
      if (priceFromYield(flows, mid) > targetPrice) lo = mid; else hi = mid;
      if (hi - lo < tol) break;
    }
    return (lo + hi) / 2;
  }

  /** Duration de Macaulay, duration modificada y convexidad (en años). */
  function riskMeasures(flows, y) {
    const price = priceFromYield(flows, y);
    let macaulayNum = 0;
    let convexityNum = 0;
    for (const f of flows) {
      const pv = f.flow / Math.pow(1 + y, f.t);
      macaulayNum += f.t * pv;
      convexityNum += f.t * (f.t + 1) * pv;
    }
    const macaulay = macaulayNum / price;
    return {
      macaulay,
      modified: macaulay / (1 + y),
      convexity: convexityNum / (price * Math.pow(1 + y, 2)),
    };
  }

  /**
   * Valuación completa. Recibe TIR, precio limpio o precio sucio (en ese orden de prioridad inverso:
   * si hay precio sucio se usa ese; si no, precio limpio; si no, la TIR).
   * Los precios se expresan cada `face` de valor nominal.
   */
  function valueBond(input) {
    const { face, couponRate, frequency, settlement, convention = 'ACT/365', schedule } = input;
    const cashflows = buildCashflows({ face, couponRate, frequency, schedule });
    const flows = futureFlows(cashflows, settlement, convention);
    if (!flows.length) throw new Error('Cargá al menos un flujo con fecha posterior a la liquidación.');

    const ai = accruedInterest(cashflows, settlement, frequency, convention);
    let ytm;
    let dirty;
    if (input.dirtyPrice != null) {
      dirty = input.dirtyPrice;
      ytm = yieldFromPrice(flows, dirty);
    } else if (input.cleanPrice != null) {
      dirty = input.cleanPrice + ai.accrued;
      ytm = yieldFromPrice(flows, dirty);
    } else if (input.ytm != null) {
      ytm = input.ytm;
      dirty = priceFromYield(flows, ytm);
    } else {
      throw new Error('Ingresá una TIR, un precio limpio o un precio sucio.');
    }

    const clean = dirty - ai.accrued;
    const technicalValue = face * ai.outstanding + ai.accrued; // valor técnico = residual + intereses corridos
    const risk = riskMeasures(flows, ytm);
    const pvFlows = flows.map((f) => ({ ...f, pv: f.flow / Math.pow(1 + ytm, f.t) }));

    return {
      ytm,
      dirtyPrice: dirty,
      cleanPrice: clean,
      accruedInterest: ai.accrued,
      previousCouponDate: ai.previousDate,
      nextCouponDate: ai.nextDate,
      technicalValue,
      parity: technicalValue > 0 ? dirty / technicalValue : NaN,
      ...risk,
      flows: pvFlows,
    };
  }

  /** Precio ante shocks paralelos de tasa, comparado con la aproximación duration + convexidad. */
  function sensitivity(flows, y, shocks = [-0.02, -0.01, 0, 0.01, 0.02]) {
    const p0 = priceFromYield(flows, y);
    const { modified, convexity } = riskMeasures(flows, y);
    return shocks.map((dy) => {
      const price = priceFromYield(flows, y + dy);
      return {
        shock: dy,
        ytm: y + dy,
        price,
        change: price / p0 - 1,
        approxChange: -modified * dy + 0.5 * convexity * dy * dy,
      };
    });
  }

  /** Spread bid/ask relativo al punto medio. */
  function bidAskSpread(bid, ask) {
    if (!(bid > 0) || !(ask > 0) || ask < bid) return null;
    return (ask - bid) / ((ask + bid) / 2);
  }

  return {
    yearFraction,
    addMonths,
    buildCashflows,
    accruedInterest,
    futureFlows,
    priceFromYield,
    yieldFromPrice,
    riskMeasures,
    valueBond,
    sensitivity,
    bidAskSpread,
  };
});
