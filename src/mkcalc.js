// Supermarket pricing shared by the till (browser) and the server. The server always recomputes a sale from its own product prices, so a changed
// browser cannot change a price. Prices include VAT, as on a shelf label. VAT classes: S standard rate, Z zero rated, E exempt.
export const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
export const VATC = { S: 'Standard rated', Z: 'Zero rated', E: 'Exempt' };
export const TENDERS = { cash: 'Cash', mpesa: 'M-Pesa', card: 'Card', credit: 'On account', points: 'Loyalty points' };
export const rateOf = (cls, cfg) => (cls === 'S' ? Number((cfg && cfg.vatRate) != null ? cfg.vatRate : 16) : 0);

// best promotion for a product on a day
export function promoFor(p, promos, day) {
  let best = null, bestV = 0;
  (promos || []).forEach((x) => {
    if (x.active === false || (x.from && day < x.from) || (x.to && day > x.to)) return;
    if (!((x.ps || []).includes(p.id) || (x.cats || []).includes(p.cat))) return;
    const per = x.kind === 'amount' ? Number(x.value) : r2(p.price * Number(x.value) / 100);
    if (per > bestV) { bestV = per; best = x; }
  });
  return best ? { id: best.id, name: best.name, per: Math.min(bestV, p.price) } : null;
}

// lines: [{p, qty, disc}] disc = manual percent. prods: {id: product}. Returns priced lines and totals.
export function priceLines(prods, lines, promos, cfg, day, maxDisc) {
  const out = [], by = { S: { gross: 0, vat: 0 }, Z: { gross: 0, vat: 0 }, E: { gross: 0, vat: 0 } };
  let sub = 0, discount = 0, total = 0, vat = 0, cost = 0;
  for (const l of lines) {
    const p = prods[l.p]; if (!p) throw new Error('A product on the sale no longer exists.');
    if (p.active === false) throw new Error(p.name + ' is switched off and cannot be sold.');
    const qty = Number(l.qty); if (!(qty > 0) || qty > 100000) throw new Error('Check the quantity of ' + p.name + '.');
    if (!p.dec && Math.abs(qty - Math.round(qty)) > 1e-9) throw new Error(p.name + ' is sold in whole units.');
    const dpc = Math.max(0, Math.min(100, Number(l.disc) || 0)); if (dpc > (maxDisc == null ? 0 : maxDisc) + 1e-9) throw new Error('You may give at most ' + (maxDisc || 0) + '% discount.');
    const gross = r2(qty * p.price), pr = promoFor(p, promos, day), promoAmt = pr ? Math.min(gross, r2(pr.per * qty)) : 0;
    const dsc = r2(promoAmt + (gross - promoAmt) * dpc / 100), net = r2(gross - dsc), rate = rateOf(p.vat, cfg), vt = rate ? r2(net * rate / (100 + rate)) : 0, c = r2(qty * (p.cost || 0));
    out.push({ p: p.id, name: p.name, sku: p.sku || '', unit: p.unit || 'pc', qty, price: p.price, vat: p.vat || 'S', rate, disc: dpc, promo: pr ? pr.name : '', gross, dsc, net, vatAmt: vt, cost: c });
    sub += gross; discount += dsc; total += net; vat += vt; cost += c; const k = by[p.vat || 'S']; k.gross += net; k.vat += vt;
  }
  Object.keys(by).forEach((k) => { by[k].gross = r2(by[k].gross); by[k].vat = r2(by[k].vat); });
  return { lines: out, sub: r2(sub), discount: r2(discount), total: r2(total), vat: r2(vat), exvat: r2(total - vat), cost: r2(cost), byClass: by };
}

// cash-up arithmetic for a shift: float + cash taken (net of change) + payments received on account, against what was counted
export function cashUp(t, float, counted) {
  const expected = r2(float + t.cash + t.cpCash);
  return { expected, variance: r2(counted - expected) };
}
export const loyaltyEarn = (paid, cfg) => (cfg && cfg.earnPer > 0 ? Math.floor(paid / cfg.earnPer) : 0);
