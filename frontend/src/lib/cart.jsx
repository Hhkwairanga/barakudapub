import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'

const CartContext = createContext(null)
const KEY = 'barakuda-cart-v2'

export function CartProvider({ children }) {
  const [lines, setLines] = useState(() => {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]').filter(l => l && l.id && l.quantity > 0) } catch { return [] }
  })
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(lines)) } catch {} }, [lines])

  const value = useMemo(() => ({
    lines,
    add(item, qty = 1) {
      setLines(ls => {
        const found = ls.find(l => l.id === item.id)
        if (found) return ls.map(l => l.id === item.id ? { ...l, quantity: Math.min(50, l.quantity + qty) } : l)
        return [...ls, { id: item.id, name: item.name, price: item.price, effective_price: item.effective_price, thumbnail: item.thumbnail, quantity: qty }]
      })
    },
    setQty(id, qty) {
      setLines(ls => qty <= 0 ? ls.filter(l => l.id !== id) : ls.map(l => l.id === id ? { ...l, quantity: Math.min(50, qty) } : l))
    },
    /** Refresh prices/availability from the latest menu; drops dishes that are gone. */
    sync(menuItems) {
      const byId = new Map(menuItems.map(i => [i.id, i]))
      setLines(ls => ls.filter(l => byId.get(l.id)?.orderable).map(l => {
        const m = byId.get(l.id)
        return { ...l, name: m.name, price: m.price, effective_price: m.effective_price, thumbnail: m.thumbnail }
      }))
    },
    clear() { setLines([]) },
    qtyOf(id) { return lines.find(l => l.id === id)?.quantity || 0 },
  }), [lines])
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export const useCart = () => useContext(CartContext)
