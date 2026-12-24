"""GitHub Releases auto-updater for MISA Invoice Importer."""

from __future__ import annotations

import json
import os
import ssl
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path
from typing import Any


def _build_ssl_context() -> ssl.SSLContext:
    """Create an SSLContext that works reliably inside PyInstaller on Windows."""
    ctx = ssl.create_default_context()
    try:
        import certifi  # type: ignore

        ca_path = certifi.where()
        if ca_path and os.path.exists(ca_path):
            ctx.load_verify_locations(cafile=ca_path)
    except Exception:
        pass

    if os.name == "nt" and hasattr(ssl, "enum_certificates"):
        pem_chunks: list[str] = []
        for store_name in ("ROOT", "CA"):
            try:
                for cert_bytes, encoding, _trust in ssl.enum_certificates(store_name):
                    if encoding == "x509_asn":
                        pem_chunks.append(ssl.DER_cert_to_PEM_cert(cert_bytes))
            except Exception:
                pass
        if pem_chunks:
            try:
                ctx.load_verify_locations(cadata="\n".join(pem_chunks))
            except Exception:
                pass
    return ctx


APP_VERSION = "1.1.3"
GITHUB_REPO = "Boyythtb/misa-invoice-importer"
EXE_ASSET_NAME = "MISA_Invoice_Importer.exe"


def _parse_version(ver: str) -> tuple[int, ...]:
    cleaned = (ver or "").strip().lstrip("vV")
    parts: list[int] = []
    for p in cleaned.split("."):
        digits = "".join(ch for ch in p if ch.isdigit())
        parts.append(int(digits) if digits else 0)
    return tuple(parts) or (0,)


def check_for_update(timeout_sec: int = 6) -> dict[str, Any]:
    """Query GitHub latest release and compare with APP_VERSION."""
    url = f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest"
    req = urllib.request.Request(
        url,
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": f"MISA-Invoice-Importer/{APP_VERSION}",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout_sec, context=_build_ssl_context()) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        return {
            "ok": False,
            "has_update": False,
            "current_version": APP_VERSION,
            "error": f"Không kiểm tra được cập nhật: {exc}",
        }

    tag = str(data.get("tag_name") or "").strip()
    latest_ver = tag.lstrip("vV") or APP_VERSION
    has_update = _parse_version(latest_ver) > _parse_version(APP_VERSION)

    download_url = ""
    size_bytes = 0
    for asset in data.get("assets") or []:
        if asset.get("name") == EXE_ASSET_NAME:
            download_url = str(asset.get("browser_download_url") or "")
            size_bytes = int(asset.get("size") or 0)
            break

    return {
        "ok": True,
        "has_update": bool(has_update and download_url),
        "current_version": APP_VERSION,
        "latest_version": latest_ver,
        "download_url": download_url,
        "release_notes": str(data.get("body") or "").strip(),
        "size_mb": round(size_bytes / (1024 * 1024), 1) if size_bytes else 0,
    }


def download_and_apply_update(download_url: str) -> dict[str, Any]:
    """Download new .exe from download_url and schedule self-replace + restart."""
    if not getattr(sys, "frozen", False):
        return {
            "ok": False,
            "error": "Tính năng tự cập nhật chỉ chạy trên bản đóng gói (.exe).",
        }
    if not download_url or not download_url.startswith("https://"):
        return {"ok": False, "error": "Link tải bản cập nhật không hợp lệ."}

    current_exe = Path(sys.executable).resolve()
    new_exe = current_exe.with_name(f"{current_exe.name}.new")

    req = urllib.request.Request(
        download_url,
        headers={"User-Agent": f"MISA-Invoice-Importer/{APP_VERSION}"},
    )
    try:
        with urllib.request.urlopen(req, timeout=120, context=_build_ssl_context()) as resp, new_exe.open("wb") as out_f:
            while True:
                chunk = resp.read(65536)
                if not chunk:
                    break
                out_f.write(chunk)
    except Exception as exc:
        if new_exe.exists():
            new_exe.unlink(missing_ok=True)
        return {"ok": False, "error": f"Lỗi khi tải bản mới: {exc}"}

    if not new_exe.exists() or new_exe.stat().st_size < 5 * 1024 * 1024:
        if new_exe.exists():
            new_exe.unlink(missing_ok=True)
        return {"ok": False, "error": "File tải về bị lỗi hoặc không đầy đủ."}

    ps1_path = Path(tempfile.gettempdir()) / "misa_invoice_updater.ps1"
    log_escaped = str(Path(tempfile.gettempdir()) / "misa_invoice_updater.log").replace("'", "''")
    src_escaped = str(new_exe).replace("'", "''")
    dst_escaped = str(current_exe).replace("'", "''")
    ps1_content = f"""$ErrorActionPreference = 'Stop'
$logFile = '{log_escaped}'
Start-Sleep -Seconds 2
$moved = $false
for ($i = 0; $i -lt 30; $i++) {{
    try {{
        if ($i -eq 5) {{
            Get-Process | Where-Object {{ $_.Path -eq '{dst_escaped}' }} | Stop-Process -Force -ErrorAction SilentlyContinue
        }}
        Move-Item -LiteralPath '{src_escaped}' -Destination '{dst_escaped}' -Force -ErrorAction Stop
        $moved = $true
        break
    }} catch {{
        $_ | Out-String | Out-File -FilePath $logFile -Encoding utf8
        Start-Sleep -Seconds 1
    }}
}}
if ($moved) {{
    Remove-Item Env:_MEIPASS2 -ErrorAction SilentlyContinue
    Start-Process -FilePath '{dst_escaped}'
}}
Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue
"""
    ps1_path.write_text(ps1_content, encoding="utf-8-sig")

    clean_env = os.environ.copy()
    clean_env.pop("_MEIPASS2", None)
    creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "DETACHED_PROCESS", 0)
    subprocess.Popen(
        [
            "powershell.exe",
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            str(ps1_path),
        ],
        env=clean_env,
        creationflags=creation_flags,
        close_fds=True,
    )
    return {"ok": True}
