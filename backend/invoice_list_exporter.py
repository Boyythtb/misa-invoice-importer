"""Export parsed invoices into the GDT-style 'DANH SÁCH HÓA ĐƠN' Excel summary sheet."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter


HEADERS = [
    "STT",
    "Ký hiệu mẫu số",
    "Ký hiệu hóa đơn",
    "Số hóa đơn",
    "Ngày lập",
    "MST người bán/MST người xuất hàng",
    "Tên người bán/Tên người xuất hàng",
    "MST người mua/MST người nhận hàng",
    "Tên người mua/Tên người nhận hàng",
    "Địa chỉ người mua",
    "Tổng tiền chưa thuế",
    "Tổng tiền thuế",
    "Tổng tiền chiết khấu thương mại",
    "Tổng tiền phí",
    "Tổng tiền thanh toán",
    "Đơn vị tiền tệ",
    "Tỷ giá",
    "Trạng thái hóa đơn",
    "Kết quả kiểm tra hóa đơn",
]

COL_WIDTHS = {
    1: 6,    # STT
    2: 14,   # Ký hiệu mẫu số
    3: 15,   # Ký hiệu hóa đơn
    4: 13,   # Số hóa đơn
    5: 13,   # Ngày lập
    6: 20,   # MST người bán
    7: 40,   # Tên người bán
    8: 20,   # MST người mua
    9: 38,   # Tên người mua
    10: 45,  # Địa chỉ người mua
    11: 18,  # Tổng tiền chưa thuế
    12: 16,  # Tổng tiền thuế
    13: 20,  # Tổng tiền chiết khấu
    14: 15,  # Tổng tiền phí
    15: 18,  # Tổng tiền thanh toán
    16: 14,  # Đơn vị tiền tệ
    17: 10,  # Tỷ giá
    18: 18,  # Trạng thái hóa đơn
    19: 28,  # Kết quả kiểm tra hóa đơn
}

CURRENCY_NUM_FMT = '_-* #,##0_-;-* #,##0_-;_-* "-"_-;_-@_-'

SOURCE_CASE_LABELS = {
    "has_code": "Đã cấp mã hóa đơn",
    "no_code": "Cục Thuế đã nhận không mã",
    "cash_register": "Hóa đơn có mã khởi tạo từ máy tính tiền",
}


def _format_ddmmyyyy(raw: str) -> str:
    txt = (raw or "").strip()
    if not txt:
        return ""
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%Y/%m/%d", "%d-%m-%Y"):
        try:
            return datetime.strptime(txt[:10], fmt).strftime("%d/%m/%Y")
        except ValueError:
            continue
    return txt


def _parse_date(raw: str) -> datetime | None:
    txt = (raw or "").strip()
    if not txt:
        return None
    for fmt in ("%d/%m/%Y", "%Y-%m-%d", "%Y/%m/%d", "%d-%m-%Y"):
        try:
            return datetime.strptime(txt[:10], fmt)
        except ValueError:
            continue
    return None


def _num(val: Any) -> float:
    if val is None or val == "":
        return 0.0
    try:
        return float(val)
    except (TypeError, ValueError):
        return 0.0


def export_invoice_list_to_excel(
    invoices: list[dict[str, Any]],
    output_path: str | Path,
    date_from: str = "",
    date_to: str = "",
) -> Path:
    """Create a 19-column 'DANH SÁCH HÓA ĐƠN' Excel file matching the GDT summary template."""
    wb = Workbook()
    ws = wb.active
    ws.title = "sheet 1"

    parsed_dates = [
        d for d in (_parse_date(inv.get("invoice_date", "")) for inv in invoices) if d is not None
    ]
    from_label = _format_ddmmyyyy(date_from)
    to_label = _format_ddmmyyyy(date_to)
    if not from_label and parsed_dates:
        from_label = min(parsed_dates).strftime("%d/%m/%Y")
    if not to_label and parsed_dates:
        to_label = max(parsed_dates).strftime("%d/%m/%Y")

    thin = Side(style="thin", color="FFBFBFBF")
    cell_border = Border(left=thin, right=thin, top=thin, bottom=thin)
    header_fill = PatternFill(fill_type="solid", fgColor="FFFFCC00")

    title_font = Font(name="Times New Roman", size=14, bold=True)
    subtitle_font = Font(name="Times New Roman", size=11, italic=True)
    header_font = Font(name="Times New Roman", size=11, bold=True)
    body_font = Font(name="Times New Roman", size=11)
    total_font = Font(name="Times New Roman", size=11, bold=True)

    # Row 3: Title
    ws.merge_cells("A3:S3")
    ws["A3"] = "DANH SÁCH HÓA ĐƠN"
    ws["A3"].font = title_font
    ws["A3"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[3].height = 26

    # Row 4: Date range subtitle
    ws.merge_cells("A4:S4")
    if from_label and to_label:
        ws["A4"] = f"Từ ngày {from_label} đến ngày {to_label}"
    else:
        ws["A4"] = "Danh sách hóa đơn mua vào"
    ws["A4"].font = subtitle_font
    ws["A4"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[4].height = 20

    # Row 6: Header
    header_row = 6
    ws.row_dimensions[header_row].height = 34
    for col_idx, heading in enumerate(HEADERS, start=1):
        cell = ws.cell(row=header_row, column=col_idx, value=heading)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = cell_border

    # Data rows starting at Row 7
    start_row = 7
    for idx, inv in enumerate(invoices, start=1):
        r = start_row + idx - 1
        items = inv.get("items") or []
        discount_total = sum(_num(it.get("discount_amount")) for it in items)
        source_case = (inv.get("source_case") or "").strip()
        check_result = SOURCE_CASE_LABELS.get(source_case, "Đã cấp mã hóa đơn")
        rate_val = _num(inv.get("exchange_rate")) or 1.0

        row_values = [
            idx,
            (inv.get("template_code") or "1").strip(),
            (inv.get("invoice_series") or "").strip(),
            (inv.get("invoice_number") or "").strip(),
            _format_ddmmyyyy(inv.get("invoice_date") or ""),
            (inv.get("seller_tax_code") or "").strip(),
            (inv.get("seller_name") or "").strip(),
            (inv.get("buyer_tax_code") or "").strip(),
            (inv.get("buyer_name") or "").strip(),
            (inv.get("buyer_address") or "").strip(),
            round(_num(inv.get("total_before_tax"))),
            round(_num(inv.get("total_vat"))),
            round(discount_total) if discount_total else 0,
            None,
            round(_num(inv.get("total_payment"))),
            (inv.get("currency") or "VND").strip(),
            rate_val,
            "Hóa đơn mới",
            check_result,
        ]

        for col_idx, val in enumerate(row_values, start=1):
            cell = ws.cell(row=r, column=col_idx, value=val)
            cell.font = body_font
            cell.border = cell_border
            if col_idx in (1, 2, 3, 4, 5, 16):
                cell.alignment = Alignment(horizontal="center", vertical="center")
            elif col_idx in (11, 12, 13, 14, 15):
                cell.alignment = Alignment(horizontal="right", vertical="center")
                cell.number_format = CURRENCY_NUM_FMT
            elif col_idx == 17:
                cell.alignment = Alignment(horizontal="right", vertical="center")
                cell.number_format = "0.0"
            else:
                cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)

    last_data_row = start_row + len(invoices) - 1 if invoices else start_row
    ws.auto_filter.ref = f"A{header_row}:S{last_data_row}"

    # Totals row (1 blank row below data, matching template layout)
    if invoices:
        total_row = last_data_row + 2
        for col_idx in (11, 12, 13, 14, 15):
            col_letter = get_column_letter(col_idx)
            cell = ws.cell(
                row=total_row,
                column=col_idx,
                value=f"=SUM({col_letter}{start_row}:{col_letter}{last_data_row})",
            )
            cell.font = total_font
            cell.number_format = CURRENCY_NUM_FMT
            cell.alignment = Alignment(horizontal="right", vertical="center")
            cell.border = cell_border

    for col_idx, width in COL_WIDTHS.items():
        ws.column_dimensions[get_column_letter(col_idx)].width = width

    ws.views.sheetView[0].showGridLines = True

    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out)
    return out
