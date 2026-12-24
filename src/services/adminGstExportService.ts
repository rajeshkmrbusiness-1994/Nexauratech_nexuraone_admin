import jsPDF from 'jspdf';
import * as XLSX from 'xlsx';

const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export type GstAuditorReportPayload = Record<string, any>;

function sanitizeSheetName(raw: string, fallbackIndex: number): string {
  const cleaned = (raw || `Sheet${fallbackIndex + 1}`)
    .replace(/[:\\/?*[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31);
  return cleaned || `Sheet${fallbackIndex + 1}`;
}

function computeColumnWidths(rows: (string | number | boolean | null | undefined)[][]): { wch: number }[] {
  const colMax: number[] = [];
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    row.forEach((cell, idx) => {
      const len = String(cell ?? '').length;
      if (!colMax[idx] || len > colMax[idx]) {
        colMax[idx] = len;
      }
    });
  }
  return colMax.map((w) => ({ wch: Math.min(Math.max(w + 3, 10), 48) }));
}

function buildXlsxBlob(sheets: Array<{ name: string; rows: Array<Array<string | number>> }>): Blob {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  const validSheets = sheets.length > 0 ? sheets : [{ name: 'Report', rows: [['No Data']] }];

  validSheets.forEach((sheet, index) => {
    let sheetName = sanitizeSheetName(sheet.name, index);
    let suffix = 2;
    while (usedNames.has(sheetName.toLowerCase())) {
      sheetName = `${sheetName.slice(0, 27)}_${suffix}`;
      suffix++;
    }
    usedNames.add(sheetName.toLowerCase());

    const safeRows = (sheet.rows || []).map((row) =>
      row.map((cell) => (cell === null || cell === undefined ? '' : cell))
    );
    const ws = XLSX.utils.aoa_to_sheet(safeRows);
    ws['!cols'] = computeColumnWidths(safeRows);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  });

  const arrayBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([arrayBuffer], { type: XLSX_MIME_TYPE });
}

function triggerBrowserDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 1500);
}

/**
 * Exports a complete Category-Tailored Auditor Verification Workbook (.xlsx)
 * (Standalone browser-only implementation for the independent Nexaura Admin repo.)
 */
export async function exportAuditorVerificationExcel(report: GstAuditorReportPayload): Promise<string> {
  const sheets: Array<{ name: string; rows: Array<Array<string | number>> }> = [];

  sheets.push({
    name: 'Auditor Summary',
    rows: [
      ['NEXAURA ONE — GST AUDITOR VERIFICATION PACK'],
      ['Business Name', report.profile.legalName],
      ['GSTIN', report.profile.gstin || 'Unregistered / Non-GST'],
      ['Registration Category', report.categoryMeta.label],
      ['Period', `${report.period.label} (${report.period.startDate} to ${report.period.endDate})`],
      ['Generated At', report.generatedAt],
      ['17-Point Compliance Score', `${report.kpis.complianceScorePercent}%`],
      [],
      ['KEY TAX SUMMARY', 'AMOUNT (INR)'],
      ['Total Outward Taxable Value', report.kpis.totalTaxableSales],
      ['Output CGST', report.kpis.outputCgst],
      ['Output SGST', report.kpis.outputSgst],
      ['Output IGST', report.kpis.outputIgst],
      ['Total Output Tax', report.kpis.totalOutputTax],
      ['Eligible Input Tax Credit (ITC)', report.kpis.totalEligibleItc],
      ['Ineligible ITC (Sec 17(5))', report.kpis.ineligibleItc],
      ['Reverse Charge (RCM) Liability', report.kpis.rcmTaxLiability],
      ['Composition Tax Payable (CMP-08)', report.kpis.compositionTaxPayable],
      ['Net Cash GST Payable (Rule 88A)', report.kpis.netTotalCashPayable],
      ['Closing ITC Carry Forward', report.kpis.closingItcCreditCarryForward],
      [],
      ['APPLICABLE GST RETURNS FOR YOUR CATEGORY', 'FREQUENCY', 'DUE DATE RULE', 'MANDATORY', 'REASON'],
      ...(report.applicableForms || []).map((f: any) => [
        f.formCode,
        f.frequency,
        f.dueDateRule,
        f.mandatory ? 'YES' : 'OPTIONAL',
        f.reason,
      ]),
    ],
  });

  sheets.push({
    name: 'Sales Register',
    rows: [
      ['Invoice No', 'Date', 'Customer Name', 'Customer GSTIN', 'Place of Supply', 'Supply Type', 'RCM', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Grand Total'],
      ...(report.salesRegister || []).map((r: any) => [
        r.invoiceNumber,
        r.date,
        r.customerName,
        r.customerGstin || '-',
        r.placeOfSupply,
        r.supplyType,
        r.reverseCharge,
        r.taxableValue,
        r.cgst,
        r.sgst,
        r.igst,
        r.grandTotal,
      ]),
    ],
  });

  sheets.push({
    name: 'Purchase Register',
    rows: [
      ['Invoice No', 'Date', 'Supplier Name', 'Supplier GSTIN', 'HSN/SAC', 'Taxable Value', 'GST %', 'CGST', 'SGST', 'IGST', 'Total', 'ITC Status'],
      ...(report.purchaseRegister || []).map((p: any) => [
        p.invoiceNumber,
        p.invoiceDate,
        p.supplierName,
        p.supplierGstin || '-',
        p.hsn || '-',
        p.taxableAmount,
        p.gstRate,
        p.cgstAmount,
        p.sgstAmount,
        p.igstAmount,
        p.totalAmount,
        p.itcEligibility,
      ]),
    ],
  });

  if (report.profile.registrationCategory !== 'NON_GST') {
    sheets.push({
      name: 'HSN SAC Summary',
      rows: [
        ['HSN/SAC Code', 'Description', 'UQC', 'Quantity', 'GST Rate %', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Total Value', 'Validation'],
        ...(report.hsnSummary || []).map((h: any) => [
          h.hsn,
          h.description,
          h.uqc,
          h.totalQuantity,
          h.gstRate,
          h.taxableValue,
          h.cgst,
          h.sgst,
          h.igst,
          h.totalValue,
          h.validationNote,
        ]),
      ],
    });

    sheets.push({
      name: 'GST Rate Summary',
      rows: [
        ['GST Slab', 'Invoice Count', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Total Tax'],
        ...(report.gstRateSummary || []).map((s: any) => [
          s.label,
          s.invoiceCount,
          s.taxableValue,
          s.cgst,
          s.sgst,
          s.igst,
          s.totalTax,
        ]),
      ],
    });
  }

  if (report.categoryMeta?.primaryForms?.includes('GSTR-3B')) {
    const s = report.gstr3b.table6_1_setOff;
    sheets.push({
      name: 'GSTR-3B Summary',
      rows: [
        ['GSTR-3B TABLE', 'TAXABLE VALUE', 'IGST', 'CGST', 'SGST'],
        ['3.1(a) Outward Taxable Supplies', report.gstr3b.table3_1_a_taxable.taxable, report.gstr3b.table3_1_a_taxable.igst, report.gstr3b.table3_1_a_taxable.cgst, report.gstr3b.table3_1_a_taxable.sgst],
        ['3.1(b) Zero-Rated / Export Supplies', report.gstr3b.table3_1_b_zeroRated.taxable, report.gstr3b.table3_1_b_zeroRated.igst, 0, 0],
        ['3.1(c) Nil Rated / Exempt Supplies', report.gstr3b.table3_1_c_nilExempt.taxable, 0, 0, 0],
        ['3.1(d) Inward Supplies Liable to RCM', report.gstr3b.table3_1_d_inwardRcm.taxable, report.gstr3b.table3_1_d_inwardRcm.igst, report.gstr3b.table3_1_d_inwardRcm.cgst, report.gstr3b.table3_1_d_inwardRcm.sgst],
        ['4(A) Eligible ITC Available', '', report.gstr3b.table4_eligibleItc.igst, report.gstr3b.table4_eligibleItc.cgst, report.gstr3b.table4_eligibleItc.sgst],
        ['4(D) Ineligible ITC (Sec 17(5))', '', report.gstr3b.table4_ineligible17_5.igst, report.gstr3b.table4_ineligible17_5.cgst, report.gstr3b.table4_ineligible17_5.sgst],
        [],
        ['TABLE 6.1 STATUTORY SET-OFF (RULE 88A)', 'AMOUNT (INR)'],
        ['IGST ITC utilized vs IGST', s.igstUtilizedAgainstIgst],
        ['IGST ITC utilized vs CGST', s.igstUtilizedAgainstCgst],
        ['IGST ITC utilized vs SGST', s.igstUtilizedAgainstSgst],
        ['CGST ITC utilized vs CGST', s.cgstUtilizedAgainstCgst],
        ['CGST ITC utilized vs IGST', s.cgstUtilizedAgainstIgst],
        ['SGST ITC utilized vs SGST', s.sgstUtilizedAgainstSgst],
        ['SGST ITC utilized vs IGST', s.sgstUtilizedAgainstIgst],
        ['Cash Payable — IGST', s.cashIgst],
        ['Cash Payable — CGST', s.cashCgst],
        ['Cash Payable — SGST', s.cashSgst],
        ['TOTAL CASH TAX PAYABLE', s.totalCashPayable],
      ],
    });
  }

  if (report.gstr2bReconciliation?.rows?.length > 0) {
    sheets.push({
      name: 'GSTR-2B Recon',
      rows: [
        ['Status', 'Supplier GSTIN', 'Supplier Name', 'Invoice No', 'Date', 'Books Taxable', 'Books Tax', '2B Taxable', '2B Tax', 'Difference', 'Action'],
        ...report.gstr2bReconciliation.rows.map((r: any) => [
          r.matchStatus,
          r.supplierGstin,
          r.supplierName,
          r.invoiceNumber,
          r.invoiceDate,
          r.booksTaxable,
          r.booksTax,
          r.portalTaxable,
          r.portalTax,
          r.taxDifference,
          r.actionNote,
        ]),
      ],
    });
  }

  const allNotes = [...(report.gstr1?.cdnr || []), ...(report.gstr1?.cdnur || [])];
  if (allNotes.length > 0) {
    sheets.push({
      name: 'Credit Debit Notes',
      rows: [
        ['Note No', 'Date', 'Type', 'Original Invoice', 'Customer', 'GSTIN', 'Reason', 'GSTR-1A', 'Taxable', 'CGST', 'SGST', 'IGST', 'Total'],
        ...allNotes.map((n: any) => [
          n.noteNumber,
          n.noteDate,
          n.noteType,
          n.originalInvoiceNumber,
          n.customerName,
          n.customerGstin || '-',
          n.reason,
          n.amendmentForGstr1A ? 'YES' : 'NO',
          n.taxableValue,
          n.cgst,
          n.sgst,
          n.igst,
          n.totalAmount,
        ]),
      ],
    });
  }

  sheets.push({
    name: 'Invoice Audit',
    rows: [
      ['Invoice No', 'Date', 'Customer', 'Grand Total', 'Severity', 'Passed Checks', 'Issues Found'],
      ...(report.invoiceComplianceAudit?.issues || []).map((iss: any) => [
        iss.invoiceNumber,
        iss.date,
        iss.customerName,
        iss.grandTotal,
        iss.severity,
        `${iss.passedCount}/${iss.totalChecks}`,
        (iss.missingOrInvalidFields || []).join('; '),
      ]),
    ],
  });

  const blob = buildXlsxBlob(sheets);
  const safeName = String(report.profile.legalName || 'Business').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 28);
  const fileName = `Nexaura_GST_Auditor_Pack_${safeName}_${report.period.returnPeriod}.xlsx`;
  triggerBrowserDownload(blob, fileName);
  return fileName;
}

/**
 * Exports an Auditor-Ready Verification Summary PDF directly from the browser.
 */
export async function exportAuditorSummaryPdf(report: GstAuditorReportPayload): Promise<string> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = 16;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 210, 32, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('GST AUDITOR VERIFICATION & FILING SUMMARY', 14, 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`${report.profile.legalName}  |  GSTIN: ${report.profile.gstin || 'Non-GST'}`, 14, 21);
  doc.text(
    `Category: ${report.categoryMeta.label}  |  Period: ${report.period.label} (${report.period.startDate} to ${report.period.endDate})`,
    14,
    27
  );

  y = 42;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('1. Executive Tax Summary (INR)', 14, y);
  y += 6;

  const summaryRows: Array<[string, string]> = [
    ['Total Sales Invoices (Active)', String(report.kpis.totalInvoices)],
    ['Total Outward Taxable Value', `Rs. ${Number(report.kpis.totalTaxableSales || 0).toFixed(2)}`],
    [
      'Total Output GST (CGST / SGST / IGST)',
      `Rs. ${Number(report.kpis.totalOutputTax || 0).toFixed(2)} (${Number(report.kpis.outputCgst || 0).toFixed(2)} / ${Number(report.kpis.outputSgst || 0).toFixed(2)} / ${Number(report.kpis.outputIgst || 0).toFixed(2)})`,
    ],
    ['Total Purchase Bills Recorded', `${report.kpis.totalPurchases} (Taxable Rs. ${Number(report.kpis.totalPurchaseTaxable || 0).toFixed(2)})`],
    ['Eligible Input Tax Credit (ITC)', `Rs. ${Number(report.kpis.totalEligibleItc || 0).toFixed(2)}`],
    ['Ineligible ITC (Sec 17(5))', `Rs. ${Number(report.kpis.ineligibleItc || 0).toFixed(2)}`],
    ['Composition Tax (CMP-08)', `Rs. ${Number(report.kpis.compositionTaxPayable || 0).toFixed(2)} (${report.kpis.compositionRatePercent}%)`],
    ['Net Cash Tax Payable (Rule 88A Set-Off)', `Rs. ${Number(report.kpis.netTotalCashPayable || 0).toFixed(2)}`],
    ['Closing ITC Credit Balance', `Rs. ${Number(report.kpis.closingItcCreditCarryForward || 0).toFixed(2)}`],
    ['17-Point Invoice Compliance Score', `${report.kpis.complianceScorePercent}% (${report.invoiceComplianceAudit?.issuesCount || 0} issues)`],
  ];

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  for (const [k, v] of summaryRows) {
    doc.setDrawColor(226, 232, 240);
    doc.line(14, y + 2, 196, y + 2);
    doc.text(k, 16, y);
    doc.setFont('helvetica', 'bold');
    doc.text(v, 194, y, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    y += 7;
  }

  y += 5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('2. Applicable GST Returns for This Business Category', 14, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const forms = report.applicableForms || [];
  if (forms.length === 0) {
    doc.text('No GST returns required for Non-GST registered businesses below statutory threshold.', 16, y);
    y += 7;
  } else {
    for (const f of forms) {
      if (y > 265) {
        doc.addPage();
        y = 20;
      }
      doc.setFont('helvetica', 'bold');
      doc.text(`${f.formCode} (${f.frequency}) — ${f.mandatory ? 'Mandatory' : 'Optional'}`, 16, y);
      doc.setFont('helvetica', 'normal');
      y += 4.5;
      doc.setTextColor(71, 85, 105);
      doc.text(`Due: ${f.dueDateRule}`, 18, y);
      doc.setTextColor(15, 23, 42);
      y += 6;
    }
  }

  y += 4;
  if (y > 240) {
    doc.addPage();
    y = 20;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('3. GST Rate Slab Breakdown', 14, y);
  y += 6;
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  for (const s of report.gstRateSummary || []) {
    if (s.taxableValue <= 0 && s.invoiceCount === 0) continue;
    doc.text(
      `${s.label}: ${s.invoiceCount} bills | Taxable Rs. ${Number(s.taxableValue || 0).toFixed(2)} | CGST Rs. ${Number(s.cgst || 0).toFixed(2)} | SGST Rs. ${Number(s.sgst || 0).toFixed(2)} | IGST Rs. ${Number(s.igst || 0).toFixed(2)}`,
      16,
      y
    );
    y += 6;
  }

  y += 8;
  if (y > 255) {
    doc.addPage();
    y = 20;
  }
  doc.setDrawColor(148, 163, 184);
  doc.rect(14, y, 182, 26);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('AUDITOR / CA VERIFICATION SIGN-OFF (FOR GST PORTAL FILING)', 18, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Auditor Name: ${report.profile.auditorName || '______________________________'}`, 18, y + 13);
  doc.text('Verified Date: __________________   Signature & Seal: _____________________', 18, y + 21);

  const blob = doc.output('blob');
  const safeName = String(report.profile.legalName || 'Business').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 28);
  const fileName = `Nexaura_GST_Auditor_Summary_${safeName}_${report.period.returnPeriod}.pdf`;
  triggerBrowserDownload(blob, fileName);
  return fileName;
}
