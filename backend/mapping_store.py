"""Local SQLite memory for supplier and item accounting mappings."""

from __future__ import annotations

import os
import sqlite3
from pathlib import Path
from typing import Any

from backend.default_item_catalog import DEFAULT_ITEM_CATALOG


def _default_db_path() -> Path:
    appdata = os.environ.get("APPDATA")
    if appdata:
        base = Path(appdata) / "MisaInvoiceImporter"
    else:
        base = Path.home() / ".misa_invoice_importer"
    base.mkdir(parents=True, exist_ok=True)
    return base / "mappings.db"


class MappingStore:
    """Stores supplier (MST -> Mã NCC, default accounts) and item mappings."""

    def __init__(self, db_path: Path | None = None) -> None:
        self.db_path = db_path or _default_db_path()
        self._item_cache: dict[str, dict[str, Any]] | None = None
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS supplier_mappings (
                    tax_code TEXT PRIMARY KEY,
                    supplier_code TEXT NOT NULL,
                    supplier_name TEXT DEFAULT '',
                    purchase_type TEXT DEFAULT 'Mua hàng trong nước không qua kho',
                    payment_status TEXT DEFAULT 'Chưa thanh toán',
                    default_debit_account TEXT DEFAULT '6427',
                    default_credit_account TEXT DEFAULT '331',
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS item_mappings (
                    item_name_key TEXT PRIMARY KEY,
                    item_code TEXT DEFAULT '',
                    debit_account TEXT DEFAULT '6427',
                    warehouse_code TEXT DEFAULT '',
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
            self._seed_default_items(conn)

    def _seed_default_items(self, conn: sqlite3.Connection) -> None:
        """Seed bundled default item catalog without overwriting user customizations."""
        rows = [
            (" ".join(name.split()).lower(), code.strip(), acc.strip(), wh.strip())
            for name, code, acc, wh in DEFAULT_ITEM_CATALOG
            if name.strip() and code.strip()
        ]
        conn.executemany(
            """
            INSERT OR IGNORE INTO item_mappings (
                item_name_key, item_code, debit_account, warehouse_code, updated_at
            ) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
            """,
            rows,
        )

    def get_supplier(self, tax_code: str) -> dict[str, Any] | None:
        if not tax_code:
            return None
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM supplier_mappings WHERE tax_code = ?",
                (tax_code.strip(),),
            ).fetchone()
            return dict(row) if row else None

    def save_supplier(
        self,
        tax_code: str,
        supplier_code: str,
        supplier_name: str = "",
        purchase_type: str = "Mua hàng trong nước không qua kho",
        payment_status: str = "Chưa thanh toán",
        default_debit_account: str = "6427",
        default_credit_account: str = "331",
    ) -> None:
        if not tax_code:
            return
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO supplier_mappings (
                    tax_code, supplier_code, supplier_name,
                    purchase_type, payment_status,
                    default_debit_account, default_credit_account, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(tax_code) DO UPDATE SET
                    supplier_code = excluded.supplier_code,
                    supplier_name = excluded.supplier_name,
                    purchase_type = excluded.purchase_type,
                    payment_status = excluded.payment_status,
                    default_debit_account = excluded.default_debit_account,
                    default_credit_account = excluded.default_credit_account,
                    updated_at = CURRENT_TIMESTAMP
                """,
                (
                    tax_code.strip(),
                    supplier_code.strip(),
                    supplier_name.strip(),
                    purchase_type,
                    payment_status,
                    default_debit_account.strip(),
                    default_credit_account.strip(),
                ),
            )

    def _load_item_cache(self) -> dict[str, dict[str, Any]]:
        if self._item_cache is None:
            with self._connect() as conn:
                rows = conn.execute("SELECT * FROM item_mappings").fetchall()
                self._item_cache = {
                    " ".join((r["item_name_key"] or "").split()).lower(): dict(r)
                    for r in rows
                }
        return self._item_cache

    def get_item(self, item_name: str) -> dict[str, Any] | None:
        key = " ".join((item_name or "").split()).lower()
        if not key:
            return None
        cache = self._load_item_cache()
        if key in cache:
            return cache[key]
        # Fallback: longest substring match (catalog key inside invoice item name or vice versa)
        best: dict[str, Any] | None = None
        best_len = 0
        for k, row in cache.items():
            if len(k) < 4:
                continue
            if k in key or key in k:
                if len(k) > best_len:
                    best_len = len(k)
                    best = row
        return best

    def import_item_catalog_from_excel(self, excel_path: str | Path) -> int:
        """Import item code catalog (Mã hàng, Tên hàng, Kho, TK) from a MISA/custom .xlsx file."""
        from openpyxl import load_workbook

        wb = load_workbook(excel_path, data_only=True, read_only=True)
        try:
            ws = wb.active
            rows_iter = ws.iter_rows(values_only=True)

            code_col = None
            name_col = None
            wh_col = None
            acc_col = None

            for idx, row in enumerate(rows_iter):
                if idx >= 15:
                    break
                cells = [str(c or "").strip().lower() for c in row]
                for c_idx, txt in enumerate(cells):
                    if not txt:
                        continue
                    if code_col is None and (
                        "mã hàng" in txt or "mã vthh" in txt or "mã vật tư" in txt or txt == "mã"
                    ):
                        code_col = c_idx
                    elif name_col is None and (
                        "tên hàng" in txt or "tên vthh" in txt or "tên vật tư" in txt or txt == "tên"
                    ):
                        name_col = c_idx
                    elif wh_col is None and ("mã kho" in txt or "kho ngầm định" in txt or txt == "kho"):
                        wh_col = c_idx
                    elif acc_col is None and (
                        "tk kho" in txt or "tk chi phí" in txt or "tài khoản" in txt
                    ):
                        acc_col = c_idx
                if code_col is not None and name_col is not None:
                    break

            if code_col is None or name_col is None:
                raise ValueError(
                    "Không tìm thấy cột 'Mã hàng' (hoặc 'Mã VTHH') và 'Tên hàng' (hoặc 'Tên VTHH') trong file Excel."
                )

            imported = 0
            with self._connect() as conn:
                for row in rows_iter:
                    if len(row) <= max(code_col, name_col):
                        continue
                    code_val = str(row[code_col] or "").strip()
                    name_val = str(row[name_col] or "").strip()
                    if not name_val or not code_val:
                        continue
                    wh_val = str(row[wh_col] or "").strip() if wh_col is not None and len(row) > wh_col else ""
                    acc_val = str(row[acc_col] or "").strip() if acc_col is not None and len(row) > acc_col else ""
                    conn.execute(
                        """
                        INSERT INTO item_mappings (
                            item_name_key, item_code, debit_account, warehouse_code, updated_at
                        ) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
                        ON CONFLICT(item_name_key) DO UPDATE SET
                            item_code = excluded.item_code,
                            debit_account = CASE WHEN excluded.debit_account != '' THEN excluded.debit_account ELSE item_mappings.debit_account END,
                            warehouse_code = CASE WHEN excluded.warehouse_code != '' THEN excluded.warehouse_code ELSE item_mappings.warehouse_code END,
                            updated_at = CURRENT_TIMESTAMP
                        """,
                        (name_val.lower(), code_val, acc_val, wh_val),
                    )
                    imported += 1
            self._item_cache = None
            return imported
        finally:
            wb.close()

    def save_item(
        self,
        item_name: str,
        item_code: str = "",
        debit_account: str = "6427",
        warehouse_code: str = "",
    ) -> None:
        key = (item_name or "").strip().lower()
        if not key:
            return
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO item_mappings (
                    item_name_key, item_code, debit_account, warehouse_code, updated_at
                ) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(item_name_key) DO UPDATE SET
                    item_code = excluded.item_code,
                    debit_account = excluded.debit_account,
                    warehouse_code = excluded.warehouse_code,
                    updated_at = CURRENT_TIMESTAMP
                """,
                (
                    key,
                    item_code.strip(),
                    debit_account.strip(),
                    warehouse_code.strip(),
                ),
            )
        self._item_cache = None

    def list_suppliers(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM supplier_mappings ORDER BY updated_at DESC"
            ).fetchall()
            return [dict(r) for r in rows]

    def apply_mappings_to_invoice(self, invoice_dict: dict[str, Any]) -> dict[str, Any]:
        """Apply saved supplier & item rules to a parsed invoice dict."""
        tax_code = invoice_dict.get("seller_tax_code", "")
        sup = self.get_supplier(tax_code)
        if sup:
            invoice_dict["supplier_code"] = sup["supplier_code"]
            invoice_dict["purchase_type"] = sup["purchase_type"]
            invoice_dict["payment_status"] = sup["payment_status"]
            for item in invoice_dict.get("items", []):
                item["debit_account"] = sup["default_debit_account"]
                item["credit_account"] = sup["default_credit_account"]

        for item in invoice_dict.get("items", []):
            saved_item = self.get_item(item.get("item_name", ""))
            if saved_item:
                if saved_item["item_code"]:
                    item["item_code"] = saved_item["item_code"]
                if saved_item["debit_account"]:
                    item["debit_account"] = saved_item["debit_account"]
                    if saved_item["debit_account"].startswith(("152", "153", "155", "156")):
                        item["is_warehouse"] = True
                if saved_item["warehouse_code"]:
                    item["warehouse_code"] = saved_item["warehouse_code"]
                    item["is_warehouse"] = True
        return invoice_dict
