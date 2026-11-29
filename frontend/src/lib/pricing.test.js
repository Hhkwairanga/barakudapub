import { describe, expect, it } from 'vitest'
import { cartTotals, discountLabel, naira } from './pricing'

describe('cartTotals', () => {
  it('applies discounts before VAT, like the backend', () => {
    const t = cartTotals([
      { price: '3000', effective_price: '3000', quantity: 2 },
      { price: '5000', effective_price: '4500', quantity: 1 },
    ], '7.5')
    expect(t).toEqual({ gross: 11000, discount: 500, subtotal: 10500, vat: 787.5, total: 11287.5, count: 3 })
  })
  it('handles an empty cart', () => {
    expect(cartTotals([]).total).toBe(0)
  })
})

describe('labels', () => {
  it('formats naira and discounts', () => {
    expect(naira(1500)).toBe('₦1,500')
    expect(discountLabel({ discount_active: true, discount_type: 'PERCENT', discount_value: '10.00' })).toBe('10% off')
    expect(discountLabel({ discount_active: true, discount_type: 'FIXED', discount_amount: '500.00' })).toBe('₦500 off')
    expect(discountLabel({ discount_active: false })).toBe('')
  })
})
