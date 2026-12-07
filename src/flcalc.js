// Petrol station arithmetic shared by the browser and the server: meter readings to litres, litres to money, VAT in pump prices.
// Pump prices include VAT. Litres are kept to 3 decimals, money to 2.
export const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
export const r3 = (x) => Math.round((Number(x) + Number.EPSILON) * 1000) / 1000;
export const vatOf = (gross, rate) => (rate ? r2(gross * rate / (100 + rate)) : 0);

// noz: [{id,name,prod,open,price,vat}] close/ret: {nozzleId: number}. Returns rows and totals; throws Error with a plain message.
export function tally(noz, close, ret, vatRate) {
  const rows = [], byProd = {}; let litres = 0, amt = 0, vat = 0;
  for (const n of noz) {
    const c = Number(close && close[n.id]); if (close == null || close[n.id] === '' || close[n.id] == null || !Number.isFinite(c)) throw new Error('Enter the closing reading of ' + n.name + '.');
    if (c < n.open - 1e-9) throw new Error(n.name + ': the closing reading is lower than the opening reading (' + n.open + ').');
    const disp = r3(c - n.open), r = Number(ret && ret[n.id]) || 0;
    if (r < 0 || r > disp + 1e-9) throw new Error(n.name + ': litres returned to the tank cannot be more than the litres dispensed.');
    const net = r3(disp - r), a = r2(net * n.price), v = n.vat === 'S' ? vatOf(a, vatRate) : 0;
    rows.push({ id: n.id, name: n.name, prod: n.prod, tank: n.tank, open: n.open, close: c, disp, ret: r, net, price: n.price, amt: a, vat: v });
    litres += net; amt += a; vat += v; const b = byProd[n.prod] = byProd[n.prod] || { litres: 0, amt: 0, vat: 0 }; b.litres += net; b.amt += a; b.vat += v;
  }
  Object.values(byProd).forEach((b) => { b.litres = r3(b.litres); b.amt = r2(b.amt); b.vat = r2(b.vat); });
  return { rows, litres: r3(litres), amt: r2(amt), vat: r2(vat), exvat: r2(amt - vat), byProd };
}
// cash that should be handed in: what the pumps sold, less credit, M-Pesa and card
export const expectedCash = (t, credit, mpesa, card) => r2(t.amt - credit - mpesa - card);
