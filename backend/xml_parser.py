"""Parser for Vietnamese e-invoice XML files (Thông tư 78/2021/TT-BTC & Nghị định 123/2020/NĐ-CP)."""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field, asdict
from pathlib import Path
from typing import Any

from backend.classifier import classify_invoice_item


def _strip_ns(tag: str) -> str:
    """Remove XML namespace prefix from tag name."""
    if "}" in tag:
        return tag.split("}", 1)[1]
    return tag


def _find_first(node: ET.Element | None, path: str) -> ET.Element | None:
    """Find first descendant matching slash-separated tag names, ignoring XML namespaces."""
    if node is None:
        return None
    parts = [p for p in path.split("/") if p]
    current: list[ET.Element] = [node]
    for part in parts:
        next_matches: list[ET.Element] = []
        for el in current:
            for child in el:
                if _strip_ns(child.tag) == part:
                    next_matches.append(child)
        if not next_matches:
            return None
        current = next_matches
    return current[0] if current else None


def _find_all(node: ET.Element | None, tag_name: str) -> list[ET.Element]:
    """Find all direct or nested children matching tag_name, ignoring XML namespaces."""
    if node is None:
        return []
    return [el for el in node.iter() if _strip_ns(el.tag) == tag_name]


def _get_text(node: ET.Element | None, path: str, default: str = "") -> str:
    """Safely extract stripped text at path."""
    el = _find_first(node, path)
    if el is None or el.text is None:
        return default
    return el.text.strip()


def _to_float(value: str, default: float = 0.0) -> float:
    """Convert numeric string to float safely."""
    if not value:
        return default
    cleaned = value.strip().replace(",", "")
    try:
        return float(cleaned)
    except ValueError:
        return default


def _normalize_date(date_str: str) -> str:
    """Convert YYYY-MM-DD or ISO date to DD/MM/YYYY for MISA AMIS."""
    if not date_str:
        return ""
    raw = date_str.strip()
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", raw)
    if m:
        return f"{m.group(3)}/{m.group(2)}/{m.group(1)}"
    m2 = re.match(r"^(\d{2})/(\d{2})/(\d{4})", raw)
    if m2:
        return f"{m2.group(1)}/{m2.group(2)}/{m2.group(3)}"
    return raw


def _parse_vat_rate(raw_rate: str) -> tuple[str, float | None]:
    """Normalize VAT rate label and numeric percentage.

    Returns (display_label, numeric_percent_or_None).
    """
    val = (raw_rate or "").strip().upper()
    if not val:
        return ("0%", 0.0)
    if "KCT" in val or "KHONG CHIU" in val or "KHÔNG CHỊU" in val:
        return ("KCT", None)
    if "KKKNT" in val or "KHONG KE KHAI" in val or "KHÔNG KÊ KHAI" in val:
        return ("KKKNT", None)
    if "KHAC" in val or "KHÁC" in val:
        return ("KHAC", None)

    num_match = re.search(r"(\d+(?:\.\d+)?)", val)
    if num_match:
        pct = float(num_match.group(1))
        label = f"{int(pct)}%" if pct.is_integer() else f"{pct}%"
        return (label, pct)
    return (val, None)


@dataclass
class InvoiceItem:
    stt: int
    tchat: str
    item_code: str
    item_name: str
    unit: str
    quantity: float
    unit_price: float
    discount_amount: float
    amount: float
    vat_label: str
    vat_rate: float | None
    vat_amount: float
    is_warehouse: bool = False
    debit_account: str = "6427"
    credit_account: str = "331"
    vat_account: str = "1331"
    warehouse_code: str = ""
    cost_item_code: str = ""
    vat_group: str = "1"


@dataclass
class ParsedInvoice:
    id: str
    file_name: str
    file_path: str
    template_code: str
    invoice_series: str
    invoice_number: str
    invoice_date: str
    payment_method_raw: str
    currency: str
    exchange_rate: float
    seller_name: str
    seller_tax_code: str
    seller_address: str
    buyer_name: str
    buyer_tax_code: str
    buyer_address: str
    supplier_code: str
    purchase_type: str
    payment_status: str
    description: str
    total_before_tax: float
    total_vat: float
    total_payment: float
    items: list[InvoiceItem] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _locate_hdon_root(root: ET.Element) -> ET.Element | None:
    """Locate <HDon> node whether it is the root or wrapped inside <TDiep>."""
    if _strip_ns(root.tag) == "HDon":
        return root
    found = _find_all(root, "HDon")
    return found[0] if found else None


def parse_xml_invoice(file_path: str | Path) -> ParsedInvoice:
    """Parse a Vietnamese TT78/ND123 e-invoice XML file into ParsedInvoice."""
    path = Path(file_path)
    if not path.exists():
        raise FileNotFoundError(f"Không tìm thấy file: {path}")

    raw_bytes = path.read_bytes()
    # Strip UTF-8 BOM if present
    if raw_bytes.startswith(b"\xef\xbb\xbf"):
        raw_bytes = raw_bytes[3:]

    try:
        root = ET.fromstring(raw_bytes)
    except ET.ParseError as exc:
        raise ValueError(f"File XML không hợp lệ ({path.name}): {exc}") from exc

    hdon = _locate_hdon_root(root)
    if hdon is None:
        raise ValueError(
            f"Không tìm thấy thẻ <HDon> chuẩn Thông tư 78 trong file {path.name}."
        )

    dlhdon = _find_first(hdon, "DLHDon") or hdon
    ttchung = _find_first(dlhdon, "TTChung")
    ndhdon = _find_first(dlhdon, "NDHDon")

    if ndhdon is None:
        raise ValueError(
            f"Không tìm thấy thẻ <NDHDon> (Nội dung hóa đơn) trong file {path.name}."
        )

    template_code = _get_text(ttchung, "KHMSHDon")
    invoice_series = _get_text(ttchung, "KHHDon")
    invoice_number = _get_text(ttchung, "SHDon")
    invoice_date = _normalize_date(_get_text(ttchung, "NLap"))
    payment_method_raw = _get_text(ttchung, "HTTToan")
    currency = _get_text(ttchung, "DVTTe", "VND") or "VND"
    exchange_rate = _to_float(_get_text(ttchung, "TGia"), 1.0) or 1.0

    nban = _find_first(ndhdon, "NBan")
    nmua = _find_first(ndhdon, "NMua")
    ttoan = _find_first(ndhdon, "TToan")
    dshhdvu = _find_first(ndhdon, "DSHHDVu")

    seller_name = _get_text(nban, "Ten")
    seller_tax_code = _get_text(nban, "MST")
    seller_address = _get_text(nban, "DChi")

    buyer_name = _get_text(nmua, "Ten")
    buyer_tax_code = _get_text(nmua, "MST")
    buyer_address = _get_text(nmua, "DChi")

    total_before_tax = _to_float(_get_text(ttoan, "TgTCThue"), 0.0)
    total_vat = _to_float(_get_text(ttoan, "TgTThue"), 0.0)
    total_payment = _to_float(_get_text(ttoan, "TgTTTBSo"), 0.0)

    # Default payment status inference from HTTToan
    pm_lower = payment_method_raw.lower()
    if "tm" in pm_lower and "ck" not in pm_lower:
        payment_status = "Tiền mặt"
        default_credit = "1111"
    elif "chuyển khoản" in pm_lower or pm_lower == "ck":
        payment_status = "Chưa thanh toán"
        default_credit = "331"
    else:
        payment_status = "Chưa thanh toán"
        default_credit = "331"

    items: list[InvoiceItem] = []
    warnings: list[str] = []

    hhdvu_nodes = _find_all(dshhdvu, "HHDVu") if dshhdvu is not None else []
    for idx, item_node in enumerate(hhdvu_nodes, start=1):
        stt = int(_to_float(_get_text(item_node, "STT"), float(idx)) or idx)
        tchat = _get_text(item_node, "TChat", "1")
        item_name = _get_text(item_node, "Ten")
        item_code = _get_text(item_node, "MHHDVu")
        unit = _get_text(item_node, "DVT")
        quantity = _to_float(_get_text(item_node, "SLuong"), 0.0)
        unit_price = _to_float(_get_text(item_node, "DGia"), 0.0)
        discount_amount = _to_float(_get_text(item_node, "STCKhau"), 0.0)
        amount = _to_float(_get_text(item_node, "ThTien"), 0.0)

        vat_label, vat_rate = _parse_vat_rate(_get_text(item_node, "TSuat"))
        explicit_vat = _get_text(item_node, "TThue")
        if not explicit_vat:
            # Some providers put line VAT inside TTKhac -> TTin[TTruong='Tiền thuế']
            for ttin in _find_all(item_node, "TTin"):
                field_name = _get_text(ttin, "TTruong").lower()
                if "tiền thuế" in field_name or "tthue" in field_name:
                    explicit_vat = _get_text(ttin, "DLieu")
                    break

        if explicit_vat:
            vat_amount = _to_float(explicit_vat, 0.0)
        elif vat_rate is not None:
            vat_amount = round(amount * (vat_rate / 100.0))
        else:
            vat_amount = 0.0

        # Skip pure informational note / PO lines with zero amount
        if (tchat == "4" or (quantity == 0 and unit_price == 0)) and amount == 0:
            continue
        if re.match(r"^\s*(số\s*)?(mã\s*)?po\b", item_name, re.IGNORECASE) and amount == 0:
            continue

        # Handle discount line (TChat == 3) as negative amount if positive in XML
        if tchat == "3" and amount > 0:
            amount = -amount
            vat_amount = -abs(vat_amount)

        cls = classify_invoice_item(item_name, item_code)
        items.append(
            InvoiceItem(
                stt=stt,
                tchat=tchat,
                item_code=str(cls["item_code"]),
                item_name=item_name,
                unit=unit,
                quantity=quantity,
                unit_price=unit_price,
                discount_amount=discount_amount,
                amount=amount,
                vat_label=vat_label,
                vat_rate=vat_rate,
                vat_amount=vat_amount,
                is_warehouse=bool(cls["is_warehouse"]),
                debit_account=str(cls["debit_account"]),
                credit_account=default_credit,
                vat_account="1331",
                warehouse_code=str(cls["warehouse_code"]),
                cost_item_code=str(cls["cost_item_code"]),
                vat_group=str(cls["vat_group"]),
            )
        )

    # Reconcile sum of item VAT against total_vat from TToan
    sum_items_amount = sum(i.amount for i in items)
    sum_items_vat = sum(i.vat_amount for i in items)
    if items and total_vat > 0 and abs(sum_items_vat - total_vat) >= 1:
        diff = round(total_vat - sum_items_vat)
        if abs(diff) <= max(50, len(items) * 5):
            # Minor rounding difference -> adjust last taxable item
            for item in reversed(items):
                if item.vat_rate and item.vat_rate > 0:
                    item.vat_amount += diff
                    break
        else:
            warnings.append(
                f"Tổng thuế GTGT các dòng ({sum_items_vat:,.0f}) lệch với tổng thuế hóa đơn ({total_vat:,.0f})."
            )

    if total_before_tax == 0 and sum_items_amount != 0:
        total_before_tax = sum_items_amount
    if total_payment == 0:
        total_payment = total_before_tax + total_vat

    if not seller_tax_code:
        warnings.append("Thiếu Mã số thuế người bán.")
    if not invoice_number:
        warnings.append("Thiếu Số hóa đơn.")

    supplier_code = seller_tax_code if seller_tax_code else ""
    description = f"Mua hàng của {seller_name} theo HĐ {invoice_series}-{invoice_number} ngày {invoice_date}".strip()

    inv_id = f"{seller_tax_code}_{invoice_series}_{invoice_number}_{path.stem}"

    return ParsedInvoice(
        id=inv_id,
        file_name=path.name,
        file_path=str(path),
        template_code=template_code,
        invoice_series=invoice_series,
        invoice_number=invoice_number,
        invoice_date=invoice_date,
        payment_method_raw=payment_method_raw,
        currency=currency,
        exchange_rate=exchange_rate,
        seller_name=seller_name,
        seller_tax_code=seller_tax_code,
        seller_address=seller_address,
        buyer_name=buyer_name,
        buyer_tax_code=buyer_tax_code,
        buyer_address=buyer_address,
        supplier_code=supplier_code,
        purchase_type="Mua hàng trong nước không qua kho",
        payment_status=payment_status,
        description=description,
        total_before_tax=total_before_tax,
        total_vat=total_vat,
        total_payment=total_payment,
        items=items,
        warnings=warnings,
    )
