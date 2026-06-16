import { useState, useEffect, useMemo, useRef } from 'react'
import axios from 'axios'
import {
  ShoppingCart, Plus, Minus, Trash2, CreditCard, Banknote,
  QrCode, CheckCircle2, Package, History, Settings, LayoutDashboard,
  LogOut, Lock, Search, AlertTriangle, RefreshCcw, Save, Users,
  UserPlus, UserMinus, Image as ImageIcon, XCircle, ChevronRight,
  X, AlertCircle
} from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'

const hostname = window.location.hostname || '127.0.0.1'
const API_URL = `http://${hostname}:8000`

interface User { id: number; username: string; dni: string; role: 'admin' | 'vendedor'; is_active: boolean; }
interface Product { id: number; name: string; price: number; stock: number; min_stock: number; category_id: number; image_url?: string; barcode?: string; }
interface Category { id: number; name: string; color: string; icon?: string; }
interface CartItem { product: Product; quantity: number; }
interface CashSession { id: number; user_id?: number; is_open: boolean; opening_balance: number; closing_balance?: number | null; opened_at: string; closed_at?: string | null; }
interface SaleItem { product_id: number; product_name?: string | null; quantity: number; price_at_sale: number; }
interface Sale { id: number; cash_session_id: number; total: number; amount_cash?: number; amount_digital?: number; created_at: string; payment_method: string; is_voided: boolean; void_reason?: string; user_name?: string; items: SaleItem[]; }
interface CashMovement { id: number; cash_session_id: number; user_id: number; movement_type: 'withdrawal' | 'deposit'; amount: number; note?: string | null; created_at: string; }
interface CashReportTotals {
  sales_total: number
  cash_sales_total: number
  digital_sales_total: number
  by_method_total: Record<string, number>
  withdrawals_total: number
  deposits_total: number
  expected_cash: number
  closing_cash: number | null
  difference: number | null
}
interface CashReport { session: CashSession; sales: Sale[]; movements: CashMovement[]; totals: CashReportTotals; }
interface Config { business_name: string; ruc: string; address: string; currency: string; auto_print: boolean; }

function VoidModal({ onConfirm, onCancel }: { onConfirm: (reason: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState('')
  return (
    <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-md flex items-center justify-center p-6 z-[200]">
      <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-white rounded-[2rem] w-full max-w-sm shadow-2xl p-8 space-y-6">
        <h3 className="text-xl font-black text-slate-900">Motivo de anulación</h3>
        <textarea
          autoFocus
          className="w-full px-4 py-3 bg-slate-100 rounded-xl font-bold text-blue-900 resize-none h-24 focus:outline-none focus:ring-4 focus:ring-blue-100"
          placeholder="Escribe el motivo..."
          value={reason}
          onChange={e => setReason(e.target.value)}
        />
        <div className="flex gap-3">
          <button onClick={onCancel} className="flex-1 py-3 rounded-2xl bg-slate-100 font-black text-slate-600 hover:bg-slate-200 transition-all">CANCELAR</button>
          <button
            disabled={!reason.trim()}
            onClick={() => reason.trim() && onConfirm(reason.trim())}
            className="flex-1 py-3 rounded-2xl bg-red-600 font-black text-white hover:bg-red-700 transition-all disabled:opacity-40"
          >ANULAR</button>
        </div>
      </motion.div>
    </div>
  )
}

function ErrorToast({ message, onClose }: { message: string; onClose: () => void }) {
  useEffect(() => { const t = setTimeout(onClose, 5000); return () => clearTimeout(t) }, [onClose])
  return (
    <motion.div
      initial={{ opacity: 0, y: 50 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 50 }}
      className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-red-600 text-white px-6 py-4 rounded-2xl shadow-2xl z-[300] flex items-center gap-3 font-bold max-w-sm"
    >
      <AlertCircle size={20} className="shrink-0" />
      <span className="text-sm">{message}</span>
      <button onClick={onClose} className="ml-auto"><X size={16} /></button>
    </motion.div>
  )
}

function App() {
  const [user, setUser] = useState<User | null>(() => {
    try { return JSON.parse(localStorage.getItem('kiosco_user') || 'null') }
    catch { return null }
  })
  const [token, setToken] = useState<string | null>(() => {
    try { return localStorage.getItem('kiosco_token') }
    catch { return null }
  })

  const [activeTab, setActiveTab] = useState<'pos' | 'inventory' | 'history' | 'config' | 'cash' | 'users'>('pos')
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [activeSession, setActiveSession] = useState<CashSession | null>(null)
  const [config, setConfig] = useState<Config | null>(null)
  const [sales, setSales] = useState<Sale[]>([])
  const [staff, setStaff] = useState<User[]>([])
  const [isLoading, setIsLoading] = useState(true)

  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const showError = (msg: string) => setErrorMsg(msg)

  const [showConfigSuccess, setShowConfigSuccess] = useState(false)

  const [openingBalance, setOpeningBalance] = useState('')
  const [closingBalance, setClosingBalance] = useState('')
  const [cashReport, setCashReport] = useState<CashReport | null>(null)
  const [movementType, setMovementType] = useState<'withdrawal' | 'deposit'>('withdrawal')
  const [movementAmount, setMovementAmount] = useState('')
  const [movementNote, setMovementNote] = useState('')

  const [cart, setCart] = useState<CartItem[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState<number | null>(null)
  const [showPayment, setShowPayment] = useState(false)
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<'efectivo' | 'tarjeta' | 'qr' | 'mixto' | null>(null)
  const [cashReceived, setCashReceived] = useState('')
  const [mixedCashPart, setMixedCashPart] = useState('')
  const [mixedSecondMethod, setMixedSecondMethod] = useState<'tarjeta' | 'qr'>('qr')
  const [showPaymentCartSummary, setShowPaymentCartSummary] = useState(false)
  const [saleSuccess, setSaleSuccess] = useState(false)
  const [checkoutLoading, setCheckoutLoading] = useState(false)
  const [lastSaleTotal, setLastSaleTotal] = useState<number | null>(null)
  const [lastSaleId, setLastSaleId] = useState<number | null>(null)
  const [lastSalePaymentLabel, setLastSalePaymentLabel] = useState<string | null>(null)
  const [lastSaleChange, setLastSaleChange] = useState<number | null>(null)
  const [lastSaleItems, setLastSaleItems] = useState<Array<{ name: string; quantity: number; unitPrice: number }>>([])

  const [loginDni, setLoginDni] = useState('')
  const [loginPin, setLoginPin] = useState('')
  const [loginError, setLoginError] = useState('')
  const [loginLoading, setLoginLoading] = useState(false)

  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [showAddProduct, setShowAddProduct] = useState(false)
  const [showAddUser, setShowAddUser] = useState(false)
  const [editingUser, setEditingUser] = useState<User | null>(null)
  const [editingCategory, setEditingCategory] = useState<Category | null>(null)
  const [showAddCategory, setShowAddCategory] = useState(false)
  const [voidingSaleId, setVoidingSaleId] = useState<number | null>(null)

  const barcodeBuffer = useRef('')
  const barcodeTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (token) {
      axios.defaults.headers.common.Authorization = `Bearer ${token}`
    } else {
      delete axios.defaults.headers.common.Authorization
    }
  }, [token])

  useEffect(() => {
    if (user && !token) {
      setUser(null)
    }
  }, [user, token])

  useEffect(() => {
    const id = axios.interceptors.response.use(
      r => r,
      err => {
        if (err?.response?.status === 401) {
          try {
            localStorage.removeItem('kiosco_token')
            localStorage.removeItem('kiosco_user')
          } catch { }
          setToken(null)
          setUser(null)
          setCart([])
          setActiveTab('pos')
        }
        return Promise.reject(err)
      }
    )
    return () => axios.interceptors.response.eject(id)
  }, [])

  const resolveProductImageSrc = (imageUrl?: string) => {
    if (!imageUrl) return ''
    if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://')) {
      return `${API_URL}/image-proxy?url=${encodeURIComponent(imageUrl)}`
    }
    return `${API_URL}${imageUrl}`
  }

  const parseAmount = (value: string) => {
    const normalized = value.replace(',', '.').trim()
    const n = Number(normalized)
    return Number.isFinite(n) ? n : 0
  }

  const parseBackendDate = (value: string) => {
    const v = String(value || '').trim()
    if (!v) return new Date(0)
    if (v.includes('Z') || v.includes('+')) return new Date(v)
    return new Date(`${v}Z`)
  }

  const getPeriodRange = (period: 'day' | 'week') => {
    const now = new Date()
    if (period === 'day') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0)
      const end = new Date(start)
      end.setDate(end.getDate() + 1)
      return { start, end }
    }
    const end = now
    const start = new Date(now)
    start.setDate(start.getDate() - 7)
    return { start, end }
  }

  const saveTextFileWithPicker = async (filename: string, content: string, mime: string) => {
    const picker = (window as Window & {
      showSaveFilePicker?: (options?: {
        suggestedName?: string
        types?: Array<{
          description?: string
          accept: Record<string, string[]>
        }>
      }) => Promise<{
        createWritable: () => Promise<{
          write: (data: Blob) => Promise<void>
          close: () => Promise<void>
        }>
      }>
    }).showSaveFilePicker

    if (!picker) {
      showError('Tu navegador no permite elegir donde guardar. Usa Chrome o Edge.')
      return
    }

    try {
      const handle = await picker({
        suggestedName: filename,
        types: [
          {
            description: 'Reporte Excel',
            accept: {
              [mime]: ['.xls']
            }
          }
        ]
      })
      const writable = await handle.createWritable()
      await writable.write(new Blob([content], { type: mime }))
      await writable.close()
      showError('Excel guardado correctamente.')
    } catch (error: any) {
      if (error?.name === 'AbortError') return
      showError('No se pudo guardar el archivo Excel.')
    }
  }

  const exportSalesExcel = async (period: 'day' | 'week') => {
    const { start, end } = getPeriodRange(period)
    const currency = config?.currency ?? 'S/'
    const businessName = config?.business_name ?? 'Kiosco POS'
    const rows = sales
      .filter(s => !s.is_voided)
      .filter(s => {
        const d = parseBackendDate(s.created_at)
        return d >= start && d < end
      })
      .map(s => ({
        id: s.id,
        fecha: parseBackendDate(s.created_at).toLocaleString('es-PE'),
        metodo: s.payment_method === 'qr' ? 'Yape/QR' : (s.payment_method.startsWith('mixto') ? 'Mixto' : s.payment_method),
        total: s.total,
        efectivo: Number(s.amount_cash ?? 0),
        digital: Number(s.amount_digital ?? 0)
      }))

    const total = rows.reduce((s, r) => s + r.total, 0)
    const totalEfectivo = rows.reduce((s, r) => s + r.efectivo, 0)
    const totalDigital = rows.reduce((s, r) => s + r.digital, 0)

    const htmlRows = rows
      .map(r => `
        <tr>
          <td class="t">${r.id}</td>
          <td class="t">${r.fecha}</td>
          <td class="t">${r.metodo}</td>
          <td class="n">${r.total.toFixed(2)}</td>
          <td class="n">${r.efectivo.toFixed(2)}</td>
          <td class="n">${r.digital.toFixed(2)}</td>
        </tr>
      `)
      .join('')

    const title = period === 'day' ? 'Reporte de Ventas (Día)' : 'Reporte de Ventas (Semana)'
    const range = `${start.toLocaleString('es-PE')} → ${end.toLocaleString('es-PE')}`

    const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      body { font-family: Arial, sans-serif; }
      .title { font-size: 18px; font-weight: 800; margin: 0 0 4px 0; }
      .sub { font-size: 12px; color: #444; margin: 0 0 12px 0; }
      table { border-collapse: collapse; width: 100%; table-layout: fixed; }
      th, td { border: 1px solid #1f2937; padding: 8px 10px; font-size: 12px; vertical-align: middle; }
      th { background: #1d4ed8; color: #fff; text-align: left; font-weight: 800; }
      tr:nth-child(even) td { background: #f8fafc; }
      .n { text-align: right; }
      .t { text-align: left; }
      .summary { margin-top: 10px; width: 100%; }
      .summary td { border: 1px solid #1f2937; padding: 8px 10px; font-size: 12px; }    
      .summary .k { font-weight: 800; background: #eef2ff; }
      .summary .v { text-align: right; }
    </style>
  </head>
  <body>
    <div class="title">${businessName} · ${title}</div>
    <div class="sub">${range}</div>
    <table>
      <thead>
        <tr>
          <th style="width:70px">ID</th>
          <th style="width:200px">Fecha</th>
          <th style="width:110px">Método</th>
          <th style="width:90px;text-align:right">Total (${currency})</th>
          <th style="width:110px;text-align:right">Efectivo (${currency})</th>
          <th style="width:110px;text-align:right">Digital (${currency})</th>
        </tr>
      </thead>
      <tbody>
        ${htmlRows}
      </tbody>
    </table>
    <table class="summary">
      <tr>
        <td class="k">TOTAL VENTAS</td><td class="v">${currency}${total.toFixed(2)}</td>
        <td class="k">TOTAL EFECTIVO</td><td class="v">${currency}${totalEfectivo.toFixed(2)}</td>
        <td class="k">TOTAL DIGITAL</td><td class="v">${currency}${totalDigital.toFixed(2)}</td>
      </tr>
    </table>
  </body>
</html>`

    const stamp = new Date().toISOString().slice(0, 10)
    await saveTextFileWithPicker(`ventas_${period}_${stamp}.xls`, html, 'application/vnd.ms-excel;charset=utf-8')
  }

  const printSalesReport = (period: 'day' | 'week') => {
    const { start, end } = getPeriodRange(period)
    const currency = config?.currency ?? 'S/'
    const businessName = config?.business_name ?? 'Kiosco POS'
    const safe = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;')

    const filtered = sales
      .filter(s => !s.is_voided)
      .filter(s => {
        const d = parseBackendDate(s.created_at)
        return d >= start && d < end
      })

    const total = filtered.reduce((sum, s) => sum + s.total, 0)
    const totalCash = filtered.reduce((sum, s) => sum + Number(s.amount_cash ?? 0), 0)
    const totalDigital = filtered.reduce((sum, s) => sum + Number(s.amount_digital ?? 0), 0)
    const totalTarjeta = filtered.reduce((sum, s) => sum + (s.payment_method === 'tarjeta' ? s.total : 0), 0)
    const totalQr = filtered.reduce((sum, s) => sum + (s.payment_method === 'qr' ? s.total : 0), 0)
    const totalMixto = filtered.reduce((sum, s) => sum + (s.payment_method.startsWith('mixto') ? s.total : 0), 0)
    const totalEfectivo = filtered.reduce((sum, s) => sum + (s.payment_method === 'efectivo' ? s.total : 0), 0)
    const htmlRows = filtered
      .map(s => {
        const d = parseBackendDate(s.created_at).toLocaleString('es-PE')
        const metodo = s.payment_method === 'qr' ? 'Yape/QR' : (s.payment_method.startsWith('mixto') ? 'Mixto' : s.payment_method)
        return `<tr>
          <td class="mono">${safe(String(s.id))}</td>
          <td>${safe(d)}</td>
          <td><span class="pill ${metodo === 'Efectivo' || metodo === 'efectivo' ? 'p-green' : metodo === 'Tarjeta' || metodo === 'tarjeta' ? 'p-blue' : metodo === 'Yape/QR' ? 'p-purple' : 'p-gray'}">${safe(metodo.toUpperCase())}</span></td>
          <td class="right">${currency}${s.total.toFixed(2)}</td>
          <td class="right">${currency}${Number(s.amount_cash ?? 0).toFixed(2)}</td>
          <td class="right">${currency}${Number(s.amount_digital ?? 0).toFixed(2)}</td>
        </tr>`
      })
      .join('')

    const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Reporte Ventas</title>
    <style>
      @page { size: A4; margin: 10mm; }
      body { font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial; font-size: 12px; color: #0f172a; }
      .header { display:flex; justify-content:space-between; align-items:flex-end; border-bottom: 2px solid #0ea5e9; padding-bottom: 10px; margin-bottom: 12px; }
      .brand { font-size: 18px; font-weight: 900; letter-spacing: -0.02em; }
      .title { font-size: 14px; font-weight: 800; color:#0369a1; }
      .muted { color: #475569; margin-top: 4px; }
      .cards { display:grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 10px 0 14px 0; }
      .card { border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px; background: #f8fafc; }
      .k { font-size: 10px; color:#64748b; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; }
      .v { margin-top: 4px; font-size: 16px; font-weight: 900; }
      table { width: 100%; border-collapse: collapse; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; }
      th, td { border-bottom: 1px solid #e2e8f0; padding: 8px 6px; }
      th { text-align: left; font-weight: 900; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color:#0f172a; background: #eef2ff; }
      tr:nth-child(even) td { background: #f8fafc; }
      .right { text-align: right; }
      .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace; }
      .pill { display:inline-block; padding: 3px 8px; border-radius: 999px; font-weight: 900; font-size: 10px; letter-spacing: 0.06em; }
      .p-green { background: #dcfce7; color:#166534; }
      .p-blue { background: #dbeafe; color:#1d4ed8; }
      .p-purple { background: #ede9fe; color:#6d28d9; }
      .p-gray { background: #e2e8f0; color:#334155; }
      .footer { display:flex; justify-content:space-between; margin-top: 10px; color:#64748b; font-size: 10px; }
    </style>
  </head>
  <body>
    <div class="header">
      <div>
        <div class="brand">${safe(businessName)}</div>
        <div class="muted">${safe(start.toLocaleString('es-PE'))} → ${safe(end.toLocaleString('es-PE'))}</div>
      </div>
      <div class="title">REPORTE ${period === 'day' ? 'DÍA' : 'SEMANA'}</div>
    </div>
    <div class="cards">
      <div class="card"><div class="k">Total ventas</div><div class="v">${currency}${total.toFixed(2)}</div></div>
      <div class="card"><div class="k">Efectivo</div><div class="v">${currency}${totalEfectivo.toFixed(2)}</div></div>
      <div class="card"><div class="k">Digital</div><div class="v">${currency}${(totalTarjeta + totalQr + totalMixto).toFixed(2)}</div></div>
      <div class="card"><div class="k">Caja (efectivo)</div><div class="v">${currency}${totalCash.toFixed(2)}</div></div>
    </div>
    <div class="cards">
      <div class="card"><div class="k">Tarjeta</div><div class="v">${currency}${totalTarjeta.toFixed(2)}</div></div>
      <div class="card"><div class="k">Yape/QR</div><div class="v">${currency}${totalQr.toFixed(2)}</div></div>
      <div class="card"><div class="k">Mixto</div><div class="v">${currency}${totalMixto.toFixed(2)}</div></div>
      <div class="card"><div class="k">Digital (monto)</div><div class="v">${currency}${totalDigital.toFixed(2)}</div></div>
    </div>
    <table>
      <thead>
        <tr>
          <th style="width:70px">ID</th>
          <th style="width:210px">Fecha</th>
          <th style="width:110px">Método</th>
          <th class="right" style="width:90px">Total</th>
          <th class="right" style="width:110px">Efectivo</th>
          <th class="right" style="width:110px">Digital</th>
        </tr>
      </thead>
      <tbody>${htmlRows || ''}</tbody>
    </table>
    <div class="footer">
      <div>Generado: ${safe(new Date().toLocaleString('es-PE'))}</div>
      <div>${safe(currency)} · Registros: ${safe(String(filtered.length))}</div>
    </div>
  </body>
</html>`
    printHtml(html)
  }

  const printHtml = (html: string) => {
    const iframe = document.createElement('iframe')
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:0;border:0;pointer-events:none'
    document.body.appendChild(iframe)
    iframe.onload = () => {
      try {
        const w = iframe.contentWindow
        if (!w) return
        w.document.open()
        w.document.write(html)
        w.document.close()
        setTimeout(() => {
          w.focus()
          w.print()
          setTimeout(() => {
            if (document.body.contains(iframe)) document.body.removeChild(iframe)
          }, 2000)
        }, 400)
      } catch (e) {
        if (document.body.contains(iframe)) document.body.removeChild(iframe)
      }
    }
    iframe.srcdoc = html
  }

  const printTicket = (payload: {
    saleId?: number
    createdAt: Date
    items: Array<{ name: string; quantity: number; unitPrice: number }>
    total: number
    paymentLabel: string
    cashReceived?: number
    change?: number
    userName?: string
  }) => {
    const cur = config?.currency ?? 'S/'
    const biz = config?.business_name ?? 'Kiosco POS'
    const ruc = config?.ruc ?? ''
    const addr = config?.address ?? ''
    const safe = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const dt = payload.createdAt.toLocaleString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    const rows = payload.items.map(i =>
      `<tr><td>${safe(i.name)}</td><td class="r">${i.quantity}</td><td class="r">${cur}${(i.unitPrice * i.quantity).toFixed(2)}</td></tr>`
    ).join('')
    const html = `<!doctype html><html><head><meta charset="utf-8"/>
<style>
  @page{size:80mm auto;margin:0}
  *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  body{font-family:'Courier New',Courier,monospace;font-size:11px;width:72mm;margin:0 auto;padding:4mm 0 6mm;color:#000;line-height:1.3}
  .c{text-align:center} .r{text-align:right} .b{font-weight:700}
  .lg{font-size:14px;font-weight:900;letter-spacing:.5px}
  .sm{font-size:10px;color:#333}
  .sep{border:none;border-top:1px dashed #555;margin:3px 0}
  .sep2{border:none;border-top:1px solid #000;margin:3px 0}
  table{width:100%;border-collapse:collapse}
  td{padding:1.5px 0;vertical-align:top}
  td:last-child{white-space:nowrap}
  .hdr td{font-size:9px;font-weight:700;border-bottom:1px solid #000;padding-bottom:2px}
  .tot td{font-size:12px;font-weight:900;padding-top:3px}
  .inf{display:flex;justify-content:space-between}
</style></head><body>
<div class="c lg">${safe(biz)}</div>
${ruc ? `<div class="c sm">RUC: ${safe(ruc)}</div>` : ''}
${addr ? `<div class="c sm">${safe(addr)}</div>` : ''}
<hr class="sep2"/>
<div class="inf sm"><span>${dt}</span>${payload.saleId ? `<span class="b">#${payload.saleId}</span>` : ''}</div>
${payload.userName ? `<div class="inf sm"><span>Cajero</span><span>${safe(payload.userName.toUpperCase())}</span></div>` : ''}
<div class="inf sm"><span>Pago</span><span class="b">${safe(payload.paymentLabel)}</span></div>
<hr class="sep"/>
<table><thead><tr class="hdr"><td>PRODUCTO</td><td class="r">CT</td><td class="r">TOTAL</td></tr></thead>
<tbody>${rows}</tbody></table>
<hr class="sep2"/>
<table><tr class="tot"><td class="b">TOTAL</td><td class="r b">${cur}${payload.total.toFixed(2)}</td></tr>
${typeof payload.cashReceived === 'number' ? `<tr class="sm"><td>Recibido</td><td class="r">${cur}${payload.cashReceived.toFixed(2)}</td></tr>` : ''}
${typeof payload.change === 'number' ? `<tr class="sm"><td>Vuelto</td><td class="r b">${cur}${payload.change.toFixed(2)}</td></tr>` : ''}
</table>
<hr class="sep"/>
<div class="c sm">*** Gracias por su compra ***</div>
</body></html>`
    printHtml(html)
  }

  const printCashReport = (kind: 'X' | 'Z') => {
    if (!cashReport) {
      showError('No hay reporte de caja disponible.')
      return
    }

    const cur = config?.currency ?? 'S/'
    const biz = config?.business_name ?? 'Kiosco POS'
    const ruc = config?.ruc ?? ''
    const addr = config?.address ?? ''
    const safe = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const openedAt = parseBackendDate(cashReport.session.opened_at).toLocaleString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    const closedAt = cashReport.session.closed_at ? parseBackendDate(cashReport.session.closed_at).toLocaleString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null
    const t = cashReport.totals
    const salesRows = cashReport.sales.filter(s => !s.is_voided).map(s => {
      const m = s.payment_method === 'qr' ? 'QR' : s.payment_method.startsWith('mixto') ? 'MIX' : s.payment_method.toUpperCase().slice(0, 3)
      const when = parseBackendDate(s.created_at).toLocaleString('es-PE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
      return `<tr><td>#${s.id}</td><td>${safe(when)}</td><td>${m}</td><td class="r">${cur}${s.total.toFixed(2)}</td></tr>`
    }).join('')
    const html = `<!doctype html><html><head><meta charset="utf-8"/>
<style>
  @page{size:80mm auto;margin:0}
  *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  body{font-family:'Courier New',Courier,monospace;font-size:10px;width:72mm;margin:0 auto;padding:4mm 0 6mm;color:#000;line-height:1.35}
  .c{text-align:center} .r{text-align:right} .b{font-weight:700}
  .lg{font-size:13px;font-weight:900;letter-spacing:.5px}
  .sep{border:none;border-top:1px dashed #555;margin:3px 0}
  .sep2{border:none;border-top:1px solid #000;margin:3px 0}
  .inf{display:flex;justify-content:space-between;margin:1px 0}
  table{width:100%;border-collapse:collapse}
  td{padding:1px 0;vertical-align:top}
  .hdr td{font-size:9px;font-weight:700;border-bottom:1px solid #000;padding-bottom:2px}
  .totrow td{font-size:12px;font-weight:900}
</style></head><body>
<div class="c lg">${safe(biz)}</div>
${ruc ? `<div class="c" style="font-size:9px">RUC: ${safe(ruc)}</div>` : ''}
${addr ? `<div class="c" style="font-size:9px">${safe(addr)}</div>` : ''}
<hr class="sep2"/>
<div class="c b" style="font-size:11px">REPORTE ${kind === 'X' ? 'X - PARCIAL' : 'Z - CIERRE'}</div>
<hr class="sep"/>
<div class="inf"><span>Caja #${cashReport.session.id}</span><span>${safe(openedAt)}</span></div>
${closedAt ? `<div class="inf"><span>Cierre</span><span>${safe(closedAt)}</span></div>` : ''}
<hr class="sep"/>
<div class="inf"><span>Fondo inicial</span><span>${cur}${cashReport.session.opening_balance.toFixed(2)}</span></div>
<div class="inf"><span>Ventas efectivo</span><span>${cur}${t.cash_sales_total.toFixed(2)}</span></div>
<div class="inf"><span>Ventas digital</span><span>${cur}${t.digital_sales_total.toFixed(2)}</span></div>
<div class="inf"><span>Retiros</span><span>-${cur}${t.withdrawals_total.toFixed(2)}</span></div>
<div class="inf"><span>Ingresos</span><span>+${cur}${t.deposits_total.toFixed(2)}</span></div>
<hr class="sep"/>
<div class="inf"><span>Tarjeta</span><span>${cur}${(t.by_method_total.tarjeta ?? 0).toFixed(2)}</span></div>
<div class="inf"><span>Yape/QR</span><span>${cur}${(t.by_method_total.qr ?? 0).toFixed(2)}</span></div>
<div class="inf"><span>Mixto</span><span>${cur}${(t.by_method_total.mixto ?? 0).toFixed(2)}</span></div>
<hr class="sep2"/>
<div class="inf b" style="font-size:11px"><span>TOTAL VENTAS</span><span>${cur}${t.sales_total.toFixed(2)}</span></div>
<div class="inf b"><span>EFECTIVO ESPERADO</span><span>${cur}${t.expected_cash.toFixed(2)}</span></div>
${typeof t.closing_cash === 'number' ? `<div class="inf"><span>Efectivo contado</span><span>${cur}${t.closing_cash.toFixed(2)}</span></div>` : ''}
${typeof t.difference === 'number' ? `<div class="inf b"><span>${t.difference >= 0 ? 'SOBRANTE' : 'FALTANTE'}</span><span>${cur}${Math.abs(t.difference).toFixed(2)}</span></div>` : ''}
<hr class="sep"/>
<table><thead><tr class="hdr"><td>#</td><td>FECHA</td><td>MET</td><td class="r">TOTAL</td></tr></thead>
<tbody>${salesRows || '<tr><td colspan="4" style="text-align:center">Sin ventas</td></tr>'}</tbody></table>
<hr class="sep"/>
<div class="c" style="font-size:9px">Generado: ${new Date().toLocaleString('es-PE')}</div>
<div class="c" style="font-size:9px">*** Fin del reporte ***</div>
</body></html>`
    printHtml(html)
  }

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditingProduct(null)
        setShowAddProduct(false)
        setShowAddUser(false)
        setEditingUser(null)
        setEditingCategory(null)
        setShowAddCategory(false)
        setShowPayment(false)
        setVoidingSaleId(null)
      }
      if (activeTab === 'pos' && activeSession) {
        if (e.key === 'Enter' && barcodeBuffer.current.length > 3) {
          const code = barcodeBuffer.current
          barcodeBuffer.current = ''
          const found = products.find(p => p.barcode === code)
          if (found) addToCart(found)
        } else if (e.key.length === 1) {
          barcodeBuffer.current += e.key
          if (barcodeTimeout.current) clearTimeout(barcodeTimeout.current)
          barcodeTimeout.current = setTimeout(() => { barcodeBuffer.current = '' }, 300)
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeTab, activeSession, products])

  useEffect(() => {
    if (user && token) {
      fetchData()
    } else {
      setIsLoading(false)
    }
  }, [user, token])

  const fetchData = async () => {
    setIsLoading(true)
    try {
      const fetchSafe = async (url: string) => {
        try { return (await axios.get(url)).data }
        catch (e) { console.error(`Error fetching ${url}:`, e); return null }
      }
      const [pData, cData, sData, confData, saData, stData] = await Promise.all([
        fetchSafe(`${API_URL}/products`),
        fetchSafe(`${API_URL}/categories`),
        fetchSafe(`${API_URL}/cash/active`),
        fetchSafe(`${API_URL}/config`),
        fetchSafe(`${API_URL}/sales`),
        fetchSafe(`${API_URL}/users`)
      ])
      if (pData) setProducts(pData)
      if (cData) setCategories(cData)
      setActiveSession(sData ?? null)
      if (sData?.id) {
        const rData = await fetchSafe(`${API_URL}/cash/report/${sData.id}`)
        setCashReport(rData ?? null)
      } else {
        setCashReport(null)
      }
      if (confData) setConfig(confData)
      if (saData) setSales(saData)
      if (stData) setStaff(stData)
    } catch (error) {
      console.error('Error loading data:', error)
      showError('Error al cargar datos. ¿El servidor está corriendo?')
    } finally {
      setIsLoading(false)
    }
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoginError('')
    setLoginLoading(true)
    try {
      const res = await axios.post(`${API_URL}/auth/login`, { dni: loginDni, pin: loginPin })
      const loggedUser = res.data.user
      const accessToken = res.data.access_token
      setToken(accessToken)
      setUser(loggedUser)
      localStorage.setItem('kiosco_token', accessToken)
      localStorage.setItem('kiosco_user', JSON.stringify(loggedUser))
    } catch (err: any) {
      setLoginError(err.response?.data?.detail || 'Error de conexión con el servidor')
    } finally {
      setLoginLoading(false)
    }
  }

  const handleLogout = () => {
    if (activeSession?.is_open && user?.role !== 'admin') {
      showError('No puedes cerrar sesión con una caja abierta. Cierra tu caja primero.')
      setActiveTab('cash')
      return
    }
    localStorage.removeItem('kiosco_token')
    localStorage.removeItem('kiosco_user')
    setToken(null)
    setUser(null)
    setCart([])
    setActiveTab('pos')
    setLoginDni('')
    setLoginPin('')
    setProducts([])
    setCategories([])
    setActiveSession(null)
    setSales([])
    setStaff([])
  }

  const addToCart = (product: Product) => {
    if (product.stock <= 0) return
    setCart(prev => {
      const existing = prev.find(item => item.product.id === product.id)
      if (existing) {
        if (existing.quantity >= product.stock) return prev
        return prev.map(item => item.product.id === product.id ? { ...item, quantity: item.quantity + 1 } : item)
      }
      return [...prev, { product, quantity: 1 }]
    })
  }

  const updateCartQty = (productId: number, delta: number) => {
    setCart(prev => prev.map(item => {
      if (item.product.id === productId) {
        const newQty = Math.max(1, Math.min(item.product.stock, item.quantity + delta))
        return { ...item, quantity: newQty }
      }
      return item
    }))
  }

  const handleCheckout = async (
    method: string,
    meta?: { paymentLabel?: string; cashReceived?: number; change?: number; saleId?: number; amountCash?: number; amountDigital?: number }
  ) => {
    if (!activeSession) {
      showError('No hay una caja abierta. Ve a la sección Caja para abrirla.')
      setShowPayment(false)
      return
    }
    if (cart.length === 0) {
      showError('El carrito está vacío.')
      return
    }
    setCheckoutLoading(true)
    try {
      const cartSnapshot = cart.map(i => ({ name: i.product.name, quantity: i.quantity, unitPrice: i.product.price, productId: i.product.id }))
      const saleTotal = cartSnapshot.reduce((s, i) => s + (i.unitPrice * i.quantity), 0)

      let amountCash = 0
      let amountDigital = 0
      if (method === 'efectivo') {
        amountCash = saleTotal
        amountDigital = 0
      } else if (method === 'tarjeta' || method === 'qr') {
        amountCash = 0
        amountDigital = saleTotal
      } else if (method.startsWith('mixto')) {
        amountCash = Number(meta?.amountCash ?? 0)
        amountDigital = Number(meta?.amountDigital ?? 0)
      } else {
        amountCash = 0
        amountDigital = saleTotal
      }

      const res = await axios.post(`${API_URL}/sales`, {
        items: cart.map(i => ({ product_id: i.product.id, quantity: i.quantity })),
        payment_method: method,
        cash_session_id: activeSession.id,
        amount_cash: amountCash,
        amount_digital: amountDigital
      })
      const saleId = typeof res.data?.id === 'number' ? res.data.id : null

      setLastSaleId(saleId)
      setLastSaleTotal(saleTotal)
      setLastSalePaymentLabel(meta?.paymentLabel ?? method)
      setLastSaleChange(typeof meta?.change === 'number' ? meta.change : null)
      setLastSaleItems(cartSnapshot.map(i => ({ name: i.name, quantity: i.quantity, unitPrice: i.unitPrice })))

      if (config?.auto_print) {
        printTicket({
          saleId: saleId ?? undefined,
          createdAt: new Date(),
          items: cartSnapshot.map(i => ({ name: i.name, quantity: i.quantity, unitPrice: i.unitPrice })),
          total: saleTotal,
          paymentLabel: meta?.paymentLabel ?? method,
          cashReceived: meta?.cashReceived,
          change: meta?.change,
          userName: user?.username
        })
      }
      setCart([])
      setShowPayment(false)
      setSelectedPaymentMethod(null)
      setCashReceived('')
      setMixedCashPart('')
      setMixedSecondMethod('qr')
      setShowPaymentCartSummary(false)
      setSaleSuccess(true)
      await fetchData()
    } catch (e: any) {
      const detail = e.response?.data?.detail || 'Error al procesar la venta'
      showError(detail)
      setShowPayment(false)
    } finally {
      setCheckoutLoading(false)
    }
  }

  const openPaymentModal = () => {
    setSelectedPaymentMethod(null)
    setCashReceived('')
    setMixedCashPart('')
    setMixedSecondMethod('qr')
    setShowPaymentCartSummary(false)
    setShowPayment(true)
  }

  const handleVoidSale = async (saleId: number, reason: string) => {
    try {
      await axios.post(`${API_URL}/sales/${saleId}/void`, { reason })
      setVoidingSaleId(null)
      await fetchData()
    } catch (e: any) {
      showError(e.response?.data?.detail || 'Error al anular la venta')
      setVoidingSaleId(null)
    }
  }

  const handleOpenCash = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user) return
    try {
      await axios.post(`${API_URL}/cash/open`, {
        opening_balance: parseFloat(openingBalance)
      })
      setOpeningBalance('')
      await fetchData()
    } catch (e: any) {
      showError(e.response?.data?.detail || 'Error al abrir caja')
    }
  }

  const handleCloseCash = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeSession) return
    
    // Auto-imprimir Z antes de cerrar (si auto_print está activo, o siempre es buena idea para el cierre)
    printCashReport('Z')

    try {
      await axios.post(`${API_URL}/cash/close/${activeSession.id}`, {
        closing_balance: parseFloat(closingBalance)
      })
      setClosingBalance('')
      await fetchData()
    } catch (e: any) {
      showError(e.response?.data?.detail || 'Error al cerrar caja')
    }
  }

  const handleCreateMovement = async () => {
    if (!activeSession) return
    const amount = parseAmount(movementAmount)
    if (amount <= 0) return
    try {
      await axios.post(`${API_URL}/cash/movements`, {
        cash_session_id: activeSession.id,
        movement_type: movementType,
        amount,
        note: movementNote || null
      })
      setMovementAmount('')
      setMovementNote('')
      await fetchData()
    } catch (err: any) {
      showError(err.response?.data?.detail || 'Error al registrar movimiento')
    }
  }

  const handleUpdateConfig = async (e: React.FormEvent) => {
    e.preventDefault()
    const form = e.target as HTMLFormElement
    const formData = new FormData(form)
    const configData = {
      business_name: formData.get('business_name'),
      ruc: formData.get('ruc'),
      address: formData.get('address') || '',
      currency: formData.get('currency'),
      auto_print: formData.get('auto_print') === 'on'
    }
    try {
      await axios.put(`${API_URL}/config`, configData)
      setShowConfigSuccess(true)
      await fetchData()
      setTimeout(() => setShowConfigSuccess(false), 3000)
    } catch (e: any) {
      showError(e.response?.data?.detail || 'Error al actualizar configuración')
    }
  }

  const handleSaveProduct = async (e: React.FormEvent, isNew: boolean) => {
    e.preventDefault()
    const form = e.target as HTMLFormElement
    const formData = new FormData(form)
    const productData = {
      name: formData.get('name'),
      price: parseFloat(formData.get('price') as string),
      stock: parseInt(formData.get('stock') as string),
      category_id: parseInt(formData.get('category_id') as string),
      min_stock: parseInt(formData.get('min_stock') as string),
      barcode: formData.get('barcode') || null,
      image_url: editingProduct?.image_url || null
    }
    try {
      if (isNew) {
        await axios.post(`${API_URL}/products`, productData)
      } else {
        await axios.put(`${API_URL}/products/${editingProduct?.id}`, productData)
      }
      setEditingProduct(null)
      setShowAddProduct(false)
      await fetchData()
    } catch (e: any) {
      showError(e.response?.data?.detail || 'Error al guardar producto')
    }
  }

  const handleDeleteProduct = async (productId: number) => {
    if (!confirm('¿Eliminar este producto?')) return
    try {
      await axios.delete(`${API_URL}/products/${productId}`)
      await fetchData()
    } catch (e: any) {
      showError(e.response?.data?.detail || 'Error al eliminar producto')
    }
  }

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault()
    const form = e.target as HTMLFormElement
    const formData = new FormData(form)
    const userData = {
      username: formData.get('username'),
      dni: formData.get('dni'),
      pin: formData.get('pin'),
      role: formData.get('role'),
      is_active: true
    }
    try {
      await axios.post(`${API_URL}/users`, userData)
      setShowAddUser(false)
      await fetchData()
    } catch (e: any) {
      showError(e.response?.data?.detail || 'Error al guardar usuario')
    }
  }

  const handleDeleteUser = async (userId: number) => {
    if (!confirm('¿Eliminar este usuario?')) return
    try {
      await axios.delete(`${API_URL}/users/${userId}`)
      await fetchData()
    } catch (e: any) {
      showError(e.response?.data?.detail || 'Error al eliminar usuario')
    }
  }

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingUser) return
    const form = e.target as HTMLFormElement
    const formData = new FormData(form)

    const username = String(formData.get('username') || '').trim()
    const dni = String(formData.get('dni') || '').trim()
    const role = String(formData.get('role') || '').trim()
    const pin = String(formData.get('pin') || '').trim()
    const isActive = formData.get('is_active') === 'on'

    const payload: any = {}
    if (username) payload.username = username
    if (dni) payload.dni = dni
    if (role) payload.role = role
    payload.is_active = isActive
    if (pin) payload.pin = pin

    try {
      await axios.put(`${API_URL}/users/${editingUser.id}`, payload)
      setEditingUser(null)
      await fetchData()
    } catch (err: any) {
      showError(err.response?.data?.detail || 'Error al actualizar usuario')
      setEditingUser(null)
    }
  }

  const handleSaveCategory = async (e: React.FormEvent, isNew: boolean) => {
    e.preventDefault()
    const form = e.target as HTMLFormElement
    const formData = new FormData(form)
    const name = String(formData.get('name') || '').trim()
    const color = String(formData.get('color') || '').trim()
    const icon = String(formData.get('icon') || '').trim()
    if (!name) return
    const payload: any = { name, color: color || '#3b82f6', icon: icon || null }

    try {
      if (isNew) {
        await axios.post(`${API_URL}/categories`, payload)
      } else if (editingCategory) {
        await axios.put(`${API_URL}/categories/${editingCategory.id}`, payload)
      }
      setEditingCategory(null)
      setShowAddCategory(false)
      await fetchData()
    } catch (err: any) {
      showError(err.response?.data?.detail || 'Error al guardar categoría')
      setEditingCategory(null)
      setShowAddCategory(false)
    }
  }

  const handleDeleteCategory = async (categoryId: number) => {
    if (!confirm('¿Eliminar esta categoría?')) return
    try {
      await axios.delete(`${API_URL}/categories/${categoryId}`)
      await fetchData()
    } catch (err: any) {
      showError(err.response?.data?.detail || 'Error al eliminar categoría')
    }
  }

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const formData = new FormData()
    formData.append('file', file)
    try {
      const res = await axios.post(`${API_URL}/products/upload-image`, formData)
      if (editingProduct) setEditingProduct({ ...editingProduct, image_url: res.data.url })
    } catch (e) {
      showError('Error al subir imagen')
    }
  }

  const filteredProducts = products.filter(p =>
    (selectedCategory ? p.category_id === selectedCategory : true) &&
    (p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (p.barcode && p.barcode.includes(searchQuery)))
  )

  const total = useMemo(() => cart.reduce((s, i) => s + (i.product.price * i.quantity), 0), [cart])

  const sessionSalesTotal = useMemo(() =>
    sales.filter(s => !s.is_voided && activeSession && parseBackendDate(s.created_at) > parseBackendDate(activeSession.opened_at))
      .reduce((sum, s) => sum + s.total, 0),
    [sales, activeSession]
  )

  const todaySalesTotal = useMemo(() => {
    const today = new Date().toDateString()
    return sales
      .filter(s => !s.is_voided && parseBackendDate(s.created_at).toDateString() === today)
      .reduce((sum, s) => sum + s.total, 0)
  }, [sales])

  if (!user) return (
    <div className="h-screen w-full flex items-center justify-center bg-slate-900 p-6">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="bg-white rounded-[3rem] p-12 shadow-2xl w-full max-w-md">
        <div className="flex flex-col items-center mb-10">
          <div className="p-5 bg-blue-600 rounded-[2rem] text-white shadow-xl mb-6"><Lock size={40} /></div>
          <h2 className="text-3xl font-black text-slate-900">Bienvenido</h2>
          <p className="text-blue-600 font-bold uppercase tracking-widest text-xs mt-2">Acceso al Sistema POS</p>
        </div>
        <form onSubmit={handleLogin} className="space-y-6">
          <div className="space-y-2">
            <label className="text-xs font-black text-blue-500 uppercase ml-2">DNI del Usuario</label>
            <input
              required type="text" placeholder="Ingresa tu DNI"
              className="w-full px-8 py-5 bg-slate-100 rounded-3xl font-bold focus:outline-none focus:ring-4 focus:ring-blue-100 transition-all text-blue-900 placeholder:text-blue-300"
              value={loginDni} onChange={e => setLoginDni(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <label className="text-xs font-black text-blue-500 uppercase ml-2">PIN de Seguridad</label>
            <input
              required type="password" placeholder="****"
              className="w-full px-8 py-5 bg-slate-100 rounded-3xl font-bold focus:outline-none focus:ring-4 focus:ring-blue-100 transition-all text-center text-2xl tracking-[0.5em] text-blue-900 placeholder:text-blue-300"
              value={loginPin} onChange={e => setLoginPin(e.target.value)}
            />
          </div>
          {loginError && (
            <p className="text-red-500 text-sm font-bold text-center bg-red-50 py-3 rounded-xl flex items-center justify-center gap-2">
              <AlertCircle size={16} /> {loginError}
            </p>
          )}
          <button
            type="submit" disabled={loginLoading}
            className="w-full bg-blue-600 text-white py-5 rounded-[2rem] font-black text-xl shadow-xl shadow-blue-100 hover:bg-blue-700 transition-all flex items-center justify-center gap-3 disabled:opacity-60"
          >
            {loginLoading ? <RefreshCcw className="animate-spin" size={24} /> : <>INGRESAR <ChevronRight size={24} /></>}
          </button>
        </form>
        <p className="text-center text-xs text-slate-400 font-bold mt-8 uppercase tracking-widest">
          Admin: DNI 12345678 · PIN 1234
        </p>
      </motion.div>
    </div>
  )

  if (isLoading) return (
    <div className="h-screen w-full flex flex-col items-center justify-center bg-gray-50 gap-4">
      <RefreshCcw className="animate-spin text-blue-600" size={48} />
      <p className="text-blue-600 font-bold uppercase tracking-widest text-sm">Cargando sistema...</p>
    </div>
  )

  return (
    <div className="flex h-screen bg-gray-50 text-slate-800 overflow-hidden font-sans">
      <AnimatePresence>
        {errorMsg && <ErrorToast message={errorMsg} onClose={() => setErrorMsg(null)} />}
      </AnimatePresence>

      <AnimatePresence>
        {voidingSaleId !== null && (
          <VoidModal
            onConfirm={(reason) => handleVoidSale(voidingSaleId, reason)}
            onCancel={() => setVoidingSaleId(null)}
          />
        )}
      </AnimatePresence>

      <nav className="w-20 bg-white border-r flex flex-col items-center py-6 gap-8 shadow-sm z-20">
        <div className="p-3 bg-blue-600 rounded-2xl text-white shadow-lg shadow-blue-200 mb-4">
          <LayoutDashboard size={28} />
        </div>
        {[
          { id: 'pos', icon: ShoppingCart, label: 'Venta', roles: ['admin', 'vendedor'] },
          { id: 'cash', icon: Banknote, label: 'Caja', roles: ['admin', 'vendedor'] },
          { id: 'inventory', icon: Package, label: 'Stock', roles: ['admin'] },
          { id: 'history', icon: History, label: 'Ventas', roles: ['admin', 'vendedor'] },
          { id: 'users', icon: Users, label: 'Personal', roles: ['admin'] },
          { id: 'config', icon: Settings, label: 'Ajustes', roles: ['admin'] }
        ].filter(item => item.roles.includes(user.role)).map(item => (
          <button
            key={item.id}
            onClick={() => setActiveTab(item.id as any)}
            className={`flex flex-col items-center gap-1 transition-all ${activeTab === item.id ? 'text-blue-600 scale-110' : 'text-blue-400 hover:text-blue-600'}`}
          >
            <item.icon size={24} />
            <span className="text-[10px] font-bold uppercase tracking-wider">{item.label}</span>
          </button>
        ))}
        <button onClick={handleLogout} className="mt-auto text-red-400 hover:text-red-600 flex flex-col items-center gap-1" title="Cerrar sesión">
          <LogOut size={24} />
          <span className="text-[10px] font-bold uppercase">Salir</span>
        </button>
      </nav>

      <main className="flex-1 flex flex-col overflow-hidden">
        <header className="h-16 bg-white border-b px-8 flex items-center justify-between shadow-sm z-10">
          <div className="flex items-center gap-4">
            <h1 className="text-xl font-black tracking-tight text-slate-900">{config?.business_name ?? 'Kiosco POS'}</h1>
            <div className={`px-3 py-1 rounded-full text-xs font-bold flex items-center gap-2 ${activeSession ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
              <div className={`w-2 h-2 rounded-full ${activeSession ? 'bg-green-500 animate-pulse' : 'bg-red-500'}`} />
              {activeSession ? 'Caja Abierta' : 'Caja Cerrada'}
            </div>
          </div>
          <div className="flex items-center gap-4">
            <button onClick={fetchData} className="p-2 text-blue-400 hover:text-blue-600 transition-colors" title="Actualizar datos">
              <RefreshCcw size={18} />
            </button>
            <div className="text-right">
              <p className="text-sm font-black text-slate-900">{user.username}</p>
              <p className="text-[10px] font-bold text-blue-500 uppercase tracking-widest">{user.role}</p>
            </div>
            <div className="w-10 h-10 rounded-full bg-blue-100 border-2 border-white shadow-sm flex items-center justify-center font-bold text-blue-600 uppercase">
              {user.username[0]}
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-hidden p-6">
          <AnimatePresence mode="wait">
            {activeTab === 'pos' && (
              <motion.div key="pos" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex h-full gap-6">
                {!activeSession ? (
                  <div className="flex-1 flex flex-col items-center justify-center bg-white rounded-[3rem] border-2 border-dashed border-slate-200 p-12 text-center">
                    <Lock size={64} className="text-blue-300 mb-6" />
                    <h2 className="text-3xl font-black mb-4">Caja Cerrada</h2>
                    <p className="text-blue-600 mb-8 max-w-sm font-bold">Abre la caja para comenzar a vender.</p>
                    <button onClick={() => setActiveTab('cash')} className="bg-blue-600 text-white px-10 py-4 rounded-3xl font-black shadow-xl shadow-blue-100">
                      IR A CAJA
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex-1 flex flex-col gap-4 overflow-hidden">
                      <div className="relative">
                        <Search className="absolute left-6 top-1/2 -translate-y-1/2 text-blue-400" size={24} />
                        <input
                          type="text" placeholder="Busca productos o escanea código de barras..."
                          className="w-full pl-16 pr-8 py-4 bg-white rounded-[2rem] shadow-sm font-bold focus:outline-none focus:ring-4 focus:ring-blue-100 transition-all border border-slate-100 text-blue-900 placeholder:text-blue-300"
                          value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                        />
                      </div>
                      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
                        <button
                          onClick={() => setSelectedCategory(null)}
                          className={`shrink-0 px-5 py-2 rounded-2xl font-black text-xs uppercase transition-all ${!selectedCategory ? 'bg-blue-600 text-white shadow-lg shadow-blue-200' : 'bg-white text-blue-500 hover:bg-blue-50'}`}
                          style={{ width: 95, height: 80 }}
                        >
                          Todos
                        </button>
                        {categories.map(c => (
                          <button
                            key={c.id}
                            onClick={() => setSelectedCategory(c.id === selectedCategory ? null : c.id)}
                            className={`shrink-0 px-5 py-2 rounded-2xl font-black text-xs uppercase transition-all ${selectedCategory === c.id ? 'text-white shadow-lg' : 'bg-white text-blue-500 hover:bg-blue-50'}`}
                            style={selectedCategory === c.id ? { backgroundColor: c.color, width: 95, height: 80 } : { width: 95, height: 80 }}
                          >
                            {c.name}
                          </button>
                        ))}
                      </div>
                      <div className="flex-1 overflow-y-auto grid grid-cols-[repeat(auto-fill,120px)] justify-center gap-4 pr-2 content-start">
                        {filteredProducts.length === 0 && (
                          <div className="col-span-full flex flex-col items-center justify-center py-16 text-slate-400">
                            <Package size={48} className="mb-4 opacity-40" />
                            <p className="font-bold">Sin productos</p>
                          </div>
                        )}
                        {filteredProducts.map(p => (
                          <motion.div
                            key={p.id} whileTap={{ scale: 0.95 }} onClick={() => addToCart(p)}
                            className={`bg-white rounded-[1.5rem] p-3 shadow-sm hover:shadow-xl transition-all cursor-pointer border-2 border-transparent hover:border-blue-100 flex flex-col ${p.stock <= 0 ? 'opacity-50 cursor-not-allowed' : ''}`}
                            style={{ height: 200 }}
                          >
                            <div className="h-24 bg-slate-50 rounded-xl mb-2 overflow-hidden relative flex items-center justify-center">
                              {p.image_url ? (
                                <img src={resolveProductImageSrc(p.image_url)} className="w-full h-full object-cover" alt={p.name} />
                              ) : (
                                <ImageIcon size={30} className="text-slate-200" />
                              )}
                              {p.stock <= p.min_stock && p.stock > 0 && (
                                <div className="absolute top-1 right-1 bg-amber-500 text-white p-0.5 rounded-md">
                                  <AlertTriangle size={12} />
                                </div>
                              )}
                              {p.stock <= 0 && (
                                <div className="absolute inset-0 bg-white/80 flex items-center justify-center">
                                  <span className="text-[10px] font-black text-red-500 uppercase">Sin stock</span>
                                </div>
                              )}
                            </div>
                            <h3 className="font-bold text-slate-800 text-[11px] leading-tight mb-1 h-8 line-clamp-2">{p.name}</h3>
                            <div className="mt-auto flex justify-between items-end">
                              <span className="text-blue-600 font-black text-sm">{config?.currency}{p.price.toFixed(2)}</span>
                              <span className={`text-[8px] font-black px-1.5 py-0.5 rounded-full ${p.stock <= 0 ? 'bg-red-100 text-red-600' : 'bg-blue-100 text-blue-600'}`}>
                                {p.stock <= 0 ? 'X' : `ST:${p.stock}`}
                              </span>
                            </div>
                          </motion.div>
                        ))}
                      </div>
                    </div>

                    <div className="w-[300px] h-[600px] bg-white rounded-[3rem] shadow-xl flex flex-col border border-slate-100 overflow-hidden">
                      <div className="p-6 border-b flex justify-between items-center bg-slate-50/50">
                        <h2 className="text-xl font-black flex items-center gap-3"><ShoppingCart size={22} /> Carrito</h2>
                        <div className="flex items-center gap-2">
                          {cart.length > 0 && (
                            <button onClick={() => setCart([])} className="text-red-400 hover:text-red-600 transition-colors" title="Vaciar carrito">
                              <Trash2 size={18} />
                            </button>
                          )}
                          <span className="bg-blue-600 text-white px-3 py-1 rounded-full text-xs font-black">{cart.reduce((s, i) => s + i.quantity, 0)}</span>
                        </div>
                      </div>
                      <div className="flex-1 overflow-y-auto p-5 space-y-3">
                        {cart.length === 0 && (
                          <div className="flex flex-col items-center justify-center h-full text-slate-300 py-12">
                            <ShoppingCart size={48} className="mb-4" />
                            <p className="font-bold text-sm">Carrito vacío</p>
                            <p className="text-xs mt-1">Toca un producto para agregarlo</p>
                          </div>
                        )}
                        {cart.map(item => (
                          <div key={item.product.id} className="flex gap-3 items-center bg-slate-50 p-4 rounded-[1.5rem] border border-slate-100">
                            <div className="flex-1 min-w-0">
                              <h4 className="font-bold text-sm text-slate-700 truncate">{item.product.name}</h4>
                              <p className="text-blue-600 font-black text-sm">{config?.currency}{(item.product.price * item.quantity).toFixed(2)}</p>
                              <p className="text-[10px] text-slate-400 font-bold">{config?.currency}{item.product.price.toFixed(2)} c/u</p>
                            </div>
                            <div className="flex items-center gap-1 bg-white rounded-xl p-1 shadow-sm shrink-0">
                              <button onClick={() => updateCartQty(item.product.id, -1)} className="p-1.5 text-blue-400 hover:text-blue-600"><Minus size={14} /></button>
                              <span className="font-black text-sm w-6 text-center">{item.quantity}</span>
                              <button onClick={() => updateCartQty(item.product.id, 1)} className="p-1.5 text-blue-400 hover:text-blue-600"><Plus size={14} /></button>
                            </div>
                            <button onClick={() => setCart(c => c.filter(i => i.product.id !== item.product.id))} className="text-blue-300 hover:text-red-500 transition-colors">
                              <Trash2 size={16} />
                            </button>
                          </div>
                        ))}
                      </div>
                      <div className="p-6 bg-slate-900 text-white space-y-4">
                        <div className="flex justify-between items-end">
                          <div>
                            <span className="text-blue-300 font-bold text-xs uppercase tracking-widest">Total</span>
                            <p className="text-slate-400 text-xs">{cart.length} producto(s)</p>
                          </div>
                          <span className="text-4xl font-black">{config?.currency}{total.toFixed(2)}</span>
                        </div>
                        <button
                          disabled={cart.length === 0}
                          onClick={openPaymentModal}
                          className="w-full bg-blue-600 text-white py-5 rounded-2xl font-black text-xl shadow-lg shadow-blue-900/20 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          COBRAR
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </motion.div>
            )}

            {activeTab === 'cash' && (
              <motion.div key="cash" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="h-full flex flex-col p-6 overflow-y-auto">
                {!activeSession ? (
                  <div className="bg-white rounded-[3rem] p-12 shadow-xl w-full max-w-lg mx-auto border border-slate-100">
                    <div className="flex flex-col items-center mb-10 text-center">
                      <div className="p-6 rounded-[2rem] text-white shadow-xl mb-6 bg-blue-600">
                        <Banknote size={48} />
                      </div>
                      <h2 className="text-4xl font-black text-slate-900">Abrir Caja</h2>
                      <p className="text-blue-600 font-bold uppercase tracking-widest text-sm mt-2">Inicia una nueva sesión de venta</p>
                    </div>
                    <form onSubmit={handleOpenCash} className="space-y-8">
                      <div className="space-y-3 text-center">
                        <label className="text-xs font-black text-blue-500 uppercase tracking-widest">Monto Inicial de Apertura</label>
                        <div className="relative">
                          <span className="absolute left-8 top-1/2 -translate-y-1/2 text-3xl font-black text-blue-300">{config?.currency ?? 'S/'}</span>
                          <input
                            required type="number" step="0.01" min="0" placeholder="0.00"
                            className="w-full px-16 py-6 bg-slate-50 rounded-3xl font-black text-4xl text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100 transition-all text-center"
                            value={openingBalance} onChange={e => setOpeningBalance(e.target.value)}
                          />
                        </div>
                      </div>
                      <button type="submit" className="w-full bg-blue-600 text-white py-6 rounded-[2rem] font-black text-2xl shadow-xl shadow-blue-100 hover:bg-blue-700 transition-all flex items-center justify-center gap-4">
                        ABRIR CAJA <ChevronRight size={32} />
                      </button>
                    </form>
                  </div>
                ) : (
                  <div className="w-full max-w-7xl mx-auto h-full flex flex-col">
                    <div className="bg-white rounded-[3rem] p-5 sm:p-8 shadow-sm border border-slate-100 mb-6">
                      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
                        <div className="flex items-center gap-5">
                          <div className="p-5 rounded-[2rem] text-white shadow-xl bg-green-600">
                            <Banknote size={40} />
                          </div>
                          <div>
                            <h2 className="text-3xl font-black text-slate-900">Caja Abierta</h2>
                            <p className="text-blue-600 font-bold uppercase tracking-widest text-xs mt-1">
                              Sesión activa · {user.username}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <div className="px-5 py-3 rounded-2xl bg-blue-50 text-blue-700 font-black">
                            HOY: {config?.currency}{todaySalesTotal.toFixed(2)}
                          </div>
                          <button type="button" onClick={() => printCashReport('X')} className="px-5 py-3 rounded-2xl bg-slate-100 font-black text-slate-700 hover:bg-slate-200">IMPRIMIR X</button>
                          <button type="button" onClick={() => printCashReport('Z')} className="px-5 py-3 rounded-2xl bg-slate-900 text-white font-black hover:bg-black">IMPRIMIR Z</button>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 flex-1">
                      <form onSubmit={handleCloseCash} className="bg-white rounded-[2.5rem] p-5 sm:p-8 shadow-sm border border-slate-100 flex flex-col overflow-y-auto">
                        <div className="flex items-center justify-between mb-6">
                          <div>
                            <div className="text-xs font-black text-blue-500 uppercase tracking-widest">Efectivo</div>
                            <div className="text-xl font-black text-slate-900 mt-1">Resumen + Cierre</div>
                          </div>
                          <div className="px-4 py-2 rounded-2xl bg-green-50 text-green-700 font-black text-sm">
                            {config?.currency}{(cashReport?.totals.cash_sales_total ?? 0).toFixed(2)}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                          <div className="bg-slate-50 rounded-[1.5rem] p-5 border border-slate-100">
                            <div className="text-[10px] font-black text-blue-500 uppercase tracking-widest">Monto inicial</div>
                            <div className="text-2xl font-black text-slate-900 mt-1">{config?.currency}{activeSession.opening_balance.toFixed(2)}</div>
                          </div>
                          <div className="bg-slate-50 rounded-[1.5rem] p-5 border border-slate-100">
                            <div className="text-[10px] font-black text-blue-500 uppercase tracking-widest">Efectivo esperado</div>
                            <div className="text-2xl font-black text-slate-900 mt-1">
                              {config?.currency}{(cashReport?.totals.expected_cash ?? activeSession.opening_balance).toFixed(2)}
                            </div>
                          </div>
                          <div className="bg-slate-50 rounded-[1.5rem] p-5 border border-slate-100">
                            <div className="text-[10px] font-black text-blue-500 uppercase tracking-widest">Ingresos</div>
                            <div className="text-2xl font-black text-green-600 mt-1">+{config?.currency}{(cashReport?.totals.deposits_total ?? 0).toFixed(2)}</div>
                          </div>
                          <div className="bg-slate-50 rounded-[1.5rem] p-5 border border-slate-100">
                            <div className="text-[10px] font-black text-blue-500 uppercase tracking-widest">Retiros</div>
                            <div className="text-2xl font-black text-red-600 mt-1">-{config?.currency}{(cashReport?.totals.withdrawals_total ?? 0).toFixed(2)}</div>
                          </div>
                        </div>

                        <div className="bg-white border border-slate-100 rounded-[2rem] p-6 space-y-4 mb-6">
                          <h3 className="text-lg font-black text-slate-900">Movimientos (caja)</h3>
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <select value={movementType} onChange={e => setMovementType(e.target.value as any)} className="w-full px-4 py-3 bg-slate-50 rounded-xl font-black text-slate-900 focus:outline-none focus:ring-4 focus:ring-blue-100">
                              <option value="withdrawal">Retiro</option>
                              <option value="deposit">Ingreso</option>
                            </select>
                            <input value={movementAmount} onChange={e => setMovementAmount(e.target.value)} type="number" step="0.01" min="0" placeholder="Monto" className="w-full px-4 py-3 bg-slate-50 rounded-xl font-black text-slate-900 focus:outline-none focus:ring-4 focus:ring-blue-100" />
                            <button type="button" onClick={handleCreateMovement} className="w-full px-4 py-3 rounded-xl bg-blue-600 text-white font-black hover:bg-blue-700">REGISTRAR</button>
                            <input value={movementNote} onChange={e => setMovementNote(e.target.value)} type="text" placeholder="Nota (opcional)" className="md:col-span-3 w-full px-4 py-3 bg-slate-50 rounded-xl font-bold text-slate-900 focus:outline-none focus:ring-4 focus:ring-blue-100" />
                          </div>
                          <div className="max-h-44 overflow-y-auto divide-y divide-slate-100">
                            {(cashReport?.movements ?? []).length === 0 && (
                              <div className="py-4 text-slate-400 font-bold text-sm">Sin movimientos</div>
                            )}
                            {(cashReport?.movements ?? []).map(m => (
                              <div key={m.id} className="py-3 flex justify-between gap-4 text-sm">
                                <div className="min-w-0">
                                  <div className="font-black text-slate-900">{m.movement_type === 'withdrawal' ? 'Retiro' : 'Ingreso'}</div>
                                  <div className="text-[11px] font-bold text-slate-400 truncate">{m.note || parseBackendDate(m.created_at).toLocaleString('es-PE')}</div>
                                </div>
                                <div className={`font-black whitespace-nowrap ${m.movement_type === 'withdrawal' ? 'text-red-600' : 'text-green-600'}`}>
                                  {m.movement_type === 'withdrawal' ? '-' : '+'}{config?.currency}{m.amount.toFixed(2)}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="mt-auto space-y-4">
                          <div className="space-y-3 text-center">
                            <label className="text-xs font-black text-blue-500 uppercase tracking-widest">Monto final contado</label>
                            <div className="relative">
                              <span className="absolute left-8 top-1/2 -translate-y-1/2 text-3xl font-black text-blue-300">{config?.currency ?? 'S/'}</span>
                              <input
                                required type="number" step="0.01" min="0" placeholder="0.00"
                                className="w-full px-16 py-6 bg-slate-50 rounded-3xl font-black text-4xl text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100 transition-all text-center"
                                value={closingBalance} onChange={e => setClosingBalance(e.target.value)}
                              />
                            </div>
                          </div>
                          <button type="submit" className="w-full bg-slate-900 text-white py-6 rounded-[2rem] font-black text-2xl shadow-xl shadow-slate-200 hover:bg-black transition-all flex items-center justify-center gap-4">
                            CERRAR CAJA <ChevronRight size={32} />
                          </button>
                        </div>
                      </form>

                      <div className="bg-white rounded-[2.5rem] p-5 sm:p-8 shadow-sm border border-slate-100 flex flex-col overflow-y-auto">
                        <div className="flex items-center justify-between mb-6">
                          <div>
                            <div className="text-xs font-black text-blue-500 uppercase tracking-widest">Digital</div>
                            <div className="text-xl font-black text-slate-900 mt-1">Tarjeta · Yape/QR · Mixto</div>
                          </div>
                          <div className="px-4 py-2 rounded-2xl bg-blue-50 text-blue-700 font-black text-sm">
                            {config?.currency}{(cashReport?.totals.digital_sales_total ?? 0).toFixed(2)}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                          <div className="bg-slate-50 rounded-[1.5rem] p-5 border border-slate-100">
                            <div className="text-[10px] font-black text-blue-500 uppercase tracking-widest">Tarjeta</div>
                            <div className="text-2xl font-black text-slate-900 mt-1">{config?.currency}{(cashReport?.totals.by_method_total.tarjeta ?? 0).toFixed(2)}</div>
                          </div>
                          <div className="bg-slate-50 rounded-[1.5rem] p-5 border border-slate-100">
                            <div className="text-[10px] font-black text-blue-500 uppercase tracking-widest">Yape/QR</div>
                            <div className="text-2xl font-black text-slate-900 mt-1">{config?.currency}{(cashReport?.totals.by_method_total.qr ?? 0).toFixed(2)}</div>
                          </div>
                          <div className="bg-slate-50 rounded-[1.5rem] p-5 border border-slate-100">
                            <div className="text-[10px] font-black text-blue-500 uppercase tracking-widest">Mixto</div>
                            <div className="text-2xl font-black text-slate-900 mt-1">{config?.currency}{(cashReport?.totals.by_method_total.mixto ?? 0).toFixed(2)}</div>
                          </div>
                          <div className="bg-slate-50 rounded-[1.5rem] p-5 border border-slate-100">
                            <div className="text-[10px] font-black text-blue-500 uppercase tracking-widest">Total ventas</div>
                            <div className="text-2xl font-black text-slate-900 mt-1">
                              {config?.currency}{(cashReport?.totals.sales_total ?? sessionSalesTotal).toFixed(2)}
                            </div>
                          </div>
                        </div>

                        <div className="bg-slate-900 text-white rounded-[2rem] p-6">
                          <div className="flex justify-between items-center">
                            <div>
                              <div className="text-[10px] font-black text-blue-300 uppercase tracking-widest">Caja (efectivo)</div>
                              <div className="text-3xl font-black mt-1">{config?.currency}{(cashReport?.totals.cash_sales_total ?? 0).toFixed(2)}</div>
                            </div>
                            <div className="text-right">
                              <div className="text-[10px] font-black text-blue-300 uppercase tracking-widest">Digital (monto)</div>
                              <div className="text-3xl font-black mt-1">{config?.currency}{(cashReport?.totals.digital_sales_total ?? 0).toFixed(2)}</div>
                            </div>
                          </div>
                          <div className="mt-4 pt-4 border-t border-white/10 flex justify-between text-sm font-bold text-slate-200">
                            <span>Ventas totales</span>
                            <span className="font-black">{config?.currency}{(cashReport?.totals.sales_total ?? sessionSalesTotal).toFixed(2)}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </motion.div>
            )}

            {activeTab === 'inventory' && user.role === 'admin' && (
              <motion.div key="inventory" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="h-full flex flex-col gap-6">
                <div className="bg-white rounded-[3rem] p-10 shadow-sm border border-slate-100 flex-1 flex flex-col overflow-hidden">
                  <div className="flex justify-between items-center mb-8">
                    <h2 className="text-3xl font-black text-slate-900">Inventario <span className="text-blue-400 text-xl">({products.length})</span></h2>
                    <button onClick={() => setShowAddProduct(true)} className="bg-blue-600 text-white px-8 py-4 rounded-2xl font-black flex items-center gap-3 shadow-lg shadow-blue-100">
                      <Plus size={24} /> NUEVO PRODUCTO
                    </button>
                  </div>
                  <div className="flex-1 overflow-y-auto pr-2">
                    <table className="w-full text-left">
                      <thead className="sticky top-0 bg-white border-b-2 border-slate-50 z-10">
                        <tr>
                          <th className="py-4 text-blue-600 font-bold text-xs uppercase px-4">Producto</th>
                          <th className="py-4 text-blue-600 font-bold text-xs uppercase px-4">Categoría</th>
                          <th className="py-4 text-blue-600 font-bold text-xs uppercase px-4 text-right">Precio</th>
                          <th className="py-4 text-blue-600 font-bold text-xs uppercase px-4 text-center">Stock</th>
                          <th className="py-4 text-blue-600 font-bold text-xs uppercase px-4 text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {products.map(p => (
                          <tr key={p.id} className="hover:bg-slate-50/50 transition-colors group">
                            <td className="py-4 px-4">
                              <div className="flex items-center gap-4">
                                <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center overflow-hidden shrink-0">
                                  {p.image_url ? (
                                    <img src={resolveProductImageSrc(p.image_url)} className="w-full h-full object-cover" alt={p.name} />
                                  ) : (
                                    <ImageIcon className="text-blue-300" size={20} />
                                  )}
                                </div>
                                <div>
                                  <p className="font-black text-slate-800">{p.name}</p>
                                  <p className="text-[10px] font-bold text-blue-500 tracking-widest uppercase">{p.barcode || 'Sin Código'}</p>
                                </div>
                              </div>
                            </td>
                            <td className="py-4 px-4">
                              <span className="text-[10px] font-black px-3 py-1 rounded-full bg-slate-100 text-slate-600 uppercase">
                                {categories.find(c => c.id === p.category_id)?.name ?? '—'}
                              </span>
                            </td>
                            <td className="py-4 px-4 font-black text-right text-blue-600">{config?.currency}{p.price.toFixed(2)}</td>
                            <td className="py-4 px-4 text-center">
                              <span className={`font-black px-3 py-1 rounded-lg ${p.stock <= p.min_stock ? 'bg-red-100 text-red-600' : 'bg-green-100 text-green-600'}`}>
                                {p.stock}
                              </span>
                            </td>
                            <td className="py-4 px-4 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <button onClick={() => setEditingProduct(p)} className="p-3 bg-slate-100 text-blue-400 rounded-xl hover:bg-blue-600 hover:text-white transition-all">
                                  <Settings size={18} />
                                </button>
                                <button onClick={() => handleDeleteProduct(p.id)} className="p-3 bg-slate-100 text-red-400 rounded-xl hover:bg-red-500 hover:text-white transition-all">
                                  <Trash2 size={18} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === 'history' && (
              <motion.div key="history" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="h-full flex flex-col gap-6">
                <div className="bg-white rounded-[3rem] p-10 shadow-sm border border-slate-100 flex-1 overflow-hidden flex flex-col">
                  <div className="flex justify-between items-center mb-8">
                    <h2 className="text-3xl font-black text-slate-900">Registro de Ventas</h2>
                    <div className="flex items-center gap-3">
                      <button type="button" onClick={() => printSalesReport('day')} className="px-5 py-3 rounded-2xl bg-slate-100 font-black text-slate-700 hover:bg-slate-200">PDF Hoy</button>
                      <button type="button" onClick={() => exportSalesExcel('day')} className="px-5 py-3 rounded-2xl bg-slate-100 font-black text-slate-700 hover:bg-slate-200">Excel Hoy</button>
                      <button type="button" onClick={() => printSalesReport('week')} className="px-5 py-3 rounded-2xl bg-slate-100 font-black text-slate-700 hover:bg-slate-200">PDF Semana</button>
                      <button type="button" onClick={() => exportSalesExcel('week')} className="px-5 py-3 rounded-2xl bg-slate-900 text-white font-black hover:bg-black">Excel Semana</button>
                      <div className="bg-blue-50 px-6 py-3 rounded-2xl">
                        <span className="text-xs font-bold text-blue-500 uppercase">Total hoy: </span>
                        <span className="font-black text-blue-900">{config?.currency}{sales.filter(s => !s.is_voided && parseBackendDate(s.created_at).toDateString() === new Date().toDateString()).reduce((s, v) => s + v.total, 0).toFixed(2)}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto">
                    <table className="w-full text-left">
                      <thead className="sticky top-0 bg-white border-b-2 border-slate-50 z-10">
                        <tr>
                          <th className="py-4 text-blue-600 font-bold text-xs uppercase px-4">Fecha/Hora</th>
                          <th className="py-4 text-blue-600 font-bold text-xs uppercase px-4">Método</th>
                          <th className="py-4 text-blue-600 font-bold text-xs uppercase px-4">Items</th>
                          <th className="py-4 text-blue-600 font-bold text-xs uppercase px-4 text-right">Total</th>
                          <th className="py-4 text-blue-600 font-bold text-xs uppercase px-4 text-center">Estado</th>
                          <th className="py-4 text-blue-600 font-bold text-xs uppercase px-4 text-right">Acc.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {sales.length === 0 && (
                          <tr><td colSpan={6} className="py-16 text-center text-slate-400 font-bold">Sin ventas registradas</td></tr>
                        )}
                        {sales.map(s => (
                          <tr key={s.id} className={`${s.is_voided ? 'opacity-50 grayscale bg-red-50/20' : ''} hover:bg-slate-50 transition-colors`}>
                            <td className="py-4 px-4">
                              <p className="font-bold text-slate-800 text-sm">{parseBackendDate(s.created_at).toLocaleString('es-PE')}</p>
                              <p className="text-[10px] font-bold text-blue-500 uppercase tracking-widest">#{s.id}</p>
                            </td>
                            <td className="py-4 px-4">
                              <span className={`text-[10px] font-black px-3 py-1.5 rounded-full uppercase ${
                                s.payment_method === 'efectivo'
                                  ? 'bg-green-100 text-green-700'
                                  : s.payment_method === 'tarjeta'
                                    ? 'bg-blue-100 text-blue-700'
                                    : s.payment_method === 'qr'
                                      ? 'bg-purple-100 text-purple-700'
                                      : s.payment_method.startsWith('mixto_')
                                        ? 'bg-slate-200 text-slate-700'
                                        : 'bg-slate-200 text-slate-700'
                              }`}>
                                {s.payment_method === 'qr'
                                  ? 'Yape/QR'
                                  : s.payment_method.startsWith('mixto_')
                                    ? 'Mixto'
                                    : s.payment_method}
                              </span>
                            </td>
                            <td className="py-4 px-4 text-slate-500 font-bold text-xs">
                              <div className="leading-tight">
                                {(s.items?.reduce((sum, it) => sum + (it.quantity ?? 0), 0) ?? 0)} und
                                <div className="text-[10px] text-slate-400 font-bold">{(s.items?.length ?? 0)} línea(s)</div>
                              </div>
                            </td>
                            <td className="py-4 px-4 font-black text-right text-slate-900">{config?.currency}{s.total.toFixed(2)}</td>
                            <td className="py-4 px-4 text-center">
                              <span className={`text-[10px] font-black px-3 py-1 rounded-full uppercase ${s.is_voided ? 'bg-red-100 text-red-600' : 'bg-green-100 text-green-600'}`}>
                                {s.is_voided ? 'Anulada' : 'OK'}
                              </span>
                            </td>
                            <td className="py-4 px-4 text-right flex justify-end gap-1">
                              {!s.is_voided && (
                                <button
                                  onClick={() => {
                                    printTicket({
                                      saleId: s.id,
                                      createdAt: parseBackendDate(s.created_at),
                                      items: (s.items || []).map(it => ({
                                        name: it.product_name || `Producto ${it.product_id}`,
                                        quantity: it.quantity,
                                        unitPrice: it.price_at_sale
                                      })),
                                      total: s.total,
                                      paymentLabel: s.payment_method,
                                      cashReceived: s.amount_cash ? Number(s.amount_cash) : undefined,
                                      userName: s.user_name
                                    })
                                  }}
                                  className="p-2 text-blue-400 hover:text-blue-600 transition-colors"
                                  title="Imprimir ticket"
                                >
                                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 6 2 18 2 18 9"></polyline><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><rect x="6" y="14" width="12" height="8"></rect></svg>
                                </button>
                              )}
                              {!s.is_voided && user.role === 'admin' && (
                                <button onClick={() => setVoidingSaleId(s.id)} className="p-2 text-red-400 hover:text-red-600 transition-colors" title="Anular venta">
                                  <XCircle size={20} />
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === 'users' && user.role === 'admin' && (
              <motion.div key="users" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="h-full flex flex-col gap-6">
                <div className="bg-white rounded-[3rem] p-10 shadow-sm border border-slate-100 flex-1 flex flex-col overflow-hidden">
                  <div className="flex justify-between items-center mb-8">
                    <h2 className="text-3xl font-black text-slate-900">Gestión de Personal</h2>
                    <button onClick={() => setShowAddUser(true)} className="bg-slate-900 text-white px-8 py-4 rounded-2xl font-black flex items-center gap-3 shadow-lg shadow-slate-200">
                      <UserPlus size={24} /> NUEVO USUARIO
                    </button>
                  </div>
                  <div className="flex-1 overflow-y-auto">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                      {staff.map(u => (
                        <div key={u.id} className="bg-slate-50 p-8 rounded-[2rem] border border-slate-100 relative group">
                          <div className="flex items-center gap-6 mb-6">
                            <div className="w-16 h-16 rounded-[1.5rem] bg-white shadow-sm flex items-center justify-center font-black text-2xl text-blue-600 uppercase border-2 border-blue-50">
                              {u.username[0]}
                            </div>
                            <div>
                              <h3 className="font-black text-xl text-slate-800">{u.username}</h3>
                              <span className={`text-xs font-black px-3 py-1 rounded-full uppercase ${u.role === 'admin' ? 'bg-blue-100 text-blue-700' : 'bg-slate-200 text-slate-600'}`}>{u.role}</span>
                            </div>
                          </div>
                          <div className="space-y-3">
                            <p className="text-sm font-bold text-slate-500 flex justify-between">DNI: <span className="text-slate-900">{u.dni}</span></p>
                            <p className="text-sm font-bold text-slate-500 flex justify-between">Estado: <span className={u.is_active ? 'text-green-600 font-black' : 'text-red-600 font-black'}>{u.is_active ? 'Activo' : 'Inactivo'}</span></p>
                          </div>
                          <div className="absolute top-6 right-6 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button onClick={() => setEditingUser(u)} className="p-2 text-blue-400 hover:text-blue-600 transition-colors" title="Editar usuario">
                              <Settings size={20} />
                            </button>
                            {u.id !== user.id && (
                              <button onClick={() => handleDeleteUser(u.id)} className="p-2 text-blue-400 hover:text-red-500 transition-colors" title="Eliminar usuario">
                                <UserMinus size={20} />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === 'config' && user.role === 'admin' && (
              <motion.div key="config" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="h-full flex flex-col gap-6">
                <div className="bg-white rounded-[3rem] p-10 shadow-sm border border-slate-100 flex-1 flex flex-col overflow-hidden max-w-4xl mx-auto w-full">
                  <div className="flex justify-between items-center mb-8">
                    <h2 className="text-3xl font-black text-slate-900">Ajustes del Sistema</h2>
                    <AnimatePresence>
                      {showConfigSuccess && (
                        <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="bg-green-100 text-green-700 px-6 py-3 rounded-2xl font-bold flex items-center gap-2">
                          <CheckCircle2 size={20} /> Guardado con éxito
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                  <form onSubmit={handleUpdateConfig} className="space-y-8 flex-1 overflow-y-auto pr-4">
                    <div className="grid grid-cols-2 gap-8">
                      <div className="space-y-2">
                        <label className="text-xs font-black text-blue-500 uppercase ml-2">Nombre del Negocio</label>
                        <input required name="business_name" type="text" defaultValue={config?.business_name} className="w-full px-6 py-4 bg-slate-50 rounded-2xl font-bold text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100" />
                      </div>
                      <div className="space-y-2">
                        <label className="text-xs font-black text-blue-500 uppercase ml-2">RUC</label>
                        <input name="ruc" type="text" defaultValue={config?.ruc} className="w-full px-6 py-4 bg-slate-50 rounded-2xl font-bold text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100" />
                      </div>
                      <div className="space-y-2 col-span-2">
                        <label className="text-xs font-black text-blue-500 uppercase ml-2">Dirección Comercial</label>
                        <input name="address" type="text" defaultValue={config?.address} className="w-full px-6 py-4 bg-slate-50 rounded-2xl font-bold text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100" />
                      </div>
                      <div className="space-y-2">
                        <label className="text-xs font-black text-blue-500 uppercase ml-2">Moneda (Símbolo)</label>
                        <input required name="currency" type="text" defaultValue={config?.currency} className="w-full px-6 py-4 bg-slate-50 rounded-2xl font-bold text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100" />
                      </div>
                      <label className="flex items-center gap-4 bg-slate-50 p-6 rounded-2xl cursor-pointer hover:bg-slate-100 transition-colors mt-6">
                        <input name="auto_print" type="checkbox" defaultChecked={config?.auto_print} className="w-6 h-6 rounded-lg text-blue-600 focus:ring-blue-500" />
                        <div>
                          <p className="font-bold text-slate-800">Impresión Automática</p>
                          <p className="text-xs text-slate-400 font-bold uppercase">Imprimir ticket después de cada venta</p>
                        </div>
                      </label>
                    </div>
                    <div className="pt-8 border-t">
                      <div className="flex justify-between items-center mb-6">
                        <h3 className="text-xl font-black text-slate-900">Categorías</h3>
                        <button
                          type="button"
                          onClick={() => { setEditingCategory(null); setShowAddCategory(true) }}
                          className="bg-slate-900 text-white px-6 py-3 rounded-2xl font-black flex items-center gap-2 shadow-lg shadow-slate-200"
                        >
                          <Plus size={18} /> NUEVA CATEGORÍA
                        </button>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {categories.map(c => (
                          <div key={c.id} className="bg-slate-50 border border-slate-100 rounded-[1.5rem] p-6 flex items-center justify-between gap-4">
                            <div className="flex items-center gap-4 min-w-0">
                              <div className="w-10 h-10 rounded-2xl" style={{ backgroundColor: c.color }} />
                              <div className="min-w-0">
                                <p className="font-black text-slate-900 truncate">{c.name}</p>
                                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest truncate">{c.icon || 'Sin icono'}</p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button type="button" onClick={() => setEditingCategory(c)} className="p-3 bg-white rounded-xl shadow-sm text-blue-500 hover:bg-blue-600 hover:text-white transition-all" title="Editar">
                                <Settings size={18} />
                              </button>
                              <button type="button" onClick={() => handleDeleteCategory(c.id)} className="p-3 bg-white rounded-xl shadow-sm text-red-500 hover:bg-red-600 hover:text-white transition-all" title="Eliminar">
                                <Trash2 size={18} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="pt-8 border-t flex justify-end">
                      <button type="submit" className="bg-blue-600 text-white px-12 py-5 rounded-[2rem] font-black text-xl shadow-xl shadow-blue-100 hover:bg-blue-700 transition-all flex items-center gap-3">
                        <Save size={24} /> GUARDAR CAMBIOS
                      </button>
                    </div>
                  </form>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      <AnimatePresence>
        {(editingProduct || showAddProduct) && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-6 z-[100]">
            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} className="bg-white rounded-[3rem] w-full max-w-xl max-h-[90vh] overflow-hidden shadow-2xl flex flex-col">
              <div className="p-8 border-b flex justify-between items-center bg-slate-50/50">
                <h3 className="text-2xl font-black text-slate-900">{editingProduct ? 'Editar Producto' : 'Nuevo Producto'}</h3>
                <button onClick={() => { setEditingProduct(null); setShowAddProduct(false) }} className="p-2 bg-white rounded-xl shadow-sm text-blue-400 hover:text-red-500 transition-all"><XCircle /></button>
              </div>
              <form onSubmit={e => handleSaveProduct(e, !editingProduct)} className="p-6 sm:p-8 grid grid-cols-2 gap-6 overflow-y-auto">
                <div className="space-y-2 col-span-2">
                  <label className="text-xs font-black text-blue-500 uppercase ml-2">Nombre del Producto</label>
                  <input required name="name" type="text" className="w-full px-5 py-3 bg-slate-100 rounded-xl font-bold text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100" defaultValue={editingProduct?.name} />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-black text-blue-500 uppercase ml-2">Precio ({config?.currency})</label>
                  <input required name="price" type="number" step="0.01" min="0" className="w-full px-5 py-3 bg-slate-100 rounded-xl font-bold text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100" defaultValue={editingProduct?.price} />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-black text-blue-500 uppercase ml-2">Stock Actual</label>
                  <input required name="stock" type="number" min="0" className="w-full px-5 py-3 bg-slate-100 rounded-xl font-bold text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100" defaultValue={editingProduct?.stock} />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-black text-blue-500 uppercase ml-2">Stock Mínimo (Alerta)</label>
                  <input required name="min_stock" type="number" min="0" className="w-full px-5 py-3 bg-slate-100 rounded-xl font-bold text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100" defaultValue={editingProduct?.min_stock ?? 5} />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-black text-blue-500 uppercase ml-2">Categoría</label>
                  <select required name="category_id" className="w-full px-5 py-3 bg-slate-100 rounded-xl font-bold appearance-none text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100" defaultValue={editingProduct?.category_id}>
                    {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div className="space-y-2 col-span-2">
                  <label className="text-xs font-black text-blue-500 uppercase ml-2">Código de Barras</label>
                  <input name="barcode" type="text" className="w-full px-5 py-3 bg-slate-100 rounded-xl font-bold text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100" defaultValue={editingProduct?.barcode ?? ''} />
                </div>
                <div className="space-y-2 col-span-2">
                  <label className="text-xs font-black text-blue-500 uppercase ml-2">Imagen del Producto</label>
                  <div className="flex gap-4 items-center">
                    <div className="w-20 h-20 bg-slate-100 rounded-xl flex items-center justify-center overflow-hidden border-2 border-dashed border-slate-200 shrink-0">
                      {editingProduct?.image_url ? (
                        <img src={resolveProductImageSrc(editingProduct.image_url)} className="w-full h-full object-cover" alt="" />
                      ) : (
                        <ImageIcon className="text-slate-300" />
                      )}
                    </div>
                    <input type="file" className="hidden" id="img_upload" onChange={handleImageUpload} accept="image/*" />
                    <label htmlFor="img_upload" className="bg-slate-100 text-slate-600 px-5 py-2 rounded-lg font-bold cursor-pointer hover:bg-slate-200 transition-all flex items-center gap-2">
                      <ImageIcon size={18} /> SUBIR FOTO
                    </label>
                  </div>
                </div>
                <button type="submit" className="col-span-2 bg-blue-600 text-white py-4 rounded-[1.5rem] font-black text-lg shadow-xl shadow-blue-100 hover:bg-blue-700 transition-all mt-2">
                  GUARDAR PRODUCTO
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showAddUser && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-6 z-[100]">
            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} className="bg-white rounded-[3rem] w-full max-w-sm overflow-hidden shadow-2xl">
              <div className="p-8 border-b flex justify-between items-center bg-slate-50/50">
                <h3 className="text-2xl font-black text-slate-900">Nuevo Usuario</h3>
                <button onClick={() => setShowAddUser(false)} className="p-2 bg-white rounded-xl shadow-sm text-blue-400 hover:text-red-500 transition-all"><XCircle /></button>
              </div>
              <form onSubmit={handleSaveUser} className="p-8 space-y-5">
                <div className="space-y-2">
                  <label className="text-xs font-black text-blue-500 uppercase ml-2">Nombre de Usuario</label>
                  <input required name="username" type="text" className="w-full px-5 py-3 bg-slate-100 rounded-xl font-bold text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100" placeholder="Ej: Juan Pérez" />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-black text-blue-500 uppercase ml-2">DNI</label>
                  <input required name="dni" type="text" className="w-full px-5 py-3 bg-slate-100 rounded-xl font-bold text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100" placeholder="8 dígitos" maxLength={8} />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-black text-blue-500 uppercase ml-2">PIN de Acceso</label>
                  <input required name="pin" type="password" className="w-full px-5 py-3 bg-slate-100 rounded-xl font-bold text-blue-900 text-center tracking-[0.5em] focus:outline-none focus:ring-4 focus:ring-blue-100" placeholder="****" maxLength={4} minLength={4} />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-black text-blue-500 uppercase ml-2">Rol</label>
                  <select required name="role" className="w-full px-5 py-3 bg-slate-100 rounded-xl font-bold appearance-none text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100">
                    <option value="vendedor">Vendedor</option>
                    <option value="admin">Administrador</option>
                  </select>
                </div>
                <button type="submit" className="w-full bg-slate-900 text-white py-4 rounded-[1.5rem] font-black text-lg shadow-xl shadow-slate-200 hover:bg-black transition-all mt-2">
                  CREAR USUARIO
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {editingUser && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-6 z-[100]">
            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} className="bg-white rounded-[3rem] w-full max-w-sm overflow-hidden shadow-2xl">
              <div className="p-8 border-b flex justify-between items-center bg-slate-50/50">
                <h3 className="text-2xl font-black text-slate-900">Editar Usuario</h3>
                <button onClick={() => setEditingUser(null)} className="p-2 bg-white rounded-xl shadow-sm text-blue-400 hover:text-red-500 transition-all"><XCircle /></button>
              </div>
              <form onSubmit={handleUpdateUser} className="p-8 space-y-5">
                <div className="space-y-2">
                  <label className="text-xs font-black text-blue-500 uppercase ml-2">Nombre de Usuario</label>
                  <input required name="username" type="text" className="w-full px-5 py-3 bg-slate-100 rounded-xl font-bold text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100" defaultValue={editingUser.username} />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-black text-blue-500 uppercase ml-2">DNI</label>
                  <input required name="dni" type="text" className="w-full px-5 py-3 bg-slate-100 rounded-xl font-bold text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100" defaultValue={editingUser.dni} maxLength={8} />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-black text-blue-500 uppercase ml-2">Rol</label>
                  <select required name="role" className="w-full px-5 py-3 bg-slate-100 rounded-xl font-bold appearance-none text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100" defaultValue={editingUser.role}>
                    <option value="vendedor">Vendedor</option>
                    <option value="admin">Administrador</option>
                  </select>
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-black text-blue-500 uppercase ml-2">Nuevo PIN (opcional)</label>
                  <input name="pin" type="password" className="w-full px-5 py-3 bg-slate-100 rounded-xl font-bold text-blue-900 text-center tracking-[0.5em] focus:outline-none focus:ring-4 focus:ring-blue-100" placeholder="****" maxLength={4} minLength={4} />
                </div>
                <label className="flex items-center gap-4 bg-slate-50 p-5 rounded-2xl cursor-pointer hover:bg-slate-100 transition-colors">
                  <input name="is_active" type="checkbox" defaultChecked={editingUser.is_active} className="w-6 h-6 rounded-lg text-blue-600 focus:ring-blue-500" />
                  <div>
                    <p className="font-bold text-slate-800">Usuario activo</p>
                    <p className="text-xs text-slate-400 font-bold uppercase">Permitir acceso al sistema</p>
                  </div>
                </label>
                <button type="submit" className="w-full bg-slate-900 text-white py-4 rounded-[1.5rem] font-black text-lg shadow-xl shadow-slate-200 hover:bg-black transition-all mt-2">
                  GUARDAR CAMBIOS
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {(showAddCategory || editingCategory) && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-6 z-[100]">
            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} className="bg-white rounded-[3rem] w-full max-w-sm overflow-hidden shadow-2xl">
              <div className="p-8 border-b flex justify-between items-center bg-slate-50/50">
                <h3 className="text-2xl font-black text-slate-900">{editingCategory ? 'Editar Categoría' : 'Nueva Categoría'}</h3>
                <button onClick={() => { setEditingCategory(null); setShowAddCategory(false) }} className="p-2 bg-white rounded-xl shadow-sm text-blue-400 hover:text-red-500 transition-all"><XCircle /></button>
              </div>
              <form onSubmit={e => handleSaveCategory(e, !editingCategory)} className="p-8 space-y-5">
                <div className="space-y-2">
                  <label className="text-xs font-black text-blue-500 uppercase ml-2">Nombre</label>
                  <input required name="name" type="text" className="w-full px-5 py-3 bg-slate-100 rounded-xl font-bold text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100" defaultValue={editingCategory?.name} />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-black text-blue-500 uppercase ml-2">Color</label>
                  <input name="color" type="color" className="w-full h-12 px-3 py-2 bg-slate-100 rounded-xl focus:outline-none focus:ring-4 focus:ring-blue-100" defaultValue={editingCategory?.color ?? '#3b82f6'} />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-black text-blue-500 uppercase ml-2">Icono (texto)</label>
                  <input name="icon" type="text" className="w-full px-5 py-3 bg-slate-100 rounded-xl font-bold text-blue-900 focus:outline-none focus:ring-4 focus:ring-blue-100" defaultValue={editingCategory?.icon ?? ''} placeholder="Ej: Beer" />
                </div>
                <button type="submit" className="w-full bg-blue-600 text-white py-4 rounded-[1.5rem] font-black text-lg shadow-xl shadow-blue-100 hover:bg-blue-700 transition-all mt-2">
                  GUARDAR CATEGORÍA
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showPayment && (
          <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-md flex items-center justify-center p-6 z-[100]">
            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} className="bg-white rounded-[3rem] w-full max-w-[420px] sm:max-w-[460px] max-h-[90vh] overflow-hidden shadow-2xl flex flex-col">
              <div className="p-5 sm:p-8 text-center bg-slate-50 border-b">
                <h3 className="text-blue-500 font-bold uppercase tracking-widest text-xs mb-2">Total a pagar</h3>
                <p className="text-4xl sm:text-6xl font-black text-slate-900 leading-none">{config?.currency}{total.toFixed(2)}</p>
                <p className="text-slate-400 font-bold text-xs mt-2">{cart.reduce((s, i) => s + i.quantity, 0)} productos · {cart.length} línea(s)</p>
              </div>
              <div className="p-5 sm:p-8 space-y-4 overflow-y-auto">
                {checkoutLoading ? (
                  <div className="flex flex-col items-center py-8 gap-4">
                    <RefreshCcw className="animate-spin text-blue-600" size={48} />
                    <p className="font-bold text-slate-600">Procesando venta...</p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      {[
                        { id: 'efectivo' as const, label: 'Efectivo', icon: Banknote, color: 'bg-green-600', soft: 'bg-green-50 border-green-100 text-green-700' },
                        { id: 'tarjeta' as const, label: 'Tarjeta', icon: CreditCard, color: 'bg-blue-600', soft: 'bg-blue-50 border-blue-100 text-blue-700' },
                        { id: 'qr' as const, label: 'Yape / QR', icon: QrCode, color: 'bg-purple-600', soft: 'bg-purple-50 border-purple-100 text-purple-700' },
                        { id: 'mixto' as const, label: 'Mixto', icon: LayoutDashboard, color: 'bg-slate-900', soft: 'bg-slate-50 border-slate-200 text-slate-800' }
                      ].map(m => {
                        const selected = selectedPaymentMethod === m.id
                        return (
                          <button
                            key={m.id}
                            onClick={() => {
                              setSelectedPaymentMethod(m.id)
                              if (m.id === 'mixto' && !mixedCashPart) setMixedCashPart(Math.max(0, total - 0.01).toFixed(2))
                            }}
                            className={`relative p-4 rounded-3xl border-2 transition-all active:scale-95 ${m.soft} ${selected ? 'ring-4 ring-slate-900/10 border-slate-900/20' : ''}`}
                          >
                            <div className={`w-14 h-14 rounded-3xl ${m.color} text-white flex items-center justify-center shadow-xl`}>
                              <m.icon size={28} />
                            </div>
                            <div className="mt-3 text-left">
                              <p className="font-black text-lg">{m.label}</p>
                              <p className="text-[10px] font-black uppercase tracking-widest opacity-60 mt-1">{selected ? 'Seleccionado' : 'Tocar para elegir'}</p>
                            </div>
                            {selected && (
                              <div className="absolute top-4 right-4 text-green-600">
                                <CheckCircle2 size={26} />
                              </div>
                            )}
                          </button>
                        )
                      })}
                    </div>

                    {selectedPaymentMethod === 'efectivo' && (
                      <div className="mt-6 bg-slate-50 border border-slate-100 rounded-3xl p-6 space-y-4">
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <label className="text-xs font-black text-blue-500 uppercase tracking-widest ml-2">Monto recibido</label>
                            <input
                              autoFocus
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder="0.00"
                              className="w-full px-6 py-4 bg-white rounded-2xl font-black text-2xl text-slate-900 focus:outline-none focus:ring-4 focus:ring-blue-100"
                              value={cashReceived}
                              onChange={e => setCashReceived(e.target.value)}
                            />
                          </div>
                          <div className="space-y-2">
                            <label className="text-xs font-black text-blue-500 uppercase tracking-widest ml-2">Vuelto</label>
                            <div className="w-full px-6 py-4 bg-white rounded-2xl font-black text-2xl text-slate-900 border border-slate-100">
                              {config?.currency}{Math.max(0, parseAmount(cashReceived) - total).toFixed(2)}
                            </div>
                          </div>
                        </div>
                        <button
                          onClick={() => {
                            const received = parseAmount(cashReceived)
                            if (received < total) return
                            handleCheckout('efectivo', {
                              paymentLabel: 'Efectivo',
                              cashReceived: received,
                              change: Math.max(0, received - total)
                            })
                          }}
                          disabled={parseAmount(cashReceived) < total}
                          className="w-full bg-green-600 text-white py-5 rounded-2xl font-black text-xl shadow-lg shadow-green-900/20 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          COBRAR EFECTIVO
                        </button>
                      </div>
                    )}

                    {(selectedPaymentMethod === 'tarjeta' || selectedPaymentMethod === 'qr') && (
                      <div className="mt-6">
                        <button
                          onClick={() => {
                            handleCheckout(selectedPaymentMethod, {
                              paymentLabel: selectedPaymentMethod === 'tarjeta' ? 'Tarjeta' : 'Yape / QR'
                            })
                          }}
                          className={`w-full py-5 rounded-2xl font-black text-xl shadow-lg active:scale-95 transition-all ${selectedPaymentMethod === 'tarjeta' ? 'bg-blue-600 text-white shadow-blue-900/20' : 'bg-purple-600 text-white shadow-purple-900/20'}`}
                        >
                          CONFIRMAR {selectedPaymentMethod === 'tarjeta' ? 'TARJETA' : 'YAPE / QR'}
                        </button>
                      </div>
                    )}

                    {selectedPaymentMethod === 'mixto' && (
                      <div className="mt-6 bg-slate-50 border border-slate-100 rounded-3xl p-6 space-y-4">
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <label className="text-xs font-black text-blue-500 uppercase tracking-widest ml-2">Efectivo (parte)</label>
                            <input
                              autoFocus
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder="0.00"
                              className="w-full px-6 py-4 bg-white rounded-2xl font-black text-2xl text-slate-900 focus:outline-none focus:ring-4 focus:ring-blue-100"
                              value={mixedCashPart}
                              onChange={e => setMixedCashPart(e.target.value)}
                            />
                          </div>
                          <div className="space-y-2">
                            <label className="text-xs font-black text-blue-500 uppercase tracking-widest ml-2">Monto recibido</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder="0.00"
                              className="w-full px-6 py-4 bg-white rounded-2xl font-black text-2xl text-slate-900 focus:outline-none focus:ring-4 focus:ring-blue-100"
                              value={cashReceived}
                              onChange={e => setCashReceived(e.target.value)}
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="bg-white rounded-2xl p-4 border border-slate-100">
                            <p className="text-xs font-black uppercase tracking-widest text-slate-400">Resta</p>
                            <p className="text-2xl font-black text-slate-900">{config?.currency}{Math.max(0, total - parseAmount(mixedCashPart)).toFixed(2)}</p>
                          </div>
                          <div className="bg-white rounded-2xl p-4 border border-slate-100">
                            <p className="text-xs font-black uppercase tracking-widest text-slate-400">Vuelto</p>
                            <p className="text-2xl font-black text-slate-900">{config?.currency}{Math.max(0, parseAmount(cashReceived) - parseAmount(mixedCashPart)).toFixed(2)}</p>
                          </div>
                        </div>

                        <div className="bg-white rounded-2xl p-3 border border-slate-100 flex gap-3">
                          <button
                            onClick={() => setMixedSecondMethod('qr')}
                            className={`flex-1 py-3 rounded-2xl font-black transition-all ${mixedSecondMethod === 'qr' ? 'bg-purple-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}
                          >
                            YAPE / QR
                          </button>
                          <button
                            onClick={() => setMixedSecondMethod('tarjeta')}
                            className={`flex-1 py-3 rounded-2xl font-black transition-all ${mixedSecondMethod === 'tarjeta' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}
                          >
                            TARJETA
                          </button>
                        </div>

                        <button
                          onClick={() => {
                            const cashPart = parseAmount(mixedCashPart)
                            const received = parseAmount(cashReceived)
                            const remaining = total - cashPart
                            if (cashPart <= 0 || cashPart >= total) return
                            if (received < cashPart) return
                            const label = `Mixto (${config?.currency}${cashPart.toFixed(2)} + ${mixedSecondMethod === 'qr' ? 'Yape/QR' : 'Tarjeta'} ${config?.currency}${remaining.toFixed(2)})`
                            handleCheckout(`mixto_${mixedSecondMethod}`, {
                              paymentLabel: label,
                              cashReceived: received,
                              change: Math.max(0, received - cashPart),
                              amountCash: cashPart,
                              amountDigital: remaining
                            })
                          }}
                          disabled={
                            parseAmount(mixedCashPart) <= 0 ||
                            parseAmount(mixedCashPart) >= total ||
                            parseAmount(cashReceived) < parseAmount(mixedCashPart)
                          }
                          className="w-full bg-slate-900 text-white py-5 rounded-2xl font-black text-xl shadow-lg shadow-slate-900/20 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          COBRAR MIXTO
                        </button>
                      </div>
                    )}

                    <div className="mt-6">
                      <button
                        onClick={() => setShowPaymentCartSummary(v => !v)}
                        className="w-full py-4 rounded-2xl bg-slate-100 text-slate-700 font-black uppercase tracking-widest text-xs hover:bg-slate-200 transition-all"
                      >
                        {showPaymentCartSummary ? 'OCULTAR DETALLE' : 'VER DETALLE DEL CARRITO'}
                      </button>
                      {showPaymentCartSummary && (
                        <div className="mt-3 bg-white border border-slate-100 rounded-2xl max-h-56 overflow-y-auto">
                          {cart.map(item => (
                            <div key={item.product.id} className="flex justify-between gap-4 px-5 py-3 border-b last:border-b-0">
                              <div className="min-w-0">
                                <p className="font-black text-sm text-slate-800 truncate">{item.quantity} x {item.product.name}</p>
                                <p className="text-[11px] font-bold text-slate-400">{config?.currency}{item.product.price.toFixed(2)} c/u</p>
                              </div>
                              <div className="font-black text-sm text-slate-900 whitespace-nowrap">{config?.currency}{(item.product.price * item.quantity).toFixed(2)}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <button
                      onClick={() => {
                        setShowPayment(false)
                        setSelectedPaymentMethod(null)
                        setCashReceived('')
                        setMixedCashPart('')
                        setMixedSecondMethod('qr')
                        setShowPaymentCartSummary(false)
                      }}
                      className="w-full py-5 bg-red-50 hover:bg-red-100 text-red-700 rounded-2xl font-black text-lg transition-all mt-4"
                    >
                      CANCELAR
                    </button>
                  </>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {saleSuccess && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-green-600 flex flex-col items-center justify-center text-white z-[200]">
            <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', damping: 10 }} className="bg-white text-green-600 p-8 rounded-[3rem] mb-8">
              <CheckCircle2 size={120} />
            </motion.div>
            <h2 className="text-6xl font-black mb-4 text-center">¡VENTA EXITOSA!</h2>
            <p className="text-green-200 font-bold text-xl text-center mb-12">
              {lastSaleId ? `Venta #${lastSaleId} · ` : ''}{config?.currency}{(lastSaleTotal ?? 0).toFixed(2)}{lastSalePaymentLabel ? ` · ${lastSalePaymentLabel}` : ''}
              {typeof lastSaleChange === 'number' ? ` · Vuelto: ${config?.currency}${lastSaleChange.toFixed(2)}` : ''}
            </p>
            <div className="flex gap-4">
              <button
                onClick={() => setSaleSuccess(false)}
                className="bg-green-700 hover:bg-green-800 text-white px-8 py-4 rounded-[2rem] font-black text-xl transition-all shadow-xl"
              >
                NUEVA VENTA
              </button>
              <button
                onClick={() => {
                  printTicket({
                    saleId: lastSaleId ?? undefined,
                    createdAt: new Date(),
                    items: lastSaleItems,
                    total: lastSaleTotal ?? 0,
                    paymentLabel: lastSalePaymentLabel ?? '',
                    cashReceived: typeof lastSaleChange === 'number' ? (lastSaleTotal ?? 0) + lastSaleChange : undefined,
                    change: lastSaleChange ?? undefined,
                    userName: user?.username
                  })
                }}
                className="bg-white text-green-600 hover:bg-slate-50 px-8 py-4 rounded-[2rem] font-black text-xl transition-all shadow-xl"
              >
                IMPRIMIR TICKET
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export default App
