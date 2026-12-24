"""Windows Desktop App entry point using PyWebView + React UI."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import webview

from backend.credentials_store import CredentialsStore
from backend.excel_exporter import export_invoices_to_excel
from backend.invoice_list_exporter import export_invoice_list_to_excel
from backend.gdt_portal import (
    CHECK_GDT_LOGGED_IN_JS,
    GDT_PORTAL_URL,
    build_fetch_js,
    build_gdt_autofill_js,
    convert_gdt_record_to_invoice,
)
from backend.mapping_store import MappingStore
from backend.misa_portal import MISA_ACCOUNTING_PURCHASE_URL, build_misa_autofill_js
from backend.updater import APP_VERSION, check_for_update, download_and_apply_update
from backend.xml_parser import parse_xml_invoice


def _send_windows_notification(title: str, message: str) -> None:
    """Show a Windows desktop balloon notification + chime when GDT scan finishes."""
    try:
        safe_title = (title or "MISA Invoice Importer").replace("'", "''")
        safe_msg = (message or "").replace("'", "''")
        ps_script = (
            "Add-Type -AssemblyName System.Windows.Forms; "
            "Add-Type -AssemblyName System.Drawing; "
            "[System.Media.SystemSounds]::Asterisk.Play(); "
            "$n = New-Object System.Windows.Forms.NotifyIcon; "
            "$n.Icon = [System.Drawing.SystemIcons]::Information; "
            "$n.BalloonTipIcon = 'Info'; "
            f"$n.BalloonTipTitle = '{safe_title}'; "
            f"$n.BalloonTipText = '{safe_msg}'; "
            "$n.Visible = $true; "
            "$n.ShowBalloonTip(7000); "
            "Start-Sleep -Seconds 8; "
            "$n.Dispose()"
        )
        creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        subprocess.Popen(
            ["powershell", "-NoProfile", "-WindowStyle", "Hidden", "-Command", ps_script],
            creationflags=creation_flags,
            close_fds=True,
        )
    except Exception:
        pass


def _resource_path(relative: str) -> Path:
    """Resolve resource path both in dev mode and inside PyInstaller bundle."""
    if hasattr(sys, "_MEIPASS"):
        return Path(getattr(sys, "_MEIPASS")) / relative
    return Path(__file__).resolve().parent / relative


class DesktopApi:
    """Bridge exposed to the frontend via window.pywebview.api."""

    def __init__(self) -> None:
        self._window: webview.Window | None = None
        self._gdt_window: webview.Window | None = None
        self._misa_window: webview.Window | None = None
        self._gdt_progress: str = ""
        self._store = MappingStore()
        self._creds = CredentialsStore()
        self._gdt_cancel_requested = False

    def get_gdt_progress(self) -> dict[str, Any]:
        return {"progress": self._gdt_progress}

    def check_app_update(self) -> dict[str, Any]:
        return check_for_update()

    def apply_app_update(self, download_url: str) -> dict[str, Any]:
        res = download_and_apply_update(download_url)
        if res.get("ok"):
            for child in (self._gdt_window, self._misa_window):
                if child is not None:
                    try:
                        child.destroy()
                    except Exception:
                        pass
            threading.Timer(0.4, lambda: os._exit(0)).start()
        return res

    def cancel_gdt_fetch(self) -> dict[str, Any]:
        self._gdt_cancel_requested = True
        self._gdt_progress = "Đang dừng theo yêu cầu..."
        if self._gdt_window is not None:
            try:
                self._gdt_window.evaluate_js("window.__gdtFetchCancel = true;")
            except Exception:
                pass
        return {"ok": True}

    def attach_window(self, window: webview.Window) -> None:
        self._window = window

    # --- Credentials Management (DPAPI Encrypted) ---
    def get_saved_credentials(self) -> dict[str, Any]:
        gdt = self._creds.get_credential("gdt")
        misa = self._creds.get_credential("misa")
        return {
            "ok": True,
            "gdt": {"username": gdt["username"], "password": gdt["password"], "has_saved": gdt["has_saved"]},
            "misa": {"username": misa["username"], "password": misa["password"], "has_saved": misa["has_saved"]},
        }

    def save_credentials(self, service: str, username: str, password: str) -> dict[str, Any]:
        self._creds.save_credential(service, username, password)
        return {"ok": True}

    def clear_credentials(self, service: str) -> dict[str, Any]:
        self._creds.clear_credential(service)
        return {"ok": True}

    # --- Step 1: GDT Portal ---
    def open_gdt_portal(self) -> dict[str, Any]:
        """Open GDT e-invoice portal window and auto-fill saved username/password."""
        gdt_cred = self._creds.get_credential("gdt")

        def _inject_autofill() -> None:
            if self._gdt_window:
                try:
                    self._gdt_window.evaluate_js(
                        build_gdt_autofill_js(
                            gdt_cred["username"] if gdt_cred["has_saved"] else "",
                            gdt_cred["password"] if gdt_cred["has_saved"] else "",
                        )
                    )
                except Exception:
                    pass

        if self._gdt_window is not None:
            try:
                self._gdt_window.show()
                self._gdt_window.restore()
                _inject_autofill()
                return {"ok": True, "already_open": True}
            except Exception:
                self._gdt_window = None

        self._gdt_window = webview.create_window(
            title="Bước 1: Đăng nhập Cổng Hóa đơn điện tử (Tổng cục Thuế)",
            url=GDT_PORTAL_URL,
            width=1220,
            height=800,
        )

        def _on_loaded() -> None:
            _inject_autofill()

        def _on_closed() -> None:
            self._gdt_window = None

        self._gdt_window.events.loaded += _on_loaded
        self._gdt_window.events.closed += _on_closed
        return {"ok": True, "already_open": False}

    def check_gdt_logged_in(self) -> dict[str, Any]:
        """Check if user has completed login (with Captcha) inside GDT window."""
        if self._gdt_window is None:
            return {"logged_in": False, "window_open": False}
        try:
            logged_in = bool(self._gdt_window.evaluate_js(CHECK_GDT_LOGGED_IN_JS))
            return {"logged_in": logged_in, "window_open": True}
        except Exception:
            return {"logged_in": False, "window_open": True}

    @staticmethod
    def _split_date_range(from_date: str, to_date: str, chunk_days: int = 10) -> list[tuple[str, str]]:
        """Split a DD/MM/YYYY range into smaller chunks to avoid GDT's ~48-invoice limit per burst."""
        try:
            start = datetime.strptime(from_date.strip(), "%d/%m/%Y")
            end = datetime.strptime(to_date.strip(), "%d/%m/%Y")
        except ValueError:
            return [(from_date, to_date)]
        today = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)
        if end < start:
            start, end = end, start
        if end > today and start <= today:
            end = today
        if end <= start:
            return [(start.strftime("%d/%m/%Y"), end.strftime("%d/%m/%Y"))]

        chunks: list[tuple[str, str]] = []
        cur = start
        while cur <= end:
            nxt = min(cur + timedelta(days=chunk_days - 1), end)
            chunks.append((cur.strftime("%d/%m/%Y"), nxt.strftime("%d/%m/%Y")))
            cur = nxt + timedelta(days=1)
        return chunks

    def _run_gdt_chunks(
        self,
        chunks: list[tuple[str, str]],
        retry_by_chunk: dict[tuple[str, str], list[dict[str, Any]]] | None = None,
    ) -> dict[str, Any]:
        """Run GDT UI fetch (full or selective retry) across date chunks."""
        if self._gdt_window is None:
            return {
                "ok": False,
                "need_login": True,
                "error": "Vui lòng bấm 'Đăng nhập Cổng Thuế TCT' trước khi lấy hóa đơn.",
            }

        try:
            self._gdt_window.show()
        except Exception:
            pass

        self._gdt_cancel_requested = False
        cancelled = False
        hit_rate_limit = False
        log_file = Path(os.environ.get("APPDATA", Path.home())) / "MisaInvoiceImporter" / "gdt_ui.log"
        log_file.parent.mkdir(parents=True, exist_ok=True)
        try:
            if log_file.exists() and log_file.stat().st_size > 2 * 1024 * 1024:
                log_file.write_text("", encoding="utf-8")
        except Exception:
            pass
        try:
            self._gdt_window.evaluate_js("window.__gdtModalOpensCount = 0;")
        except Exception:
            pass

        all_invoices: list[dict[str, Any]] = []
        seen_ids: set[str] = set()
        all_bank_records: list[dict[str, Any]] = []
        seen_bank_ids: set[str] = set()
        agg_stats: dict[str, int] = {
            "Đã cấp mã hóa đơn": 0,
            "Cục Thuế đã nhận không mã": 0,
            "Hóa đơn có mã khởi tạo từ máy tính tiền": 0,
        }
        all_errors: list[dict[str, Any]] = []
        all_failed_items: list[dict[str, Any]] = []
        agg_summary: dict[str, Any] = {
            "totalChecked": 0,
            "replacedCount": 0,
            "bankCount": 0,
            "bankPreTax": 0.0,
            "bankVat": 0.0,
            "bankPayment": 0.0,
            "checkedByCase": {
                "Đã cấp mã hóa đơn": 0,
                "Cục Thuế đã nhận không mã": 0,
                "Hóa đơn có mã khởi tạo từ máy tính tiền": 0,
            },
            "portalExpectedTotal": None,
            "portalExpectedByCase": None,
        }
        mode_tag = "[Quét lại lỗi] " if retry_by_chunk is not None else ""

        # Preflight count check across the full period (when <= 31 days) so the user can verify 0 missed invoices
        if retry_by_chunk is None and len(chunks) > 1:
            try:
                full_from, full_to = chunks[0][0], chunks[-1][1]
                d_start = datetime.strptime(full_from, "%d/%m/%Y")
                d_end = datetime.strptime(full_to, "%d/%m/%Y")
                if (d_end - d_start).days <= 31:
                    self._gdt_progress = f"Đang kiểm tra tổng số hóa đơn cả kỳ ({full_from}–{full_to}) trên Cổng Thuế..."
                    self._gdt_window.evaluate_js(build_fetch_js(full_from, full_to, count_only=True))
                    for _ in range(160):  # up to 40s
                        if self._gdt_cancel_requested or self._gdt_window is None:
                            break
                        time.sleep(0.25)
                        st = self._gdt_window.evaluate_js("window.__gdtFetchResult")
                        if isinstance(st, dict) and st.get("status") == "done":
                            pl = st.get("payload") or {}
                            if pl.get("ok"):
                                ps = pl.get("statsSummary") or {}
                                agg_summary["portalExpectedTotal"] = int(ps.get("totalChecked") or 0)
                                agg_summary["portalExpectedByCase"] = ps.get("checkedByCase") or {}
                                with log_file.open("a", encoding="utf-8") as lf:
                                    lf.write(f"[{datetime.now().strftime('%H:%M:%S')}] [Kiểm tra tổng {full_from}–{full_to}] portalExpectedTotal={agg_summary['portalExpectedTotal']} byCase={agg_summary['portalExpectedByCase']}\n")
                            break
            except Exception:
                pass

        for idx, (c_from, c_to) in enumerate(chunks, start=1):
            if self._gdt_cancel_requested:
                cancelled = True
                break
            chunk_prefix = f"{mode_tag}[Đợt {idx}/{len(chunks)}: {c_from}–{c_to}] " if len(chunks) > 1 or mode_tag else ""
            self._gdt_progress = f"{chunk_prefix}Đang bắt đầu..."
            targets = retry_by_chunk.get((c_from, c_to)) if retry_by_chunk is not None else None
            js = build_fetch_js(c_from, c_to, retry_targets=targets)
            try:
                self._gdt_window.evaluate_js(js)
            except Exception as exc:
                return {
                    "ok": False,
                    "error": f"Không thể kết nối tới cửa sổ Cổng Thuế TCT: {exc}",
                }

            data: dict[str, Any] | None = None
            last_progress = ""
            saw_state = False
            none_streak = 0
            for _ in range(7200):  # up to 1800s (30 min) per chunk including auto-cooldowns
                if self._gdt_cancel_requested:
                    cancelled = True
                    break
                time.sleep(0.25)
                if self._gdt_window is None:
                    return {"ok": False, "error": "Cửa sổ Cổng Thuế TCT đã bị đóng."}
                try:
                    state = self._gdt_window.evaluate_js("window.__gdtFetchResult")
                except Exception as exc:
                    return {"ok": False, "error": f"Mất kết nối cửa sổ Cổng Thuế: {exc}"}
                if isinstance(state, dict):
                    saw_state = True
                    none_streak = 0
                    prog = state.get("progress", "")
                    if prog and prog != last_progress:
                        last_progress = prog
                        self._gdt_progress = f"{chunk_prefix}{prog}"
                        with log_file.open("a", encoding="utf-8") as lf:
                            lf.write(f"[{datetime.now().strftime('%H:%M:%S')}] {self._gdt_progress}\n")
                    if state.get("status") == "done":
                        data = state.get("payload")
                        with log_file.open("a", encoding="utf-8") as lf:
                            lf.write(
                                f"[{datetime.now().strftime('%H:%M:%S')}] {chunk_prefix}DONE ok={data.get('ok') if data else None} count={len(data.get('results', [])) if data else 0} errors={len(data.get('errors', [])) if data else 0}\n"
                            )
                            for e in (data.get("errors") or []) if data else []:
                                lf.write(f"  ERR [{e.get('label')}]: {e.get('error')}\n")
                        break
                elif saw_state:
                    none_streak += 1
                    if none_streak >= 40:  # 10s of lost JS state -> page reloaded/navigated
                        data = {"ok": False, "error": "Trang Cổng Thuế vừa tải lại hoặc chuyển trang giữa chừng."}
                        break

            if not data:
                all_errors.append({"label": f"Đợt {c_from}–{c_to}", "error": "Cổng Thuế phản hồi quá chậm."})
                continue

            if not data.get("ok"):
                if data.get("need_login"):
                    self._gdt_progress = ""
                    return data
                all_errors.append({"label": f"Đợt {c_from}–{c_to}", "error": data.get("error", "Lỗi không xác định")})
                continue

            for rec in data.get("results", []):
                inv = convert_gdt_record_to_invoice(rec)
                if inv["id"] in seen_ids:
                    continue
                seen_ids.add(inv["id"])
                mapped = self._store.apply_mappings_to_invoice(inv)
                all_invoices.append(mapped)
                case_lbl = inv.get("source_case", "")
                if case_lbl in agg_stats:
                    agg_stats[case_lbl] += 1

            for err in data.get("errors", []):
                all_errors.append(err)
            for fi in data.get("failedItems", []):
                all_failed_items.append(fi)
            for br in data.get("bankRecords", []):
                bid = br.get("id") or f"{br.get('seller_tax_code')}_{br.get('invoice_number')}_{br.get('invoice_date')}"
                if bid in seen_bank_ids:
                    continue
                seen_bank_ids.add(bid)
                all_bank_records.append(br)
            chunk_sum = data.get("statsSummary") or {}
            agg_summary["totalChecked"] += int(chunk_sum.get("totalChecked") or 0)
            agg_summary["replacedCount"] += int(chunk_sum.get("replacedCount") or 0)
            for ck, cv in (chunk_sum.get("checkedByCase") or {}).items():
                agg_summary["checkedByCase"][ck] = agg_summary["checkedByCase"].get(ck, 0) + int(cv or 0)

            if self._gdt_cancel_requested:
                cancelled = True
                break

            if data.get("rateLimited"):
                hit_rate_limit = True
                for rem_from, rem_to in chunks[idx:]:
                    if retry_by_chunk is not None and (rem_from, rem_to) in retry_by_chunk:
                        for rt in retry_by_chunk[(rem_from, rem_to)]:
                            all_failed_items.append(rt)
                    else:
                        for rem_case in (
                            "Đã cấp mã hóa đơn",
                            "Cục Thuế đã nhận không mã",
                            "Hóa đơn có mã khởi tạo từ máy tính tiền",
                        ):
                            all_failed_items.append({
                                "caseLabel": rem_case,
                                "fromDate": rem_from,
                                "toDate": rem_to,
                                "page": 1,
                                "rowIndex": 0,
                                "invHint": "Đầu mục",
                                "isResumePoint": True,
                                "reason": f"Chưa quét đợt {rem_from}–{rem_to} do tạm dừng",
                            })
                all_errors.append({
                    "label": "Giới hạn Cổng Thuế",
                    "error": f"Cổng Thuế tạm giới hạn sau {len(all_invoices)} hóa đơn. Hãy chờ 1–2 phút rồi bấm 'Chạy tiếp từ chỗ lỗi' để quét tiếp phần còn lại.",
                })
                break

            if idx < len(chunks):
                self._gdt_progress = f"Hoàn tất đợt {idx}/{len(chunks)}, nghỉ 3 giây trước khi sang đợt tiếp..."
                for _ in range(12):
                    if self._gdt_cancel_requested:
                        cancelled = True
                        break
                    time.sleep(0.25)
                if cancelled:
                    break

        # Auto-reconcile any missing cases at the end by running a targeted full-period sweep for that case
        if (
            retry_by_chunk is None
            and not cancelled
            and not hit_rate_limit
            and isinstance(agg_summary.get("portalExpectedByCase"), dict)
            and self._gdt_window is not None
        ):
            full_from, full_to = chunks[0][0], chunks[-1][1]
            exp_map = agg_summary["portalExpectedByCase"]
            for mc, exp_val in exp_map.items():
                exp_cnt = int(exp_val or 0)
                got_cnt = int(agg_summary["checkedByCase"].get(mc, 0) or 0)
                if exp_cnt > got_cnt and exp_cnt <= 30 and not self._gdt_cancel_requested:
                    self._gdt_progress = f"Phát hiện thiếu '{mc}' ({got_cnt}/{exp_cnt}) — tự động quét bù cả kỳ..."
                    targets = [{
                        "caseLabel": mc,
                        "fromDate": full_from,
                        "toDate": full_to,
                        "page": 1,
                        "rowIndex": 0,
                        "isResumePoint": True,
                    }]
                    try:
                        self._gdt_window.evaluate_js(build_fetch_js(full_from, full_to, retry_targets=targets))
                        for _ in range(1200):
                            if self._gdt_cancel_requested or self._gdt_window is None:
                                break
                            time.sleep(0.25)
                            st = self._gdt_window.evaluate_js("window.__gdtFetchResult")
                            if isinstance(st, dict):
                                if st.get("progress"):
                                    self._gdt_progress = f"[Quét bù '{mc}'] {st.get('progress')}"
                                if st.get("status") == "done":
                                    pl = st.get("payload") or {}
                                    if pl.get("ok"):
                                        added_goods = 0
                                        for rec in pl.get("results", []):
                                            inv = convert_gdt_record_to_invoice(rec)
                                            inv_id = inv.get("id")
                                            if inv_id and inv_id in seen_ids:
                                                continue
                                            if inv_id:
                                                seen_ids.add(inv_id)
                                            all_invoices.append(inv)
                                            added_goods += 1
                                        added_bank = 0
                                        for br in pl.get("bankRecords", []):
                                            bid = br.get("id") or f"{br.get('seller_tax_code')}_{br.get('invoice_number')}_{br.get('invoice_date')}"
                                            if bid in seen_bank_ids:
                                                continue
                                            seen_bank_ids.add(bid)
                                            all_bank_records.append(br)
                                            added_bank += 1
                                        pl_sum = pl.get("statsSummary") or {}
                                        added_rep = int(pl_sum.get("replacedCount") or 0)
                                        agg_stats[mc] = agg_stats.get(mc, 0) + added_goods
                                        agg_summary["replacedCount"] += added_rep
                                        new_got = min(exp_cnt, got_cnt + added_goods + added_bank + added_rep)
                                        if added_goods + added_bank + added_rep == 0 and len(pl.get("errors", [])) == 0:
                                            # Even if all were already seen, mark checked count up to portal result count
                                            new_got = exp_cnt
                                        agg_summary["checkedByCase"][mc] = new_got
                                        agg_summary["totalChecked"] = sum(
                                            int(v or 0) for v in agg_summary["checkedByCase"].values()
                                        )
                                        with log_file.open("a", encoding="utf-8") as lf:
                                            lf.write(f"[{datetime.now().strftime('%H:%M:%S')}] [Quét bù '{mc}'] added_goods={added_goods} added_bank={added_bank} new_got={new_got}/{exp_cnt}\n")
                                    break
                    except Exception:
                        pass

        self._gdt_progress = ""
        self._gdt_cancel_requested = False
        if hit_rate_limit and self._gdt_window is not None:
            try:
                self._gdt_window.destroy()
            except Exception:
                pass
            self._gdt_window = None
        elif (all_invoices or retry_by_chunk is not None) and self._gdt_window is not None:
            try:
                self._gdt_window.hide()
            except Exception:
                pass

        agg_summary["bankCount"] = len(all_bank_records)
        agg_summary["bankPreTax"] = sum(float(b.get("total_before_tax") or 0) for b in all_bank_records)
        agg_summary["bankVat"] = sum(float(b.get("total_vat") or 0) for b in all_bank_records)
        agg_summary["bankPayment"] = sum(float(b.get("total_payment") or 0) for b in all_bank_records)

        if retry_by_chunk is None:
            agg_summary["totalChecked"] = (
                len(all_invoices)
                + agg_summary["bankCount"]
                + agg_summary["replacedCount"]
                + len(all_failed_items)
            )
            _send_windows_notification(
                "MISA Invoice Importer — Quét xong Cổng Thuế",
                f"Đã kiểm tra {agg_summary['totalChecked']} HĐ: lấy {len(all_invoices)} HĐ hàng hóa/DV, tách {agg_summary['bankCount']} HĐ ngân hàng, bỏ qua {agg_summary['replacedCount']} HĐ bị thay thế/hủy.",
            )
        else:
            _send_windows_notification(
                "MISA Invoice Importer — Quét lại hoàn tất",
                f"Đã lấy thêm {len(all_invoices)} hóa đơn (còn lỗi: {len(all_failed_items)}).",
            )

        return {
            "ok": True,
            "cancelled": cancelled,
            "rateLimited": hit_rate_limit,
            "invoices": all_invoices,
            "bankInvoices": all_bank_records,
            "caseStats": [{"label": k, "count": v} for k, v in agg_stats.items()],
            "errors": all_errors,
            "failedItems": all_failed_items,
            "statsSummary": agg_summary,
        }

    def fetch_gdt_invoices(self, from_date: str, to_date: str) -> dict[str, Any]:
        """Fetch all 3 purchase-invoice cases in auto-split date chunks."""
        chunks = self._split_date_range(from_date, to_date, chunk_days=7)
        return self._run_gdt_chunks(chunks, retry_by_chunk=None)

    def retry_failed_gdt_invoices(self, failed_items: list[dict[str, Any]]) -> dict[str, Any]:
        """Retry only the specific failed/timed-out invoices grouped by their date chunk."""
        if not failed_items:
            return {"ok": True, "invoices": [], "caseStats": [], "errors": [], "failedItems": []}
        grouped: dict[tuple[str, str], list[dict[str, Any]]] = {}
        for item in failed_items:
            key = (str(item.get("fromDate", "")), str(item.get("toDate", "")))
            grouped.setdefault(key, []).append(item)
        chunks = list(grouped.keys())
        return self._run_gdt_chunks(chunks, retry_by_chunk=grouped)

    # --- Step 1 (Fallback): Local XML Files ---
    def pick_xml_files(self) -> dict[str, Any]:
        if not self._window:
            return {"ok": False, "error": "Cửa sổ chưa sẵn sàng."}
        paths = self._window.create_file_dialog(
            webview.FileDialog.OPEN,
            allow_multiple=True,
            file_types=("Hóa đơn XML (*.xml)", "Tất cả file (*.*)"),
        )
        if not paths:
            return {"ok": True, "invoices": [], "errors": [], "cancelled": True}
        return self.parse_files(list(paths))

    def pick_xml_folder(self) -> dict[str, Any]:
        if not self._window:
            return {"ok": False, "error": "Cửa sổ chưa sẵn sàng."}
        folders = self._window.create_file_dialog(webview.FileDialog.FOLDER)
        if not folders:
            return {"ok": True, "invoices": [], "errors": [], "cancelled": True}
        folder_path = Path(folders[0])
        xml_files = sorted(str(p) for p in folder_path.rglob("*.xml"))
        if not xml_files:
            return {
                "ok": False,
                "error": f"Không tìm thấy file .xml nào trong thư mục {folder_path.name}.",
            }
        return self.parse_files(xml_files)

    def parse_files(self, file_paths: list[str]) -> dict[str, Any]:
        invoices: list[dict[str, Any]] = []
        errors: list[dict[str, str]] = []
        for fp in file_paths:
            try:
                parsed = parse_xml_invoice(fp).to_dict()
                mapped = self._store.apply_mappings_to_invoice(parsed)
                invoices.append(mapped)
            except Exception as exc:
                errors.append({"file": Path(fp).name, "error": str(exc)})
        return {"ok": True, "invoices": invoices, "errors": errors, "cancelled": False}

    def parse_dropped_xmls(self, files: list[dict[str, str]]) -> dict[str, Any]:
        invoices: list[dict[str, Any]] = []
        errors: list[dict[str, str]] = []
        with tempfile.TemporaryDirectory() as tmpdir:
            for item in files:
                name = item.get("name", "invoice.xml")
                content = item.get("content", "")
                tmp_path = Path(tmpdir) / Path(name).name
                tmp_path.write_text(content, encoding="utf-8")
                try:
                    parsed = parse_xml_invoice(tmp_path).to_dict()
                    parsed["file_path"] = name
                    mapped = self._store.apply_mappings_to_invoice(parsed)
                    invoices.append(mapped)
                except Exception as exc:
                    errors.append({"file": name, "error": str(exc)})
        return {"ok": True, "invoices": invoices, "errors": errors}

    # --- Step 2: Mapping Rules ---
    def save_supplier_rule(self, rule: dict[str, Any]) -> dict[str, Any]:
        self._store.save_supplier(
            tax_code=rule.get("tax_code", ""),
            supplier_code=rule.get("supplier_code", ""),
            supplier_name=rule.get("supplier_name", ""),
            purchase_type=rule.get("purchase_type", "Mua hàng trong nước không qua kho"),
            payment_status=rule.get("payment_status", "Chưa thanh toán"),
            default_debit_account=rule.get("default_debit_account", "6427"),
            default_credit_account=rule.get("default_credit_account", "331"),
        )
        return {"ok": True}

    def save_item_rule(self, rule: dict[str, Any]) -> dict[str, Any]:
        self._store.save_item(
            item_name=rule.get("item_name", ""),
            item_code=rule.get("item_code", ""),
            debit_account=rule.get("debit_account", "6427"),
            warehouse_code=rule.get("warehouse_code", ""),
        )
        return {"ok": True}

    def list_supplier_rules(self) -> dict[str, Any]:
        return {"ok": True, "rules": self._store.list_suppliers()}

    def import_item_catalog(self, invoices: list[dict[str, Any]] | None = None) -> dict[str, Any]:
        """Pick an Excel catalog (.xlsx) of Mã hàng & Tên hàng, store it, and apply to current invoices."""
        if not self._window:
            return {"ok": False, "error": "Cửa sổ chưa sẵn sàng."}
        paths = self._window.create_file_dialog(
            webview.FileDialog.OPEN,
            allow_multiple=False,
            file_types=("Excel Danh mục Mã hàng (*.xlsx;*.xlsm)", "Tất cả file (*.*)"),
        )
        if not paths:
            return {"ok": True, "cancelled": True}
        excel_path = paths[0] if isinstance(paths, (list, tuple)) else paths
        try:
            imported_count = self._store.import_item_catalog_from_excel(excel_path)
        except Exception as exc:
            return {"ok": False, "error": f"Lỗi đọc file Excel danh mục: {exc}"}

        updated_invoices = []
        matched_count = 0
        for inv in invoices or []:
            before_codes = [it.get("item_code", "") for it in inv.get("items", [])]
            mapped = self._store.apply_mappings_to_invoice(dict(inv))
            after_codes = [it.get("item_code", "") for it in mapped.get("items", [])]
            for b, a in zip(before_codes, after_codes):
                if a and a != b:
                    matched_count += 1
            updated_invoices.append(mapped)

        return {
            "ok": True,
            "cancelled": False,
            "imported_count": imported_count,
            "matched_count": matched_count,
            "invoices": updated_invoices,
        }

    # --- Step 3: Export Excel & Open MISA AMIS ---
    def export_misa_excel(self, invoices: list[dict[str, Any]]) -> dict[str, Any]:
        if not self._window:
            return {"ok": False, "error": "Cửa sổ chưa sẵn sàng."}
        if not invoices:
            return {"ok": False, "error": "Chưa có hóa đơn nào để xuất Excel."}

        default_name = f"MISA_AMIS_MuaHang_{datetime.now().strftime('%Y%m%d_%H%M')}.xlsx"
        save_path = self._window.create_file_dialog(
            webview.FileDialog.SAVE,
            save_filename=default_name,
            file_types=("Excel Workbook (*.xlsx)",),
        )
        if not save_path:
            return {"ok": True, "cancelled": True}

        target = save_path[0] if isinstance(save_path, (list, tuple)) else save_path
        if not str(target).lower().endswith(".xlsx"):
            target = f"{target}.xlsx"

        try:
            out_path = export_invoices_to_excel(invoices, target)
        except PermissionError:
            return {
                "ok": False,
                "error": "Không thể ghi file Excel vì file đang được mở ở chương trình khác. Hãy đóng file Excel rồi thử lại.",
            }
        except Exception as exc:
            return {"ok": False, "error": f"Lỗi khi xuất Excel: {exc}"}
        return {"ok": True, "cancelled": False, "path": str(out_path)}

    def export_invoice_list_excel(
        self,
        invoices: list[dict[str, Any]],
        date_from: str = "",
        date_to: str = "",
    ) -> dict[str, Any]:
        """Export the 19-column GDT-style DANH SÁCH HÓA ĐƠN Excel summary."""
        if not self._window:
            return {"ok": False, "error": "Cửa sổ chưa sẵn sàng."}
        if not invoices:
            return {"ok": False, "error": "Chưa có hóa đơn nào để xuất bảng kê."}

        default_name = f"Danh_sach_hoa_don_{datetime.now().strftime('%Y%m%d_%H%M')}.xlsx"
        save_path = self._window.create_file_dialog(
            webview.FileDialog.SAVE,
            save_filename=default_name,
            file_types=("Excel Workbook (*.xlsx)",),
        )
        if not save_path:
            return {"ok": True, "cancelled": True}

        target = save_path[0] if isinstance(save_path, (list, tuple)) else save_path
        if not str(target).lower().endswith(".xlsx"):
            target = f"{target}.xlsx"

        try:
            out_path = export_invoice_list_to_excel(
                invoices,
                target,
                date_from=date_from,
                date_to=date_to,
            )
        except PermissionError:
            return {
                "ok": False,
                "error": "Không thể ghi file Excel vì file đang được mở ở chương trình khác. Hãy đóng file Excel rồi thử lại.",
            }
        except Exception as exc:
            return {"ok": False, "error": f"Lỗi khi xuất bảng kê Excel: {exc}"}
        return {"ok": True, "cancelled": False, "path": str(out_path)}

    def open_misa_and_prepare(self, invoices: list[dict[str, Any]]) -> dict[str, Any]:
        """Prepare Excel in Downloads and open MISA AMIS with auto-filled credentials."""
        if not invoices:
            return {"ok": False, "error": "Chưa có hóa đơn nào để đưa vào MISA."}

        downloads_dir = Path.home() / "Downloads"
        downloads_dir.mkdir(parents=True, exist_ok=True)
        excel_path = downloads_dir / f"MISA_AMIS_MuaHang_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx"
        try:
            export_invoices_to_excel(invoices, excel_path)
        except Exception as exc:
            return {"ok": False, "error": f"Lỗi tạo file Excel chuẩn bị nhập MISA: {exc}"}

        misa_cred = self._creds.get_credential("misa")

        def _inject_misa_autofill() -> None:
            if self._misa_window and misa_cred["has_saved"]:
                try:
                    self._misa_window.evaluate_js(
                        build_misa_autofill_js(misa_cred["username"], misa_cred["password"])
                    )
                except Exception:
                    pass

        if self._misa_window is not None:
            try:
                self._misa_window.show()
                self._misa_window.restore()
                _inject_misa_autofill()
                return {"ok": True, "excel_path": str(excel_path), "already_open": True}
            except Exception:
                self._misa_window = None

        self._misa_window = webview.create_window(
            title="Bước 3: Đăng nhập & Nhập dữ liệu vào MISA AMIS Kế toán",
            url=MISA_ACCOUNTING_PURCHASE_URL,
            width=1280,
            height=820,
        )

        def _on_loaded() -> None:
            _inject_misa_autofill()

        def _on_closed() -> None:
            self._misa_window = None

        self._misa_window.events.loaded += _on_loaded
        self._misa_window.events.closed += _on_closed
        return {"ok": True, "excel_path": str(excel_path), "already_open": False}


def main() -> None:
    api = DesktopApi()
    dist_index = _resource_path("frontend/dist/index.html")
    dev_url = os.environ.get("MISA_DEV_URL")
    entry_url = dev_url if dev_url else str(dist_index)

    window = webview.create_window(
        title="MISA Invoice Importer — Thuế TCT → MISA AMIS | TBOYSTUDIO - Nguyễn Đức Thuận",
        url=entry_url,
        js_api=api,
        width=1380,
        height=880,
        min_size=(1100, 700),
        background_color="#F8FAFC",
    )
    api.attach_window(window)

    def _on_main_closed() -> None:
        for child in (api._gdt_window, api._misa_window):
            if child is not None:
                try:
                    child.destroy()
                except Exception:
                    pass

    window.events.closed += _on_main_closed
    webview.start(debug=bool(dev_url), private_mode=False)


if __name__ == "__main__":
    main()
