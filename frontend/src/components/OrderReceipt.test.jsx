import { describe, expect, it } from 'vitest'
import { canPrintReceipt, receiptDocument } from './OrderReceipt'
const order = {
  code: 'BK-TEST01', status: 'COMPLETED', customer_name: '<script>alert(1)</script>',
  order_type: 'DINE_IN', table_number: '3',
  items: [{ id: 1, name: 'Rice & chicken', quantity: 2, unit_price: '4500', line_total: '9000' }],
  sale: { id: 12, payment_status: 'PAID', gross_amount: '10000', discount_total: '1000', subtotal: '9000',
    vat_rate: '7.5', vat_amount: '675', total: '9675', payment_method: 'CASH', amount_tendered: '10000',
    change_due: '325', paid_at: '2026-11-30T12:00:00Z' },
}
describe('completed order receipts', () => {
  it('allows only completed paid orders', () => {
    expect(canPrintReceipt(order)).toBe(true)
    for (const status of ['PLACED', 'READY', 'CANCELLED']) expect(canPrintReceipt({ ...order, status })).toBe(false)
    expect(() => receiptDocument({ ...order, sale: { payment_status: 'PENDING' } })).toThrow()
  })
  it('prints stored sale amounts, VAT, discount, tendered cash and change', () => {
    const html = receiptDocument(order)
    for (const amount of ['10,000.00', '1,000.00', '9,000.00', '675.00', '9,675.00', '325.00']) expect(html).toContain(amount)
    expect(html).toContain('VAT (7.5%)')
    expect(html).toContain('13:00')
    expect(html).toContain('size:80mm')
  })
  it('escapes customer text and omits cash fields on POS receipts', () => {
    const html = receiptDocument({ ...order, sale: { ...order.sale, payment_method: 'POS', payment_reference: '<img src=x onerror=alert(1)>' } })
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('Cash received')
    expect(html).not.toContain('Change:')
  })
})
