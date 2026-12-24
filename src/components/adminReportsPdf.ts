import jsPDF from 'jspdf';
import type { AdminReportsPayload } from '../services/adminApi';

export type AdminReportTab = 'daily' | 'joined' | 'expired' | 'paid' | 'gst';

export interface AdminPlanGstRow {
  planId: 'FREE_TRIAL' | 'BASIC' | 'PRO' | 'ULTRA_PRO';
  planName: string;
  joinedCount: number;
  expiredCount: number;
  paidCount: number;
  grossRevenue: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  totalGst: number;
}

export interface AdminReportPdfInput {
  tab: AdminReportTab;
  report: AdminReportsPayload;
  fromDate: string;
  toDate: string;
  planFilter: string;
  statusFilter: string;
  methodFilter: string;
  cycleFilter: string;
  searchQuery: string;
  gstRate?: number;
  joinedRows: AdminReportsPayload['joined'];
  expiredRows: AdminReportsPayload['expired'];
  paidRows: AdminReportsPayload['paid'];
  dailyRows: AdminReportsPayload['dailySeries'];
  planGstRows?: AdminPlanGstRow[];
}

interface PdfColumn {
  label: string;
  width: number;
  align?: 'left' | 'right';
}

function pdfMoney(val: number): string {
  return `Rs. ${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function pdfDate(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function sanitizePdfText(value: unknown, maxLen = 40): string {
  const cleaned = String(value ?? '-')
    .replace(/₹/g, 'Rs. ')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '-';
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}...` : cleaned;
}

const TAB_META: Record<AdminReportTab, { title: string; slug: string; accent: [number, number, number] }> = {
  joined: { title: 'Joined Businesses Report', slug: 'joined', accent: [2, 132, 199] },
  expired: { title: 'Expired Subscriptions Report', slug: 'expired', accent: [225, 29, 72] },
  paid: { title: 'Paid Transactions Report', slug: 'paid', accent: [5, 150, 105] },
  daily: { title: 'Date-Wise Summary Report', slug: 'daily-summary', accent: [79, 70, 229] },
  gst: { title: 'Plan-Wise Revenue & GST Report', slug: 'plan-gst-revenue', accent: [124, 58, 237] },
};

export function exportAdminReportPdf(input: AdminReportPdfInput): { filename: string; rowCount: number } {
  const meta = TAB_META[input.tab];
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 297
  const pageHeight = doc.internal.pageSize.getHeight(); // 210
  const marginX = 12;
  const contentWidth = pageWidth - marginX * 2; // 273

  // Columns and rows per active tab (widths sum to 273mm)
  let columns: PdfColumn[] = [];
  let bodyRows: string[][] = [];

  if (input.tab === 'joined') {
    columns = [
      { label: 'Joined', width: 26 },
      { label: 'Business Name', width: 52 },
      { label: 'Owner', width: 38 },
      { label: 'Mobile', width: 30 },
      { label: 'Email', width: 47 },
      { label: 'Plan', width: 28 },
      { label: 'Status', width: 24 },
      { label: 'Total Paid', width: 28, align: 'right' },
    ];
    bodyRows = input.joinedRows.map((r) => [
      pdfDate(r.joinedAt),
      sanitizePdfText(r.businessName, 34),
      sanitizePdfText(r.ownerName, 24),
      sanitizePdfText(r.mobile, 18),
      sanitizePdfText(r.ownerEmail, 30),
      sanitizePdfText(r.planName, 18),
      sanitizePdfText(r.status, 14),
      pdfMoney(r.totalPaidInr),
    ]);
  } else if (input.tab === 'expired') {
    columns = [
      { label: 'Expiry Date', width: 28 },
      { label: 'Business Name', width: 62 },
      { label: 'Owner', width: 45 },
      { label: 'Mobile', width: 34 },
      { label: 'Last Plan', width: 38 },
      { label: 'Overdue', width: 30 },
      { label: 'Past Revenue', width: 36, align: 'right' },
    ];
    bodyRows = input.expiredRows.map((r) => [
      pdfDate(r.expiryDate),
      sanitizePdfText(r.businessName, 40),
      sanitizePdfText(r.ownerName, 28),
      sanitizePdfText(r.mobile, 20),
      sanitizePdfText(r.planName, 24),
      `${r.daysExpired}d ago`,
      pdfMoney(r.totalPaidInr),
    ]);
  } else if (input.tab === 'paid') {
    columns = [
      { label: 'Date', width: 24 },
      { label: 'Receipt / Ref', width: 38 },
      { label: 'Txn ID', width: 36 },
      { label: 'Business Name', width: 52 },
      { label: 'Plan', width: 32 },
      { label: 'Cycle', width: 20 },
      { label: 'Method', width: 35 },
      { label: 'Amount', width: 36, align: 'right' },
    ];
    bodyRows = input.paidRows.map((r) => [
      pdfDate(r.paymentDate),
      sanitizePdfText(r.receiptNumber || r.transactionId, 24),
      sanitizePdfText(r.transactionId, 22),
      sanitizePdfText(r.businessName, 34),
      sanitizePdfText(r.planName, 20),
      sanitizePdfText(r.billingCycle, 12),
      sanitizePdfText(r.method, 22),
      pdfMoney(r.amount),
    ]);
  } else if (input.tab === 'gst') {
    const rate = input.gstRate ?? 18;
    const half = Number((rate / 2).toFixed(2));
    columns = [
      { label: 'Plan', width: 45 },
      { label: 'Joined', width: 22, align: 'right' },
      { label: 'Expired', width: 22, align: 'right' },
      { label: 'Paid Txns', width: 24, align: 'right' },
      { label: 'Gross Revenue', width: 34, align: 'right' },
      { label: 'Taxable Value', width: 34, align: 'right' },
      { label: `CGST (${half}%)`, width: 30, align: 'right' },
      { label: `SGST (${half}%)`, width: 30, align: 'right' },
      { label: `Total GST (${rate}%)`, width: 32, align: 'right' },
    ];
    const rows = input.planGstRows || [];
    bodyRows = rows.map((r) => [
      sanitizePdfText(r.planName, 26),
      String(r.joinedCount),
      String(r.expiredCount),
      String(r.paidCount),
      pdfMoney(r.grossRevenue),
      pdfMoney(r.taxableValue),
      pdfMoney(r.cgst),
      pdfMoney(r.sgst),
      pdfMoney(r.totalGst),
    ]);
    if (rows.length > 0) {
      const sum = rows.reduce(
        (acc, r) => ({
          joined: acc.joined + r.joinedCount,
          expired: acc.expired + r.expiredCount,
          paid: acc.paid + r.paidCount,
          gross: acc.gross + r.grossRevenue,
          taxable: acc.taxable + r.taxableValue,
          cgst: acc.cgst + r.cgst,
          sgst: acc.sgst + r.sgst,
          gst: acc.gst + r.totalGst,
        }),
        { joined: 0, expired: 0, paid: 0, gross: 0, taxable: 0, cgst: 0, sgst: 0, gst: 0 }
      );
      bodyRows.push([
        'TOTAL',
        String(sum.joined),
        String(sum.expired),
        String(sum.paid),
        pdfMoney(sum.gross),
        pdfMoney(sum.taxable),
        pdfMoney(sum.cgst),
        pdfMoney(sum.sgst),
        pdfMoney(sum.gst),
      ]);
    }
  } else {
    columns = [
      { label: 'Date', width: 46 },
      { label: 'Joined', width: 44, align: 'right' },
      { label: 'Expired', width: 44, align: 'right' },
      { label: 'Payments Count', width: 48, align: 'right' },
      { label: 'Collected Revenue', width: 91, align: 'right' },
    ];
    bodyRows = input.dailyRows.map((d) => [
      sanitizePdfText(d.date, 16),
      String(d.joined),
      String(d.expired),
      String(d.paidCount),
      pdfMoney(d.revenueInr),
    ]);
  }

  // Filter summary text
  const rangeText = input.fromDate || input.toDate
    ? `${input.fromDate || 'Start'} to ${input.toDate || 'Today'}`
    : 'All Time';
  const activeFilters: string[] = [`Range: ${rangeText}`, `Plan: ${input.planFilter}`];
  if (input.tab === 'joined' && input.statusFilter !== 'ALL') activeFilters.push(`Status: ${input.statusFilter}`);
  if ((input.tab === 'paid' || input.tab === 'gst') && input.methodFilter !== 'ALL') activeFilters.push(`Method: ${input.methodFilter}`);
  if ((input.tab === 'paid' || input.tab === 'gst') && input.cycleFilter !== 'ALL') activeFilters.push(`Cycle: ${input.cycleFilter}`);
  if (input.tab === 'gst') activeFilters.push(`GST Rate: ${input.gstRate ?? 18}% (Inclusive)`);
  if (input.searchQuery.trim()) activeFilters.push(`Search: "${sanitizePdfText(input.searchQuery, 24)}"`);

  // Header band
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 26, 'F');
  doc.setFillColor(meta.accent[0], meta.accent[1], meta.accent[2]);
  doc.rect(0, 26, pageWidth, 1.8, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('NEXAURA ONE  |  ' + meta.title.toUpperCase(), marginX, 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
  doc.text(activeFilters.join('   •   '), marginX, 19.5);

  doc.setTextColor(148, 163, 184);
  doc.text(`Generated: ${new Date().toLocaleString('en-IN')}`, pageWidth - marginX, 12, { align: 'right' });
  doc.text(`Rows: ${bodyRows.length}`, pageWidth - marginX, 19.5, { align: 'right' });

  // KPI summary row
  const s = input.report.summary;
  const kpis = [
    { label: 'Joined Businesses', value: String(s.joinedCount ?? 0), border: [186, 230, 253] as [number, number, number] },
    { label: 'Expired Subscriptions', value: String(s.expiredCount ?? 0), border: [254, 205, 211] as [number, number, number] },
    { label: 'Paid Transactions', value: String(s.paidCount ?? 0), border: [167, 243, 208] as [number, number, number] },
    { label: 'Collected Revenue', value: pdfMoney(s.totalRevenueInr ?? 0), border: [199, 210, 254] as [number, number, number] },
  ];
  const kpiGap = 4;
  const kpiW = (contentWidth - kpiGap * 3) / 4;
  let y = 33;

  kpis.forEach((k, idx) => {
    const x = marginX + idx * (kpiW + kpiGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(k.border[0], k.border[1], k.border[2]);
    doc.roundedRect(x, y, kpiW, 15, 2, 2, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, x + 3.5, y + 5.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(k.value, x + 3.5, y + 11.8);
  });

  y += 20;

  // Plan breakdown compact line
  if (input.report.planBreakdown?.length) {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(marginX, y, contentWidth, 9, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(51, 65, 85);
    const pbText = input.report.planBreakdown
      .map((pb) => `${pb.planName}: ${pb.joinedCount} joined / ${pb.expiredCount} exp / ${pb.paidCount} paid (${pdfMoney(pb.revenueInr)})`)
      .join('   |   ');
    doc.text(sanitizePdfText(pbText, 195), marginX + 3, y + 5.8);
    y += 13;
  }

  // Table header renderer
  const drawTableHeader = (topY: number) => {
    doc.setFillColor(30, 41, 59);
    doc.rect(marginX, topY, contentWidth, 8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    let x = marginX;
    for (const col of columns) {
      if (col.align === 'right') {
        doc.text(col.label, x + col.width - 2.5, topY + 5.4, { align: 'right' });
      } else {
        doc.text(col.label, x + 2.5, topY + 5.4);
      }
      x += col.width;
    }
  };

  drawTableHeader(y);
  y += 8;

  const rowHeight = 7;
  const bottomLimit = pageHeight - 14;

  if (bodyRows.length === 0) {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.rect(marginX, y, contentWidth, 12, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('No records match the currently selected filters.', pageWidth / 2, y + 7.5, { align: 'center' });
  } else {
    bodyRows.forEach((row, rowIdx) => {
      if (y + rowHeight > bottomLimit) {
        doc.addPage();
        doc.setFillColor(15, 23, 42);
        doc.rect(0, 0, pageWidth, 11, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.text(`NEXAURA ONE  |  ${meta.title} (Continued)`, marginX, 7.2);
        y = 16;
        drawTableHeader(y);
        y += 8;
      }

      if (rowIdx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, y, contentWidth, rowHeight, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.line(marginX, y + rowHeight, marginX + contentWidth, y + rowHeight);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(30, 41, 59);
      let x = marginX;
      columns.forEach((col, colIdx) => {
        const text = row[colIdx] || '-';
        if (col.align === 'right') {
          doc.setFont('helvetica', 'bold');
          doc.text(text, x + col.width - 2.5, y + 4.8, { align: 'right' });
          doc.setFont('helvetica', 'normal');
        } else {
          doc.text(text, x + 2.5, y + 4.8);
        }
        x += col.width;
      });

      y += rowHeight;
    });
  }

  // Footers on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(marginX, pageHeight - 10, pageWidth - marginX, pageHeight - 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text('Nexaura One Admin Console  •  Confidential Business Report', marginX, pageHeight - 5.5);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - marginX, pageHeight - 5.5, { align: 'right' });
  }

  const suffix = `${input.fromDate || 'all'}_to_${input.toDate || 'now'}`;
  const filename = `nexaura-${meta.slug}-report-${suffix}.pdf`;
  doc.save(filename);
  return { filename, rowCount: bodyRows.length };
}
