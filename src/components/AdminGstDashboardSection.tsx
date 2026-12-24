import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Landmark,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  adminApi,
  AdminBusinessGstReportPayload,
  AdminGstDashboardPayload,
  AdminGstFleetClientRow,
} from '../services/adminApi';
import {
  exportAuditorSummaryPdf,
  exportAuditorVerificationExcel,
} from '../../../src/services/gstAuditorExportService';

interface AdminGstDashboardSectionProps {
  onInspectClient: (businessId: string) => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}

function formatInr(val: number): string {
  return `₹${Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const AdminGstDashboardSection: React.FC<AdminGstDashboardSectionProps> = ({
  onInspectClient,
  onToast,
}) => {
  const todayIso = new Date().toISOString().slice(0, 10);
  const firstOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);

  const [startDate, setStartDate] = useState(firstOfMonth);
  const [endDate, setEndDate] = useState(todayIso);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [dashboard, setDashboard] = useState<AdminGstDashboardPayload | null>(null);
  const [loading, setLoading] = useState(false);

  // Category-specific Client GST Report modal/drawer state
  const [selectedClientReport, setSelectedClientReport] = useState<AdminBusinessGstReportPayload | null>(null);
  const [loadingClientReport, setLoadingClientReport] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminApi.getGstDashboard({
        startDate,
        endDate,
        category: selectedCategory,
      });
      setDashboard(data);
    } catch (err: any) {
      onToast('error', err?.message || 'Unable to load GST compliance dashboard.');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, selectedCategory, onToast]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleOpenCategoryReport = async (row: AdminGstFleetClientRow) => {
    setLoadingClientReport(true);
    try {
      const res = await adminApi.getBusinessCategoryGstReport(row.businessId, { startDate, endDate });
      setSelectedClientReport(res);
    } catch (err: any) {
      onToast('error', err?.message || 'Could not load business GST report.');
    } finally {
      setLoadingClientReport(false);
    }
  };

  const handleExportClientExcel = async () => {
    if (!selectedClientReport?.report) return;
    const file = await exportAuditorVerificationExcel(selectedClientReport.report);
    onToast('success', `Downloaded category-tailored Auditor Excel: ${file}`);
  };

  const handleExportClientPdf = async () => {
    if (!selectedClientReport?.report) return;
    const file = await exportAuditorSummaryPdf(selectedClientReport.report);
    onToast('success', `Downloaded Auditor Summary PDF: ${file}`);
  };

  const filteredClients = (dashboard?.clients || []).filter((c) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      c.businessName.toLowerCase().includes(q) ||
      c.ownerName.toLowerCase().includes(q) ||
      c.gstin.toLowerCase().includes(q) ||
      c.categoryLabel.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Header & Period Controls */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Landmark className="h-5 w-5 text-slate-900" />
            <h2 className="text-base font-bold text-slate-900">GST Compliance &amp; Category-Wise Reporting Dashboard</h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Monitors every merchant strictly by their GST Registration Category (Regular, QRMP, Composition, Non-GST, Export, E-Commerce, Service, ISD) and generates category-tailored auditor reports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900"
          />
          <span className="text-slate-400">to</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900"
          />
          <button
            type="button"
            onClick={loadDashboard}
            disabled={loading}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 font-semibold text-white hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Platform GST KPI Cards */}
      {dashboard && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">GST vs Non-GST Merchants</div>
            <div className="mt-1.5 text-lg sm:text-xl font-bold leading-snug text-slate-900">
              {dashboard.summary.gstRegisteredCount} GST · {dashboard.summary.nonGstCount} Non-GST
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {dashboard.summary.validGstinCount} verified 15-digit GSTINs
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">Period Outward Taxable Sales</div>
            <div className="mt-1.5 text-xl font-bold text-slate-900">
              {formatInr(dashboard.summary.totalPlatformTaxableSales)}
            </div>
            <div className="mt-1 text-xs text-slate-500">Across {dashboard.summary.totalBusinesses} businesses</div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">Total Output GST / Cash Payable</div>
            <div className="mt-1.5 text-xl font-bold text-emerald-700">
              {formatInr(dashboard.summary.totalPlatformOutputTax)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Net Cash Est: {formatInr(dashboard.summary.totalPlatformNetCashTax)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">Compliance &amp; Mismatch Alerts</div>
            <div className="mt-1.5 text-xl font-bold text-amber-700">
              {dashboard.summary.totalComplianceIssues}
            </div>
            <div className="mt-1 text-xs text-slate-500">17-point invoice &amp; 3-way recon flags</div>
          </div>
        </div>
      )}

      {/* 8-Category Distribution Filter Bar */}
      {dashboard && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="text-xs font-semibold text-slate-700">Filter by GST Registration Category (All 8 Business Types)</div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedCategory('ALL')}
              className={`h-9 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer ${
                selectedCategory === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              All Categories ({dashboard.summary.totalBusinesses})
            </button>
            {dashboard.categoryBreakdown.map((cat) => (
              <button
                key={cat.category}
                type="button"
                onClick={() => setSelectedCategory(cat.category)}
                className={`h-9 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer ${
                  selectedCategory === cat.category
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {cat.label} ({cat.count})
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Client Compliance Table */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
          <h3 className="text-sm font-bold text-slate-900">
            Client Businesses — Category-Specific GST Status ({filteredClients.length})
          </h3>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search business, owner, GSTIN, category..."
              className="h-9 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-xs text-slate-900 placeholder-slate-400"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Business &amp; Plan</th>
                <th className="px-4 py-3 font-semibold">GST Category &amp; GSTIN</th>
                <th className="px-4 py-3 font-semibold">Applicable Returns</th>
                <th className="px-4 py-3 font-semibold text-right">Period Sales</th>
                <th className="px-4 py-3 font-semibold text-right">Tax / Cash Due</th>
                <th className="px-4 py-3 font-semibold text-right">Audit Score</th>
                <th className="px-4 py-3 font-semibold text-right">Category Report</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredClients.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    No businesses match the current category filter.
                  </td>
                </tr>
              ) : (
                filteredClients.map((c) => (
                  <tr key={c.businessId} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onInspectClient(c.businessId)}
                        className="font-semibold text-slate-900 hover:underline cursor-pointer text-left"
                      >
                        {c.businessName}
                      </button>
                      <div className="text-[11px] text-slate-500">
                        {c.ownerName} · {c.planId.replace(/_/g, ' ')}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-800">{c.categoryLabel}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {c.gstin ? `${c.gstin}${c.gstinValid ? ' (Valid)' : ' (Check)'}` : 'Non-GST'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {c.applicableFormCodes.length === 0
                        ? 'Not Applicable'
                        : c.applicableFormCodes.join(', ')}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap font-medium text-slate-900">
                      {formatInr(c.periodTaxableSales)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap font-semibold text-slate-900">
                      {c.registrationCategory === 'COMPOSITION'
                        ? formatInr(c.compositionTaxPayable)
                        : formatInr(c.periodNetCashTax)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <span
                        className={`font-bold ${
                          c.complianceScorePercent >= 90 ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {c.complianceScorePercent}%
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleOpenCategoryReport(c)}
                        disabled={loadingClientReport}
                        className="h-8 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                      >
                        View Report
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Category-Tailored Client GST Report Modal */}
      {selectedClientReport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <Building2 className="h-5 w-5 text-slate-900" />
                  <h3 className="text-base font-bold text-slate-900">
                    {selectedClientReport.report.profile.legalName} — Category-Tailored GST Report
                  </h3>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Category: <strong className="text-slate-800">{selectedClientReport.report.categoryMeta.label}</strong> ·{' '}
                  GSTIN: <span className="font-mono">{selectedClientReport.report.profile.gstin || 'Non-GST'}</span> ·{' '}
                  Period: {selectedClientReport.report.period.label}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportClientExcel}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-600 cursor-pointer"
                >
                  <FileSpreadsheet className="h-4 w-4" /> Auditor Excel
                </button>
                <button
                  type="button"
                  onClick={handleExportClientPdf}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                >
                  <FileText className="h-4 w-4" /> Auditor PDF
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedClientReport(null)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 cursor-pointer"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Category-Only Summary Strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">Taxable Sales</div>
                <div className="mt-1 text-sm font-bold text-slate-900">
                  {formatInr(selectedClientReport.report.kpis.totalTaxableSales)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">
                  {selectedClientReport.report.profile.registrationCategory === 'COMPOSITION'
                    ? `CMP-08 Tax (${selectedClientReport.report.kpis.compositionRatePercent}%)`
                    : 'Output Tax'}
                </div>
                <div className="mt-1 text-sm font-bold text-slate-900">
                  {formatInr(
                    selectedClientReport.report.profile.registrationCategory === 'COMPOSITION'
                      ? selectedClientReport.report.kpis.compositionTaxPayable
                      : selectedClientReport.report.kpis.totalOutputTax
                  )}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">Eligible ITC</div>
                <div className="mt-1 text-sm font-bold text-emerald-700">
                  {formatInr(selectedClientReport.report.kpis.totalEligibleItc)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">Net Cash Payable</div>
                <div className="mt-1 text-sm font-bold text-slate-900">
                  {formatInr(selectedClientReport.report.kpis.netTotalCashPayable)}
                </div>
              </div>
            </div>

            {/* Applicable Forms Strictly for This Business Category */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Applicable Returns Only ({selectedClientReport.report.applicableForms.length})
              </h4>
              {selectedClientReport.report.applicableForms.length === 0 ? (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                  <CheckCircle2 className="h-4 w-4" />
                  Non-GST Registered business — GST return filings are not applicable. Only Sales &amp; Purchase Registers apply.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 text-xs">
                  {selectedClientReport.report.applicableForms.map((f: any) => (
                    <div key={f.formCode} className="flex flex-wrap items-center justify-between gap-2 p-3">
                      <div>
                        <div className="font-bold text-slate-900">
                          {f.formCode} · {f.frequency} · {f.mandatory ? 'Mandatory' : 'Optional'}
                        </div>
                        <div className="text-slate-500">{f.dueDateRule}</div>
                      </div>
                      {f.summaryTax !== undefined && (
                        <div className="font-bold text-slate-900">{formatInr(f.summaryTax)}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Category-Specific Report Sections */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Included Reports for {selectedClientReport.report.categoryMeta.shortLabel}
              </h4>
              <div className="text-xs text-slate-600">
                {selectedClientReport.tailoredReportKeys.map((k) => k.replace(/_/g, ' ')).join(' · ')}
              </div>
            </div>

            {/* Mismatch & Audit Alerts */}
            {selectedClientReport.report.threeWayMismatches.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-amber-700">
                  Compliance Alerts ({selectedClientReport.report.threeWayMismatches.length})
                </h4>
                {selectedClientReport.report.threeWayMismatches.map((m: any) => (
                  <div key={m.code} className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">{m.title}</div>
                      <div>{m.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
