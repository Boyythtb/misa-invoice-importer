"""Integration with Vietnam GDT e-invoice portal (hoadondientu.gdt.gov.vn).

Opens an interactive browser window so the user can log in and solve the CAPTCHA
themselves, then drives the visible GDT UI (selecting each of the 3 cases,
clicking Tìm kiếm, clicking each invoice row -> Xem hóa đơn -> reading the modal)
to extract all invoices and line items without calling internal APIs directly.
"""

from __future__ import annotations

import json
import re
from typing import Any

from backend.classifier import classify_invoice_item


GDT_PORTAL_URL = "https://hoadondientu.gdt.gov.vn/tra-cuu/tra-cuu-hoa-don"

# JavaScript executed inside the logged-in hoadondientu.gdt.gov.vn PyWebView window.
# Drives the visible Ant Design UI after user login:
#   1. Selects each of the 3 Kết quả kiểm tra cases (and cash-register tab)
#   2. Clicks "Tìm kiếm" and waits for results
#   3. Clicks each invoice row -> clicks "Xem hóa đơn" -> reads rendered modal DOM
FETCH_3_CASES_JS = r"""
(function(fromDateStr, toDateStr, retryTargets, countOnly) {
  window.__gdtFetchCancel = false;
  window.__gdtFetchResult = { status: 'running', progress: 'Đang chuẩn bị đọc giao diện Cổng Thuế...' };

  (async function() {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    async function sleepWithCountdown(totalSec, makeMsg) {
      for (let s = totalSec; s > 0; s--) {
        if (window.__gdtFetchCancel) return;
        setProgress(makeMsg(s));
        await sleep(1000);
      }
    }

    function setProgress(msg) {
      window.__gdtFetchResult = { status: 'running', progress: msg };
    }

    function cleanText(el) {
      return (el ? (el.innerText || el.textContent || '') : '').replace(/\s+/g, ' ').trim();
    }

    function parseVnNumber(str) {
      if (!str) return 0;
      const s = String(str).trim().replace(/\./g, '').replace(',', '.').replace(/[^\d.-]/g, '');
      const n = parseFloat(s);
      return isNaN(n) ? 0 : n;
    }

    function getActivePurchasePane() {
      const panes = Array.from(document.querySelectorAll('.ant-tabs-tabpane-active'));
      return panes.find(p => (p.innerText || '').includes('Danh sách hóa đơn điện tử mua vào')) || null;
    }

    function getActiveSubPane(rootPane) {
      if (!rootPane) return null;
      const subPanes = Array.from(rootPane.querySelectorAll('.ant-tabs-tabpane-active'))
        .filter(p => p.offsetParent !== null);
      const withTable = subPanes.find(p => p.querySelector('table') || /Có\s+\d+\s+kết quả/i.test(p.innerText || ''));
      return withTable || (subPanes.length > 0 ? subPanes[0] : rootPane);
    }

    function closeAllModals() {
      const closeBtns = Array.from(
        document.querySelectorAll(
          '.ant-modal-content .ant-modal-close, .ant-modal-confirm-btns button, .ant-notification-notice-close'
        )
      ).filter(btn => btn.offsetParent !== null);
      for (const cb of closeBtns) {
        try { cb.click(); } catch (_) {}
      }
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
    }

    function findButtonByText(text, root = document) {
      const btns = Array.from(root.querySelectorAll('button'));
      return btns.find(b => cleanText(b).includes(text) && b.offsetParent !== null);
    }

    function getVisibleToolbarButtons(root = document) {
      const allBtns = Array.from(root.querySelectorAll('button')).filter(b => b.offsetParent !== null);
      for (const b of allBtns) {
        const parent = b.parentElement;
        if (!parent) continue;
        const rowContainer = parent.parentElement || parent;
        const rowText = cleanText(rowContainer);
        if (rowText.includes('/') && (rowText.includes('15') || rowText.includes('30') || rowText.includes('50'))) {
          const siblingBtns = Array.from(rowContainer.querySelectorAll('button')).filter(x => x.offsetParent !== null);
          const iconBtns = siblingBtns.filter(x => cleanText(x) === '');
          if (iconBtns.length >= 4) {
            return {
              allBtns: siblingBtns,
              iconBtns: iconBtns,
              nextPageBtn: iconBtns.length >= 6 ? iconBtns[1] : null,
              viewBtn: iconBtns[iconBtns.length - 4]
            };
          }
        }
      }
      return null;
    }

    function findViewInvoiceButton(root = document) {
      const visible = (el) => el && el.offsetParent !== null;
      const byTitle = Array.from(root.querySelectorAll('button[title*="Xem" i], button[aria-label*="Xem" i]')).find(visible);
      if (byTitle) return byTitle;

      const eyeIcons = Array.from(root.querySelectorAll('span[aria-label="eye"], .anticon-eye'));
      for (const eyeIcon of eyeIcons) {
        const btn = eyeIcon.closest('button');
        if (visible(btn)) return btn;
      }

      const tb = getVisibleToolbarButtons(root);
      if (tb && visible(tb.viewBtn)) return tb.viewBtn;
      return null;
    }

    async function waitForLoadingDone(timeoutMs = 15000) {
      const start = Date.now();
      await sleep(350);
      while (Date.now() - start < timeoutMs) {
        if (window.__gdtFetchCancel) return;
        const spinners = Array.from(document.querySelectorAll('.ant-spin-spinning, .ant-spin-dot'));
        const visibleSpin = spinners.some(s => s.offsetParent !== null);
        const loadingText = (document.body.innerText || '').includes('Đang xử lý...');
        if (!visibleSpin && !loadingText) {
          await sleep(250);
          return;
        }
        await sleep(250);
      }
    }

    async function setDateRangeIfPossible(root = document) {
      function parseDMY(str) {
        const m = String(str || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (!m) return null;
        const day = parseInt(m[1], 10);
        const month = parseInt(m[2], 10);
        const year = parseInt(m[3], 10);
        const dd = String(day).padStart(2, '0');
        const mm = String(month).padStart(2, '0');
        return { day, month, year, formatted: `${dd}/${mm}/${year}`, iso: `${year}-${mm}-${dd}` };
      }

      function setNativeVal(el, val) {
        el.focus();
        const proto = Object.getPrototypeOf(el);
        const desc = Object.getOwnPropertyDescriptor(proto, 'value') || Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        if (desc && desc.set) desc.set.call(el, val); else el.value = val;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }

      function findInputByLabel(labelPrefix) {
        const items = Array.from(root.querySelectorAll('.ant-form-item')).filter(it => it.offsetParent !== null);
        for (const it of items) {
          const lbl = it.querySelector('.ant-form-item-label, label');
          if (lbl && cleanText(lbl).toLowerCase().startsWith(labelPrefix.toLowerCase())) {
            const inp = Array.from(it.querySelectorAll('input')).find(el => el.offsetParent !== null);
            if (inp) return inp;
          }
        }
        return null;
      }

      let fromInput = findInputByLabel('Từ ngày');
      let toInput = findInputByLabel('Đến ngày');
      if (!fromInput || !toInput) {
        const dateInputs = Array.from(
          root.querySelectorAll('input[placeholder*="ngày" i], .ant-picker-input input, .ant-calendar-picker-input')
        ).filter(el => el.offsetParent !== null);
        if (!fromInput && dateInputs.length >= 1) fromInput = dateInputs[0];
        if (!toInput && dateInputs.length >= 2) toInput = dateInputs[1];
      }

      async function pickOneDate(inputEl, dmyStr) {
        const target = parseDMY(dmyStr);
        if (!inputEl || !target) return false;
        if (String(inputEl.value || '').trim() === target.formatted) return true;

        // Ensure any previous calendar popup is closed before opening this one
        document.body.click();
        await sleep(120);

        const wrapper = inputEl.closest('.ant-picker, .ant-calendar-picker') || inputEl;
        inputEl.click();
        await sleep(250);
        const hasOpenCal = () => {
          const v3 = Array.from(document.querySelectorAll('.ant-calendar-picker-container'))
            .some(el => el.offsetParent !== null && !el.classList.contains('ant-calendar-picker-container-hidden'));
          const v4 = Array.from(document.querySelectorAll('.ant-picker-dropdown'))
            .some(el => el.offsetParent !== null && !el.classList.contains('ant-picker-dropdown-hidden'));
          return v3 || v4;
        };
        if (!hasOpenCal() && wrapper !== inputEl) {
          wrapper.click();
          await sleep(250);
        }

        // Case 1: Ant Design v3 (.ant-calendar-picker-container)
        const v3Popups = Array.from(document.querySelectorAll('.ant-calendar-picker-container'))
          .filter(el => el.offsetParent !== null && !el.classList.contains('ant-calendar-picker-container-hidden'));
        const v3Popup = v3Popups[v3Popups.length - 1];
        if (v3Popup) {
          const calInput = v3Popup.querySelector('.ant-calendar-input');
          if (calInput) {
            setNativeVal(calInput, target.formatted);
            calInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
            calInput.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
            await sleep(180);
            if (String(inputEl.value || '').trim() === target.formatted) return true;
          }
          for (let step = 0; step < 36; step++) {
            const yEl = v3Popup.querySelector('.ant-calendar-year-select');
            const mEl = v3Popup.querySelector('.ant-calendar-month-select');
            const curY = yEl ? parseInt((yEl.textContent || '').replace(/\D/g, ''), 10) : NaN;
            const curM = mEl ? parseInt((mEl.textContent || '').replace(/\D/g, ''), 10) : NaN;
            if (!curY || !curM) break;
            if (curY === target.year && curM === target.month) break;
            const diff = (target.year - curY) * 12 + (target.month - curM);
            const btn = diff > 0
              ? (diff >= 12 ? v3Popup.querySelector('.ant-calendar-next-year-btn') : v3Popup.querySelector('.ant-calendar-next-month-btn'))
              : (diff <= -12 ? v3Popup.querySelector('.ant-calendar-prev-year-btn') : v3Popup.querySelector('.ant-calendar-prev-month-btn'));
            if (!btn) break;
            btn.click();
            await sleep(45);
          }
          const cells = Array.from(v3Popup.querySelectorAll('td.ant-calendar-cell:not(.ant-calendar-last-month-cell):not(.ant-calendar-next-month-cell):not(.ant-calendar-disabled-cell)'));
          const dayCell = cells.find(td => cleanText(td.querySelector('.ant-calendar-date') || td) === String(target.day));
          if (dayCell) {
            dayCell.click();
            await sleep(180);
            document.body.click();
            await sleep(100);
            if (String(inputEl.value || '').trim() === target.formatted) return true;
          }
        }

        // Case 2: Ant Design v4 (.ant-picker-dropdown)
        const v4Popups = Array.from(document.querySelectorAll('.ant-picker-dropdown'))
          .filter(el => el.offsetParent !== null && !el.classList.contains('ant-picker-dropdown-hidden'));
        const v4Popup = v4Popups[v4Popups.length - 1];
        if (v4Popup) {
          for (let step = 0; step < 36; step++) {
            const exactCell = v4Popup.querySelector(`td.ant-picker-cell-in-view[title="${target.iso}"]`);
            if (exactCell) {
              exactCell.click();
              await sleep(180);
              return true;
            }
            const yEl = v4Popup.querySelector('.ant-picker-year-btn');
            const mEl = v4Popup.querySelector('.ant-picker-month-btn');
            const curY = yEl ? parseInt((yEl.textContent || '').replace(/\D/g, ''), 10) : NaN;
            const curM = mEl ? parseInt((mEl.textContent || '').replace(/\D/g, ''), 10) : NaN;
            if (!curY || !curM) break;
            if (curY === target.year && curM === target.month) {
              const cells = Array.from(v4Popup.querySelectorAll('td.ant-picker-cell-in-view'));
              const dayCell = cells.find(td => cleanText(td.querySelector('.ant-picker-cell-inner') || td) === String(target.day));
              if (dayCell) {
                dayCell.click();
                await sleep(180);
                return true;
              }
              break;
            }
            const diff = (target.year - curY) * 12 + (target.month - curM);
            const btn = diff > 0
              ? (diff >= 12 ? v4Popup.querySelector('.ant-picker-header-super-next-btn') : v4Popup.querySelector('.ant-picker-header-next-btn'))
              : (diff <= -12 ? v4Popup.querySelector('.ant-picker-header-super-prev-btn') : v4Popup.querySelector('.ant-picker-header-prev-btn'));
            if (!btn) break;
            btn.click();
            await sleep(50);
          }
        }

        // Case 3: Fallback direct typing + Enter + blur
        if (!inputEl.readOnly) {
          setNativeVal(inputEl, target.formatted);
          inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
          inputEl.dispatchEvent(new Event('blur', { bubbles: true }));
          await sleep(150);
        }
        return String(inputEl.value || '').trim() === target.formatted;
      }

      const oldToObj = toInput ? parseDMY(String(toInput.value || '').trim()) : null;
      const newFromObj = parseDMY(fromDateStr);
      const toBeforeFrom = Boolean(
        oldToObj && newFromObj && (
          newFromObj.year > oldToObj.year ||
          (newFromObj.year === oldToObj.year && (newFromObj.month > oldToObj.month ||
            (newFromObj.month === oldToObj.month && newFromObj.day > oldToObj.day)))
        )
      );

      async function applyBothInOrder(toFirst) {
        if (toFirst) {
          if (toInput) { await pickOneDate(toInput, toDateStr); await sleep(150); }
          if (fromInput) { await pickOneDate(fromInput, fromDateStr); await sleep(150); }
        } else {
          if (fromInput) { await pickOneDate(fromInput, fromDateStr); await sleep(150); }
          if (toInput) { await pickOneDate(toInput, toDateStr); await sleep(150); }
        }
      }

      await applyBothInOrder(toBeforeFrom);
      if ((fromInput && String(fromInput.value || '').trim() !== fromDateStr) ||
          (toInput && String(toInput.value || '').trim() !== toDateStr)) {
        await sleep(250);
        await applyBothInOrder(!toBeforeFrom);
      }
      return {
        fromVal: fromInput ? String(fromInput.value || '').trim() : 'N/A',
        toVal: toInput ? String(toInput.value || '').trim() : 'N/A'
      };
    }

    async function selectKetQuaKiemTra(optionLabel, root = document) {
      // Support both Ant Design v3 (.ant-select-selection) and v4 (.ant-select-selector)
      const selectSelector = '.ant-select-selector, .ant-select-selection';
      const visibleSelects = Array.from(root.querySelectorAll(selectSelector))
        .filter(s => s.offsetParent !== null);
      let selectBox = visibleSelects.find(s => {
        const t = cleanText(s);
        return t.includes('Đã cấp mã') || t.includes('không mã') || t.includes('máy tính tiền');
      });

      // Fallback: find .ant-form-item whose label starts with "Kết quả kiểm tra"
      if (!selectBox) {
        const items = Array.from(root.querySelectorAll('.ant-form-item')).filter(it => it.offsetParent !== null);
        const targetItem = items.find(it => {
          const lbl = it.querySelector('.ant-form-item-label, label');
          return lbl && cleanText(lbl).startsWith('Kết quả kiểm tra');
        });
        if (targetItem) selectBox = targetItem.querySelector(selectSelector);
      }

      if (!selectBox && visibleSelects.length >= 2) {
        selectBox = visibleSelects[1];
      }
      if (!selectBox) return false;

      if (cleanText(selectBox).includes(optionLabel)) return true;
      const getOpenDropdown = () => Array.from(document.querySelectorAll('.ant-select-dropdown'))
        .find(d => d.offsetParent !== null && !d.classList.contains('ant-select-dropdown-hidden'));

      selectBox.scrollIntoView({ block: 'center' });
      const evOpts = { bubbles: true, cancelable: true, view: window, button: 0 };
      const clickTarget = selectBox.closest('.ant-select') || selectBox;
      selectBox.dispatchEvent(new MouseEvent('mousedown', evOpts));
      selectBox.dispatchEvent(new MouseEvent('mouseup', evOpts));
      selectBox.click();
      await sleep(300);

      if (!getOpenDropdown()) {
        clickTarget.click();
        await sleep(300);
      }

      if (!getOpenDropdown()) {
        const searchInp = selectBox.querySelector('input') || selectBox;
        if (searchInp.focus) searchInp.focus();
        searchInp.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, which: 40, bubbles: true }));
        await sleep(350);
      }

      const openDd = getOpenDropdown();
      const optionSelector = '.ant-select-item-option, .ant-select-dropdown-menu-item';
      const options = openDd
        ? Array.from(openDd.querySelectorAll(optionSelector))
        : Array.from(document.querySelectorAll(optionSelector)).filter(o => o.offsetParent !== null);

      const match = options.find(o => cleanText(o).includes(optionLabel))
        || options.find(o => cleanText(o).toLowerCase().includes(optionLabel.toLowerCase()));
      if (match) {
        match.dispatchEvent(new MouseEvent('mousedown', evOpts));
        match.click();
        await sleep(400);
        return cleanText(selectBox).includes(optionLabel);
      }
      document.body.click();
      await sleep(150);
      return false;
    }

    function parseInvoiceModal(modalEl, caseLabel, rowFallback) {
      const fullText = modalEl.innerText || '';
      const lines = fullText.split(/\r?\n|\t/).map(l => l.trim()).filter(Boolean);

      function extractAfter(prefix) {
        const idx = lines.findIndex(l => l.startsWith(prefix));
        if (idx < 0) return '';
        const same = lines[idx].slice(prefix.length).trim();
        return same || (lines[idx + 1] || '').trim();
      }

      let khmshdon = '1';
      let khhdon = '';
      let shdon = '';
      let invDate = '';

      for (const l of lines) {
        if (l.startsWith('Mẫu số:')) khmshdon = l.replace('Mẫu số:', '').trim();
        else if (l.startsWith('Ký hiệu:')) khhdon = l.replace('Ký hiệu:', '').trim();
        else if (l.startsWith('Số:')) shdon = l.replace('Số:', '').trim();
        else if (!invDate) {
          const dm = l.match(/Ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(\d{4})/i);
          if (dm) {
            invDate = `${dm[1].padStart(2, '0')}/${dm[2].padStart(2, '0')}/${dm[3]}`;
          }
        }
      }
      if (!invDate) {
        const flatMatch = fullText.replace(/\s+/g, ' ').match(/Ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(\d{4})/i);
        if (flatMatch) {
          invDate = `${flatMatch[1].padStart(2, '0')}/${flatMatch[2].padStart(2, '0')}/${flatMatch[3]}`;
        }
      }
      if (!invDate && rowFallback && rowFallback.date) {
        invDate = rowFallback.date;
      }

      function extractField(lineList, prefixes) {
        for (let i = 0; i < lineList.length; i++) {
          const l = lineList[i];
          for (const p of prefixes) {
            const re = new RegExp('^' + p + '\\s*:\\s*(.*)$', 'i');
            const m = l.match(re);
            if (m) {
              const val = m[1].trim();
              if (val) return val;
              // If value is in next cell/line and not another label
              const nextVal = (lineList[i + 1] || '').trim();
              if (nextVal && !nextVal.includes(':')) return nextVal;
            }
          }
        }
        return '';
      }

      const buyerIdx = lines.findIndex(l => /^Tên người mua\s*:|^Tên người nhận hàng\s*:/i.test(l));
      const sellerLines = buyerIdx > 0 ? lines.slice(0, buyerIdx) : lines;
      const buyerLines = buyerIdx > 0 ? lines.slice(buyerIdx) : [];

      const sellerName = extractField(sellerLines, ['Tên người bán', 'Tên người xuất hàng', 'Tên đơn vị xuất']) || (rowFallback && rowFallback.sellerName) || '';
      const sellerMst = extractField(sellerLines, ['Mã số thuế']) || (rowFallback && rowFallback.sellerMst) || '';
      const sellerAddr = extractField(sellerLines, ['Địa chỉ']);

      const buyerName = extractField(buyerLines, ['Tên người mua', 'Tên người nhận hàng']);
      const buyerMst = extractField(buyerLines, ['Mã số thuế']);
      const buyerAddr = extractField(buyerLines, ['Địa chỉ']);
      const htttoan = extractField(lines, ['Hình thức thanh toán']);

      const items = [];
      const tables = Array.from(modalEl.querySelectorAll('table'));
      for (const tbl of tables) {
        const headerRow = tbl.querySelector('thead tr') || tbl.rows[0];
        const headerText = cleanText(headerRow);
        if (!headerText.includes('Tên hàng hóa') && !headerText.includes('Đơn giá')) continue;

        const thCells = Array.from((headerRow && headerRow.querySelectorAll('th, td')) || []).map(c => cleanText(c).toLowerCase());
        const findCol = (keywords, fallbackIdx) => {
          const idx = thCells.findIndex(h => keywords.some(kw => h.includes(kw)));
          return idx >= 0 ? idx : fallbackIdx;
        };

        const idxStt = findCol(['stt'], 0);
        const idxName = findCol(['tên hàng hóa', 'tên hàng'], thCells.length <= 7 ? 2 : 3);
        const idxUnit = findCol(['đơn vị tính', 'đvt'], idxName + 1);
        const idxQty = findCol(['số lượng'], idxUnit + 1);
        const idxPrice = findCol(['đơn giá'], idxQty + 1);
        const idxDisc = thCells.findIndex(h => h.includes('chiết khấu'));
        const idxVat = thCells.findIndex(h => h.includes('thuế suất'));
        const idxAmount = findCol(['thành tiền'], thCells.length - 1);

        const bodyRows = Array.from(tbl.querySelectorAll('tbody tr'));
        for (let rIdx = 0; rIdx < bodyRows.length; rIdx++) {
          const cells = Array.from(bodyRows[rIdx].querySelectorAll('td'));
          if (cells.length < 6) continue;
          const sttVal = parseInt(cleanText(cells[idxStt]), 10) || (rIdx + 1);
          const itemName = cleanText(cells[idxName]);
          if (!itemName) continue;
          const unit = cleanText(cells[idxUnit]);
          const qty = parseVnNumber(cleanText(cells[idxQty]));
          const price = parseVnNumber(cleanText(cells[idxPrice]));
          const discount = idxDisc >= 0 && cells[idxDisc] ? parseVnNumber(cleanText(cells[idxDisc])) : 0;
          const vatStr = idxVat >= 0 && cells[idxVat] ? cleanText(cells[idxVat]) : '';
          const amount = parseVnNumber(cleanText(cells[idxAmount] || cells[cells.length - 1]));
          const tchatText = cleanText(cells[1] || '').toLowerCase();

          // Skip note/PO lines (zero quantity/price/amount or PO-only reference lines)
          if (qty === 0 && price === 0 && amount === 0) continue;
          if (tchatText.includes('ghi chú') && amount === 0) continue;
          if (/^\s*(số\s*)?(mã\s*)?po\b/i.test(itemName) && amount === 0) continue;

          let vatRate = 0;
          const vm = vatStr.match(/(\d+(?:\.\d+)?)/);
          if (vm) vatRate = parseFloat(vm[1]);
          const isKct = !vatStr || vatStr.toUpperCase().includes('KCT') || vatStr.toUpperCase().includes('KHÔNG');

          items.push({
            stt: sttVal,
            tchat: '1',
            mhhdvu: '',
            ten: itemName,
            dvtinh: unit,
            sluong: qty,
            dgia: price,
            stckhau: discount,
            thtien: amount,
            tsuat: isKct ? (vatStr || '0%') : vatRate,
            ltsuat: vatStr || `${vatRate}%`,
            tthue: isKct ? 0 : Math.round(amount * (vatRate / 100))
          });
        }
      }

      let tgtcthue = 0;
      let tgtthue = 0;
      let tgtttbso = 0;
      for (const tbl of tables) {
        const rows = Array.from(tbl.querySelectorAll('tr'));
        for (const r of rows) {
          const t = cleanText(r);
          const cells = Array.from(r.querySelectorAll('td, th'));
          if (cells.length >= 2) {
            const val = parseVnNumber(cleanText(cells[cells.length - 1]));
            if (t.includes('Tổng tiền chưa thuế')) tgtcthue = val;
            else if (t.includes('Tổng tiền thuế')) tgtthue = val;
            else if (t.includes('Tổng tiền thanh toán bằng số')) tgtttbso = val;
          }
        }
      }
      if (!tgtcthue && items.length) tgtcthue = items.reduce((s, i) => s + i.thtien, 0);
      if (!tgtthue && items.length) tgtthue = items.reduce((s, i) => s + i.tthue, 0);
      if (!tgtttbso) tgtttbso = tgtcthue + tgtthue;

      return {
        case_label: caseLabel,
        summary: {
          nbmst: sellerMst,
          nbten: sellerName,
          nbdchi: sellerAddr,
          nmmst: buyerMst,
          nmten: buyerName,
          nmdchi: buyerAddr,
          khmshdon,
          khhdon,
          shdon,
          tdlap: invDate.split('/').reverse().join('-'),
          thtttoan: htttoan,
          tgtcthue,
          tgtthue,
          tgtttbso
        },
        detail: {
          nbmst: sellerMst,
          nbten: sellerName,
          nbdchi: sellerAddr,
          nmmst: buyerMst,
          nmten: buyerName,
          nmdchi: buyerAddr,
          khmshdon,
          khhdon,
          shdon,
          tdlap: invDate.split('/').reverse().join('-'),
          thtttoan: htttoan,
          tgtcthue,
          tgtthue,
          tgtttbso,
          hdhhdvu: items
        }
      };
    }

    function isBankInvoiceText(textLower) {
      const bankKeywords = [
        'ngân hàng', 'ngan hang', 'nh tmcp', 'vietcombank', 'vietinbank', 'bidv',
        'agribank', 'techcombank', 'mbbank', 'mb bank', 'vpbank', 'tpbank',
        'sacombank', 'hdbank', 'eximbank', 'seabank', 'lpbank', 'abbank',
        'kienlongbank', 'pvcombank', 'shinhan', 'hsbc', 'standard chartered',
        'woori', 'cimb', 'napas', 'tmcp á châu', 'tmcp quân đội', 'tmcp phương đông',
        'tmcp hàng hải', 'tmcp sài gòn', 'tmcp bưu điện'
      ];
      return bankKeywords.some(kw => textLower.includes(kw));
    }

    function extractRowMeta(subPane, rowEl, rowIndex) {
      const headers = Array.from(subPane.querySelectorAll('thead th')).map(th => cleanText(th).toLowerCase());
      const cells = Array.from(rowEl.querySelectorAll('td'));
      const cellAt = (idx) => (idx >= 0 && cells[idx] ? cleanText(cells[idx]) : '');

      const idxSeries = headers.findIndex(h => h.includes('ký hiệu hóa đơn') || h === 'ký hiệu');
      const idxNo = headers.findIndex(h => h.includes('số hóa đơn'));
      const idxDate = headers.findIndex(h => h.includes('ngày lập'));
      const idxSeller = headers.findIndex(h => h.includes('người bán') || h.includes('tên người bán'));
      const idxPre = headers.findIndex(h => h.includes('chưa thuế'));
      const idxVat = headers.findIndex(h => h.includes('tiền thuế') && !h.includes('chưa'));
      const idxPay = headers.findIndex(h => h.includes('thanh toán'));

      const rawRowText = rowEl.innerText || '';
      const seriesCell = cellAt(idxSeries);
      const noCell = cellAt(idxNo);
      const dateCell = cellAt(idxDate);
      const sellerCell = cellAt(idxSeller);

      const mstMatch = rawRowText.match(/MST người bán\s*:\s*([0-9-]+)/i);
      const nameMatch = rawRowText.match(/Tên người bán\s*:\s*([^\n]+)/i);
      const seriesMatch = rawRowText.match(/\b([12]?[A-Z]\d{2}[A-Z]{2,4})\b/i);
      const dateMatch = rawRowText.match(/\b(\d{2}\/\d{2}\/\d{4})\b/);

      let invNo = noCell;
      if (!invNo) {
        const noLabeled = rawRowText.match(/Số hóa đơn\s*:\s*(\d+)/i);
        if (noLabeled) invNo = noLabeled[1];
      }
      if (!invNo && cells.length >= 5) {
        // Fallback: skip STT column (index 0) and look for 1-8 digit invoice number
        for (let c = 1; c < Math.min(cells.length, 7); c++) {
          const t = cleanText(cells[c]);
          if (/^\d{1,8}$/.test(t)) { invNo = t; break; }
        }
      }

      let preTax = idxPre >= 0 && cells[idxPre] ? parseVnNumber(cleanText(cells[idxPre])) : 0;
      let vat = idxVat >= 0 && cells[idxVat] ? parseVnNumber(cleanText(cells[idxVat])) : 0;
      let payment = idxPay >= 0 && cells[idxPay] ? parseVnNumber(cleanText(cells[idxPay])) : 0;

      if (!payment && !preTax) {
        const nums = cells
          .map(c => cleanText(c))
          .filter(t => /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) || /^\d+$/.test(t))
          .map(t => parseVnNumber(t))
          .filter(n => n > 0);
        if (nums.length >= 3) {
          preTax = nums[nums.length - 3];
          vat = nums[nums.length - 2];
          payment = nums[nums.length - 1];
        } else if (nums.length === 2) {
          preTax = nums[0];
          payment = nums[1];
          vat = Math.max(0, payment - preTax);
        } else if (nums.length === 1) {
          payment = nums[0];
          preTax = nums[0];
        }
      }
      if (!payment && (preTax || vat)) payment = preTax + vat;
      if (!preTax && payment) preTax = Math.max(0, payment - vat);

      return {
        invHint: invNo || `dòng ${rowIndex + 1}`,
        series: seriesCell || (seriesMatch ? seriesMatch[1] : ''),
        date: dateCell || (dateMatch ? dateMatch[1] : ''),
        sellerMst: mstMatch ? mstMatch[1].trim() : '',
        sellerName: (nameMatch ? nameMatch[1].trim() : '') || sellerCell,
        preTax,
        vat,
        payment
      };
    }

    async function scrapeCurrentResults(caseObj, results, seenKeys, errors, failedItems, statsSummary, seenBankKeys, bankRecords, purchasePane, totalExpected, onlyTargets) {
      const caseLabel = caseObj.label;
      if (!totalExpected || totalExpected <= 0) return;
      let processedIdx = 0;
      let caseSuccess = 0;
      let caseSkipped = 0;
      let consecutiveTimeouts = 0;
      const totalLabel = onlyTargets ? onlyTargets.length : totalExpected;
      let prevPageSig = '';

      const targetPagesMap = new Map();
      const resumeTarget = onlyTargets ? onlyTargets.find(t => t.isResumePoint) : null;
      const resumeStartPage = resumeTarget ? Math.max(1, Number(resumeTarget.page || 1)) : 1;
      let maxTargetPage = 25;
      if (onlyTargets && onlyTargets.length > 0 && !resumeTarget) {
        maxTargetPage = 1;
        for (const t of onlyTargets) {
          const p = Math.max(1, Number(t.page || 1));
          if (p > maxTargetPage) maxTargetPage = p;
          if (!targetPagesMap.has(p)) targetPagesMap.set(p, []);
          targetPagesMap.get(p).push(t);
        }
      } else if (onlyTargets && onlyTargets.length > 0) {
        for (const t of onlyTargets) {
          if (t.isResumePoint) continue;
          const p = Math.max(1, Number(t.page || 1));
          if (!targetPagesMap.has(p)) targetPagesMap.set(p, []);
          targetPagesMap.get(p).push(t);
        }
      }

      for (let page = 1; page <= maxTargetPage; page++) {
        if (window.__gdtFetchCancel || window.__gdtRateLimited) break;
        if (!onlyTargets && processedIdx >= totalExpected) break;
        const subPane = getActiveSubPane(purchasePane) || purchasePane;
        const rows = Array.from(subPane.querySelectorAll('tbody.ant-table-tbody tr.ant-table-row, tbody.ant-table-tbody tr[data-row-key]'))
          .filter(r => r.offsetParent !== null);
        if (rows.length === 0) break;

        const pageSig = rows.map(r => cleanText(r).slice(0, 80)).join('|');
        if (page > 1 && pageSig === prevPageSig) break;
        prevPageSig = pageSig;

        let rowIndicesToVisit = [];
        if (onlyTargets) {
          const pageTargets = targetPagesMap.get(page) || [];
          for (const pt of pageTargets) {
            let idx = Number(pt.rowIndex);
            if (pt.invHint) {
              const matchedIdx = rows.findIndex(r => (r.innerText || '').includes(String(pt.invHint)));
              if (matchedIdx >= 0) idx = matchedIdx;
            }
            if (idx >= 0 && idx < rows.length && !rowIndicesToVisit.includes(idx)) {
              rowIndicesToVisit.push(idx);
            }
          }
          if (resumeTarget) {
            if (page === resumeStartPage) {
              let startIdx = Math.max(0, Number(resumeTarget.rowIndex || 0));
              if (resumeTarget.invHint && resumeTarget.invHint !== 'Đầu mục') {
                const matchedIdx = rows.findIndex(r => (r.innerText || '').includes(String(resumeTarget.invHint)));
                if (matchedIdx >= 0) startIdx = matchedIdx;
              }
              for (let idx = startIdx; idx < rows.length; idx++) {
                if (!rowIndicesToVisit.includes(idx)) rowIndicesToVisit.push(idx);
              }
            } else if (page > resumeStartPage) {
              for (let idx = 0; idx < rows.length; idx++) {
                if (!rowIndicesToVisit.includes(idx)) rowIndicesToVisit.push(idx);
              }
            }
          }
        } else {
          for (let i = 0; i < rows.length; i++) rowIndicesToVisit.push(i);
        }

        for (const i of rowIndicesToVisit) {
          if (window.__gdtFetchCancel) break;
          if (!onlyTargets && processedIdx >= totalExpected) break;
          processedIdx += 1;
          const rowTextLower = cleanText(rows[i]).toLowerCase();
          const rowMeta = extractRowMeta(subPane, rows[i], i);
          const invHint = rowMeta.invHint;

          // Skip replaced ("Hóa đơn bị thay thế") or cancelled ("bị hủy") invoices; keep "Hóa đơn thay thế" (the new one)
          if (rowTextLower.includes('bị thay thế') || rowTextLower.includes('bị hủy')) {
            caseSkipped += 1;
            statsSummary.replacedCount += 1;
            setProgress(`${caseLabel}: ${processedIdx}/${totalLabel} — Bỏ qua (HĐ bị thay thế/hủy)`);
            continue;
          }

          const sellerMstHint = rowMeta.sellerMst;
          const sellerNameHint = rowMeta.sellerName;

          // Bank invoices: do NOT open or import into MISA, but keep list + totals for user review
          if (isBankInvoiceText(rowTextLower) || isBankInvoiceText(sellerNameHint.toLowerCase())) {
            caseSkipped += 1;
            const bankDate = rowMeta.date;
            const bankSeries = rowMeta.series;
            const bankKey = `${sellerMstHint}_${bankSeries}_${invHint}_${bankDate}`;
            if (!seenBankKeys.has(bankKey)) {
              seenBankKeys.add(bankKey);
              statsSummary.bankCount += 1;
              statsSummary.bankPreTax += rowMeta.preTax;
              statsSummary.bankVat += rowMeta.vat;
              statsSummary.bankPayment += rowMeta.payment;
              bankRecords.push({
                id: `bank_${bankKey}`,
                source_case: caseLabel,
                invoice_date: bankDate,
                invoice_series: bankSeries,
                invoice_number: invHint,
                seller_name: sellerNameHint || 'Ngân hàng',
                seller_tax_code: sellerMstHint,
                total_before_tax: rowMeta.preTax,
                total_vat: rowMeta.vat,
                total_payment: rowMeta.payment
              });
            }
            setProgress(`${caseLabel}: ${processedIdx}/${totalLabel} — Tách riêng HĐ Ngân hàng (${statsSummary.bankCount})`);
            continue;
          }

          const rowFallback = {
            sellerMst: sellerMstHint,
            sellerName: sellerNameHint,
            date: rowMeta.date
          };

          // Ensure no lingering modal blocks row click
          closeAllModals();
          rows[i].scrollIntoView({ block: 'center' });
          let viewBtn = null;
          const clickTarget = rows[i].querySelector('td:nth-child(2)') || rows[i].querySelector('td') || rows[i];
          const evOpts = { bubbles: true, cancelable: true, view: window, button: 0 };
          for (let selTry = 0; selTry < 5; selTry++) {
            clickTarget.dispatchEvent(new MouseEvent('mousedown', evOpts));
            clickTarget.dispatchEvent(new MouseEvent('mouseup', evOpts));
            clickTarget.click();
            await sleep(450);
            viewBtn = findViewInvoiceButton(subPane) || findViewInvoiceButton(purchasePane);
            if (viewBtn && !viewBtn.disabled) break;
          }
          setProgress(`${caseLabel}: ${processedIdx}/${totalLabel} (Đã lấy: ${caseSuccess}, Lỗi/Bỏ qua: ${caseSkipped})`);
          if (!viewBtn || viewBtn.disabled) {
            caseSkipped += 1;
            const reason = `Trang ${page} (${invHint}): Nút Xem hóa đơn bị khóa`;
            errors.push({ label: caseLabel, error: reason });
            failedItems.push({
              caseLabel,
              tab: caseObj.tab,
              option: caseObj.option,
              fromDate: fromDateStr,
              toDate: toDateStr,
              page,
              rowIndex: i,
              invHint,
              reason
            });
            continue;
          }
          let lastDiag = '';
          async function openAndWaitModal() {
            viewBtn.click();
            for (let w = 0; w < 50; w++) {
              if (window.__gdtFetchCancel) return null;
              await sleep(200);
              const modals = Array.from(document.querySelectorAll('.ant-modal-content'))
                .filter(m => m.offsetParent !== null);
              const found = modals.find(m => {
                const txt = m.innerText || '';
                return (
                  txt.includes('Tên người bán') ||
                  txt.includes('Đơn vị bán') ||
                  txt.includes('Mã số thuế') ||
                  txt.includes('Tên hàng hóa') ||
                  (txt.includes('Ký hiệu') && txt.includes('Mẫu số'))
                );
              });
              if (found) {
                // Ensure any inner spinner inside the modal finishes before parsing line items
                for (let sw = 0; sw < 15; sw++) {
                  const innerSpin = found.querySelector('.ant-spin-spinning');
                  if (!innerSpin || innerSpin.offsetParent === null) break;
                  await sleep(200);
                }
                return found;
              }

              // Detect GDT error modal/toast immediately instead of waiting full 8s
              const errModal = modals.find(m => {
                const t = (m.innerText || '').toLowerCase();
                return t.includes('timeout') || t.includes('lỗi') || t.includes('thất bại') || t.includes('hết phiên') || t.includes('quá nhiều') || t.includes('vượt quá');
              });
              if (errModal) {
                lastDiag = cleanText(errModal).slice(0, 120);
                return null;
              }
              const errToast = Array.from(document.querySelectorAll('.ant-message-notice, .ant-notification-notice'))
                .find(n => {
                  if (n.offsetParent === null) return false;
                  const t = (n.innerText || '').toLowerCase();
                  return t.includes('timeout') || t.includes('cassandra') || t.includes('lỗi') || t.includes('quá nhiều') || t.includes('vượt quá');
                });
              if (errToast && w >= 5) {
                lastDiag = cleanText(errToast).slice(0, 120);
                return null;
              }
            }
            const visibleToast = Array.from(document.querySelectorAll('.ant-message-notice, .ant-notification-notice'))
              .find(n => n.offsetParent !== null);
            if (visibleToast) lastDiag = cleanText(visibleToast).slice(0, 120);
            return null;
          }

          window.__gdtModalOpensCount = (window.__gdtModalOpensCount || 0) + 1;
          let modal = await openAndWaitModal();
          if (!modal) {
            // Close any error modal (including AntD Modal.error() with OK button, not just ×)
            closeAllModals();
            const isRateLimited = /quá nhiều|vượt quá|giới hạn/i.test(lastDiag || '');
            if (isRateLimited || consecutiveTimeouts >= 3) {
              // Auto-recover: wait 45s with live countdown so GDT resets rate-limit window, then retry once
              const coolSec = isRateLimited ? 65 : 45;
              await sleepWithCountdown(coolSec, (s) => `${caseLabel}: ${processedIdx}/${totalLabel} — Cổng Thuế tạm nghẽn/giới hạn, tự động nghỉ ${s}s rồi lấy tiếp...`);
              if (window.__gdtFetchCancel) break;
              closeAllModals();
              clickTarget.dispatchEvent(new MouseEvent('mousedown', evOpts));
              clickTarget.dispatchEvent(new MouseEvent('mouseup', evOpts));
              clickTarget.click();
              await sleep(400);
              modal = await openAndWaitModal();
              if (!modal) {
                closeAllModals();
                setProgress(`${caseLabel}: Cổng Thuế vẫn nghẽn sau khi nghỉ ${coolSec}s. Dừng để giữ dữ liệu đã lấy!`);
                errors.push({
                  label: caseLabel,
                  error: `Cổng Thuế tạm giới hạn/nghẽn liên tiếp${lastDiag ? ` (${lastDiag.slice(0, 80)})` : ''}. Đã tự nghỉ ${coolSec}s nhưng chưa mở lại — hãy đợi 1–2 phút rồi bấm "Quét lại".`
                });
                failedItems.push({
                  caseLabel,
                  tab: caseObj.tab,
                  option: caseObj.option,
                  fromDate: fromDateStr,
                  toDate: toDateStr,
                  page,
                  rowIndex: i,
                  invHint,
                  isResumePoint: true,
                  reason: 'Cổng Thuế giới hạn/nghẽn liên tiếp (chạy tiếp từ đây)'
                });
                window.__gdtRateLimited = true;
                break;
              }
            } else {
              const diagNote = lastDiag ? ` [${lastDiag.slice(0, 60)}]` : '';
              await sleepWithCountdown(5, (s) => `${caseLabel}: ${processedIdx}/${totalLabel} — Cổng Thuế chậm${diagNote}, nghỉ ${s}s rồi thử lại...`);
              if (window.__gdtFetchCancel) break;
              closeAllModals();
              clickTarget.dispatchEvent(new MouseEvent('mousedown', evOpts));
              clickTarget.dispatchEvent(new MouseEvent('mouseup', evOpts));
              clickTarget.click();
              await sleep(350);
              modal = await openAndWaitModal();
            }
          }

          if (modal) {
            consecutiveTimeouts = 0;
            try {
              const parsed = parseInvoiceModal(modal, caseLabel, rowFallback);
              const key = `${parsed.detail.nbmst}_${parsed.detail.khhdon}_${parsed.detail.shdon}_${parsed.detail.hdhhdvu.length}`;
              if (!seenKeys.has(key)) {
                seenKeys.add(key);
                results.push(parsed);
                caseSuccess += 1;
              }
            } catch (parseErr) {
              caseSkipped += 1;
              const reason = `Trang ${page} (${invHint}): Lỗi đọc nội dung (${parseErr.message})`;
              errors.push({ label: caseLabel, error: reason });
              failedItems.push({
                caseLabel,
                tab: caseObj.tab,
                option: caseObj.option,
                fromDate: fromDateStr,
                toDate: toDateStr,
                page,
                rowIndex: i,
                invHint,
                reason
              });
            }
          } else {
            consecutiveTimeouts += 1;
            caseSkipped += 1;
            const reason = `Trang ${page} (${invHint}): Quá thời gian mở chi tiết (timeout)`;
            errors.push({ label: caseLabel, error: reason });
            failedItems.push({
              caseLabel,
              tab: caseObj.tab,
              option: caseObj.option,
              fromDate: fromDateStr,
              toDate: toDateStr,
              page,
              rowIndex: i,
              invHint,
              reason
            });
          }

          // Always close any visible modal/confirm dialog so it never blocks the next row
          closeAllModals();
          // Preventive breather: pause 30s after every 20 modal opens so GDT never hits "tra cứu quá nhiều lần"
          if (!window.__gdtFetchCancel && !window.__gdtRateLimited && window.__gdtModalOpensCount % 20 === 0) {
            await sleepWithCountdown(30, (s) => `${caseLabel}: Đã mở ${window.__gdtModalOpensCount} HĐ — tự nghỉ ${s}s tránh Cổng Thuế chặn...`);
          } else {
            // Polite delay (~1.5s) so normal runs stay stable while avoiding bursts
            await sleep(1500);
          }
        }

        if (window.__gdtFetchCancel || window.__gdtRateLimited) break;
        if (!onlyTargets && processedIdx >= totalExpected) break;
        if (onlyTargets && page >= maxTargetPage) break;
        const nextPageNum = page + 1;
        const isVisible = (el) => el && el.offsetParent !== null;
        const searchRoots = [subPane, purchasePane];
        let nextBtn = null;

        for (let pagTry = 0; pagTry < 2 && !nextBtn; pagTry++) {
          for (const sr of searchRoots) {
            if (nextBtn) break;
            const itemCandidates = Array.from(sr.querySelectorAll(`li.ant-pagination-item-${nextPageNum}:not(.ant-pagination-item-active) a, li.ant-pagination-item-${nextPageNum}:not(.ant-pagination-item-active)`))
              .filter(isVisible);
            if (itemCandidates.length > 0) { nextBtn = itemCandidates[0]; break; }

            const nextCandidates = Array.from(sr.querySelectorAll('li.ant-pagination-next:not(.ant-pagination-disabled) a, li.ant-pagination-next:not(.ant-pagination-disabled) button, li.ant-pagination-next:not(.ant-pagination-disabled)'))
              .filter(isVisible);
            if (nextCandidates.length > 0) { nextBtn = nextCandidates[0]; break; }

            const rightBtns = Array.from(sr.querySelectorAll('button, a')).filter(b => {
              if (!isVisible(b) || b.disabled) return false;
              if (b.closest('.ant-tabs-nav, .ant-select, .ant-calendar, .ant-picker')) return false;
              return Boolean(b.querySelector('.anticon-right, span[aria-label="right"], svg[data-icon="right"]'));
            });
            if (rightBtns.length > 0) { nextBtn = rightBtns[0]; break; }

            const tb = getVisibleToolbarButtons(sr);
            if (tb && tb.iconBtns && tb.iconBtns.length >= 2 && isVisible(tb.iconBtns[1])) {
              nextBtn = tb.iconBtns[1];
              break;
            }
          }
          if (!nextBtn && pagTry === 0) await sleep(600);
        }

        if (!nextBtn || nextBtn.disabled) {
          const pagText = cleanText(purchasePane.querySelector('.ant-pagination') || subPane.querySelector('.ant-pagination'));
          errors.push({ label: caseLabel, error: `Dừng ở ${processedIdx}/${totalExpected}: không thấy nút sang trang ${nextPageNum} (pag="${pagText}")` });
          break;
        }
        const nextLi = nextBtn.closest('li');
        if (nextLi && nextLi.classList.contains('ant-pagination-disabled')) break;
        setProgress(`${caseLabel}: Đang sang trang ${nextPageNum} (${processedIdx}/${totalExpected})...`);
        nextBtn.scrollIntoView({ block: 'center' });
        nextBtn.click();
        await sleep(600);
        await waitForLoadingDone(20000);
        // Wait for Ant Design table DOM rows to actually swap to the next page
        for (let pw = 0; pw < 20; pw++) {
          if (window.__gdtFetchCancel) break;
          const spNow = getActiveSubPane(purchasePane) || purchasePane;
          const rowsNow = Array.from(spNow.querySelectorAll('tbody.ant-table-tbody tr.ant-table-row, tbody.ant-table-tbody tr[data-row-key]'))
            .filter(r => r.offsetParent !== null);
          const sigNow = rowsNow.map(r => cleanText(r).slice(0, 80)).join('|');
          if (rowsNow.length > 0 && sigNow !== prevPageSig) break;
          await sleep(300);
        }
        await sleep(500);
      }
    }

    try {
      // Check the ACTIVE Ant Design tab (do NOT use body.innerText because hidden TabPanes still have text!)
      const activeMainTab = Array.from(document.querySelectorAll('.ant-tabs-tab-active'))
        .find(el => cleanText(el).includes('Tra cứu hóa đơn'));
      if (!activeMainTab || !cleanText(activeMainTab).toLowerCase().includes('mua vào')) {
        const purchaseTab = Array.from(document.querySelectorAll('.ant-tabs-tab, div[role="tab"]'))
          .find(el => cleanText(el) === 'Tra cứu hóa đơn điện tử mua vào' && el.offsetParent !== null);
        if (purchaseTab) {
          purchaseTab.click();
          await sleep(800);
          await waitForLoadingDone();
        }
      }
      const verifyActive = Array.from(document.querySelectorAll('.ant-tabs-tab-active'))
        .find(el => cleanText(el).toLowerCase().includes('mua vào'));
      if (!verifyActive) {
        window.__gdtFetchResult = {
          status: 'done',
          payload: {
            ok: false,
            need_login: true,
            error: 'Bạn chưa vào mục "Tra cứu hóa đơn điện tử mua vào". Hãy mở mục Tra cứu -> Tra cứu hóa đơn điện tử mua vào rồi bấm "2. Lấy đủ 3 trường hợp".'
          }
        };
        return;
      }

      const purchasePane = getActivePurchasePane();
      if (!purchasePane) {
        window.__gdtFetchResult = {
          status: 'done',
          payload: {
            ok: false,
            need_login: true,
            error: 'Chưa thấy bảng "Danh sách hóa đơn điện tử mua vào". Hãy bấm vào tab Tra cứu hóa đơn điện tử mua vào rồi bấm "2. Lấy đủ 3 trường hợp".'
          }
        };
        return;
      }

      const results = [];
      const caseCounts = {
        'Đã cấp mã hóa đơn': 0,
        'Cục Thuế đã nhận không mã': 0,
        'Hóa đơn có mã khởi tạo từ máy tính tiền': 0
      };
      const errors = [];
      const failedItems = [];
      const seenKeys = new Set();
      const seenBankKeys = new Set();
      const bankRecords = [];
      const statsSummary = {
        totalChecked: 0,
        checkedByCase: {
          'Đã cấp mã hóa đơn': 0,
          'Cục Thuế đã nhận không mã': 0,
          'Hóa đơn có mã khởi tạo từ máy tính tiền': 0
        },
        replacedCount: 0,
        bankCount: 0,
        bankPreTax: 0,
        bankVat: 0,
        bankPayment: 0
      };

      const casesToRun = [
        { tab: 'Hóa đơn điện tử', option: 'Đã cấp mã hóa đơn', label: 'Đã cấp mã hóa đơn' },
        { tab: 'Hóa đơn điện tử', option: 'Cục Thuế đã nhận không mã', label: 'Cục Thuế đã nhận không mã' },
        { tab: 'Hóa đơn có mã khởi tạo từ máy tính tiền', option: 'Cục Thuế đã nhận hóa đơn có mã khởi tạo từ máy tính tiền', label: 'Hóa đơn có mã khởi tạo từ máy tính tiền' }
      ];

      window.__gdtRateLimited = false;
      if (typeof window.__gdtModalOpensCount !== 'number') {
        window.__gdtModalOpensCount = 0;
      }
      for (let cIdx = 0; cIdx < casesToRun.length; cIdx++) {
        const c = casesToRun[cIdx];
        if (window.__gdtFetchCancel || window.__gdtRateLimited) {
          if (window.__gdtRateLimited) {
            for (let remIdx = cIdx; remIdx < casesToRun.length; remIdx++) {
              const rc = casesToRun[remIdx];
              const remTargets = Array.isArray(retryTargets) && retryTargets.length > 0
                ? retryTargets.filter(t => t.caseLabel === rc.label)
                : null;
              if (Array.isArray(retryTargets) && retryTargets.length > 0 && (!remTargets || remTargets.length === 0)) {
                continue;
              }
              failedItems.push({
                caseLabel: rc.label,
                tab: rc.tab,
                option: rc.option,
                fromDate: fromDateStr,
                toDate: toDateStr,
                page: 1,
                rowIndex: 0,
                invHint: 'Đầu mục',
                isResumePoint: true,
                reason: 'Chưa quét do tạm dừng ở mục trước'
              });
            }
          }
          break;
        }
        const caseTargets = Array.isArray(retryTargets) && retryTargets.length > 0
          ? retryTargets.filter(t => t.caseLabel === c.label)
          : null;
        if (Array.isArray(retryTargets) && retryTargets.length > 0 && (!caseTargets || caseTargets.length === 0)) {
          continue;
        }
        try {
          setProgress(countOnly ? `Kiểm tra tổng Cổng Thuế: ${c.label}...` : `Đang tra cứu (Mua vào): ${c.label}...`);
          const tabs = Array.from(purchasePane.querySelectorAll('.ant-tabs-tab, div[role="tab"], button'));
          const tabEl = tabs.find(t => cleanText(t) === c.tab && t.offsetParent !== null);
          if (tabEl) {
            tabEl.click();
            await sleep(600);
          }

          const dateState = await setDateRangeIfPossible(purchasePane);
          const selectedOk = await selectKetQuaKiemTra(c.option, purchasePane);
          setProgress(`Đã chọn "${c.label}" (ok=${selectedOk}, ngày=${dateState.fromVal}→${dateState.toVal}), bấm Tìm kiếm...`);

          const subPaneBefore = getActiveSubPane(purchasePane) || purchasePane;
          const prevTxtBefore = subPaneBefore.innerText || '';
          const prevTotalMatch = prevTxtBefore.match(/Có\s+\d+\s+kết quả/i);
          const prevFirstRow = subPaneBefore.querySelector('tbody.ant-table-tbody tr.ant-table-row, tbody.ant-table-tbody tr[data-row-key]');
          const prevSig = `${prevTotalMatch ? prevTotalMatch[0] : ''}|${prevFirstRow ? cleanText(prevFirstRow).slice(0, 60) : ''}`;

          const searchBtn = findButtonByText('Tìm kiếm', purchasePane);
          if (searchBtn) {
            searchBtn.click();
            // Wait briefly for GDT spinner to kick in before polling for completion
            for (let sp = 0; sp < 6; sp++) {
              await sleep(200);
              const spinning = Array.from(document.querySelectorAll('.ant-spin-spinning')).some(s => s.offsetParent !== null);
              if (spinning) break;
            }
            await waitForLoadingDone(20000);
          }

          // Wait for "Có N kết quả" to be rendered & refreshed in the active pane
          let totalExpected = null;
          for (let tTry = 0; tTry < 32; tTry++) {
            const subPaneNow = getActiveSubPane(purchasePane) || purchasePane;
            const subTxt = subPaneNow.innerText || '';
            const mSub = subTxt.match(/Có\s+(\d+)\s+kết quả/i);
            const mParent = (!mSub && tTry >= 12) ? (purchasePane.innerText || '').match(/Có\s+(\d+)\s+kết quả/i) : null;
            const mTotal = mSub || mParent;
            if (mTotal) {
              const parsedTotal = parseInt(mTotal[1], 10);
              const visibleRowsNow = Array.from(subPaneNow.querySelectorAll('tbody.ant-table-tbody tr.ant-table-row, tbody.ant-table-tbody tr[data-row-key]'))
                .filter(r => r.offsetParent !== null);
              const firstRowNow = visibleRowsNow[0];
              const sigNow = `${mTotal[0]}|${firstRowNow ? cleanText(firstRowNow).slice(0, 60) : ''}`;
              const changed = sigNow !== prevSig;
              if ((parsedTotal === 0 && tTry >= 10) || (parsedTotal > 0 && visibleRowsNow.length > 0 && (changed || tTry >= 6)) || tTry >= 26) {
                totalExpected = parsedTotal;
                break;
              }
            }
            await sleep(250);
          }

          if (totalExpected === null) {
            setProgress(`${c.label}: Không đọc được tổng số kết quả, bỏ qua để tránh chạy lặp.`);
            errors.push({ label: c.label, error: 'Không đọc được dòng "Có N kết quả" sau khi bấm Tìm kiếm.' });
            continue;
          }

          if (!caseTargets) {
            statsSummary.totalChecked += totalExpected;
            statsSummary.checkedByCase[c.label] = (statsSummary.checkedByCase[c.label] || 0) + totalExpected;
          }

          if (countOnly) {
            caseCounts[c.label] = totalExpected;
            continue;
          }

          setProgress(`${c.label}: Tìm thấy ${totalExpected} kết quả (0/${totalExpected}), bắt đầu mở...`);

          const beforeCount = results.length;
          if (totalExpected > 0) {
            await scrapeCurrentResults(c, results, seenKeys, errors, failedItems, statsSummary, seenBankKeys, bankRecords, purchasePane, totalExpected, caseTargets);
          }
          caseCounts[c.label] = results.length - beforeCount;
        } catch (err) {
          errors.push({ label: c.label, error: String(err.message || err) });
        }
      }

      const caseStats = Object.entries(caseCounts).map(([label, count]) => ({ label, count }));
      window.__gdtFetchResult = {
        status: 'done',
        payload: {
          ok: true,
          results,
          caseStats,
          errors,
          failedItems,
          statsSummary,
          bankRecords,
          rateLimited: Boolean(window.__gdtRateLimited)
        }
      };
    } catch (topErr) {
      window.__gdtFetchResult = {
        status: 'done',
        payload: { ok: false, error: String(topErr.message || topErr) }
      };
    }
  })();

  return 'started';
})(__FROM_DATE__, __TO_DATE__, __RETRY_TARGETS__, __COUNT_ONLY__);
"""


def _format_gdt_date(iso_date_str: str) -> str:
    """Normalize YYYY-MM-DD or ISO timestamp to DD/MM/YYYY."""
    if not iso_date_str:
        return ""
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", str(iso_date_str).strip())
    if m:
        return f"{m.group(3)}/{m.group(2)}/{m.group(1)}"
    return str(iso_date_str).strip()


def _parse_gdt_vat(tsuat: Any, ltsuat: Any = None) -> tuple[str, float | None]:
    if tsuat is not None and str(tsuat).strip() != "":
        try:
            pct = float(tsuat) * 100 if 0 < float(tsuat) < 1 else float(tsuat)
            label = f"{int(pct)}%" if pct.is_integer() else f"{pct}%"
            return (label, pct)
        except (ValueError, TypeError):
            pass
    raw = str(ltsuat or tsuat or "").strip().upper()
    if "KCT" in raw:
        return ("KCT", None)
    if "KKKNT" in raw:
        return ("KKKNT", None)
    m = re.search(r"(\d+(?:\.\d+)?)", raw)
    if m:
        pct = float(m.group(1))
        label = f"{int(pct)}%" if pct.is_integer() else f"{pct}%"
        return (label, pct)
    return ("0%", 0.0)


def convert_gdt_record_to_invoice(record: dict[str, Any]) -> dict[str, Any]:
    """Convert a GDT portal JSON record into the app's standard ParsedInvoice dict."""
    case_label = record.get("case_label", "")
    summary = record.get("summary") or {}
    detail = record.get("detail") or summary

    nbmst = str(detail.get("nbmst") or summary.get("nbmst") or "")
    nbten = str(detail.get("nbten") or summary.get("nbten") or "")
    nbdchi = str(detail.get("nbdchi") or summary.get("nbdchi") or "")

    nmmst = str(detail.get("nmmst") or summary.get("nmmst") or "")
    nmten = str(detail.get("nmten") or summary.get("nmten") or "")
    nmdchi = str(detail.get("nmdchi") or summary.get("nmdchi") or "")

    khmshdon = str(detail.get("khmshdon") or summary.get("khmshdon") or "1")
    khhdon = str(detail.get("khhdon") or summary.get("khhdon") or "")
    shdon = str(detail.get("shdon") or summary.get("shdon") or "")
    tdlap = str(detail.get("tdlap") or summary.get("tdlap") or "")
    inv_date = _format_gdt_date(tdlap)

    htttoan = str(detail.get("thtttoan") or summary.get("thtttoan") or "")
    pm_lower = htttoan.lower()
    if "tm" in pm_lower and "ck" not in pm_lower:
        payment_status = "Tiền mặt"
        default_credit = "1111"
    else:
        payment_status = "Chưa thanh toán"
        default_credit = "331"

    total_before_tax = float(detail.get("tgtcthue") or summary.get("tgtcthue") or 0)
    total_vat = float(detail.get("tgtthue") or summary.get("tgtthue") or 0)
    total_payment = float(detail.get("tgtttbso") or summary.get("tgtttbso") or 0)

    raw_items = detail.get("hdhhdvu") or []
    items: list[dict[str, Any]] = []
    for idx, it in enumerate(raw_items, start=1):
        tchat = str(it.get("tchat") or "1")
        name = str(it.get("ten") or "")
        qty = float(it.get("sluong") or 0)
        price = float(it.get("dgia") or 0)
        amount = float(it.get("thtien") or 0)
        if tchat == "4" and amount == 0 and price == 0:
            continue

        vat_label, vat_rate = _parse_gdt_vat(it.get("tsuat"), it.get("ltsuat"))
        vat_amount = it.get("tthue")
        if vat_amount is None:
            vat_amount = round(amount * (vat_rate / 100.0)) if vat_rate is not None else 0.0
        else:
            vat_amount = float(vat_amount)

        cls = classify_invoice_item(name, str(it.get("mhhdvu") or ""))
        items.append(
            {
                "stt": int(it.get("stt") or idx),
                "tchat": tchat,
                "item_code": str(cls["item_code"]),
                "item_name": name,
                "unit": str(it.get("dvtinh") or ""),
                "quantity": qty,
                "unit_price": price,
                "discount_amount": float(it.get("stckhau") or 0),
                "amount": amount,
                "vat_label": vat_label,
                "vat_rate": vat_rate,
                "vat_amount": vat_amount,
                "is_warehouse": bool(cls["is_warehouse"]),
                "debit_account": str(cls["debit_account"]),
                "credit_account": default_credit,
                "vat_account": "1331",
                "warehouse_code": str(cls["warehouse_code"]),
                "cost_item_code": str(cls["cost_item_code"]),
                "vat_group": str(cls["vat_group"]),
            }
        )

    supplier_code = nbmst if nbmst else ""
    inv_id = f"GDT_{nbmst}_{khhdon}_{shdon}"

    return {
        "id": inv_id,
        "file_name": f"TCT: {case_label}",
        "file_path": "hoadondientu.gdt.gov.vn",
        "source_case": case_label,
        "template_code": khmshdon,
        "invoice_series": khhdon,
        "invoice_number": shdon,
        "invoice_date": inv_date,
        "payment_method_raw": htttoan,
        "currency": str(detail.get("dvtte") or "VND"),
        "exchange_rate": float(detail.get("tgia") or 1),
        "seller_name": nbten,
        "seller_tax_code": nbmst,
        "seller_address": nbdchi,
        "buyer_name": nmten,
        "buyer_tax_code": nmmst,
        "buyer_address": nmdchi,
        "supplier_code": supplier_code,
        "purchase_type": "Mua hàng trong nước không qua kho",
        "payment_status": payment_status,
        "description": f"Mua hàng của {nbten} theo HĐ {khhdon}-{shdon} ngày {inv_date}".strip(),
        "total_before_tax": total_before_tax,
        "total_vat": total_vat,
        "total_payment": total_payment,
        "items": items,
        "warnings": [] if items else ["Hóa đơn chưa tải được chi tiết dòng hàng."],
    }


def build_fetch_js(
    from_date_ddmmyyyy: str,
    to_date_ddmmyyyy: str,
    retry_targets: list[dict[str, Any]] | None = None,
    count_only: bool = False,
) -> str:
    return (
        FETCH_3_CASES_JS
        .replace("__FROM_DATE__", json.dumps(from_date_ddmmyyyy))
        .replace("__TO_DATE__", json.dumps(to_date_ddmmyyyy))
        .replace("__RETRY_TARGETS__", json.dumps(retry_targets))
        .replace("__COUNT_ONLY__", "true" if count_only else "false")
    )


CHECK_GDT_LOGGED_IN_JS = r"""
(function() {
  if (!window.__gdtHookInstalled) {
    window.__gdtHookInstalled = true;
    const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
    XMLHttpRequest.prototype.setRequestHeader = function(name, value) {
      if (name && name.toLowerCase() === 'authorization' && typeof value === 'string' && value.startsWith('Bearer ')) {
        window.__gdtLiveToken = value.slice(7).trim();
      }
      return origSetHeader.apply(this, arguments);
    };
  }

  function isValidJwt(tok) {
    if (!tok || typeof tok !== 'string' || !tok.startsWith('eyJ')) return false;
    const parts = tok.split('.');
    if (parts.length !== 3) return false;
    try {
      let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4 !== 0) b64 += '=';
      const payload = JSON.parse(atob(b64));
      if (payload && payload.exp && (payload.exp * 1000) <= (Date.now() + 5000)) {
        return false;
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  if (isValidJwt(window.__gdtLiveToken)) return true;

  // Poll /auth/session in background (HttpOnly cookie -> live JWT)
  if (!window.__gdtSessionPolling) {
    window.__gdtSessionPolling = true;
    fetch('/auth/session', { credentials: 'same-origin' })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        function findJwt(obj) {
          if (!obj) return null;
          if (typeof obj === 'string') return isValidJwt(obj) ? obj : null;
          if (typeof obj !== 'object') return null;
          for (const k of Object.keys(obj)) {
            const f = findJwt(obj[k]);
            if (f) return f;
          }
          return null;
        }
        const tok = findJwt(data);
        if (tok) window.__gdtLiveToken = tok;
      })
      .catch(() => {})
      .finally(() => {
        setTimeout(() => { window.__gdtSessionPolling = false; }, 1500);
      });
  }

  const storages = [window.localStorage, window.sessionStorage];
  for (const store of storages) {
    if (!store) continue;
    for (let i = 0; i < store.length; i++) {
      const val = store.getItem(store.key(i)) || '';
      if (isValidJwt(val)) return true;
      try {
        const parsed = JSON.parse(val);
        if (parsed && typeof parsed === 'object') {
          for (const k of ['token', 'access_token', 'jwt', 'id_token']) {
            if (isValidJwt(parsed[k])) return true;
          }
        }
      } catch (_) {}
    }
  }
  const cookies = (document.cookie || '').split(';');
  for (const c of cookies) {
    const idx = c.indexOf('=');
    if (idx > -1) {
      const val = decodeURIComponent(c.slice(idx + 1).trim());
      if (isValidJwt(val)) return true;
    }
  }
  return false;
})();
"""

AUTOFILL_GDT_LOGIN_JS = r"""
(function(username, password) {
  // Passively capture live Bearer token from GDT's own XHR requests
  if (!window.__gdtHookInstalled) {
    window.__gdtHookInstalled = true;
    const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
    XMLHttpRequest.prototype.setRequestHeader = function(name, value) {
      if (name && name.toLowerCase() === 'authorization' && typeof value === 'string' && value.startsWith('Bearer ')) {
        window.__gdtLiveToken = value.slice(7).trim();
      }
      return origSetHeader.apply(this, arguments);
    };
  }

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
    // Close announcement modal if present
    const closeBtns = document.querySelectorAll('.ant-modal-close, button[aria-label="Close"]');
    closeBtns.forEach(btn => {
      const modal = btn.closest('.ant-modal-content');
      if (modal && modal.innerText.includes('CỤC THUẾ THÔNG BÁO')) {
        btn.click();
      }
    });

    // Click "Đăng nhập" link in header if login form isn't open yet
    const passInput = document.querySelector('input[type="password"]');
    if (!passInput) {
      const links = Array.from(document.querySelectorAll('a, button, span'));
      const loginBtn = links.find(el => (el.innerText || '').trim() === 'Đăng nhập');
      if (loginBtn) loginBtn.click();
      return;
    }

    const modal = passInput.closest('.ant-modal-content') || document;
    const userInput = modal.querySelector('input[id*="username"], input[placeholder*="Tên đăng nhập"], input[type="text"]');
    if (userInput && passInput) {
      if (username && !userInput.value) setNativeValue(userInput, username);
      if (password && !passInput.value) setNativeValue(passInput, password);
      const captchaInput = modal.querySelector('input[id*="captcha"], input[placeholder*="captcha" i]');
      if (captchaInput) captchaInput.focus();
      clearInterval(timer);
    }
    if (attempts > 35) clearInterval(timer);
  }, 450);
})(__USERNAME__, __PASSWORD__);
"""


def build_gdt_autofill_js(username: str, password: str) -> str:
    return (
        AUTOFILL_GDT_LOGIN_JS
        .replace("__USERNAME__", json.dumps(username))
        .replace("__PASSWORD__", json.dumps(password))
    )
