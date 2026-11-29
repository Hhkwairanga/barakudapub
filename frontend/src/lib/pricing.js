const nf = new Intl.NumberFormat('en-NG', { maximumFractionDigits: 2 })

export const naira = (v) => `₦${nf.format(Number(v || 0))}`

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100

/** Cart totals mirroring the backend: VAT applied to the discounted subtotal. */
export function cartTotals(lines, vatRate = 7.5) {
  let gross = 0
  let subtotal = 0
  for (const l of lines) {
    gross += Number(l.price) * l.quantity
    subtotal += Number(l.effective_price) * l.quantity
  }
  const vat = round2((subtotal * Number(vatRate)) / 100)
  return {
    gross: round2(gross),
    discount: round2(gross - subtotal),
    subtotal: round2(subtotal),
    vat,
    total: round2(subtotal + vat),
    count: lines.reduce((a, l) => a + l.quantity, 0),
  }
}

export function discountLabel(item) {
  if (!item?.discount_active) return ''
  if (item.discount_type === 'PERCENT') return `${Number(item.discount_value)}% off`
  return `${naira(item.discount_amount)} off`
}
