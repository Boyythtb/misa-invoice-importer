import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  BookmarkCheck,
  Building2,
  Calculator,
  Calendar,
  CheckCircle2,
  DownloadCloud,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Globe,
  HelpCircle,
  KeyRound,
  Landmark,
  ListChecks,
  Loader2,
  PackageCheck,
  Plus,
  Receipt,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  UploadCloud,
  Warehouse,
  X,
} from 'lucide-react'
import type { BankInvoiceSummary, FailedGdtItem, GdtStatsSummary, InvoiceItem, ParseError, ParsedInvoice } from './types'
import tboyyLogo from './assets/tboyy-logo.jpg'

const PURCHASE_TYPES = [
  'Mua hàng trong nước không qua kho',
  'Mua hàng trong nước nhập kho',
]

const PAYMENT_STATUSES = ['Chưa thanh toán', 'Tiền mặt', 'Chuyển khoản']

const COMMON_DEBIT_ACCOUNTS = [
  { code: '6427', label: '6427 - Chi phí quản lý DN (Phần mềm, tiếp khách, vệ sinh...)' },
  { code: '6277', label: '6277 - Chi phí dịch vụ mua ngoài (Gia công TP, in ấn, đóng gói)' },
  { code: '152', label: '152 - Nguyên liệu, vật liệu (Giấy, duplex, ivory, keo, túi, thùng...)' },
  { code: '1561', label: '1561 - Giá mua hàng hóa (Nhập kho)' },
  { code: '6428', label: '6428 - Chi phí bằng tiền khác' },
  { code: '153', label: '153 - Công cụ, dụng cụ' },
  { code: '242', label: '242 - Chi phí trả trước' },
  { code: '211', label: '211 - Tài sản cố định hữu hình' },
]

const COMMON_CREDIT_ACCOUNTS = [
  { code: '331', label: '331 - Phải trả cho người bán' },
  { code: '1111', label: '1111 - Tiền mặt' },
  { code: '1121', label: '1121 - Tiền gửi ngân hàng' },
]

const formatVND = (n: number) =>
  new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(n || 0)

const toDDMMYYYY = (isoDate: string) => {
  const [y, m, d] = isoDate.split('-')
  return y && m && d ? `${d}/${m}/${y}` : isoDate
}

const getTodayIso = () => {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

const defaultDateRange = () => {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  return {
    from: `${y}-${m}-01`,
    to: getTodayIso(),
  }
}

export default function App() {
  const initialRange = useMemo(() => defaultDateRange(), [])
  const [activeNav, setActiveNav] = useState<'step1' | 'step2' | 'step3' | 'settings'>('step1')
  const [invoices, setInvoices] = useState<ParsedInvoice[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<'items' | 'invoices' | 'bank'>('items')
  const [searchQuery, setSearchQuery] = useState('')
  const [caseFilter, setCaseFilter] = useState<string>('ALL')
  const [fromDate, setFromDate] = useState(initialRange.from)
  const [toDate, setToDate] = useState(initialRange.to)
  const [defaultWarehouse, setDefaultWarehouse] = useState('152')
  const [gdtStats, setGdtStats] = useState<{ label: string; count: number }[]>([])
  const [gdtSummary, setGdtSummary] = useState<GdtStatsSummary | null>(null)
  const [bankInvoices, setBankInvoices] = useState<BankInvoiceSummary[]>([])
  const [isDragging, setIsDragging] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const [toast, setToast] = useState<{
    type: 'success' | 'error' | 'info'
    text: string
  } | null>(null)
  const [parseErrors, setParseErrors] = useState<ParseError[]>([])
  const [showGuide, setShowGuide] = useState(false)
  const [showCredsModal, setShowCredsModal] = useState(false)
  const [showFetchModeModal, setShowFetchModeModal] = useState(false)
  const [fetchSummaryModal, setFetchSummaryModal] = useState<{
    cancelled: boolean
    rateLimited?: boolean
    fromDate: string
    toDate: string
    totalInvoices: number
    totalItems: number
    warehouseItems: number
    expenseItems: number
    totalPreTax: number
    totalVat: number
    totalPayment: number
    caseStats: { label: string; count: number }[]
    errorCount: number
    failedItems: FailedGdtItem[]
    statsSummary: GdtStatsSummary
  } | null>(null)
  const [gdtUser, setGdtUser] = useState('')
  const [gdtPass, setGdtPass] = useState('')
  const [misaUser, setMisaUser] = useState('')
  const [misaPass, setMisaPass] = useState('')
  const [waitingGdtLogin, setWaitingGdtLogin] = useState(false)
  const [gdtProgressText, setGdtProgressText] = useState('')
  const [updateInfo, setUpdateInfo] = useState<{
    current_version: string
    latest_version?: string
    download_url?: string
    release_notes?: string
    size_mb?: number
    has_update: boolean
  } | null>(null)
  const [showUpdateModal, setShowUpdateModal] = useState(false)
  const [isUpdating, setIsUpdating] = useState(false)
  const autoFetchedRef = useRef(false)
  const pendingResumeRef = useRef<{
    items: FailedGdtItem[]
    summary: typeof fetchSummaryModal
  } | null>(null)

  useEffect(() => {
    const loadCreds = async () => {
      const api = window.pywebview?.api
      if (!api) return
      try {
        const res = await api.get_saved_credentials()
        if (res.ok) {
          setGdtUser(res.gdt.username || '')
          setGdtPass(res.gdt.password || '')
          setMisaUser(res.misa.username || '')
          setMisaPass(res.misa.password || '')
        }
      } catch {
        // pywebview bridge may still be initializing
      }
    }
    const t = setTimeout(loadCreds, 350)
    const uTimer = setTimeout(async () => {
      try {
        const api = window.pywebview?.api
        if (!api) return
        const upd = await api.check_app_update()
        if (upd?.ok) {
          setUpdateInfo(upd)
        }
      } catch {
        // ignore offline update check errors
      }
    }, 2000)
    return () => {
      clearTimeout(t)
      clearTimeout(uTimer)
    }
  }, [])

  useEffect(() => {
    if (!waitingGdtLogin) return
    let sawWindowOpen = false
    let closedTicks = 0
    const timer = setInterval(async () => {
      const api = window.pywebview?.api
      if (!api) return
      try {
        const status = await api.check_gdt_logged_in()
        if (!status.window_open) {
          closedTicks += 1
          if (sawWindowOpen || closedTicks >= 6) {
            setWaitingGdtLogin(false)
          }
          return
        }
        sawWindowOpen = true
        closedTicks = 0
        if (status.logged_in && !autoFetchedRef.current) {
          autoFetchedRef.current = true
          setWaitingGdtLogin(false)
          const pending = pendingResumeRef.current
          if (pending) {
            pendingResumeRef.current = null
            showToast('info', 'Đã đăng nhập lại Cổng Thuế! Đang tự động chạy tiếp từ hóa đơn bị dừng...')
            await handleRetryFailedGdt(pending.items, pending.summary, true)
          } else {
            showToast('info', 'Đã đăng nhập Cổng Thuế thành công! Đang tự động lấy hóa đơn trong tháng...')
            await handleFetchGdt()
          }
        }
      } catch {
        // ignore transient pywebview bridge errors while window opens/closes
      }
    }, 1800)
    return () => clearInterval(timer)
  }, [waitingGdtLogin, fromDate, toDate])

  const showToast = (type: 'success' | 'error' | 'info', text: string) => {
    setToast({ type, text })
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev))
    }, 6000)
  }

  const mergeInvoices = (incoming: ParsedInvoice[]) => {
    if (!incoming.length) return
    setInvoices((prev) => {
      const existingIds = new Set(prev.map((i) => i.id))
      const fresh = incoming.filter((i) => !existingIds.has(i.id))
      const merged = [...prev, ...fresh]
      if (!selectedId && merged.length > 0) {
        setSelectedId(merged[0].id)
      } else if (fresh.length > 0) {
        setSelectedId(fresh[0].id)
      }
      return merged
    })
  }

  const handleOpenGdtPortal = async () => {
    const api = window.pywebview?.api
    if (!api) {
      showToast('error', 'Ứng dụng chưa kết nối được với Python backend.')
      return
    }
    const hasExistingGdt = invoices.some((i) => i.source_case && i.source_case !== 'XML')
    await api.open_gdt_portal()
    if (hasExistingGdt) {
      autoFetchedRef.current = true
      setWaitingGdtLogin(false)
    } else {
      autoFetchedRef.current = false
      setWaitingGdtLogin(true)
    }
    showToast(
      'info',
      'Đã mở Cổng Thuế TCT. Sau khi bạn nhập Captcha và đăng nhập xong, app sẽ TỰ ĐỘNG lấy toàn bộ hóa đơn trong tháng.'
    )
  }

  const handleSaveCredentials = async () => {
    const api = window.pywebview?.api
    if (!api) return
    if (gdtUser.trim()) {
      await api.save_credentials('gdt', gdtUser.trim(), gdtPass)
    }
    if (misaUser.trim()) {
      await api.save_credentials('misa', misaUser.trim(), misaPass)
    }
    setShowCredsModal(false)
    showToast('success', 'Đã lưu & mã hóa tài khoản Thuế TCT và MISA AMIS cho các lần sau.')
  }

  const handleOpenMisaAndImport = async () => {
    const api = window.pywebview?.api
    if (!api) return
    if (!invoices.length) {
      showToast('error', 'Chưa có hóa đơn nào để nhập vào MISA.')
      return
    }
    setIsBusy(true)
    try {
      const res = await api.open_misa_and_prepare(invoices)
      if (!res.ok) {
        showToast('error', res.error || 'Không mở được MISA AMIS.')
        return
      }
      showToast(
        'success',
        `Đã mở MISA AMIS (tự điền tài khoản nếu đã lưu) và chuẩn bị sẵn file Excel tại: ${res.excel_path}`
      )
    } finally {
      setIsBusy(false)
    }
  }

  const executeFetchGdt = async (mode: 'replace' | 'append') => {
    const api = window.pywebview?.api
    if (!api) return
    setShowFetchModeModal(false)
    setIsBusy(true)
    setParseErrors([])
    if (mode === 'replace') {
      setGdtStats([])
      setGdtSummary(null)
      setBankInvoices([])
    }
    setGdtProgressText('Đang kết nối Cổng Thuế TCT...')
    const progTimer = setInterval(async () => {
      try {
        const p = await api.get_gdt_progress()
        if (p?.progress) setGdtProgressText(p.progress)
      } catch {
        // ignore
      }
    }, 500)
    try {
      const res = await api.fetch_gdt_invoices(toDDMMYYYY(fromDate), toDDMMYYYY(toDate))
      if (!res.ok) {
        if (res.need_login) {
          await api.open_gdt_portal()
        }
        showToast('error', res.error || 'Chưa lấy được hóa đơn từ Cổng Thuế.')
        return
      }
      if (res.errors?.length) {
        setParseErrors(res.errors.map((e) => ({ file: e.label, error: e.error })))
      }
      const list = res.invoices || []
      if (mode === 'replace') {
        if (res.caseStats) setGdtStats(res.caseStats)
        setInvoices((prev) => {
          const xmlOnly = prev.filter((i) => !i.source_case || i.source_case === 'XML')
          const existingIds = new Set(xmlOnly.map((i) => i.id))
          const fresh = list.filter((i) => !existingIds.has(i.id))
          const next = [...fresh, ...xmlOnly]
          setSelectedId(next.length > 0 ? next[0].id : null)
          return next
        })
      } else {
        if (list.length > 0) {
          mergeInvoices(list)
        }
        if (res.caseStats) {
          setGdtStats((prev) => {
            if (!prev.length) return res.caseStats || []
            const map = new Map(prev.map((s) => [s.label, s.count]))
            for (const s of res.caseStats || []) {
              map.set(s.label, (map.get(s.label) || 0) + s.count)
            }
            return Array.from(map.entries()).map(([label, count]) => ({ label, count }))
          })
        }
      }
      const totalItems = list.reduce((s, inv) => s + inv.items.length, 0)
      const warehouseItems = list.reduce(
        (s, inv) => s + inv.items.filter((it) => it.is_warehouse).length,
        0
      )
      const totalPreTax = list.reduce((s, inv) => s + (inv.total_before_tax || 0), 0)
      const totalVat = list.reduce((s, inv) => s + (inv.total_vat || 0), 0)
      const totalPayment = list.reduce((s, inv) => s + (inv.total_payment || 0), 0)
      const defaultSum: GdtStatsSummary = {
        totalChecked: list.length,
        replacedCount: 0,
        bankCount: 0,
        bankPreTax: 0,
        bankVat: 0,
        bankPayment: 0,
      }

      const nextBanks = res.bankInvoices || []
      if (mode === 'replace') {
        setBankInvoices(nextBanks)
      } else if (nextBanks.length > 0) {
        setBankInvoices((prev) => {
          const seen = new Set(prev.map((b) => b.id))
          return [...prev, ...nextBanks.filter((b) => !seen.has(b.id))]
        })
      }

      const nextSum = res.statsSummary || defaultSum
      if (mode === 'replace') {
        setGdtSummary(nextSum)
      } else {
        setGdtSummary((prev) =>
          prev
            ? {
                totalChecked: prev.totalChecked + nextSum.totalChecked,
                replacedCount: prev.replacedCount + nextSum.replacedCount,
                bankCount: prev.bankCount + nextSum.bankCount,
                bankPreTax: prev.bankPreTax + nextSum.bankPreTax,
                bankVat: prev.bankVat + nextSum.bankVat,
                bankPayment: prev.bankPayment + nextSum.bankPayment,
              }
            : nextSum
        )
      }

      setFetchSummaryModal({
        cancelled: Boolean(res.cancelled),
        rateLimited: Boolean(res.rateLimited),
        fromDate: toDDMMYYYY(fromDate),
        toDate: toDDMMYYYY(toDate),
        totalInvoices: list.length,
        totalItems,
        warehouseItems,
        expenseItems: totalItems - warehouseItems,
        totalPreTax,
        totalVat,
        totalPayment,
        caseStats: res.caseStats || [],
        errorCount: res.errors?.length || 0,
        failedItems: res.failedItems || [],
        statsSummary: res.statsSummary || defaultSum,
      })
      if (list.length > 0) {
        setViewMode('items')
        showToast(
          res.cancelled ? 'info' : 'success',
          res.cancelled
            ? `Đã dừng theo yêu cầu! Giữ lại ${list.length} hóa đơn vừa lấy.`
            : `Đã hoàn tất! Lấy được ${list.length} hóa đơn từ 3 trường hợp.`
        )
      } else {
        showToast('info', res.cancelled ? 'Đã dừng tra cứu.' : 'Không tìm thấy hóa đơn mua vào nào trong khoảng ngày đã chọn.')
      }
    } catch (err) {
      showToast('error', `Lỗi khi lấy hóa đơn: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      clearInterval(progTimer)
      setGdtProgressText('')
      setIsBusy(false)
    }
  }

  const handleRetryFailedGdt = async (
    overrideItems?: FailedGdtItem[],
    overrideSummary?: typeof fetchSummaryModal,
    skipLoginCheck = false
  ) => {
    const api = window.pywebview?.api
    const prevSummary = overrideSummary !== undefined ? overrideSummary : fetchSummaryModal
    const itemsToRetry = overrideItems || prevSummary?.failedItems || []
    if (!api || !itemsToRetry.length) return

    if (!skipLoginCheck) {
      try {
        const loginStatus = await api.check_gdt_logged_in()
        if (!loginStatus.window_open || !loginStatus.logged_in) {
          pendingResumeRef.current = { items: itemsToRetry, summary: prevSummary }
          autoFetchedRef.current = false
          setFetchSummaryModal(null)
          await api.open_gdt_portal()
          setWaitingGdtLogin(true)
          showToast(
            'info',
            'Đã mở cửa sổ Cổng Thuế mới — hãy nhập Captcha & Đăng nhập lại, app sẽ TỰ ĐỘNG chạy tiếp từ hóa đơn bị dừng!'
          )
          return
        }
      } catch {
        // continue to retry call which will prompt login if needed
      }
    }

    setFetchSummaryModal(null)
    setIsBusy(true)
    setParseErrors([])
    setGdtProgressText(`Đang chuẩn bị chạy tiếp ${itemsToRetry.length} mục...`)
    const progTimer = setInterval(async () => {
      try {
        const p = await api.get_gdt_progress()
        if (p?.progress) setGdtProgressText(p.progress)
      } catch {
        // ignore
      }
    }, 500)
    try {
      const res = await api.retry_failed_gdt_invoices(itemsToRetry)
      if (!res.ok) {
        if (res.need_login) await api.open_gdt_portal()
        showToast('error', res.error || 'Lỗi khi quét lại hóa đơn.')
        return
      }
      const recovered = res.invoices || []
      if (recovered.length > 0) {
        mergeInvoices(recovered)
        setViewMode('items')
      }
      if (res.errors?.length) {
        setParseErrors(res.errors.map((e) => ({ file: e.label, error: e.error })))
      }
      const mergedStatsMap = new Map((prevSummary?.caseStats || []).map((s) => [s.label, s.count]))
      for (const s of res.caseStats || []) {
        mergedStatsMap.set(s.label, (mergedStatsMap.get(s.label) || 0) + s.count)
      }
      setGdtStats(Array.from(mergedStatsMap.entries()).map(([label, count]) => ({ label, count })))

      const recItems = recovered.reduce((s, inv) => s + inv.items.length, 0)
      const recWh = recovered.reduce((s, inv) => s + inv.items.filter((it) => it.is_warehouse).length, 0)
      const recPreTax = recovered.reduce((s, inv) => s + (inv.total_before_tax || 0), 0)
      const recVat = recovered.reduce((s, inv) => s + (inv.total_vat || 0), 0)
      const recPayment = recovered.reduce((s, inv) => s + (inv.total_payment || 0), 0)

      const retriedBanks = res.bankInvoices || []
      let addedBanks: BankInvoiceSummary[] = []
      if (retriedBanks.length > 0) {
        const existingBankIds = new Set(bankInvoices.map((b) => b.id))
        addedBanks = retriedBanks.filter((b) => !existingBankIds.has(b.id))
        if (addedBanks.length > 0) {
          setBankInvoices((prev) => {
            const seen = new Set(prev.map((b) => b.id))
            return [...prev, ...addedBanks.filter((b) => !seen.has(b.id))]
          })
        }
      }
      const addedBankPre = addedBanks.reduce((s, b) => s + (b.total_before_tax || 0), 0)
      const addedBankVat = addedBanks.reduce((s, b) => s + (b.total_vat || 0), 0)
      const addedBankPay = addedBanks.reduce((s, b) => s + (b.total_payment || 0), 0)
      const addedReplaced = res.statsSummary?.replacedCount || 0

      const baseSum = prevSummary?.statsSummary || {
        totalChecked: (prevSummary?.totalInvoices || 0) + recovered.length,
        replacedCount: 0,
        bankCount: 0,
        bankPreTax: 0,
        bankVat: 0,
        bankPayment: 0,
      }
      const mergedCheckedByCase: Record<string, number> = { ...(baseSum.checkedByCase || {}) }
      for (const [ck, cv] of Object.entries(res.statsSummary?.checkedByCase || {})) {
        mergedCheckedByCase[ck] = (mergedCheckedByCase[ck] || 0) + Number(cv || 0)
      }
      const nextSum: GdtStatsSummary = {
        totalChecked: baseSum.totalChecked,
        replacedCount: baseSum.replacedCount + addedReplaced,
        bankCount: baseSum.bankCount + addedBanks.length,
        bankPreTax: baseSum.bankPreTax + addedBankPre,
        bankVat: baseSum.bankVat + addedBankVat,
        bankPayment: baseSum.bankPayment + addedBankPay,
        checkedByCase: mergedCheckedByCase,
        portalExpectedTotal: baseSum.portalExpectedTotal,
        portalExpectedByCase: baseSum.portalExpectedByCase,
      }
      setGdtSummary(nextSum)

      setFetchSummaryModal({
        cancelled: Boolean(res.cancelled),
        rateLimited: Boolean(res.rateLimited),
        fromDate: prevSummary?.fromDate || toDDMMYYYY(fromDate),
        toDate: prevSummary?.toDate || toDDMMYYYY(toDate),
        totalInvoices: (prevSummary?.totalInvoices || 0) + recovered.length,
        totalItems: (prevSummary?.totalItems || 0) + recItems,
        warehouseItems: (prevSummary?.warehouseItems || 0) + recWh,
        expenseItems: (prevSummary?.expenseItems || 0) + (recItems - recWh),
        totalPreTax: (prevSummary?.totalPreTax || 0) + recPreTax,
        totalVat: (prevSummary?.totalVat || 0) + recVat,
        totalPayment: (prevSummary?.totalPayment || 0) + recPayment,
        caseStats: Array.from(mergedStatsMap.entries()).map(([label, count]) => ({ label, count })),
        errorCount: res.errors?.length || 0,
        failedItems: res.failedItems || [],
        statsSummary: nextSum,
      })
      showToast(
        recovered.length > 0 ? 'success' : 'info',
        `Đã quét lại: lấy thêm được ${recovered.length}/${itemsToRetry.length} hóa đơn!`
      )
    } catch (err) {
      showToast('error', `Lỗi khi quét lại hóa đơn: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      clearInterval(progTimer)
      setGdtProgressText('')
      setIsBusy(false)
    }
  }

  const handleFetchGdt = async () => {
    const hasExistingGdt = invoices.some((i) => i.source_case && i.source_case !== 'XML')
    if (hasExistingGdt) {
      setShowFetchModeModal(true)
      return
    }
    await executeFetchGdt('replace')
  }

  const handlePickFiles = async () => {
    const api = window.pywebview?.api
    if (!api) {
      showToast('error', 'Ứng dụng chưa kết nối được với Python backend.')
      return
    }
    setIsBusy(true)
    try {
      const res = await api.pick_xml_files()
      if (!res.ok) {
        showToast('error', res.error || 'Không đọc được file XML.')
        return
      }
      if (res.cancelled) return
      if (res.errors?.length) setParseErrors(res.errors)
      if (res.invoices?.length) {
        mergeInvoices(res.invoices)
        setActiveNav('step2')
        showToast('success', `Đã đọc thành công ${res.invoices.length} hóa đơn XML.`)
      }
    } finally {
      setIsBusy(false)
    }
  }

  const handlePickFolder = async () => {
    const api = window.pywebview?.api
    if (!api) return
    setIsBusy(true)
    try {
      const res = await api.pick_xml_folder()
      if (!res.ok) {
        showToast('error', res.error || 'Không đọc được thư mục XML.')
        return
      }
      if (res.cancelled) return
      if (res.errors?.length) setParseErrors(res.errors)
      if (res.invoices?.length) {
        mergeInvoices(res.invoices)
        setActiveNav('step2')
        showToast('success', `Đã quét và đọc ${res.invoices.length} hóa đơn XML từ thư mục.`)
      }
    } finally {
      setIsBusy(false)
    }
  }

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    const api = window.pywebview?.api
    if (!api) return

    const droppedFiles = Array.from(e.dataTransfer.files).filter((f) =>
      f.name.toLowerCase().endsWith('.xml')
    )
    if (!droppedFiles.length) {
      showToast('error', 'Vui lòng kéo thả các file hóa đơn định dạng .xml')
      return
    }

    setIsBusy(true)
    try {
      const payload = await Promise.all(
        droppedFiles.map(async (file) => ({
          name: file.name,
          content: await file.text(),
        }))
      )
      const res = await api.parse_dropped_xmls(payload)
      if (res.errors?.length) setParseErrors(res.errors)
      if (res.invoices?.length) {
        mergeInvoices(res.invoices)
        setActiveNav('step2')
        showToast('success', `Đã đọc ${res.invoices.length} hóa đơn vừa kéo thả.`)
      }
    } finally {
      setIsBusy(false)
    }
  }

  const selectedInvoice = useMemo(
    () => invoices.find((i) => i.id === selectedId) || null,
    [invoices, selectedId]
  )

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return invoices.filter((inv) => {
      if (caseFilter !== 'ALL' && (inv.source_case || 'XML') !== caseFilter) {
        return false
      }
      if (!q) return true
      return (
        inv.seller_name.toLowerCase().includes(q) ||
        inv.seller_tax_code.toLowerCase().includes(q) ||
        inv.invoice_number.toLowerCase().includes(q) ||
        inv.supplier_code.toLowerCase().includes(q) ||
        inv.items.some((it) => it.item_name.toLowerCase().includes(q))
      )
    })
  }, [invoices, searchQuery, caseFilter])

  // Flattened item rows for the "Danh sách hàng hóa (Chọn nhập kho)" view
  const flattenedItems = useMemo(() => {
    const rows: { invoice: ParsedInvoice; item: InvoiceItem; itemIndex: number }[] = []
    for (const inv of filteredInvoices) {
      inv.items.forEach((item, itemIndex) => {
        const q = searchQuery.trim().toLowerCase()
        if (
          q &&
          !item.item_name.toLowerCase().includes(q) &&
          !inv.seller_name.toLowerCase().includes(q) &&
          !inv.invoice_number.toLowerCase().includes(q)
        ) {
          return
        }
        rows.push({ invoice: inv, item, itemIndex })
      })
    }
    return rows
  }, [filteredInvoices, searchQuery])

  const totals = useMemo(() => {
    return invoices.reduce(
      (acc, inv) => {
        acc.count += 1
        acc.items += inv.items.length
        acc.warehouseItems += inv.items.filter((i) => i.is_warehouse).length
        acc.beforeTax += inv.total_before_tax || 0
        acc.vat += inv.total_vat || 0
        acc.payment += inv.total_payment || 0
        return acc
      },
      { count: 0, items: 0, warehouseItems: 0, beforeTax: 0, vat: 0, payment: 0 }
    )
  }, [invoices])

  const updateInvoiceField = <K extends keyof ParsedInvoice>(
    id: string,
    field: K,
    value: ParsedInvoice[K]
  ) => {
    setInvoices((prev) =>
      prev.map((inv) => {
        if (inv.id !== id) return inv
        const updated = { ...inv, [field]: value }
        if (field === 'payment_status') {
          const nextCredit =
            value === 'Tiền mặt' ? '1111' : value === 'Chuyển khoản' ? '1121' : '331'
          updated.items = updated.items.map((it) => ({
            ...it,
            credit_account: nextCredit,
          }))
        } else if (field === 'purchase_type') {
          const isWh = value === 'Mua hàng trong nước nhập kho'
          updated.items = updated.items.map((it) => ({
            ...it,
            is_warehouse: isWh,
            debit_account: isWh ? '1561' : '6427',
            warehouse_code: isWh ? it.warehouse_code || defaultWarehouse : '',
          }))
        }
        return updated
      })
    )
  }

  const updateItemField = <K extends keyof InvoiceItem>(
    invId: string,
    itemIndex: number,
    field: K,
    value: InvoiceItem[K]
  ) => {
    setInvoices((prev) =>
      prev.map((inv) => {
        if (inv.id !== invId) return inv
        const nextItems = inv.items.map((it, idx) => {
          if (idx !== itemIndex) return it
          const updated = { ...it, [field]: value }
          if (field === 'debit_account') {
            if (value === '6277' && !updated.cost_item_code) {
              updated.cost_item_code = 'DVMNSXC'
            } else if (value === '152') {
              updated.is_warehouse = true
              updated.warehouse_code = updated.warehouse_code || defaultWarehouse
              updated.cost_item_code = ''
            }
          }
          return updated
        })
        return { ...inv, items: nextItems }
      })
    )
  }

  const toggleItemWarehouse = (invId: string, itemIndex: number, checked: boolean) => {
    setInvoices((prev) =>
      prev.map((inv) => {
        if (inv.id !== invId) return inv
        const nextItems = inv.items.map((it, idx) => {
          if (idx !== itemIndex) return it
          return {
            ...it,
            is_warehouse: checked,
            item_code: checked ? (it.item_code === 'CPMH' ? '' : it.item_code) : (it.item_code || 'CPMH'),
            debit_account: checked ? '152' : (it.debit_account === '152' || it.debit_account === '1561' ? '6427' : it.debit_account),
            warehouse_code: checked ? it.warehouse_code || defaultWarehouse : '',
            cost_item_code: checked ? '' : it.cost_item_code,
          }
        })
        return { ...inv, items: nextItems }
      })
    )
  }

  const setAllItemsWarehouse = (checked: boolean) => {
    setInvoices((prev) =>
      prev.map((inv) => ({
        ...inv,
        purchase_type: checked
          ? 'Mua hàng trong nước nhập kho'
          : 'Mua hàng trong nước không qua kho',
        items: inv.items.map((it) => ({
          ...it,
          is_warehouse: checked,
          item_code: checked ? (it.item_code === 'CPMH' ? '' : it.item_code) : (it.item_code || 'CPMH'),
          debit_account: checked ? '152' : '6427',
          warehouse_code: checked ? it.warehouse_code || defaultWarehouse : '',
          cost_item_code: checked ? '' : it.cost_item_code,
        })),
      }))
    )
  }

  const applyDebitToAllItems = (invId: string, debitAccount: string) => {
    setInvoices((prev) =>
      prev.map((inv) => {
        if (inv.id !== invId) return inv
        return {
          ...inv,
          items: inv.items.map((it) => ({ ...it, debit_account: debitAccount })),
        }
      })
    )
  }

  const handleSaveSupplierRule = async (inv: ParsedInvoice) => {
    const api = window.pywebview?.api
    if (!api) return
    if (!inv.seller_tax_code) {
      showToast('error', 'Hóa đơn này chưa có Mã số thuế NCC nên không thể lưu quy tắc theo MST.')
      return
    }
    try {
      const firstItem = inv.items[0]
      await api.save_supplier_rule({
        tax_code: inv.seller_tax_code,
        supplier_code: inv.supplier_code,
        supplier_name: inv.seller_name,
        purchase_type: inv.purchase_type,
        payment_status: inv.payment_status,
        default_debit_account: firstItem?.debit_account || '6427',
        default_credit_account: firstItem?.credit_account || '331',
      })
      for (const item of inv.items) {
        if (item.item_code || item.warehouse_code || item.debit_account !== '6427') {
          await api.save_item_rule({
            item_name: item.item_name,
            item_code: item.item_code,
            debit_account: item.debit_account,
            warehouse_code: item.warehouse_code,
          })
        }
      }
      showToast(
        'success',
        `Đã ghi nhớ Mã NCC "${inv.supplier_code}" và quy tắc hạch toán cho MST ${inv.seller_tax_code}.`
      )
    } catch (err) {
      showToast('error', `Lỗi khi lưu quy tắc: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const handleRemoveInvoice = (id: string) => {
    setInvoices((prev) => {
      const next = prev.filter((i) => i.id !== id)
      if (selectedId === id) {
        setSelectedId(next[0]?.id || null)
      }
      return next
    })
  }

  const handleCheckUpdateManual = async () => {
    const api = window.pywebview?.api
    if (!api) return
    const res = await api.check_app_update()
    if (!res.ok) {
      showToast('error', res.error || 'Không kiểm tra được bản cập nhật.')
      return
    }
    setUpdateInfo(res)
    if (res.has_update) {
      setShowUpdateModal(true)
    } else {
      showToast('info', `Bạn đang dùng bản mới nhất (v${res.current_version}).`)
    }
  }

  const handleApplyUpdate = async () => {
    const api = window.pywebview?.api
    if (!api || !updateInfo?.download_url) return
    setIsUpdating(true)
    try {
      const res = await api.apply_app_update(updateInfo.download_url)
      if (!res.ok) {
        showToast('error', res.error || 'Cập nhật thất bại.')
        setIsUpdating(false)
        return
      }
      showToast('info', 'Đang tải xong, app sẽ tự khởi động lại trong giây lát...')
    } catch (err) {
      showToast('error', `Lỗi cập nhật: ${err instanceof Error ? err.message : String(err)}`)
      setIsUpdating(false)
    }
  }

  const handleImportCatalog = async () => {
    const api = window.pywebview?.api
    if (!api) return
    setIsBusy(true)
    try {
      const res = await api.import_item_catalog(invoices)
      if (!res.ok) {
        showToast('error', res.error || 'Lỗi khi nạp file danh mục mã hàng.')
        return
      }
      if (res.cancelled) return
      if (res.invoices?.length) {
        setInvoices(res.invoices)
      }
      showToast(
        'success',
        `Đã nạp ${res.imported_count || 0} mã hàng từ Excel và tự khớp ${res.matched_count || 0} dòng hàng hóa!`
      )
    } finally {
      setIsBusy(false)
    }
  }

  const handleExportExcel = async () => {
    const api = window.pywebview?.api
    if (!api) return
    if (!invoices.length) {
      showToast('error', 'Chưa có hóa đơn nào để xuất Excel.')
      return
    }
    setIsBusy(true)
    try {
      const res = await api.export_misa_excel(invoices)
      if (!res.ok) {
        showToast('error', res.error || 'Lỗi khi xuất file Excel.')
        return
      }
      if (!res.cancelled && res.path) {
        showToast('success', `Đã xuất file Excel MISA AMIS tại: ${res.path}`)
      }
    } finally {
      setIsBusy(false)
    }
  }

  const handleExportInvoiceListExcel = async () => {
    const api = window.pywebview?.api
    if (!api) return
    if (!invoices.length) {
      showToast('error', 'Chưa có hóa đơn nào để xuất bảng kê.')
      return
    }
    setIsBusy(true)
    try {
      const res = await api.export_invoice_list_excel(
        invoices,
        toDDMMYYYY(fromDate),
        toDDMMYYYY(toDate)
      )
      if (!res.ok) {
        showToast('error', res.error || 'Lỗi khi xuất file bảng kê hóa đơn.')
        return
      }
      if (!res.cancelled && res.path) {
        showToast('success', `Đã xuất file Bảng kê hóa đơn tại: ${res.path}`)
      }
    } finally {
      setIsBusy(false)
    }
  }

  const hasData = invoices.length > 0 || bankInvoices.length > 0

  const parsedProgress = useMemo(() => {
    if (!gdtProgressText) return null
    let text = gdtProgressText.trim()
    let batch = ''
    const batchMatch = text.match(/^\[([^\]]+)\]\s*(.*)$/)
    if (batchMatch) {
      batch = batchMatch[1]
      text = batchMatch[2]
    }
    // Loại bỏ chuỗi debug kỹ thuật như (ok=true, ngày=...)
    text = text.replace(/\s*\(ok=[^)]*\)/gi, '').replace(/\s+,/g, ',').trim()
    return { batch, text }
  }, [gdtProgressText])

  return (
    <div
      className="flex h-full w-full overflow-hidden bg-[#f4f7fb] text-slate-900 select-none"
      onDragOver={(e) => {
        e.preventDefault()
        setIsDragging(true)
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      {/* Left Navigation Sidebar */}
      <aside className="flex w-60 shrink-0 flex-col justify-between border-r border-slate-200/90 bg-white">
        <div>
          {/* Brand */}
          <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white shadow-sm shadow-blue-600/20">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-tight text-slate-900">
                MISA Invoice
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={handleCheckUpdateManual}
                  title="Kiểm tra phiên bản mới từ GitHub"
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold transition ${
                    updateInfo?.has_update
                      ? 'animate-pulse bg-amber-500 text-white hover:bg-amber-600'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
                >
                  {updateInfo?.has_update
                    ? `Mới v${updateInfo.latest_version}!`
                    : `v${updateInfo?.current_version || '1.1.2'}`}
                </button>
                <span className="text-[10px] font-medium text-slate-400">TCT → AMIS</span>
              </div>
            </div>
          </div>

          {/* 3-Step Menu */}
          <nav className="space-y-1 p-3">
            <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Quy trình 3 bước
            </div>

            <button
              onClick={() => setActiveNav('step1')}
              className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${
                activeNav === 'step1'
                  ? 'bg-blue-50 text-blue-700 shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                    activeNav === 'step1'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  1
                </span>
                Lấy hóa đơn
              </span>
              {isBusy && (
                <span className="h-2 w-2 animate-pulse rounded-full bg-blue-600" />
              )}
            </button>

            <button
              onClick={() => setActiveNav('step2')}
              className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${
                activeNav === 'step2'
                  ? 'bg-blue-50 text-blue-700 shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                    activeNav === 'step2'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  2
                </span>
                Phân loại &amp; Kho
              </span>
              {hasData && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                    activeNav === 'step2'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {invoices.length}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveNav('step3')}
              className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${
                activeNav === 'step3'
                  ? 'bg-emerald-50 text-emerald-700 shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                    activeNav === 'step3'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  3
                </span>
                Xuất MISA AMIS
              </span>
            </button>

            <div className="my-3 border-t border-slate-100" />

            <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Hệ thống
            </div>

            <button
              onClick={() => setActiveNav('settings')}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${
                activeNav === 'settings'
                  ? 'bg-slate-100 text-slate-900'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Settings className="h-4 w-4 text-slate-500" />
              Tài khoản &amp; Danh mục
            </button>

            <button
              onClick={() => setShowGuide(true)}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
            >
              <HelpCircle className="h-4 w-4 text-blue-600" />
              Hướng dẫn sử dụng
            </button>
          </nav>
        </div>

        {/* Sidebar Footer: Brand Logo */}
        <div className="border-t border-slate-100 px-4 py-3">
          <div className="flex items-center justify-center py-1">
            <img
              src={tboyyLogo}
              alt="TBoyy"
              className="h-6 w-auto object-contain opacity-90"
            />
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Clean Contextual Top Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200/80 bg-white px-6">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              {activeNav === 'step1' && 'Bước 1: Lấy hóa đơn đầu vào'}
              {activeNav === 'step2' && 'Bước 2: Phân loại Nhập kho & Hạch toán'}
              {activeNav === 'step3' && 'Bước 3: Đối chiếu & Xuất sang MISA AMIS'}
              {activeNav === 'settings' && 'Cài đặt Tài khoản & Danh mục Mã hàng'}
            </h2>
          </div>

          <div className="flex items-center gap-3">
            {hasData && activeNav === 'step2' && (
              <>
                <div className="hidden items-center gap-2 rounded-lg bg-slate-100 px-3 py-1.5 text-xs text-slate-600 lg:flex">
                  <span>
                    <strong className="text-slate-900">{totals.count}</strong> HĐ
                  </span>
                  <span className="text-slate-300">•</span>
                  <span>
                    <strong className="text-emerald-700">{totals.warehouseItems}</strong> nhập kho
                  </span>
                  <span className="text-slate-300">•</span>
                  <span>
                    Tổng:{' '}
                    <strong className="tabular-nums text-blue-700">
                      {formatVND(totals.payment)} đ
                    </strong>
                  </span>
                </div>
                <button
                  onClick={() => setActiveNav('step3')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
                >
                  Sang Bước 3: Xuất MISA
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </>
            )}

            {hasData && activeNav === 'step1' && (
              <button
                onClick={() => setActiveNav('step2')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700"
              >
                Xem {invoices.length} hóa đơn ở Bước 2
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </header>

        {/* Live GDT Fetch Progress */}
        {parsedProgress && (
          <div className="mx-6 mt-3 shrink-0 overflow-hidden rounded-2xl border border-blue-200/80 bg-white shadow-sm">
            <div className="flex items-center justify-between gap-3 px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                  <Loader2 className="h-4 w-4 animate-spin" />
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  {parsedProgress.batch && (
                    <span className="shrink-0 rounded-full bg-blue-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                      {parsedProgress.batch}
                    </span>
                  )}
                  <span className="truncate text-xs font-semibold text-slate-700">
                    {parsedProgress.text}
                  </span>
                </div>
              </div>
              <button
                onClick={() => window.pywebview?.api?.cancel_gdt_fetch()}
                className="shrink-0 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
              >
                Dừng lại
              </button>
            </div>
            <div className="h-1 w-full overflow-hidden bg-blue-100">
              <div className="h-full w-1/3 animate-pulse rounded-full bg-gradient-to-r from-blue-500 via-indigo-500 to-blue-600" />
            </div>
          </div>
        )}

        {/* Toast Notification */}
        {toast && (
          <div
            className={`mx-6 mt-3 flex shrink-0 items-center justify-between rounded-xl border px-4 py-2.5 text-sm shadow-sm ${
              toast.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : toast.type === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-900'
                : 'border-blue-200 bg-blue-50 text-blue-900'
            }`}
          >
            <div className="flex items-center gap-2.5 font-medium">
              {toast.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <span>{toast.text}</span>
            </div>
            <button
              onClick={() => setToast(null)}
              className="rounded-lg p-1 text-slate-400 hover:bg-black/5 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Parse Errors Banner */}
        {parseErrors.length > 0 && (
          <div className="mx-6 mt-3 shrink-0 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
            <div className="flex items-center justify-between font-semibold">
              <span>Lưu ý ({parseErrors.length} mục):</span>
              <button onClick={() => setParseErrors([])} className="underline">
                Đóng
              </button>
            </div>
            <ul className="mt-1 list-disc pl-5">
              {parseErrors.map((err, i) => (
                <li key={i}>
                  <strong>{err.file}</strong>: {err.error}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* VIEW 1: STEP 1 — LẤY HÓA ĐƠN */}
        {activeNav === 'step1' && (
          <div className="flex-1 overflow-y-auto p-6">
            <div className="mx-auto max-w-5xl space-y-5">
              {/* Card 1: Cổng Thuế TCT */}
              <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-100 text-blue-700">
                      <Globe className="h-6 w-6" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        Lấy tự động từ Cổng Thuế TCT
                      </h3>
                      <p className="text-xs text-slate-500">
                        hoadondientu.gdt.gov.vn • Tự quét đủ 3 trường hợp, tự tách hóa đơn Ngân hàng &amp; bỏ qua hóa đơn thay thế/hủy
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50/90 p-4">
                  <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs shadow-2xs">
                    <Calendar className="h-4 w-4 text-blue-600" />
                    <span className="font-medium text-slate-500">Từ ngày:</span>
                    <input
                      type="date"
                      value={fromDate}
                      max={getTodayIso()}
                      onChange={(e) => {
                        const maxD = getTodayIso()
                        const val = e.target.value > maxD ? maxD : e.target.value
                        setFromDate(val)
                        if (val && toDate && val > toDate) setToDate(val)
                      }}
                      className="border-none bg-transparent text-xs font-bold text-slate-800 focus:outline-none"
                    />
                    <span className="text-slate-300">→</span>
                    <span className="font-medium text-slate-500">Đến ngày:</span>
                    <input
                      type="date"
                      value={toDate}
                      max={getTodayIso()}
                      onChange={(e) => {
                        const maxD = getTodayIso()
                        const val = e.target.value > maxD ? maxD : e.target.value
                        setToDate(val)
                        if (val && fromDate && val < fromDate) setFromDate(val)
                      }}
                      className="border-none bg-transparent text-xs font-bold text-slate-800 focus:outline-none"
                    />
                  </div>

                  <button
                    onClick={handleOpenGdtPortal}
                    disabled={isBusy}
                    className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-xs font-bold text-blue-800 shadow-2xs transition hover:border-blue-300 hover:bg-blue-50 disabled:opacity-50"
                  >
                    <ShieldCheck className="h-4 w-4 text-blue-600" />
                    1. Mở Cổng Thuế (Đăng nhập)
                  </button>

                  <button
                    onClick={handleFetchGdt}
                    disabled={isBusy}
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-700 px-5 py-2.5 text-xs font-bold text-white shadow-sm shadow-blue-600/20 transition hover:from-blue-700 hover:to-indigo-800 disabled:opacity-50"
                  >
                    <DownloadCloud className="h-4 w-4" />
                    {isBusy ? 'Đang tải hóa đơn...' : '2. Lấy đủ 3 trường hợp'}
                  </button>
                </div>

                {/* 3 Trường hợp sẽ quét / đã quét */}
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {[
                    {
                      title: '1. Đã cấp mã hóa đơn',
                      caseKey: 'Đã cấp mã hóa đơn',
                      desc: 'Hóa đơn điện tử có mã của cơ quan thuế',
                      match: gdtStats.find((s) => s.label.includes('Đã cấp mã')),
                      badge: 'bg-blue-100 text-blue-700',
                    },
                    {
                      title: '2. Cục Thuế đã nhận không mã',
                      caseKey: 'Cục Thuế đã nhận không mã',
                      desc: 'Hóa đơn không mã (điện, nước, ngân hàng...)',
                      match: gdtStats.find((s) => s.label.includes('không mã')),
                      badge: 'bg-emerald-100 text-emerald-700',
                    },
                    {
                      title: '3. Khởi tạo từ máy tính tiền',
                      caseKey: 'Hóa đơn có mã khởi tạo từ máy tính tiền',
                      desc: 'Hóa đơn siêu thị, ăn uống, bán lẻ MTT',
                      match: gdtStats.find((s) => s.label.includes('máy tính tiền')),
                      badge: 'bg-violet-100 text-violet-700',
                    },
                  ].map((c) => {
                    const expVal = gdtSummary?.portalExpectedByCase?.[c.caseKey]
                    const gotVal = gdtSummary?.checkedByCase?.[c.caseKey]
                    const hasRatio = typeof expVal === 'number' && typeof gotVal === 'number'
                    const ratioOk = hasRatio && gotVal >= expVal
                    return (
                      <div
                        key={c.title}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-3"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-slate-800">{c.title}</div>
                          <div className="mt-0.5 truncate text-[11px] text-slate-500">{c.desc}</div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${
                            hasRatio
                              ? ratioOk
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-700'
                              : c.match
                              ? c.badge
                              : 'bg-slate-200/70 text-slate-500'
                          }`}
                        >
                          {hasRatio
                            ? `${gotVal}/${expVal}`
                            : c.match
                            ? `${c.match.count} HĐ`
                            : 'Sẵn sàng'}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Card 2: Nhập từ XML */}
              <div className="rounded-2xl border-2 border-dashed border-slate-300/80 bg-white p-6 text-center transition hover:border-blue-400">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
                  <UploadCloud className="h-6 w-6" />
                </div>
                <h3 className="mt-3 text-sm font-bold text-slate-800">
                  Hoặc đọc trực tiếp từ file XML hóa đơn
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Kéo thả file XML vào bất kỳ đâu trên cửa sổ, hoặc chọn file / cả thư mục bên dưới.
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                  <button
                    onClick={handlePickFiles}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4 text-blue-600" />
                    Chọn file XML...
                  </button>
                  <button
                    onClick={handlePickFolder}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                  >
                    <FolderOpen className="h-4 w-4 text-amber-600" />
                    Chọn thư mục XML...
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 2: STEP 2 — PHÂN LOẠI & NHẬP KHO (DÀNH 100% KHÔNG GIAN CHO BẢNG) */}
        {activeNav === 'step2' && (
          !hasData ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <PackageCheck className="h-12 w-12 text-slate-300" />
              <h3 className="mt-3 text-base font-bold text-slate-800">Chưa có hóa đơn nào</h3>
              <p className="mt-1 text-xs text-slate-500">
                Hãy qua Bước 1 để tải hóa đơn từ Cổng Thuế TCT hoặc chọn file XML.
              </p>
              <button
                onClick={() => setActiveNav('step1')}
                className="mt-4 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
              >
                Đi tới Bước 1: Lấy hóa đơn
              </button>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-4">
              {/* Step 2 Toolbar */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-t-2xl border border-b-0 border-slate-200/90 bg-white px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-xl bg-slate-100 p-1">
                    <button
                      onClick={() => setViewMode('items')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        viewMode === 'items'
                          ? 'bg-white text-blue-700 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <PackageCheck className="h-3.5 w-3.5" />
                      Hàng hóa ({totals.items})
                    </button>
                    <button
                      onClick={() => setViewMode('invoices')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        viewMode === 'invoices'
                          ? 'bg-white text-blue-700 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <ListChecks className="h-3.5 w-3.5" />
                      Theo hóa đơn ({invoices.length})
                    </button>
                    <button
                      onClick={() => setViewMode('bank')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        viewMode === 'bank'
                          ? 'bg-teal-700 text-white shadow-sm'
                          : 'text-teal-800 hover:bg-teal-100/70'
                      }`}
                    >
                      <Building2 className="h-3.5 w-3.5" />
                      HĐ Ngân hàng ({bankInvoices.length})
                    </button>
                  </div>

                  <div className="relative">
                    <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Tìm tên hàng, NCC, số HĐ..."
                      className="w-48 rounded-xl border border-slate-200 bg-slate-50/80 py-1.5 pl-8 pr-3 text-xs outline-none transition focus:border-blue-500 focus:bg-white"
                    />
                  </div>

                  <select
                    value={caseFilter}
                    onChange={(e) => setCaseFilter(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="ALL">Tất cả nguồn</option>
                    <option value="Đã cấp mã hóa đơn">1. Đã cấp mã</option>
                    <option value="Cục Thuế đã nhận không mã">2. Không mã</option>
                    <option value="Hóa đơn có mã khởi tạo từ máy tính tiền">3. Máy tính tiền</option>
                  </select>
                </div>

                {viewMode === 'items' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1">
                      <Warehouse className="h-3.5 w-3.5 text-slate-500" />
                      <span className="text-[11px] font-medium text-slate-500">Kho:</span>
                      <input
                        type="text"
                        value={defaultWarehouse}
                        onChange={(e) => setDefaultWarehouse(e.target.value)}
                        className="w-14 bg-transparent text-xs font-bold uppercase text-slate-800 focus:outline-none"
                      />
                    </div>
                    <button
                      onClick={() => setAllItemsWarehouse(true)}
                      className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                    >
                      + Nhập kho hết
                    </button>
                    <button
                      onClick={() => setAllItemsWarehouse(false)}
                      className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200"
                    >
                      Chi phí hết
                    </button>
                  </div>
                )}
              </div>

              {viewMode === 'bank' ? (
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-b-2xl border border-slate-200/90 bg-white shadow-sm">
                  <div className="flex shrink-0 items-center justify-between border-b border-teal-100 bg-teal-50/70 px-4 py-2 text-xs text-teal-900">
                    <span>
                      Danh sách <strong>{bankInvoices.length} hóa đơn Ngân hàng</strong> để đối chiếu —{' '}
                      <strong>KHÔNG</strong> đưa vào file Excel nhập MISA AMIS.
                    </span>
                    <span className="font-bold tabular-nums">
                      Tổng TT Ngân hàng:{' '}
                      {formatVND(bankInvoices.reduce((s, b) => s + (b.total_payment || 0), 0))} đ
                    </span>
                  </div>
                  <div className="min-h-0 flex-1 overflow-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 shadow-[0_1px_0_#e2e8f0]">
                        <tr>
                          <th className="px-3 py-2.5 text-center font-semibold">STT</th>
                          <th className="px-3 py-2.5 font-semibold">Ngày HĐ</th>
                          <th className="px-3 py-2.5 font-semibold">Ký hiệu / Số HĐ</th>
                          <th className="px-3 py-2.5 font-semibold">Ngân hàng / MST</th>
                          <th className="px-3 py-2.5 font-semibold">Nguồn</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Tiền chưa thuế</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Thuế GTGT</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Tổng thanh toán</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {bankInvoices
                          .filter((b) => {
                            const q = searchQuery.trim().toLowerCase()
                            if (!q) return true
                            return (
                              b.seller_name.toLowerCase().includes(q) ||
                              b.seller_tax_code.toLowerCase().includes(q) ||
                              b.invoice_number.toLowerCase().includes(q)
                            )
                          })
                          .map((b, idx) => (
                            <tr key={b.id} className="transition hover:bg-teal-50/40">
                              <td className="px-3 py-2 text-center text-slate-500">{idx + 1}</td>
                              <td className="px-3 py-2 whitespace-nowrap">{b.invoice_date || '—'}</td>
                              <td className="px-3 py-2 whitespace-nowrap font-semibold text-teal-800">
                                {b.invoice_series ? `${b.invoice_series}-` : ''}
                                {b.invoice_number}
                              </td>
                              <td className="px-3 py-2">
                                <div className="font-medium text-slate-800">{b.seller_name}</div>
                                {b.seller_tax_code && (
                                  <div className="text-[11px] text-slate-500">MST: {b.seller_tax_code}</div>
                                )}
                              </td>
                              <td className="px-3 py-2 text-[11px] text-slate-600">{b.source_case}</td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {formatVND(b.total_before_tax)}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums text-blue-700">
                                {formatVND(b.total_vat)}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold tabular-nums text-teal-800">
                                {formatVND(b.total_payment)}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : viewMode === 'items' ? (
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-b-2xl border border-slate-200/90 bg-white shadow-sm">
                  <div className="min-h-0 flex-1 overflow-auto">
                    <table className="min-w-[1160px] w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 shadow-[0_1px_0_#e2e8f0]">
                        <tr>
                          <th className="whitespace-nowrap px-3 py-2.5 text-center font-semibold">
                            Phân loại
                          </th>
                          <th className="whitespace-nowrap px-3 py-2.5 font-semibold">Số HĐ / Ngày</th>
                          <th className="px-3 py-2.5 font-semibold">Nhà cung cấp</th>
                          <th className="min-w-[220px] px-3 py-2.5 font-semibold">
                            Tên hàng hóa / Dịch vụ
                          </th>
                          <th className="px-3 py-2.5 font-semibold">ĐVT</th>
                          <th className="px-3 py-2.5 text-right font-semibold">SL</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Đơn giá</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Thành tiền</th>
                          <th className="px-3 py-2.5 text-center font-semibold">VAT</th>
                          <th className="px-3 py-2.5 font-semibold">Mã hàng</th>
                          <th className="px-3 py-2.5 font-semibold">Mã kho</th>
                          <th className="px-3 py-2.5 text-center font-semibold">TK Nợ</th>
                          <th className="px-3 py-2.5 text-center font-semibold">TK Có</th>
                          <th className="px-3 py-2.5 font-semibold">KM Chi phí</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {flattenedItems.map(({ invoice, item, itemIndex }) => {
                          const isWh = Boolean(item.is_warehouse)
                          return (
                            <tr
                              key={`${invoice.id}-${itemIndex}`}
                              className={`transition ${
                                isWh ? 'bg-emerald-50/35 hover:bg-emerald-50/65' : 'hover:bg-slate-50/90'
                              }`}
                            >
                              <td className="whitespace-nowrap px-3 py-2 text-center">
                                <label className="inline-flex cursor-pointer items-center">
                                  <input
                                    type="checkbox"
                                    checked={isWh}
                                    onChange={(e) =>
                                      toggleItemWarehouse(invoice.id, itemIndex, e.target.checked)
                                    }
                                    className="sr-only"
                                  />
                                  <span
                                    className={`inline-flex whitespace-nowrap items-center rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                                      isWh
                                        ? 'bg-emerald-600 text-white shadow-2xs'
                                        : 'bg-slate-200/80 text-slate-600 hover:bg-slate-300/80'
                                    }`}
                                  >
                                    {isWh ? 'Nhập kho' : 'Chi phí'}
                                  </span>
                                </label>
                              </td>
                              <td className="whitespace-nowrap px-3 py-2">
                                <div className="font-semibold text-blue-700">
                                  {invoice.invoice_series}-{invoice.invoice_number}
                                </div>
                                <div className="text-[11px] text-slate-400">{invoice.invoice_date}</div>
                              </td>
                              <td className="min-w-[200px] max-w-[250px] px-3 py-2">
                                <div className="font-medium leading-snug text-slate-800">
                                  {invoice.seller_name}
                                </div>
                                <div className="mt-0.5 text-[11px] text-slate-400">
                                  MST: {invoice.seller_tax_code}
                                </div>
                              </td>
                              <td className="px-3 py-2 font-medium text-slate-900">{item.item_name}</td>
                              <td className="px-3 py-2 text-slate-600">{item.unit}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{item.quantity}</td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {formatVND(item.unit_price)}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">
                                {formatVND(item.amount)}
                              </td>
                              <td className="px-3 py-2 text-center">
                                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                                  {item.vat_label}
                                </span>
                              </td>
                              <td className="px-2 py-1.5">
                                <input
                                  type="text"
                                  value={item.item_code}
                                  onChange={(e) =>
                                    updateItemField(invoice.id, itemIndex, 'item_code', e.target.value)
                                  }
                                  placeholder="Mã hàng..."
                                  className="w-24 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs focus:border-blue-500 focus:outline-none"
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <input
                                  type="text"
                                  value={item.warehouse_code}
                                  disabled={!isWh}
                                  onChange={(e) =>
                                    updateItemField(
                                      invoice.id,
                                      itemIndex,
                                      'warehouse_code',
                                      e.target.value
                                    )
                                  }
                                  placeholder={isWh ? '152' : '—'}
                                  className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs uppercase disabled:bg-slate-100 disabled:text-slate-400 focus:border-blue-500 focus:outline-none"
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <input
                                  type="text"
                                  list="debit-accounts"
                                  value={item.debit_account}
                                  onChange={(e) =>
                                    updateItemField(
                                      invoice.id,
                                      itemIndex,
                                      'debit_account',
                                      e.target.value
                                    )
                                  }
                                  className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-center font-semibold text-blue-800 focus:border-blue-500 focus:outline-none"
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <input
                                  type="text"
                                  list="credit-accounts"
                                  value={item.credit_account}
                                  onChange={(e) =>
                                    updateItemField(
                                      invoice.id,
                                      itemIndex,
                                      'credit_account',
                                      e.target.value
                                    )
                                  }
                                  className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-center font-semibold text-slate-700 focus:border-blue-500 focus:outline-none"
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <input
                                  type="text"
                                  value={item.cost_item_code || ''}
                                  onChange={(e) =>
                                    updateItemField(
                                      invoice.id,
                                      itemIndex,
                                      'cost_item_code',
                                      e.target.value
                                    )
                                  }
                                  placeholder="DVMNSXC..."
                                  className="w-24 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs uppercase focus:border-blue-500 focus:outline-none"
                                />
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="flex min-h-0 flex-1 overflow-hidden rounded-b-2xl border border-slate-200/90 bg-white shadow-sm">
                  <aside className="flex w-64 shrink-0 flex-col border-r border-slate-200 bg-slate-50/40">
                    <div className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
                      {filteredInvoices.map((inv) => {
                        const active = inv.id === selectedInvoice?.id
                        return (
                          <div
                            key={inv.id}
                            onClick={() => setSelectedId(inv.id)}
                            className={`group cursor-pointer p-3.5 transition ${
                              active
                                ? 'border-l-4 border-l-blue-600 bg-blue-50/90'
                                : 'hover:bg-white'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-700">
                                <FileText className="h-3.5 w-3.5" />
                                <span>
                                  HĐ {inv.invoice_series}-{inv.invoice_number}
                                </span>
                              </div>
                              <div className="flex items-center gap-1">
                                <span className="text-xs text-slate-400">{inv.invoice_date}</span>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    handleRemoveInvoice(inv.id)
                                  }}
                                  title="Xóa khỏi danh sách"
                                  className="rounded p-0.5 text-slate-300 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                            <div className="mt-1 line-clamp-1 text-sm font-semibold text-slate-800">
                              {inv.seller_name || '(Chưa có tên NCC)'}
                            </div>
                            <div className="mt-1 flex items-center justify-between text-xs text-slate-500">
                              <span>MST: {inv.seller_tax_code || '—'}</span>
                              <span className="font-bold tabular-nums text-slate-900">
                                {formatVND(inv.total_payment)} đ
                              </span>
                            </div>
                            {inv.source_case && (
                              <div className="mt-1 text-[10px] font-medium text-blue-600">
                                {inv.source_case}
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </aside>

                  {selectedInvoice && (
                    <main className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-slate-50/30 p-5">
                      <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
                        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="rounded-lg bg-blue-100 px-2.5 py-0.5 text-xs font-bold text-blue-800">
                                Mẫu {selectedInvoice.template_code || '1'} •{' '}
                                {selectedInvoice.invoice_series}
                              </span>
                              <span className="text-sm font-semibold text-slate-500">
                                Số HĐ:{' '}
                                <strong className="text-slate-900">
                                  {selectedInvoice.invoice_number}
                                </strong>
                              </span>
                              <span className="text-sm text-slate-500">
                                Ngày:{' '}
                                <strong className="text-slate-900">{selectedInvoice.invoice_date}</strong>
                              </span>
                            </div>
                            <h2 className="mt-1.5 text-lg font-bold text-slate-900">
                              {selectedInvoice.seller_name}
                            </h2>
                            <p className="text-xs text-slate-500">
                              MST:{' '}
                              <strong className="text-slate-700">
                                {selectedInvoice.seller_tax_code}
                              </strong>{' '}
                              • Địa chỉ: {selectedInvoice.seller_address}
                            </p>
                          </div>

                          <button
                            onClick={() => handleSaveSupplierRule(selectedInvoice)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
                          >
                            <BookmarkCheck className="h-4 w-4" />
                            Ghi nhớ NCC &amp; TK cho lần sau
                          </button>
                        </div>

                        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-4">
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-600">
                              Mã NCC trên MISA
                            </label>
                            <input
                              type="text"
                              value={selectedInvoice.supplier_code}
                              onChange={(e) =>
                                updateInvoiceField(selectedInvoice.id, 'supplier_code', e.target.value)
                              }
                              className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm font-medium focus:border-blue-500 focus:outline-none"
                            />
                          </div>

                          <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-600">
                              Hình thức mua hàng
                            </label>
                            <select
                              value={selectedInvoice.purchase_type}
                              onChange={(e) =>
                                updateInvoiceField(selectedInvoice.id, 'purchase_type', e.target.value)
                              }
                              className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
                            >
                              {PURCHASE_TYPES.map((pt) => (
                                <option key={pt} value={pt}>
                                  {pt}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-600">
                              Phương thức thanh toán
                            </label>
                            <select
                              value={selectedInvoice.payment_status}
                              onChange={(e) =>
                                updateInvoiceField(selectedInvoice.id, 'payment_status', e.target.value)
                              }
                              className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
                            >
                              {PAYMENT_STATUSES.map((ps) => (
                                <option key={ps} value={ps}>
                                  {ps}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-600">
                              Áp dụng nhanh TK Nợ cả HĐ
                            </label>
                            <select
                              value=""
                              onChange={(e) => {
                                if (e.target.value)
                                  applyDebitToAllItems(selectedInvoice.id, e.target.value)
                              }}
                              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
                            >
                              <option value="">-- Chọn TK Nợ hàng loạt --</option>
                              {COMMON_DEBIT_ACCOUNTS.map((acc) => (
                                <option key={acc.code} value={acc.code}>
                                  {acc.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="mt-3">
                          <label className="mb-1 block text-xs font-semibold text-slate-600">
                            Diễn giải hạch toán
                          </label>
                          <textarea
                            rows={2}
                            value={selectedInvoice.description}
                            onChange={(e) =>
                              updateInvoiceField(selectedInvoice.id, 'description', e.target.value)
                            }
                            className="w-full resize-none rounded-xl border border-slate-300 px-3 py-2 text-sm leading-snug focus:border-blue-500 focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
                        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                          <h3 className="text-sm font-bold text-slate-800">
                            Chi tiết hàng hóa, dịch vụ ({selectedInvoice.items.length} dòng)
                          </h3>
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full border-collapse text-left text-xs">
                            <thead>
                              <tr className="border-b border-slate-200 bg-slate-100/80 text-slate-600">
                                <th className="px-3 py-2 text-center font-semibold">Nhập kho?</th>
                                <th className="px-3 py-2 font-semibold">Mã hàng</th>
                                <th className="min-w-[200px] px-3 py-2 font-semibold">
                                  Tên hàng hóa / Dịch vụ
                                </th>
                                <th className="px-3 py-2 font-semibold">ĐVT</th>
                                <th className="px-3 py-2 text-right font-semibold">SL</th>
                                <th className="px-3 py-2 text-right font-semibold">Đơn giá</th>
                                <th className="px-3 py-2 text-right font-semibold">Thành tiền</th>
                                <th className="px-3 py-2 text-center font-semibold">Thuế</th>
                                <th className="px-3 py-2 text-right font-semibold">Tiền thuế</th>
                                <th className="px-3 py-2 font-semibold">TK Nợ</th>
                                <th className="px-3 py-2 font-semibold">TK Có</th>
                                <th className="px-3 py-2 font-semibold">Mã kho</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {selectedInvoice.items.map((item, idx) => (
                                <tr key={idx} className="hover:bg-slate-50/70">
                                  <td className="px-3 py-2 text-center">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(item.is_warehouse)}
                                      onChange={(e) =>
                                        toggleItemWarehouse(selectedInvoice.id, idx, e.target.checked)
                                      }
                                      className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                                    />
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="text"
                                      value={item.item_code}
                                      onChange={(e) =>
                                        updateItemField(
                                          selectedInvoice.id,
                                          idx,
                                          'item_code',
                                          e.target.value
                                        )
                                      }
                                      placeholder="Mã hàng..."
                                      className="w-24 rounded-lg border border-slate-200 px-2 py-1 text-xs focus:border-blue-500 focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-3 py-2 font-medium text-slate-800">
                                    {item.item_name}
                                  </td>
                                  <td className="px-3 py-2 text-slate-600">{item.unit}</td>
                                  <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                                    {item.quantity}
                                  </td>
                                  <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                                    {formatVND(item.unit_price)}
                                  </td>
                                  <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">
                                    {formatVND(item.amount)}
                                  </td>
                                  <td className="px-3 py-2 text-center">
                                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                                      {item.vat_label}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 text-right tabular-nums text-blue-700">
                                    {formatVND(item.vat_amount)}
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="text"
                                      list="debit-accounts"
                                      value={item.debit_account}
                                      onChange={(e) =>
                                        updateItemField(
                                          selectedInvoice.id,
                                          idx,
                                          'debit_account',
                                          e.target.value
                                        )
                                      }
                                      className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-center font-semibold text-blue-800 focus:border-blue-500 focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="text"
                                      list="credit-accounts"
                                      value={item.credit_account}
                                      onChange={(e) =>
                                        updateItemField(
                                          selectedInvoice.id,
                                          idx,
                                          'credit_account',
                                          e.target.value
                                        )
                                      }
                                      className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-center font-semibold text-slate-700 focus:border-blue-500 focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="text"
                                      value={item.warehouse_code}
                                      onChange={(e) =>
                                        updateItemField(
                                          selectedInvoice.id,
                                          idx,
                                          'warehouse_code',
                                          e.target.value
                                        )
                                      }
                                      placeholder="Kho..."
                                      className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-xs uppercase focus:border-blue-500 focus:outline-none"
                                    />
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-6 border-t border-slate-200 bg-slate-50 px-5 py-3 text-sm">
                          <div>
                            <span className="text-slate-500">Cộng tiền hàng: </span>
                            <strong className="tabular-nums text-slate-900">
                              {formatVND(selectedInvoice.total_before_tax)} đ
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-500">Tiền thuế GTGT: </span>
                            <strong className="tabular-nums text-blue-700">
                              {formatVND(selectedInvoice.total_vat)} đ
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-500">Tổng thanh toán: </span>
                            <strong className="text-base tabular-nums text-emerald-700">
                              {formatVND(selectedInvoice.total_payment)} đ
                            </strong>
                          </div>
                        </div>
                      </div>
                    </main>
                  )}
                </div>
              )}
            </div>
          )
        )}

        {/* VIEW 3: STEP 3 — ĐỐI CHIẾU & XUẤT MISA AMIS */}
        {activeNav === 'step3' && (
          <div className="flex-1 overflow-y-auto p-6">
            {invoices.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <FileSpreadsheet className="h-12 w-12 text-slate-300" />
                <h3 className="mt-3 text-base font-bold text-slate-800">
                  Chưa có hóa đơn để xuất sang MISA
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Hãy lấy hóa đơn ở Bước 1 trước khi xuất file Excel.
                </p>
                <button
                  onClick={() => setActiveNav('step1')}
                  className="mt-4 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
                >
                  Đi tới Bước 1
                </button>
              </div>
            ) : (
              <div className="mx-auto max-w-5xl space-y-5">
                {/* 4 KPI Cards */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-400">
                      <span>Hóa đơn vào MISA</span>
                      <Receipt className="h-4 w-4 text-blue-600" />
                    </div>
                    <div className="mt-2 text-lg font-bold tabular-nums text-slate-900">
                      {totals.count} HĐ • {totals.items} dòng
                    </div>
                    <div className="mt-1 text-xs font-medium text-emerald-700">
                      {totals.warehouseItems} nhập kho • {totals.items - totals.warehouseItems} chi phí
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-400">
                      <span>Tiền chưa thuế</span>
                      <Calculator className="h-4 w-4 text-slate-500" />
                    </div>
                    <div className="mt-2 text-lg font-bold tabular-nums text-slate-900">
                      {formatVND(totals.beforeTax)} đ
                    </div>
                    <div className="mt-1 text-xs text-slate-400">Giá trị HHDV trước GTGT</div>
                  </div>

                  <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-400">
                      <span>Thuế GTGT</span>
                      <Landmark className="h-4 w-4 text-indigo-600" />
                    </div>
                    <div className="mt-2 text-lg font-bold tabular-nums text-blue-700">
                      {formatVND(totals.vat)} đ
                    </div>
                    <div className="mt-1 text-xs text-slate-400">Tổng tiền thuế khấu trừ</div>
                  </div>

                  <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-white to-emerald-50/50 p-4 shadow-sm">
                    <div className="flex items-center justify-between text-xs font-semibold text-emerald-700">
                      <span>Tổng thanh toán</span>
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    </div>
                    <div className="mt-2 text-lg font-bold tabular-nums text-emerald-700">
                      {formatVND(totals.payment)} đ
                    </div>
                    <div className="mt-1 text-xs font-medium text-emerald-700/80">
                      Sẵn sàng xuất vào MISA
                    </div>
                  </div>
                </div>

                {/* Grid 2 cột: Đối chiếu dòng tiền + Phân bổ hạch toán & Kiểm tra sẵn sàng */}
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                  {/* Bảng đối chiếu dòng tiền (2/3) */}
                  <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm lg:col-span-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-5 py-3 text-xs">
                      <span className="font-bold text-slate-800">
                        Bảng đối chiếu dòng tiền &amp; Hóa đơn Ngân hàng
                      </span>
                      {gdtSummary ? (
                        <span className="text-slate-500">
                          Tổng check: <strong>{gdtSummary.totalChecked}</strong> HĐ • Ngân hàng:{' '}
                          <strong className="text-teal-700">{gdtSummary.bankCount}</strong> • Thay thế/hủy:{' '}
                          <strong className="text-amber-700">{gdtSummary.replacedCount}</strong>
                        </span>
                      ) : (
                        <span className="text-slate-400">Nguồn XML / Thủ công</span>
                      )}
                    </div>
                    <table className="w-full border-collapse text-xs">
                      <thead className="bg-slate-50/60 text-slate-500">
                        <tr className="border-b border-slate-100">
                          <th className="px-5 py-2.5 text-left font-semibold">Phân loại dòng tiền</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Tiền chưa thuế</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Thuế GTGT</th>
                          <th className="px-5 py-2.5 text-right font-semibold">Tổng thanh toán</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        <tr className="font-semibold text-slate-800">
                          <td className="px-5 py-3">Tổng mua vào (Hàng hóa + Ngân hàng)</td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {formatVND(totals.beforeTax + (gdtSummary?.bankPreTax || 0))} đ
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {formatVND(totals.vat + (gdtSummary?.bankVat || 0))} đ
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums">
                            {formatVND(totals.payment + (gdtSummary?.bankPayment || 0))} đ
                          </td>
                        </tr>
                        <tr className="text-teal-800">
                          <td className="px-5 py-3">Trừ: Hóa đơn Ngân hàng (không nhập MISA)</td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            -{formatVND(gdtSummary?.bankPreTax || 0)} đ
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            -{formatVND(gdtSummary?.bankVat || 0)} đ
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums">
                            -{formatVND(gdtSummary?.bankPayment || 0)} đ
                          </td>
                        </tr>
                        <tr className="bg-blue-50/40 font-bold text-blue-900">
                          <td className="px-5 py-3">Còn lại: Hàng hóa &amp; Dịch vụ vào MISA</td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {formatVND(totals.beforeTax)} đ
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {formatVND(totals.vat)} đ
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums text-emerald-700">
                            {formatVND(totals.payment)} đ
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* Thống kê kiểm tra trước khi xuất (1/3) */}
                  <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Kiểm tra trước khi xuất
                    </h4>
                    <div className="mt-3 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between rounded-xl bg-emerald-50/70 px-3 py-2">
                        <span className="font-medium text-emerald-900">Dòng Nhập kho (152/1561)</span>
                        <strong className="font-bold tabular-nums text-emerald-700">
                          {totals.warehouseItems} dòng
                        </strong>
                      </div>
                      <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
                        <span className="font-medium text-slate-700">Dòng Chi phí (6277/6427)</span>
                        <strong className="font-bold tabular-nums text-slate-800">
                          {totals.items - totals.warehouseItems} dòng
                        </strong>
                      </div>
                      {(() => {
                        const missingCode = invoices.reduce(
                          (acc, inv) => acc + inv.items.filter((it) => !it.item_code?.trim()).length,
                          0
                        )
                        return (
                          <div
                            className={`flex items-center justify-between rounded-xl px-3 py-2 ${
                              missingCode > 0 ? 'bg-amber-50 text-amber-900' : 'bg-blue-50/70 text-blue-900'
                            }`}
                          >
                            <span className="font-medium">Dòng chưa có Mã hàng</span>
                            <strong className="font-bold tabular-nums">{missingCode} dòng</strong>
                          </div>
                        )
                      })()}
                    </div>
                    <button
                      onClick={() => setActiveNav('step2')}
                      className="mt-4 w-full rounded-xl border border-slate-200 bg-slate-50 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                    >
                      ← Quay lại Bước 2 chỉnh sửa
                    </button>
                  </div>
                </div>

                {/* Export Action Box + Hướng dẫn nhanh */}
                <div className="rounded-2xl border border-emerald-200/90 bg-white p-6 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        Sẵn sàng xuất dữ liệu vào MISA AMIS Kế toán
                      </h3>
                      <p className="mt-1 text-xs text-slate-500">
                        File Excel chuẩn 58 cột mẫu <strong>Mua hàng trong nước</strong> (sheet{' '}
                        <code>Mua hang trong nuoc</code>).
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        onClick={handleExportInvoiceListExcel}
                        disabled={isBusy}
                        className="inline-flex items-center gap-2 rounded-xl border border-amber-500 bg-amber-50/70 px-4 py-3 text-sm font-bold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
                      >
                        <FileSpreadsheet className="h-4 w-4" />
                        Xuất bảng kê HĐ mẫu...
                      </button>
                      <button
                        onClick={handleExportExcel}
                        disabled={isBusy}
                        className="inline-flex items-center gap-2 rounded-xl border border-emerald-600 bg-white px-5 py-3 text-sm font-bold text-emerald-700 transition hover:bg-emerald-50 disabled:opacity-50"
                      >
                        <FileSpreadsheet className="h-4 w-4" />
                        Lưu file Excel MISA...
                      </button>
                      <button
                        onClick={handleOpenMisaAndImport}
                        disabled={isBusy}
                        className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-6 py-3 text-sm font-bold text-white shadow-sm shadow-emerald-600/20 transition hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50"
                      >
                        <ExternalLink className="h-4 w-4" />
                        Đăng nhập MISA AMIS &amp; Nhập ({invoices.length} HĐ)
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* VIEW 4: SETTINGS — TÀI KHOẢN & DANH MỤC */}
        {activeNav === 'settings' && (
          <div className="flex-1 overflow-y-auto p-6">
            <div className="mx-auto max-w-3xl space-y-5">
              <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-700">
                      <FileSpreadsheet className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Danh mục Mã hàng &amp; Tên hàng (Excel)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Nạp file danh mục xuất từ MISA để app tự động điền đúng Mã hàng khi lấy hóa đơn.
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={handleImportCatalog}
                    disabled={isBusy}
                    className="shrink-0 rounded-xl bg-violet-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-violet-700 disabled:opacity-50"
                  >
                    Nạp file Excel DM Mã hàng
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                      <KeyRound className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Lưu mật khẩu Cổng Thuế TCT &amp; MISA AMIS
                      </h3>
                      <p className="text-xs text-slate-500">
                        Mã hóa cục bộ trên Windows (DPAPI), tự động điền khi mở trình duyệt đăng nhập.
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setShowCredsModal(true)}
                    className="shrink-0 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100"
                  >
                    Cài đặt tài khoản
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <datalist id="debit-accounts">
        {COMMON_DEBIT_ACCOUNTS.map((a) => (
          <option key={a.code} value={a.code}>
            {a.label}
          </option>
        ))}
      </datalist>
      <datalist id="credit-accounts">
        {COMMON_CREDIT_ACCOUNTS.map((a) => (
          <option key={a.code} value={a.code}>
            {a.label}
          </option>
        ))}
      </datalist>

      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-blue-900/20 backdrop-blur-[2px]">
          <div className="rounded-3xl border-2 border-dashed border-blue-600 bg-white px-10 py-8 text-center shadow-2xl">
            <UploadCloud className="mx-auto h-12 w-12 text-blue-600" />
            <p className="mt-2 text-base font-bold text-slate-900">
              Thả file XML hóa đơn vào đây để đọc ngay
            </p>
          </div>
        </div>
      )}

      {showCredsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <KeyRound className="h-4 w-4 text-indigo-600" />
                Lưu tài khoản Thuế TCT &amp; MISA AMIS
              </h3>
              <button
                onClick={() => setShowCredsModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Mật khẩu được mã hóa cục bộ trên máy Windows của bạn (DPAPI). Lần sau mở Cổng Thuế
              hoặc MISA, ứng dụng sẽ tự động điền sẵn.
            </p>
            <div className="mt-4 space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="mb-2 text-xs font-bold uppercase text-blue-800">
                  1. Tài khoản Cổng Thuế TCT (hoadondientu.gdt.gov.vn)
                </div>
                <div className="space-y-2">
                  <input
                    type="text"
                    value={gdtUser}
                    onChange={(e) => setGdtUser(e.target.value)}
                    placeholder="Mã số thuế / Tên đăng nhập"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
                  />
                  <input
                    type="password"
                    value={gdtPass}
                    onChange={(e) => setGdtPass(e.target.value)}
                    placeholder="Mật khẩu Cổng Thuế"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="mb-2 text-xs font-bold uppercase text-emerald-800">
                  2. Tài khoản MISA AMIS Kế toán
                </div>
                <div className="space-y-2">
                  <input
                    type="text"
                    value={misaUser}
                    onChange={(e) => setMisaUser(e.target.value)}
                    placeholder="Email / SĐT đăng nhập MISA"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
                  />
                  <input
                    type="password"
                    value={misaPass}
                    onChange={(e) => setMisaPass(e.target.value)}
                    placeholder="Mật khẩu MISA AMIS"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setShowCredsModal(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                onClick={handleSaveCredentials}
                className="rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Lưu tài khoản
              </button>
            </div>
          </div>
        </div>
      )}

      {showUpdateModal && updateInfo?.has_update && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                Có bản cập nhật mới v{updateInfo.latest_version}
              </h3>
              <button
                onClick={() => !isUpdating && setShowUpdateModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-3 text-sm text-slate-600">
              Phiên bản hiện tại: <strong>v{updateInfo.current_version}</strong> → Bản mới:{' '}
              <strong className="text-blue-700">v{updateInfo.latest_version}</strong>
              {updateInfo.size_mb ? ` (${updateInfo.size_mb} MB)` : ''}.
            </p>
            {updateInfo.release_notes && (
              <div className="mt-3 max-h-36 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs whitespace-pre-line text-slate-700">
                {updateInfo.release_notes}
              </div>
            )}
            <p className="mt-3 text-xs text-slate-500">
              Mật khẩu và danh mục mã hàng đã lưu sẽ được giữ nguyên hoàn toàn.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setShowUpdateModal(false)}
                disabled={isUpdating}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Để sau
              </button>
              <button
                onClick={handleApplyUpdate}
                disabled={isUpdating}
                className="rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {isUpdating ? 'Đang tải & cập nhật...' : 'Tải & Khởi động lại'}
              </button>
            </div>
          </div>
        </div>
      )}

      {fetchSummaryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div
              className={`flex items-center justify-between px-6 py-4 ${
                fetchSummaryModal.cancelled
                  ? 'border-b border-amber-100 bg-gradient-to-r from-amber-50 to-orange-50'
                  : 'border-b border-emerald-100 bg-gradient-to-r from-emerald-50 via-teal-50 to-blue-50'
              }`}
            >
              <div className="flex items-center gap-3">
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                    fetchSummaryModal.cancelled
                      ? 'bg-amber-100 text-amber-700'
                      : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {fetchSummaryModal.cancelled
                      ? 'Đã dừng tra cứu Cổng Thuế'
                      : 'Hoàn tất lấy hóa đơn từ Cổng Thuế'}
                  </h3>
                  <p className="text-xs text-slate-600">
                    Kỳ tra cứu: <strong>{fetchSummaryModal.fromDate}</strong> →{' '}
                    <strong>{fetchSummaryModal.toDate}</strong> • Đã dừng tiến trình tự động
                  </p>
                </div>
              </div>
              <button
                onClick={() => setFetchSummaryModal(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/80 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 p-6">
              <div>
                <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Kết quả từng mục trên Cổng Thuế
                </div>
                <div className="space-y-2">
                  {fetchSummaryModal.caseStats.map((s, idx) => {
                    const pillClass =
                      idx === 0
                        ? 'bg-blue-100 text-blue-700'
                        : idx === 1
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-violet-100 text-violet-700'
                    return (
                      <div
                        key={s.label}
                        className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5"
                      >
                        <span className="text-sm font-medium text-slate-800">{s.label}</span>
                        <span
                          className={`rounded-full px-3 py-0.5 text-xs font-bold tabular-nums ${pillClass}`}
                        >
                          {s.count} hóa đơn
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Đối chiếu số lượng đã kiểm tra */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700">Đối chiếu số lượng hóa đơn đã kiểm tra</span>
                  <span className="rounded-full bg-slate-200 px-2.5 py-0.5 font-bold text-slate-800">
                    Tổng check: {fetchSummaryModal.statsSummary.totalChecked}
                    {typeof fetchSummaryModal.statsSummary.portalExpectedTotal === 'number'
                      ? ` / ${fetchSummaryModal.statsSummary.portalExpectedTotal} HĐ`
                      : ' HĐ'}
                  </span>
                </div>
                {typeof fetchSummaryModal.statsSummary.portalExpectedTotal === 'number' && (() => {
                  const expTotal = fetchSummaryModal.statsSummary.portalExpectedTotal!
                  const gotTotal = fetchSummaryModal.statsSummary.totalChecked
                  const expCases = fetchSummaryModal.statsSummary.portalExpectedByCase || {}
                  const gotCases = fetchSummaryModal.statsSummary.checkedByCase || {}
                  const diffs = Object.keys(expCases)
                    .map((k) => ({ label: k, exp: expCases[k] || 0, got: gotCases[k] || 0 }))
                    .filter((d) => d.exp !== d.got)

                  if (gotTotal === expTotal && diffs.length === 0) {
                    return (
                      <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        <span>Khớp đủ 100% với tổng trên Cổng Thuế ({gotTotal}/{expTotal} HĐ)</span>
                      </div>
                    )
                  }
                  return (
                    <div className="mb-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-900">
                      <div className="flex items-center gap-1.5 font-bold">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                        <span>
                          Cảnh báo lệch số lượng: Cổng Thuế có {expTotal} HĐ, đã quét {gotTotal} HĐ!
                        </span>
                      </div>
                      {diffs.length > 0 && (
                        <ul className="mt-1 list-disc pl-5 text-[10px]">
                          {diffs.map((d) => (
                            <li key={d.label}>
                              {d.label}: quét <strong>{d.got}</strong> / Cổng Thuế{' '}
                              <strong>{d.exp}</strong>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )
                })()}
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-lg border border-blue-100 bg-white p-2">
                    <div className="text-[11px] text-slate-500">HĐ Hàng hóa/DV</div>
                    <div className="text-sm font-bold text-blue-700">{fetchSummaryModal.totalInvoices}</div>
                  </div>
                  <div className="rounded-lg border border-teal-100 bg-white p-2">
                    <div className="text-[11px] text-slate-500">HĐ Ngân hàng</div>
                    <div className="text-sm font-bold text-teal-700">{fetchSummaryModal.statsSummary.bankCount}</div>
                  </div>
                  <div className="rounded-lg border border-amber-100 bg-white p-2">
                    <div className="text-[11px] text-slate-500">Bị thay thế/hủy</div>
                    <div className="text-sm font-bold text-amber-700">{fetchSummaryModal.statsSummary.replacedCount}</div>
                  </div>
                </div>
              </div>

              {/* Bảng tách dòng tiền: Tổng mua vào vs Ngân hàng vs Hàng hóa/DV */}
              <div className="overflow-hidden rounded-xl border border-slate-200">
                <table className="w-full border-collapse text-xs">
                  <thead className="bg-slate-100 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 text-left font-semibold">Phân loại dòng tiền</th>
                      <th className="px-2.5 py-2 text-right font-semibold">Chưa thuế</th>
                      <th className="px-2.5 py-2 text-right font-semibold">Thuế GTGT</th>
                      <th className="px-3 py-2 text-right font-semibold">Tổng TT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    <tr className="bg-slate-50/70 font-semibold text-slate-800">
                      <td className="px-3 py-2">Tổng mua vào (HH + NH)</td>
                      <td className="px-2.5 py-2 text-right tabular-nums">
                        {formatVND(fetchSummaryModal.totalPreTax + fetchSummaryModal.statsSummary.bankPreTax)}
                      </td>
                      <td className="px-2.5 py-2 text-right tabular-nums">
                        {formatVND(fetchSummaryModal.totalVat + fetchSummaryModal.statsSummary.bankVat)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatVND(fetchSummaryModal.totalPayment + fetchSummaryModal.statsSummary.bankPayment)}
                      </td>
                    </tr>
                    <tr className="text-teal-800">
                      <td className="px-3 py-2">Trừ: Ngân hàng (ko nhập)</td>
                      <td className="px-2.5 py-2 text-right tabular-nums">
                        {formatVND(fetchSummaryModal.statsSummary.bankPreTax)}
                      </td>
                      <td className="px-2.5 py-2 text-right tabular-nums">
                        {formatVND(fetchSummaryModal.statsSummary.bankVat)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatVND(fetchSummaryModal.statsSummary.bankPayment)}
                      </td>
                    </tr>
                    <tr className="bg-blue-50/50 font-bold text-blue-900">
                      <td className="px-3 py-2">Còn lại: HH &amp; DV (vào MISA)</td>
                      <td className="px-2.5 py-2 text-right tabular-nums">
                        {formatVND(fetchSummaryModal.totalPreTax)}
                      </td>
                      <td className="px-2.5 py-2 text-right tabular-nums">
                        {formatVND(fetchSummaryModal.totalVat)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-emerald-700">
                        {formatVND(fetchSummaryModal.totalPayment)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {fetchSummaryModal.errorCount > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  <div>
                    Có <strong>{fetchSummaryModal.errorCount}</strong> hóa đơn lỗi / timeout chưa
                    lấy được
                    {fetchSummaryModal.failedItems.length > 0 && (
                      <span>
                        {' '}
                        (VD:{' '}
                        {fetchSummaryModal.failedItems
                          .slice(0, 4)
                          .map((f) => f.invHint)
                          .join(', ')}
                        {fetchSummaryModal.failedItems.length > 4 ? '...' : ''})
                      </span>
                    )}
                    .
                  </div>
                </div>
              )}

              {fetchSummaryModal.rateLimited && (
                <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900">
                  <strong>Đã tự đóng phiên Cổng Thuế bị nghẽn.</strong> Bấm nút bên dưới để mở
                  trang đăng nhập mới — sau khi bạn nhập Captcha xong, app sẽ{' '}
                  <strong>tự động chạy tiếp từ đúng hóa đơn bị dừng</strong>.
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {fetchSummaryModal.failedItems.length > 0 && (
                  <button
                    onClick={() => handleRetryFailedGdt()}
                    className="rounded-xl border border-amber-400 bg-amber-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-amber-600"
                  >
                    {fetchSummaryModal.rateLimited
                      ? `Đăng nhập lại & Chạy tiếp (${fetchSummaryModal.failedItems.length} mục)`
                      : `Chạy tiếp / Quét lại (${fetchSummaryModal.failedItems.length} mục)`}
                  </button>
                )}
                <button
                  onClick={() => {
                    setFetchSummaryModal(null)
                    setActiveNav('step2')
                  }}
                  className="rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-800"
                >
                  Đóng &amp; Xem danh sách hàng hóa
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showFetchModeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                Đã có hóa đơn từ lần tra cứu trước
              </h3>
              <button
                onClick={() => setShowFetchModeModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-3 text-sm text-slate-600">
              Bạn đang có{' '}
              <strong className="text-slate-900">
                {invoices.filter((i) => i.source_case && i.source_case !== 'XML').length} hóa đơn
              </strong>{' '}
              từ Cổng Thuế. Bạn muốn xử lý danh sách mới như thế nào?
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                onClick={() => setShowFetchModeModal(false)}
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                onClick={() => executeFetchGdt('append')}
                className="rounded-xl bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Nối tiếp thêm
              </button>
              <button
                onClick={() => executeFetchGdt('replace')}
                className="rounded-xl bg-blue-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Thay thế danh sách cũ
              </button>
            </div>
          </div>
        </div>
      )}

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                Quy trình 3 bước lấy hóa đơn &amp; nhập vào MISA AMIS
              </h3>
              <button
                onClick={() => setShowGuide(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <ol className="mt-4 space-y-2.5 text-sm text-slate-700">
              <li>
                <strong>Bước 1 (Lấy hóa đơn từ Tổng cục Thuế):</strong> Bấm{' '}
                <em>&ldquo;1. Mở Cổng Thuế&rdquo;</em>, tự đăng nhập và gõ mã Captcha. Chọn{' '}
                <em>Từ – Đến ngày</em> rồi bấm <em>&ldquo;2. Lấy đủ 3 trường hợp&rdquo;</em> (Đã cấp mã,
                Không mã, Khởi tạo từ máy tính tiền).
              </li>
              <li>
                <strong>Bước 2 (Chọn Nhập kho hay Không qua kho):</strong> Xem toàn bộ danh sách
                hàng hóa vừa lấy về, bấm vào nút <strong>Chi phí / Nhập kho</strong> (app tự chuyển TK 152/1561 và
                gán Mã kho) hoặc để chế độ Chi phí (TK 6427/6277).
              </li>
              <li>
                <strong>Bước 3 (Xuất &amp; Nhập vào MISA AMIS):</strong> Ở thanh dưới cùng, bấm{' '}
                <strong>Lưu file Excel MISA</strong> hoặc <strong>Đăng nhập MISA &amp; Nhập</strong>, sau đó vào <strong>MISA AMIS Kế toán</strong> →{' '}
                <em>Mua hàng → Thêm → Nhập từ Excel</em> và chọn sheet{' '}
                <code>Mua hang trong nuoc</code>.
              </li>
            </ol>
            <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3">
              <span className="text-xs font-semibold text-slate-500">
                Phát triển bởi: <strong className="text-blue-700">TBOYSTUDIO - Nguyễn Đức Thuận</strong>
              </span>
              <button
                onClick={() => setShowGuide(false)}
                className="rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
