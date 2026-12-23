"""MISA AMIS Kế toán portal integration & login auto-fill helpers."""

from __future__ import annotations

import json


MISA_AMIS_URL = "https://amisapp.misa.vn/home"
MISA_ACCOUNTING_PURCHASE_URL = "https://actapp.misa.vn/app/popup/PUVoucherDetail"

AUTOFILL_MISA_LOGIN_JS = r"""
(function(username, password) {
  function setNativeValue(el, value) {
    const proto = Object.getPrototypeOf(el);
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value')
      || Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    if (descriptor && descriptor.set) {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  let attempts = 0;
  const timer = setInterval(() => {
    attempts++;
    const userInput = document.querySelector(
      'input[name="userName"], input[name="username"], input[type="email"], input[placeholder*="Số điện thoại"], input[placeholder*="Email"], input[placeholder*="Tài khoản"]'
    );
    const passInput = document.querySelector('input[type="password"]');
    if (userInput && passInput) {
      if (username && !userInput.value) setNativeValue(userInput, username);
      if (password && !passInput.value) setNativeValue(passInput, password);
      clearInterval(timer);
    }
    if (attempts > 30) clearInterval(timer);
  }, 400);
})(%s, %s);
"""


def build_misa_autofill_js(username: str, password: str) -> str:
    return AUTOFILL_MISA_LOGIN_JS % (json.dumps(username), json.dumps(password))
