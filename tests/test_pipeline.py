"""End-to-end test for XML parsing, SQLite mapping store, and MISA Excel export."""

from __future__ import annotations

import sys
import tempfile
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.excel_exporter import export_invoices_to_excel
from backend.mapping_store import MappingStore
from backend.xml_parser import parse_xml_invoice


def main() -> None:
    sample_dir = ROOT / "sample_xml"
    xml_files = sorted(sample_dir.glob("*.xml"))
    assert len(xml_files) == 2, f"Expected 2 sample XMLs, got {len(xml_files)}"

    with tempfile.TemporaryDirectory() as tmpdir:
        db_path = Path(tmpdir) / "test_mappings.db"
        store = MappingStore(db_path=db_path)

        # Save a supplier rule for Sao Viet
        store.save_supplier(
            tax_code="0108123456",
            supplier_code="NCC_SAOVIET",
            supplier_name="CÔNG TY TNHH GIẢI PHÁP CÔNG NGHỆ SAO VIỆT",
            purchase_type="Mua hàng trong nước không qua kho",
            payment_status="Chuyển khoản",
            default_debit_account="6427",
            default_credit_account="1121",
        )

        parsed_list = []
        for xml_file in xml_files:
            inv = parse_xml_invoice(xml_file).to_dict()
            inv = store.apply_mappings_to_invoice(inv)
            parsed_list.append(inv)

        # Verify Sao Viet mapping applied
        sao_viet = next(i for i in parsed_list if i["seller_tax_code"] == "0108123456")
        assert sao_viet["supplier_code"] == "NCC_SAOVIET"
        assert sao_viet["invoice_date"] == "18/12/2026"
        assert sao_viet["total_payment"] == 5724000.0
        assert len(sao_viet["items"]) == 2
        assert sao_viet["items"][0]["vat_amount"] == 280000.0
        assert sao_viet["items"][0]["credit_account"] == "1121"

        # Verify Hong Ha totals
        hong_ha = next(i for i in parsed_list if i["seller_tax_code"] == "0100100216")
        assert hong_ha["invoice_number"] == "0004892"
        assert hong_ha["total_payment"] == 4631000.0

        # Export to Excel and verify workbook structure
        out_xlsx = Path(tmpdir) / "MISA_Test_Export.xlsx"
        export_invoices_to_excel(parsed_list, out_xlsx)
        assert out_xlsx.exists()

        wb = load_workbook(out_xlsx)
        assert "Mua hang trong nuoc" in wb.sheetnames
        assert "Tong_hop_hoa_don" in wb.sheetnames

        ws = wb["Mua hang trong nuoc"]
        assert ws.max_row == 12  # 8 header rows + 4 line items
        assert ws.cell(row=8, column=14).value == "Mã nhà cung cấp"
        assert ws.cell(row=8, column=47).value == "Mã khoản mục chi phí"
        assert ws.cell(row=9, column=14).value == "NCC_SAOVIET"
        assert ws.cell(row=9, column=37).value == 3500000.0
        assert ws.cell(row=9, column=42).value == 280000.0

        ws_sum = wb["Tong_hop_hoa_don"]
        assert ws_sum.max_row == 3  # 1 header + 2 invoices

    print("ALL TESTS PASSED: XML Parser + MappingStore + Excel Exporter verified!")


if __name__ == "__main__":
    main()
