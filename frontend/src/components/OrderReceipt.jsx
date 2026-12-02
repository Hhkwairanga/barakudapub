import React, { useRef, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Modal, Icon } from './ui'

export const canPrintReceipt = order => order?.status === 'COMPLETED' && order.sale?.payment_status === 'PAID'
const money = value => `NGN ${Number(value ?? 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const date = value => value ? new Date(value).toLocaleString('en-GB', { timeZone: 'Africa/Lagos', dateStyle: 'medium', timeStyle: 'short' }) : '—'

function Receipt({ order }) {
  const sale = order.sale
  return <article className="receipt">
    <header><h1>BARAKUDA PUB</h1><p>National Stadium Abuja<br />Behind Lawn Tennis Court</p><p>0803 417 9350 / 0803 442 4069</p><h2>PAYMENT RECEIPT</h2><strong>PAID</strong></header>
    <section className="details">
      <p><b>Order:</b> {order.code}</p><p><b>Receipt:</b> {sale.id}</p>
      <p><b>Paid:</b> {date(sale.paid_at)} (WAT)</p>
      <p><b>Customer:</b> {order.customer_name}</p>
      <p><b>Service:</b> {order.order_type === 'DINE_IN' ? `Dine-in · Table ${order.table_number}` : 'Takeaway'}</p>
    </section>
    <table><thead><tr><th>Item / Qty × Price</th><th>Amount</th></tr></thead><tbody>
      {order.items.map(item => <tr key={item.id}><td><b>{item.name}</b><br /><span>{item.quantity} × {money(item.unit_price)}</span></td><td>{money(item.line_total)}</td></tr>)}
    </tbody></table>
    <section className="totals">
      {Number(sale.discount_total) > 0 && <><p><span>Before discount</span><span>{money(sale.gross_amount)}</span></p><p><span>Discount</span><span>−{money(sale.discount_total)}</span></p></>}
      <p><span>Subtotal</span><span>{money(sale.subtotal)}</span></p>
      <p><span>VAT ({Number(sale.vat_rate)}%)</span><span>{money(sale.vat_amount)}</span></p>
      <p className="grand-total"><b>TOTAL</b><b>{money(sale.total)}</b></p>
    </section>
    <section className="details"><p><b>Payment:</b> {sale.payment_method_display || sale.payment_method}</p>
      {sale.payment_method === 'CASH' && <><p><b>Cash received:</b> {money(sale.amount_tendered)}</p><p><b>Change:</b> {money(sale.change_due)}</p></>}
      {sale.payment_reference && <p><b>Reference:</b> {sale.payment_reference}</p>}
      {sale.confirmed_by_name && <p><b>Cashier:</b> {sale.confirmed_by_name}</p>}
    </section>
    <footer><b>Thank you for dining with us!</b><p>Please keep this receipt.<br />@barakudapub1</p><small>Powered by<br />Sahab Technology Integrated Limited<br />sahaabs.com</small></footer>
  </article>
}

export function receiptDocument(order) {
  if (!canPrintReceipt(order)) throw new Error('Receipts require a completed, paid order.')
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Barakuda Pub receipt</title>' +
    `<style id="receipt-page">@page{size:80mm 200mm;margin:0}</style><style>
    *{box-sizing:border-box}html,body{margin:0;padding:0;background:white;color:black}
    body{width:80mm;font:11px/1.45 'Courier New',monospace}
    .receipt{width:80mm;padding:5mm 4mm;overflow-wrap:anywhere}
    header,footer{text-align:center}h1{font-size:20px;letter-spacing:1px;margin:0 0 5px}h2{font-size:13px;margin:12px 0 4px}
    p{margin:4px 0}section,table{border-top:1px dashed black;margin-top:12px;padding-top:9px}
    table{border-collapse:collapse;width:100%;table-layout:fixed}th{text-align:left;padding:7px 0;border-bottom:1px dashed black}
    th:last-child,td:last-child{text-align:right;width:36%;padding-left:6px}td{padding:7px 0;vertical-align:top}td span{font-size:10px}
    .totals p{display:flex;justify-content:space-between;gap:8px}.totals p span:last-child,.totals p b:last-child{text-align:right}
    .grand-total{font-size:14px;border-top:1px dashed black;padding-top:7px;margin-top:8px}
    footer{border-top:1px dashed black;margin-top:12px;padding-top:12px}small{font-size:9px}
    @media print{tr,.details p,.totals p,header,footer{break-inside:avoid}body{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
    </style></head><body>` + renderToStaticMarkup(<Receipt order={order} />) + '</body></html>'
}

export default function OrderReceipt({ order, onClose }) {
  const frame = useRef(null)
  const [height, setHeight] = useState(200)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const onLoad = () => {
    const doc = frame.current?.contentDocument
    const paper = doc?.querySelector('.receipt')
    if (!paper) return
    const pixels = Math.ceil(paper.getBoundingClientRect().height)
    setHeight(pixels + 2)
    doc.getElementById('receipt-page').textContent = `@page{size:80mm ${Math.ceil(pixels * 25.4 / 96) + 2}mm;margin:0}`
    setReady(true)
  }
  const print = () => {
    try { frame.current.contentWindow.focus(); frame.current.contentWindow.print() }
    catch { setError('Printing could not open. Please try in your device’s main browser.') }
  }
  return <Modal title={`Receipt · ${order.code}`} onClose={onClose} footer={<>
    <button className="btn-ghost" onClick={onClose}>Close</button>
    <button className="btn-primary" disabled={!ready} onClick={print}><Icon name="receipt" className="size-4" />Print receipt</button>
  </>}>
    <p className="mb-4 text-xs text-muted">80 mm POS receipt. Select 80 mm paper, 100% scale, no margins, and turn off browser headers and footers in the print dialog.</p>
    {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
    <div className="receipt-preview-scroll">
      <iframe ref={frame} title={`Receipt preview for ${order.code}`} sandbox="allow-same-origin allow-modals"
        srcDoc={receiptDocument(order)} onLoad={onLoad} style={{ width: '80mm', height }} className="receipt-preview-frame" />
    </div>
  </Modal>
}
