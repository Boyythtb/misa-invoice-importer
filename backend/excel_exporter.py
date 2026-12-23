"""Export parsed & mapped invoices to MISA AMIS Kế toán Excel import format."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter


PURCHASE_HEADERS = [
    "Hình thức mua hàng",                  # A (1)
    "Phương thức thanh toán",              # B (2)
    "Nhận kèm hóa đơn",                    # C (3)
    "Ngày hạch toán (*)",                  # D (4)
    "Ngày chứng từ (*)",                   # E (5)
    "Số phiếu nhập (*)",                   # F (6)
    "Số chứng từ ghi nợ/Số chứng từ thanh toán",  # G (7)
    "Mẫu số HĐ",                           # H (8)
    "Ký hiệu HĐ",                          # I (9)
    "Số hóa đơn",                          # J (10)
    "Ngày hóa đơn",                        # K (11)
    "Số tài khoản chi",                    # L (12)
    "Tên ngân hàng chi",                   # M (13)
    "Mã nhà cung cấp",                     # N (14)
    "Tên nhà cung cấp",                    # O (15)
    "Địa chỉ",                             # P (16)
    "Mã số thuế",                          # Q (17)
    "Người giao hàng",                     # R (18)
    "Diễn giải",                           # S (19)
    "Số tài khoản nhận",                   # T (20)
    "Tên ngân hàng nhận",                  # U (21)
    "Lý do chi/nội dung thanh toán",       # V (22)
    "Mã nhân viên mua hàng",               # W (23)
    "Số lượng chứng từ kèm theo",          # X (24)
    "Hạn thanh toán",                      # Y (25)
    "Mã hàng (*)",                         # Z (26)
    "Tên hàng",                            # AA (27)
    "Là dòng ghi chú",                     # AB (28)
    "Mã kho",                              # AC (29)
    "Vị trí",                              # AD (30)
    "Hàng hóa giữ hộ/bán hộ",              # AE (31)
    "TK kho/TK chi phí (*)",               # AF (32)
    "TK công nợ/TK tiền (*)",              # AG (33)
    "ĐVT",                                 # AH (34)
    "Số lượng",                            # AI (35)
    "Đơn giá",                             # AJ (36)
    "Thành tiền",                          # AK (37)
    "Tỷ lệ CK (%)",                        # AL (38)
    "Tiền chiết khấu",                     # AM (39)
    "% thuế GTGT",                         # AN (40)
    "% thuế suất KHAC",                    # AO (41)
    "Tiền thuế GTGT",                      # AP (42)
    "TK thuế GTGT",                        # AQ (43)
    "Phí hàng về kho/Chi phí mua hàng",    # AR (44)
    "Nhóm HHDV mua vào",                   # AS (45)
    "Số Lệnh sản xuất",                    # AT (46)
    "Mã khoản mục chi phí",                # AU (47)
    "Mã đơn vị",                           # AV (48)
    "Mã đối tượng THCP",                   # AW (49)
    "Mã công trình",                       # AX (50)
    "Số đơn đặt hàng",                     # AY (51)
    "Số đơn mua hàng",                     # AZ (52)
    "Số hợp đồng mua",                     # BA (53)
    "Số hợp đồng bán",                     # BB (54)
    "Mã thống kê",                         # BC (55)
    "Số khế ước đi vay",                   # BD (56)
    "Số khế ước cho vay",                  # BE (57)
    "CP không hợp lý",                     # BF (58)
]

SUMMARY_HEADERS = [
    "STT",
    "Ngày hóa đơn",
    "Mẫu số HĐ",
    "Ký hiệu hóa đơn",
    "Số hóa đơn",
    "Mã nhà cung cấp",
    "Tên nhà cung cấp",
    "Mã số thuế",
    "Hình thức mua hàng",
    "Thanh toán",
    "Tiền hàng chưa thuế",
    "Tiền thuế GTGT",
    "Tổng thanh toán",
    "Tên file XML",
]


def _style_header_row(ws, headers: list[str], fill_hex: str = "1E40AF") -> None:
    header_fill = PatternFill(start_color=fill_hex, end_color=fill_hex, fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    thin_side = Side(style="thin", color="D1D5DB")
    border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)

    for col_idx, title in enumerate(headers, start=1):
        cell = ws.cell(row=1, column=col_idx, value=title)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = border
    ws.row_dimensions[1].height = 28
    ws.freeze_panes = "A2"


def _auto_fit_columns(ws, min_width: int = 10, max_width: int = 42) -> None:
    for col in ws.columns:
        col_letter = get_column_letter(col[0].column)
        longest = 0
        for cell in col:
            val_str = str(cell.value or "")
            if len(val_str) > longest:
                longest = len(val_str)
        ws.column_dimensions[col_letter].width = max(min_width, min(longest + 4, max_width))


def export_invoices_to_excel(invoices: list[dict[str, Any]], output_path: str | Path) -> Path:
    """Write MISA AMIS purchase voucher import workbook to output_path."""
    wb = Workbook()

    # Sheet 1: Official MISA AMIS Accounting Purchase Import ("Mua hang trong nuoc")
    ws = wb.active
    ws.title = "Mua hang trong nuoc"

    # Rows 1-7: Official MISA AMIS template header block
    intro_lines = [
        "FILE MẪU CHỨNG TỪ MUA HÀNG TRONG NƯỚC ĐỂ NHẬP VÀO PHẦN MỀM AMIS ACCOUNTING",
        "Hướng dẫn:",
        "- Điền dữ liệu vào các cột tương ứng trên file này",
        "- Các cột có dấu (*) là những cột bắt buộc",
        "- Nếu muốn nhập nhiều thông tin hơn người dùng có thể tải mẫu đầy đủ/hoặc tự thêm cột trên mẫu cơ bản",
        "- Dữ liệu được xuất tự động từ MISA Invoice Importer",
    ]
    intro_fill = PatternFill(start_color="FFCC99", end_color="FFCC99", fill_type="solid")
    for r_idx, text in enumerate(intro_lines, start=1):
        cell = ws.cell(row=r_idx, column=1, value=text)
        cell.font = Font(name="Calibri", size=11 if r_idx == 1 else 10, bold=(r_idx <= 2))
        cell.fill = intro_fill

    # Row 7: Group header Z7:BF7 ("Chi tiết hàng tiền")
    detail_fill = PatternFill(start_color="CCFFCC", end_color="CCFFCC", fill_type="solid")
    general_fill = PatternFill(start_color="CCFFFF", end_color="CCFFFF", fill_type="solid")
    thin_side = Side(style="thin", color="9CA3AF")
    hdr_border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)

    ws.merge_cells(start_row=7, start_column=26, end_row=7, end_column=len(PURCHASE_HEADERS))
    z7 = ws.cell(row=7, column=26, value="Chi tiết hàng tiền")
    z7.font = Font(name="Calibri", size=10.5, bold=True)
    z7.alignment = Alignment(horizontal="center", vertical="center")
    for c_idx in range(26, len(PURCHASE_HEADERS) + 1):
        c7 = ws.cell(row=7, column=c_idx)
        c7.fill = detail_fill
        c7.border = hdr_border

    # Row 8: 58 Column Headers matching MISA AMIS exactly
    for col_idx, title in enumerate(PURCHASE_HEADERS, start=1):
        cell = ws.cell(row=8, column=col_idx, value=title)
        cell.font = Font(name="Calibri", size=10.5, bold=True, color="111827")
        cell.fill = general_fill if col_idx <= 25 else detail_fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = hdr_border
    ws.row_dimensions[8].height = 30
    ws.freeze_panes = "A9"

    cell_border = Border(
        left=Side(style="thin", color="E5E7EB"),
        right=Side(style="thin", color="E5E7EB"),
        top=Side(style="thin", color="E5E7EB"),
        bottom=Side(style="thin", color="E5E7EB"),
    )
    body_font = Font(name="Calibri", size=10.5)

    money_cols = {37, 39, 42}   # AK: Thành tiền, AM: Tiền chiết khấu, AP: Tiền thuế GTGT
    decimal_cols = {35, 36}     # AI: Số lượng, AJ: Đơn giá
    center_cols = {4, 5, 6, 7, 8, 9, 10, 11, 14, 17, 28, 29, 32, 33, 40, 43, 45, 47, 58}
    text_cols = {6, 7, 8, 9, 10, 14, 17, 26, 29, 32, 33, 43, 45, 47}

    row_idx = 9
    nk_seq = 0
    mh_seq = 0
    for inv in invoices:
        inv_date = inv.get("invoice_date", "")
        items = inv.get("items") or []
        if not items and (float(inv.get("total_before_tax") or 0) > 0 or float(inv.get("total_payment") or 0) > 0):
            items = [
                {
                    "is_warehouse": False,
                    "item_code": "CPMH",
                    "item_name": inv.get("description") or f"Hóa đơn {inv.get('invoice_series', '')}-{inv.get('invoice_number', '')}",
                    "unit": "",
                    "quantity": 1,
                    "unit_price": float(inv.get("total_before_tax") or 0),
                    "amount": float(inv.get("total_before_tax") or 0),
                    "vat_rate": None,
                    "vat_label": "0%",
                    "vat_amount": float(inv.get("total_vat") or 0),
                    "debit_account": "6427",
                    "credit_account": "331",
                    "vat_account": "1331",
                    "warehouse_code": "",
                    "cost_item_code": "",
                    "vat_group": "1",
                }
            ]

        # Track per-invoice voucher numbers if an invoice splits into warehouse vs non-warehouse
        inv_nk_no = ""
        inv_mh_no = ""

        for item in items:
            is_wh = bool(item.get("is_warehouse"))
            if is_wh:
                if not inv_nk_no:
                    nk_seq += 1
                    inv_nk_no = f"NK{nk_seq:04d}"
                purchase_type_val = "Mua hàng trong nước nhập kho"
                nk_no = inv_nk_no
                debit_no = ""
                item_code_val = (item.get("item_code") or "").strip() or (item.get("item_name") or "").strip()
                wh_code_val = (item.get("warehouse_code") or "").strip() or "152"
                debit_acc_val = (item.get("debit_account") or "").strip() or "152"
            else:
                if not inv_mh_no:
                    mh_seq += 1
                    inv_mh_no = f"MH{mh_seq:04d}"
                purchase_type_val = "Mua hàng trong nước không qua kho"
                nk_no = ""
                debit_no = inv_mh_no
                item_code_val = (item.get("item_code") or "").strip() or "CPMH"
                wh_code_val = ""
                debit_acc_val = (item.get("debit_account") or "").strip() or "6427"

            vat_rate = item.get("vat_rate")
            vat_label = item.get("vat_label", "")
            vat_excel_val: Any = vat_rate if vat_rate is not None else vat_label

            row_values = [
                purchase_type_val,                          # A: Hình thức mua hàng
                inv.get("payment_status", "Chưa thanh toán"),  # B: Phương thức thanh toán
                "Nhận kèm hóa đơn",                         # C: Nhận kèm hóa đơn
                inv_date,                                   # D: Ngày hạch toán (*)
                inv_date,                                   # E: Ngày chứng từ (*)
                nk_no,                                      # F: Số phiếu nhập (*)
                debit_no,                                   # G: Số chứng từ ghi nợ/Số chứng từ thanh toán
                inv.get("template_code", ""),               # H: Mẫu số HĐ
                inv.get("invoice_series", ""),              # I: Ký hiệu HĐ
                inv.get("invoice_number", ""),              # J: Số hóa đơn
                inv_date,                                   # K: Ngày hóa đơn
                "",                                         # L: Số tài khoản chi
                "",                                         # M: Tên ngân hàng chi
                inv.get("supplier_code", ""),               # N: Mã nhà cung cấp
                inv.get("seller_name", ""),                 # O: Tên nhà cung cấp
                inv.get("seller_address", ""),              # P: Địa chỉ
                inv.get("seller_tax_code", ""),             # Q: Mã số thuế
                "",                                         # R: Người giao hàng
                inv.get("description", ""),                 # S: Diễn giải
                "",                                         # T: Số tài khoản nhận
                "",                                         # U: Tên ngân hàng nhận
                "",                                         # V: Lý do chi/nội dung thanh toán
                "",                                         # W: Mã nhân viên mua hàng
                "",                                         # X: Số lượng chứng từ kèm theo
                "",                                         # Y: Hạn thanh toán
                item_code_val,                              # Z: Mã hàng (*)
                item.get("item_name", ""),                  # AA: Tên hàng
                "không",                                    # AB: Là dòng ghi chú
                wh_code_val,                                # AC: Mã kho
                "",                                         # AD: Vị trí
                "",                                         # AE: Hàng hóa giữ hộ/bán hộ
                debit_acc_val,                              # AF: TK kho/TK chi phí (*)
                item.get("credit_account", "331"),          # AG: TK công nợ/TK tiền (*)
                item.get("unit", ""),                       # AH: ĐVT
                float(item.get("quantity", 0) or 0),        # AI: Số lượng
                float(item.get("unit_price", 0) or 0),      # AJ: Đơn giá
                float(item.get("amount", 0) or 0),          # AK: Thành tiền
                "",                                         # AL: Tỷ lệ CK (%)
                "",                                         # AM: Tiền chiết khấu
                vat_excel_val,                              # AN: % thuế GTGT
                "",                                         # AO: % thuế suất KHAC
                float(item.get("vat_amount", 0) or 0),      # AP: Tiền thuế GTGT
                item.get("vat_account", "1331"),            # AQ: TK thuế GTGT
                "",                                         # AR: Phí hàng về kho/Chi phí mua hàng
                item.get("vat_group", "1"),                 # AS: Nhóm HHDV mua vào
                "",                                         # AT: Số Lệnh sản xuất
                item.get("cost_item_code", ""),             # AU: Mã khoản mục chi phí
                "",                                         # AV: Mã đơn vị
                "",                                         # AW: Mã đối tượng THCP
                "",                                         # AX: Mã công trình
                "",                                         # AY: Số đơn đặt hàng
                "",                                         # AZ: Số đơn mua hàng
                "",                                         # BA: Số hợp đồng mua
                "",                                         # BB: Số hợp đồng bán
                "",                                         # BC: Mã thống kê
                "",                                         # BD: Số khế ước đi vay
                "",                                         # BE: Số khế ước cho vay
                "Không",                                    # BF: CP không hợp lý
            ]

            for col_idx, val in enumerate(row_values, start=1):
                cell = ws.cell(row=row_idx, column=col_idx, value=val)
                cell.font = body_font
                cell.border = cell_border
                if col_idx in money_cols:
                    cell.number_format = "#,##0"
                    cell.alignment = Alignment(horizontal="right", vertical="center")
                elif col_idx in decimal_cols:
                    cell.number_format = "#,##0.##"
                    cell.alignment = Alignment(horizontal="right", vertical="center")
                elif col_idx in center_cols:
                    if col_idx in text_cols:
                        cell.number_format = "@"
                    cell.alignment = Alignment(horizontal="center", vertical="center")
                else:
                    if col_idx in text_cols:
                        cell.number_format = "@"
                    cell.alignment = Alignment(horizontal="left", vertical="center")
            row_idx += 1

    _auto_fit_columns(ws)

    # Sheet 2: Invoice Summary
    ws_sum = wb.create_sheet(title="Tong_hop_hoa_don")
    _style_header_row(ws_sum, SUMMARY_HEADERS, fill_hex="0F766E")

    for idx, inv in enumerate(invoices, start=1):
        r = idx + 1
        sum_values = [
            idx,
            inv.get("invoice_date", ""),
            inv.get("template_code", ""),
            inv.get("invoice_series", ""),
            inv.get("invoice_number", ""),
            inv.get("supplier_code", ""),
            inv.get("seller_name", ""),
            inv.get("seller_tax_code", ""),
            inv.get("purchase_type", ""),
            inv.get("payment_status", ""),
            float(inv.get("total_before_tax", 0) or 0),
            float(inv.get("total_vat", 0) or 0),
            float(inv.get("total_payment", 0) or 0),
            inv.get("file_name", ""),
        ]
        for col_idx, val in enumerate(sum_values, start=1):
            cell = ws_sum.cell(row=r, column=col_idx, value=val)
            cell.font = body_font
            cell.border = cell_border
            if col_idx in (11, 12, 13):
                cell.number_format = "#,##0"
                cell.alignment = Alignment(horizontal="right", vertical="center")
            elif col_idx in (1, 2, 3, 4, 5, 6, 8):
                cell.alignment = Alignment(horizontal="center", vertical="center")
            else:
                cell.alignment = Alignment(horizontal="left", vertical="center")

    _auto_fit_columns(ws_sum)

    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out)
    return out
