export interface InvoiceItem {
  stt: number
  tchat: string
  item_code: string
  item_name: string
  unit: string
  quantity: number
  unit_price: number
  discount_amount: number
  amount: number
  vat_label: string
  vat_rate: number | null
  vat_amount: number
  is_warehouse?: boolean
  debit_account: string
  credit_account: string
  vat_account: string
  warehouse_code: string
  cost_item_code?: string
  vat_group?: string
}

export interface ParsedInvoice {
  id: string
  file_name: string
  file_path: string
  source_case?: string
  template_code: string
  invoice_series: string
  invoice_number: string
  invoice_date: string
  payment_method_raw: string
  currency: string
  exchange_rate: number
  seller_name: string
  seller_tax_code: string
  seller_address: string
  buyer_name: string
  buyer_tax_code: string
  buyer_address: string
  supplier_code: string
  purchase_type: string
  payment_status: string
  description: string
  total_before_tax: number
  total_vat: number
  total_payment: number
  items: InvoiceItem[]
  warnings: string[]
}

export interface ParseError {
  file: string
  error: string
}

export interface BankInvoiceSummary {
  id: string
  source_case: string
  invoice_date: string
  invoice_series: string
  invoice_number: string
  seller_name: string
  seller_tax_code: string
  total_before_tax: number
  total_vat: number
  total_payment: number
}

export interface GdtStatsSummary {
  totalChecked: number
  replacedCount: number
  bankCount: number
  bankPreTax: number
  bankVat: number
  bankPayment: number
  checkedByCase?: Record<string, number>
  portalExpectedTotal?: number | null
  portalExpectedByCase?: Record<string, number> | null
}

export interface FailedGdtItem {
  caseLabel: string
  tab: string
  option: string
  fromDate: string
  toDate: string
  page: number
  rowIndex: number
  invHint: string
  reason: string
}

declare global {
  interface Window {
    pywebview?: {
      api: {
        pick_xml_files: () => Promise<{
          ok: boolean
          invoices?: ParsedInvoice[]
          errors?: ParseError[]
          cancelled?: boolean
          error?: string
        }>
        pick_xml_folder: () => Promise<{
          ok: boolean
          invoices?: ParsedInvoice[]
          errors?: ParseError[]
          cancelled?: boolean
          error?: string
        }>
        parse_dropped_xmls: (
          files: { name: string; content: string }[]
        ) => Promise<{
          ok: boolean
          invoices?: ParsedInvoice[]
          errors?: ParseError[]
        }>
        save_supplier_rule: (rule: {
          tax_code: string
          supplier_code: string
          supplier_name: string
          purchase_type: string
          payment_status: string
          default_debit_account: string
          default_credit_account: string
        }) => Promise<{ ok: boolean }>
        save_item_rule: (rule: {
          item_name: string
          item_code: string
          debit_account: string
          warehouse_code: string
        }) => Promise<{ ok: boolean }>
        import_item_catalog: (invoices: ParsedInvoice[]) => Promise<{
          ok: boolean
          cancelled?: boolean
          imported_count?: number
          matched_count?: number
          invoices?: ParsedInvoice[]
          error?: string
        }>
        export_misa_excel: (invoices: ParsedInvoice[]) => Promise<{
          ok: boolean
          cancelled?: boolean
          path?: string
          error?: string
        }>
        export_invoice_list_excel: (
          invoices: ParsedInvoice[],
          dateFrom?: string,
          dateTo?: string
        ) => Promise<{
          ok: boolean
          cancelled?: boolean
          path?: string
          error?: string
        }>
        open_gdt_portal: () => Promise<{
          ok: boolean
          already_open?: boolean
        }>
        check_gdt_logged_in: () => Promise<{
          logged_in: boolean
          window_open: boolean
        }>
        get_gdt_progress: () => Promise<{
          progress: string
        }>
        check_app_update: () => Promise<{
          ok: boolean
          has_update: boolean
          current_version: string
          latest_version?: string
          download_url?: string
          release_notes?: string
          size_mb?: number
          error?: string
        }>
        apply_app_update: (downloadUrl: string) => Promise<{
          ok: boolean
          error?: string
        }>
        cancel_gdt_fetch: () => Promise<{
          ok: boolean
        }>
        fetch_gdt_invoices: (
          fromDate: string,
          toDate: string
        ) => Promise<{
          ok: boolean
          cancelled?: boolean
          rateLimited?: boolean
          need_login?: boolean
          invoices?: ParsedInvoice[]
          bankInvoices?: BankInvoiceSummary[]
          caseStats?: { label: string; count: number }[]
          errors?: { label: string; error: string }[]
          failedItems?: FailedGdtItem[]
          statsSummary?: GdtStatsSummary
          error?: string
        }>
        retry_failed_gdt_invoices: (failedItems: FailedGdtItem[]) => Promise<{
          ok: boolean
          cancelled?: boolean
          rateLimited?: boolean
          need_login?: boolean
          invoices?: ParsedInvoice[]
          bankInvoices?: BankInvoiceSummary[]
          caseStats?: { label: string; count: number }[]
          errors?: { label: string; error: string }[]
          failedItems?: FailedGdtItem[]
          statsSummary?: GdtStatsSummary
          error?: string
        }>
        get_saved_credentials: () => Promise<{
          ok: boolean
          gdt: { username: string; password: string; has_saved: boolean }
          misa: { username: string; password: string; has_saved: boolean }
        }>
        save_credentials: (
          service: 'gdt' | 'misa',
          username: string,
          password: string
        ) => Promise<{ ok: boolean }>
        clear_credentials: (service: 'gdt' | 'misa') => Promise<{ ok: boolean }>
        open_misa_and_prepare: (invoices: ParsedInvoice[]) => Promise<{
          ok: boolean
          excel_path?: string
          already_open?: boolean
          error?: string
        }>
      }
    }
  }
}
