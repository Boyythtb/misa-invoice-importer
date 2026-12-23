"""Encrypted local credential storage using Windows DPAPI (crypt32.dll)."""

from __future__ import annotations

import base64
import ctypes
import ctypes.wintypes
import os
import sqlite3
from pathlib import Path


def _default_db_path() -> Path:
    appdata = os.environ.get("APPDATA")
    base = Path(appdata) / "MisaInvoiceImporter" if appdata else Path.home() / ".misa_invoice_importer"
    base.mkdir(parents=True, exist_ok=True)
    return base / "mappings.db"


class _DATA_BLOB(ctypes.Structure):
    _fields_ = [
        ("cbData", ctypes.wintypes.DWORD),
        ("pbData", ctypes.POINTER(ctypes.c_char)),
    ]


def _dpapi_encrypt(plaintext: str) -> str:
    if not plaintext:
        return ""
    raw = plaintext.encode("utf-8")
    if os.name != "nt":
        return base64.b64encode(raw).decode("ascii")

    in_blob = _DATA_BLOB(len(raw), ctypes.create_string_buffer(raw, len(raw)))
    out_blob = _DATA_BLOB()
    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    if not crypt32.CryptProtectData(ctypes.byref(in_blob), None, None, None, None, 0, ctypes.byref(out_blob)):
        raise OSError("CryptProtectData failed")
    try:
        encrypted = ctypes.string_at(out_blob.pbData, out_blob.cbData)
        return base64.b64encode(encrypted).decode("ascii")
    finally:
        kernel32.LocalFree(out_blob.pbData)


def _dpapi_decrypt(ciphertext_b64: str) -> str:
    if not ciphertext_b64:
        return ""
    raw = base64.b64decode(ciphertext_b64.encode("ascii"))
    if os.name != "nt":
        return raw.decode("utf-8")

    in_blob = _DATA_BLOB(len(raw), ctypes.create_string_buffer(raw, len(raw)))
    out_blob = _DATA_BLOB()
    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    if not crypt32.CryptUnprotectData(ctypes.byref(in_blob), None, None, None, None, 0, ctypes.byref(out_blob)):
        return ""
    try:
        decrypted = ctypes.string_at(out_blob.pbData, out_blob.cbData)
        return decrypted.decode("utf-8")
    finally:
        kernel32.LocalFree(out_blob.pbData)


class CredentialsStore:
    """Stores encrypted GDT (Thuế) and MISA AMIS credentials locally."""

    def __init__(self, db_path: Path | None = None) -> None:
        self.db_path = db_path or _default_db_path()
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS saved_credentials (
                    service TEXT PRIMARY KEY,
                    username TEXT NOT NULL,
                    password_enc TEXT NOT NULL,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
                """
            )

    def save_credential(self, service: str, username: str, password: str) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO saved_credentials (service, username, password_enc, updated_at)
                VALUES (?, ?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(service) DO UPDATE SET
                    username = excluded.username,
                    password_enc = excluded.password_enc,
                    updated_at = CURRENT_TIMESTAMP
                """,
                (service.strip(), username.strip(), _dpapi_encrypt(password)),
            )

    def get_credential(self, service: str) -> dict[str, str]:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT username, password_enc FROM saved_credentials WHERE service = ?",
                (service.strip(),),
            ).fetchone()
            if not row:
                return {"username": "", "password": "", "has_saved": False}
            return {
                "username": row["username"],
                "password": _dpapi_decrypt(row["password_enc"]),
                "has_saved": bool(row["username"]),
            }

    def clear_credential(self, service: str) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM saved_credentials WHERE service = ?", (service.strip(),))
