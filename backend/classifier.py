"""Auto-classification rules for MISA AMIS accounting accounts, warehouse, and cost items."""

from __future__ import annotations

import unicodedata


def _norm(text: str) -> str:
    s = (text or "").strip().lower()
    return unicodedata.normalize("NFC", s)


# 1. Gia công -> 6277, Không qua kho, Mã hàng CPMH, Khoản mục CP = DVMNSXC
SUBCONTRACT_KEYWORDS = (
    "gia công",
    "bắt liên",
    "đóng gói",
    "in ấn",
    "in giấy",
    "cán màng",
    "bế",
    "xén",
    "đóng cuốn",
    "gia cong",
)

# 2. Mua nguyên vật liệu -> 152, Nhập kho (Kho 152)
MATERIAL_KEYWORDS = (
    "giấy",
    "duplex",
    "ivory",
    "fort",
    "kraft",
    "couche",
    "bristol",
    "keo",
    "túi",
    "thùng",
    "lò xo",
    "carton",
    "băng dính",
    "màng",
    "kẽm",
    "mực",
)


def classify_invoice_item(item_name: str, existing_code: str = "") -> dict[str, object]:
    """Classify an invoice line item into MISA AMIS defaults.

    Returns dict with:
      - is_warehouse: bool
      - item_code: str
      - debit_account: str
      - warehouse_code: str
      - cost_item_code: str (Khoản mục CP)
      - vat_group: str (Nhóm HHDV mua vào)
    """
    name = _norm(item_name)

    if any(kw in name for kw in SUBCONTRACT_KEYWORDS):
        return {
            "is_warehouse": False,
            "item_code": existing_code or "CPMH",
            "debit_account": "6277",
            "warehouse_code": "",
            "cost_item_code": "DVMNSXC",
            "vat_group": "1",
        }

    if any(kw in name for kw in MATERIAL_KEYWORDS):
        return {
            "is_warehouse": True,
            "item_code": existing_code,
            "debit_account": "152",
            "warehouse_code": "152",
            "cost_item_code": "",
            "vat_group": "1",
        }

    # Default: Chi phí quản lý doanh nghiệp (phần mềm, tiếp khách, vệ sinh, bảo hiểm...)
    return {
        "is_warehouse": False,
        "item_code": existing_code or "CPMH",
        "debit_account": "6427",
        "warehouse_code": "",
        "cost_item_code": "",
        "vat_group": "1",
    }
