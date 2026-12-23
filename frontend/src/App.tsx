import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  BookmarkCheck,
  CheckCircle2,
  DownloadCloud,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Globe,
  HelpCircle,
  KeyRound,
  ListChecks,
  PackageCheck,
  Plus,
  Search,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react'
import type { BankInvoiceSummary, FailedGdtItem, GdtStatsSummary, InvoiceItem, ParseError, ParsedInvoice } from './types'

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
    const timer = setInterval(async () => {
      const api = window.pywebview?.api
      if (!api) return
      try {
        const status = await api.check_gdt_logged_in()
        if (!status.window_open) {
          setWaitingGdtLogin(false)
          return
        }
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
    if (hasExistingGdt) {
      autoFetchedRef.current = true
      setWaitingGdtLogin(false)
    } else {
      autoFetchedRef.current = false
      setWaitingGdtLogin(true)
    }
    await api.open_gdt_portal()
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
          setWaitingGdtLogin(true)
          setFetchSummaryModal(null)
          await api.open_gdt_portal()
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
      const nextSum: GdtStatsSummary = {
        totalChecked: baseSum.totalChecked,
        replacedCount: baseSum.replacedCount + addedReplaced,
        bankCount: baseSum.bankCount + addedBanks.length,
        bankPreTax: baseSum.bankPreTax + addedBankPre,
        bankVat: baseSum.bankVat + addedBankVat,
        bankPayment: baseSum.bankPayment + addedBankPay,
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

  return (
    <div
      className="flex h-screen flex-col bg-slate-50 text-slate-900"
      onDragOver={(e) => {
        e.preventDefault()
        setIsDragging(true)
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      {/* Top Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-2.5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-700 text-white shadow-sm">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold tracking-tight text-slate-900">
                MISA Invoice Importer
              </h1>
              <button
                onClick={handleCheckUpdateManual}
                title="Kiểm tra phiên bản mới từ GitHub"
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold transition ${
                  updateInfo?.has_update
                    ? 'animate-pulse bg-amber-500 text-white hover:bg-amber-600'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {updateInfo?.has_update
                  ? `Có bản mới v${updateInfo.latest_version}!`
                  : `v${updateInfo?.current_version || '1.0.5'}`}
              </button>
              <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-blue-800">
                TBOYSTUDIO - Nguyễn Đức Thuận
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Bước 1: Lấy HĐ từ Cổng Thuế / XML → Bước 2: Chọn Nhập kho hay Không → Bước 3: Xuất
              MISA AMIS
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handlePickFiles}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5 text-blue-600" />
            Chọn XML
          </button>

          <button
            onClick={handlePickFolder}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            <FolderOpen className="h-3.5 w-3.5 text-amber-600" />
            Thư mục XML
          </button>

          <button
            onClick={handleImportCatalog}
            disabled={isBusy}
            title="Nạp file Excel danh mục Mã hàng & Tên hàng (xuất từ MISA hoặc file tự tạo) để tự điền Mã hàng"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-violet-600" />
            Nạp DM Mã hàng
          </button>

          <button
            onClick={() => setShowCredsModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <KeyRound className="h-3.5 w-3.5 text-indigo-600" />
            Lưu MK Thuế & MISA
          </button>

          <button
            onClick={handleExportExcel}
            disabled={isBusy || invoices.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Lưu Excel...
          </button>

          <button
            onClick={handleOpenMisaAndImport}
            disabled={isBusy || invoices.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            <ExternalLink className="h-4 w-4" />
            Bước 3: Đăng nhập MISA & Nhập ({invoices.length} HĐ)
          </button>

          <button
            onClick={() => setShowGuide(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
          >
            <HelpCircle className="h-3.5 w-3.5 text-blue-600" />
            Hướng dẫn
          </button>
        </div>
      </header>

      {/* Step 1: GDT Portal Direct Fetch Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-100 bg-blue-50/70 px-5 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-2 py-0.5 text-[11px] font-bold uppercase text-white">
            <Globe className="h-3 w-3" />
            Bước 1 • Cổng Thuế TCT
          </span>

          <div className="flex items-center gap-1.5 text-xs">
            <span className="font-medium text-slate-600">Từ ngày:</span>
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
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium focus:border-blue-500 focus:outline-none"
            />
            <span className="font-medium text-slate-600">Đến ngày:</span>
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
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium focus:border-blue-500 focus:outline-none"
            />
          </div>

          <button
            onClick={handleOpenGdtPortal}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-white px-3 py-1.5 text-xs font-semibold text-blue-800 shadow-sm transition hover:bg-blue-50 disabled:opacity-50"
          >
            1. Mở Cổng Thuế TCT (Đăng nhập & Captcha)
          </button>

          <button
            onClick={handleFetchGdt}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-800 disabled:opacity-50"
          >
            <DownloadCloud className="h-4 w-4" />
            {isBusy ? 'Đang tải hóa đơn...' : '2. Lấy đủ 3 trường hợp'}
          </button>
        </div>

        {gdtStats.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {gdtStats.map((s) => (
              <span
                key={s.label}
                className="rounded-full border border-blue-200 bg-white px-2.5 py-0.5 font-medium text-slate-700"
              >
                {s.label}: <strong className="text-blue-700">{s.count}</strong>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-4 gap-3 border-b border-slate-200 bg-slate-100/70 px-5 py-2">
        <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5">
          <div className="text-[11px] font-medium text-slate-500">Hóa đơn / Dòng hàng (vào MISA)</div>
          <div className="text-base font-bold tabular-nums text-slate-900">
            {totals.count} HĐ • {totals.items} dòng{' '}
            <span className="text-xs font-semibold text-blue-700">
              ({totals.warehouseItems} nhập kho)
            </span>
          </div>
          {gdtSummary && (gdtSummary.bankCount > 0 || gdtSummary.replacedCount > 0) && (
            <div className="mt-0.5 text-[11px] text-teal-700">
              Ngân hàng: <strong>{gdtSummary.bankCount}</strong> HĐ (ko nhập) • Tổng check:{' '}
              <strong>{gdtSummary.totalChecked}</strong>
            </div>
          )}
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5">
          <div className="text-[11px] font-medium text-slate-500">Tiền chưa thuế (vào MISA)</div>
          <div className="text-base font-bold tabular-nums text-slate-900">
            {formatVND(totals.beforeTax)} đ
          </div>
          {gdtSummary && gdtSummary.bankPreTax > 0 && (
            <div className="mt-0.5 text-[11px] text-slate-600">
              Tổng (HH+NH): <strong>{formatVND(totals.beforeTax + gdtSummary.bankPreTax)}</strong> •{' '}
              <span className="text-teal-700">NH: -{formatVND(gdtSummary.bankPreTax)}</span>
            </div>
          )}
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5">
          <div className="text-[11px] font-medium text-slate-500">Thuế GTGT (vào MISA)</div>
          <div className="text-base font-bold tabular-nums text-blue-700">
            {formatVND(totals.vat)} đ
          </div>
          {gdtSummary && gdtSummary.bankVat > 0 && (
            <div className="mt-0.5 text-[11px] text-slate-600">
              Tổng (HH+NH): <strong>{formatVND(totals.vat + gdtSummary.bankVat)}</strong> •{' '}
              <span className="text-teal-700">NH: -{formatVND(gdtSummary.bankVat)}</span>
            </div>
          )}
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5">
          <div className="text-[11px] font-medium text-slate-500">Tổng thanh toán (vào MISA)</div>
          <div className="text-base font-bold tabular-nums text-emerald-700">
            {formatVND(totals.payment)} đ
          </div>
          {gdtSummary && gdtSummary.bankPayment > 0 && (
            <div className="mt-0.5 text-[11px] text-slate-600">
              Tổng (HH+NH): <strong>{formatVND(totals.payment + gdtSummary.bankPayment)}</strong> •{' '}
              <span className="text-teal-700">NH: -{formatVND(gdtSummary.bankPayment)}</span>
            </div>
          )}
        </div>
      </div>

      {/* Live GDT Fetch Progress */}
      {gdtProgressText && (
        <div className="mx-5 mt-2.5 flex items-center justify-between gap-2.5 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-medium text-blue-900 shadow-sm">
          <div className="flex items-center gap-2.5">
            <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-blue-600" />
            <span>{gdtProgressText}</span>
          </div>
          <button
            onClick={() => window.pywebview?.api?.cancel_gdt_fetch()}
            className="rounded-md border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
          >
            Dừng lại
          </button>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          className={`mx-5 mt-2.5 flex items-center justify-between rounded-lg border px-4 py-2 text-sm shadow-sm ${
            toast.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : toast.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-blue-200 bg-blue-50 text-blue-800'
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            {toast.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
          <button onClick={() => setToast(null)} className="text-slate-400 hover:text-slate-600">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Parse Errors Banner */}
      {parseErrors.length > 0 && (
        <div className="mx-5 mt-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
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

      {/* Main Content */}
      {invoices.length === 0 && bankInvoices.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-8">
          <div
            onClick={handleOpenGdtPortal}
            className={`flex w-full max-w-2xl cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-10 text-center transition ${
              isDragging
                ? 'border-blue-500 bg-blue-50/70'
                : 'border-slate-300 bg-white hover:border-blue-400 hover:bg-slate-50/70'
            }`}
          >
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
              <Globe className="h-7 w-7" />
            </div>
            <h2 className="text-lg font-bold text-slate-800">
              Lấy hóa đơn từ Cổng Thuế TCT hoặc kéo thả file XML
            </h2>
            <p className="mt-1.5 max-w-lg text-sm text-slate-500">
              Bấm <strong>1. Mở Cổng Thuế TCT</strong> ở thanh trên, đăng nhập bằng tài khoản &
              Captcha, rồi bấm <strong>2. Lấy đủ 3 trường hợp</strong> (Đã cấp mã, Không mã, Máy
              tính tiền). Sau đó toàn bộ danh sách hàng hóa sẽ hiện lên để bạn chọn Nhập kho hay
              Không.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  handleOpenGdtPortal()
                }}
                className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-800"
              >
                Mở Cổng Thuế TCT (hoadondientu.gdt.gov.vn)
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  handlePickFiles()
                }}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Hoặc chọn file XML có sẵn
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* Step 2 Toolbar: View Mode + Search + Warehouse Bulk Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-2">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setViewMode('items')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  viewMode === 'items'
                    ? 'bg-blue-700 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <PackageCheck className="h-4 w-4" />
                Bước 2: Danh sách hàng hóa (Chọn nhập kho)
              </button>
              <button
                onClick={() => setViewMode('invoices')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  viewMode === 'invoices'
                    ? 'bg-blue-700 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <ListChecks className="h-4 w-4" />
                Chi tiết từng hóa đơn ({invoices.length})
              </button>
              <button
                onClick={() => setViewMode('bank')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  viewMode === 'bank'
                    ? 'bg-teal-700 text-white shadow-sm'
                    : 'bg-teal-50 text-teal-800 hover:bg-teal-100'
                }`}
              >
                HĐ Ngân hàng ({bankInvoices.length}) — Ko nhập MISA
              </button>

              <div className="relative ml-2">
                <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm tên hàng, NCC, số HĐ..."
                  className="w-56 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs outline-none focus:border-blue-500 focus:bg-white"
                />
              </div>

              <select
                value={caseFilter}
                onChange={(e) => setCaseFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
              >
                <option value="ALL">Tất cả nguồn (3 trường hợp + XML)</option>
                <option value="Đã cấp mã hóa đơn">1. Đã cấp mã hóa đơn</option>
                <option value="Cục Thuế đã nhận không mã">2. Cục Thuế đã nhận không mã</option>
                <option value="Hóa đơn có mã khởi tạo từ máy tính tiền">
                  3. Khởi tạo từ máy tính tiền
                </option>
              </select>
            </div>

            {viewMode === 'items' && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Mã kho mặc định:</span>
                <input
                  type="text"
                  value={defaultWarehouse}
                  onChange={(e) => setDefaultWarehouse(e.target.value)}
                  className="w-20 rounded-md border border-slate-300 px-2 py-1 text-xs font-semibold uppercase focus:border-blue-500 focus:outline-none"
                />
                <button
                  onClick={() => setAllItemsWarehouse(true)}
                  className="rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  Tất cả Nhập kho
                </button>
                <button
                  onClick={() => setAllItemsWarehouse(false)}
                  className="rounded-md border border-slate-300 bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                >
                  Tất cả Không qua kho
                </button>
              </div>
            )}
          </div>

          {viewMode === 'bank' ? (
            <div className="flex min-h-0 flex-1 flex-col p-4">
              <div className="mb-2 flex items-center justify-between rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-900">
                <span>
                  Danh sách <strong>{bankInvoices.length} hóa đơn Ngân hàng</strong> để bạn đọc
                  kiểm tra đối chiếu — <strong>KHÔNG</strong> đưa vào file Excel nhập MISA AMIS.
                </span>
                <span className="font-bold">
                  Tổng TT Ngân hàng: {formatVND(bankInvoices.reduce((s, b) => s + (b.total_payment || 0), 0))} đ
                </span>
              </div>
              <div className="flex-1 overflow-auto rounded-xl border border-slate-200 bg-white shadow-sm">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700 shadow-sm">
                    <tr className="border-b border-slate-200">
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
                        <tr key={b.id} className="hover:bg-teal-50/40">
                          <td className="px-3 py-2 text-center text-slate-500">{idx + 1}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{b.invoice_date || '—'}</td>
                          <td className="px-3 py-2 whitespace-nowrap font-medium text-teal-800">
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
            /* Full Items Table for Warehouse vs Non-Warehouse Selection */
            <div className="flex min-h-0 flex-1 flex-col p-4">
              <div className="flex-1 overflow-auto rounded-xl border border-slate-200 bg-white shadow-sm">
                <table className="min-w-[1180px] w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700 shadow-sm">
                    <tr className="border-b border-slate-200">
                      <th className="px-3 py-2.5 text-center font-semibold">Nhập kho?</th>
                      <th className="px-3 py-2.5 font-semibold">Số HĐ / Ngày</th>
                      <th className="px-3 py-2.5 font-semibold">Nhà cung cấp</th>
                      <th className="min-w-[230px] px-3 py-2.5 font-semibold">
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
                      <th className="px-3 py-2.5 font-semibold">Khoản mục CP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {flattenedItems.map(({ invoice, item, itemIndex }) => {
                      const isWh = Boolean(item.is_warehouse)
                      return (
                        <tr
                          key={`${invoice.id}-${itemIndex}`}
                          className={isWh ? 'bg-emerald-50/35 hover:bg-emerald-50/60' : 'hover:bg-slate-50'}
                        >
                          <td className="px-3 py-2 text-center">
                            <label className="inline-flex cursor-pointer items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={isWh}
                                onChange={(e) =>
                                  toggleItemWarehouse(invoice.id, itemIndex, e.target.checked)
                                }
                                className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                              />
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                  isWh
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {isWh ? 'Nhập kho' : 'Không kho'}
                              </span>
                            </label>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2">
                            <div className="font-semibold text-blue-700">
                              {invoice.invoice_series}-{invoice.invoice_number}
                            </div>
                            <div className="text-[11px] text-slate-400">{invoice.invoice_date}</div>
                          </td>
                          <td className="min-w-[210px] max-w-[260px] px-3 py-2">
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
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium">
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
                              className="w-24 rounded border border-slate-200 px-2 py-1 text-xs focus:border-blue-500 focus:outline-none"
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
                              placeholder={isWh ? 'KHO1' : '—'}
                              className="w-16 rounded border border-slate-200 px-2 py-1 text-xs uppercase disabled:bg-slate-100 disabled:text-slate-400 focus:border-blue-500 focus:outline-none"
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
                              className="w-16 rounded border border-slate-200 px-2 py-1 text-center font-semibold text-blue-800 focus:border-blue-500 focus:outline-none"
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
                              className="w-16 rounded border border-slate-200 px-2 py-1 text-center font-semibold text-slate-700 focus:border-blue-500 focus:outline-none"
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
                              className="w-24 rounded border border-slate-200 px-2 py-1 text-xs uppercase focus:border-blue-500 focus:outline-none"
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
            /* Split View: Invoice List + Detail */
            <div className="flex min-h-0 flex-1 overflow-hidden">
              <aside className="flex w-80 shrink-0 flex-col border-r border-slate-200 bg-white">
                <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
                  {filteredInvoices.map((inv) => {
                    const active = inv.id === selectedInvoice?.id
                    return (
                      <div
                        key={inv.id}
                        onClick={() => setSelectedId(inv.id)}
                        className={`group cursor-pointer p-3.5 transition ${
                          active ? 'border-l-4 border-l-blue-600 bg-blue-50/80' : 'hover:bg-slate-50'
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
                <main className="flex-1 overflow-y-auto p-5">
                  <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-md bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-800">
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
                        className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
                      >
                        <BookmarkCheck className="h-4 w-4" />
                        Ghi nhớ NCC & TK cho lần sau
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
                          className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium focus:border-blue-500 focus:outline-none"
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
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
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
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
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
                          className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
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
                      <input
                        type="text"
                        value={selectedInvoice.description}
                        onChange={(e) =>
                          updateInvoiceField(selectedInvoice.id, 'description', e.target.value)
                        }
                        className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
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
                                  className="w-24 rounded border border-slate-200 px-2 py-1 text-xs focus:border-blue-500 focus:outline-none"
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
                                  className="w-16 rounded border border-slate-200 px-2 py-1 text-center font-semibold text-blue-800 focus:border-blue-500 focus:outline-none"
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
                                  className="w-16 rounded border border-slate-200 px-2 py-1 text-center font-semibold text-slate-700 focus:border-blue-500 focus:outline-none"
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
                                  className="w-16 rounded border border-slate-200 px-2 py-1 text-xs uppercase focus:border-blue-500 focus:outline-none"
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
      )}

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
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-blue-900/20 backdrop-blur-[1px]">
          <div className="rounded-2xl border-2 border-dashed border-blue-600 bg-white px-10 py-8 text-center shadow-xl">
            <UploadCloud className="mx-auto h-12 w-12 text-blue-600" />
            <p className="mt-2 text-base font-bold text-slate-900">
              Thả file XML hóa đơn vào đây để đọc ngay
            </p>
          </div>
        </div>
      )}

      {showCredsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <KeyRound className="h-4 w-4 text-indigo-600" />
                Lưu tài khoản Thuế TCT & MISA AMIS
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
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                onClick={handleSaveCredentials}
                className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Lưu tài khoản
              </button>
            </div>
          </div>
        </div>
      )}

      {showUpdateModal && updateInfo?.has_update && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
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
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Để sau
              </button>
              <button
                onClick={handleApplyUpdate}
                disabled={isUpdating}
                className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {isUpdating ? 'Đang tải & cập nhật...' : 'Tải & Khởi động lại'}
              </button>
            </div>
          </div>
        </div>
      )}

      {fetchSummaryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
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
                    Tổng check: {fetchSummaryModal.statsSummary.totalChecked} HĐ
                  </span>
                </div>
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
                      <td className="px-3 py-2">Còn lại: HH & DV (vào MISA)</td>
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
                  onClick={() => setFetchSummaryModal(null)}
                  className="rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-800"
                >
                  Đóng & Xem danh sách hàng hóa
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showFetchModeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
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
                className="rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                onClick={() => executeFetchGdt('append')}
                className="rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Nối tiếp thêm
              </button>
              <button
                onClick={() => executeFetchGdt('replace')}
                className="rounded-lg bg-blue-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Thay thế danh sách cũ
              </button>
            </div>
          </div>
        </div>
      )}

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                Quy trình 3 bước lấy hóa đơn & nhập vào MISA AMIS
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
                <em>"1. Mở Cổng Thuế TCT"</em>, tự đăng nhập và gõ mã Captcha. Chọn{' '}
                <em>Từ ngày – Đến ngày</em> rồi bấm <em>"2. Lấy đủ 3 trường hợp"</em> (Đã cấp mã,
                Không mã, Khởi tạo từ máy tính tiền).
              </li>
              <li>
                <strong>Bước 2 (Chọn Nhập kho hay Không qua kho):</strong> Xem toàn bộ danh sách
                hàng hóa vừa lấy về, tích chọn <strong>Nhập kho?</strong> (app tự chuyển TK 1561 và
                gán Mã kho) hoặc bỏ tích để hạch toán chi phí không qua kho (TK 6427).
              </li>
              <li>
                <strong>Bước 3 (Xuất & Nhập vào MISA AMIS):</strong> Bấm{' '}
                <strong>Xuất Excel MISA</strong>, sau đó vào <strong>MISA AMIS Kế toán</strong> →{' '}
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
                className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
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
