export type QuoteLine = { quantity: number; unitPrice: number; discountPct: number; taxRate: number };

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Total de un renglón con descuento, sin impuestos. */
export const lineNet = (l: QuoteLine) => {
  const gross = round(l.quantity * l.unitPrice);
  return round(gross - round((gross * l.discountPct) / 100));
};

export function quoteTotals(lines: QuoteLine[]) {
  let subtotal = 0;
  let discount = 0;
  let tax = 0;
  for (const l of lines) {
    const gross = round(l.quantity * l.unitPrice);
    const net = lineNet(l);
    subtotal += gross;
    discount += gross - net;
    tax += round((net * l.taxRate) / 100);
  }
  subtotal = round(subtotal);
  discount = round(discount);
  tax = round(tax);
  return { subtotal, discount, tax, total: round(subtotal - discount + tax) };
}
