import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Download,
  RefreshCw,
  UserPlus,
  Ban,
  IndianRupee,
  TrendingUp,
  Search,
  X,
  FileText,
} from 'lucide-react';
import {
  adminApi,
  AdminPlanId,
  AdminReportsPayload,
} from '../services/adminApi';
import {
  paginateRows,
  SortableTh,
  sortRows,
  TablePagination,
  useTableSort,
} from './AdminTableControls';
import {
  AdminPlanGstRow,
  exportAdminReportPdf,
} from './adminReportsPdf';

interface AdminReportsSectionProps {
  onInspectClient: (businessId: string) => void;
  onToast: (kind: 'success' | 'error', text: string) => void;
}

type ReportTab = 'daily' | 'joined' | 'expired' | 'paid' | 'gst';
type DatePreset = 'today' | '7d' | '30d' | 'this_month' | 'all' | 'custom';

function round2(val: number): number {
  return Math.round((Number(val) || 0) * 100) / 100;
}

function calcInclusiveGst(grossAmount: number, gstRatePercent: number) {
  const gross = round2(grossAmount);
  if (gstRatePercent <= 0 || gross <= 0) {
    return { gross, taxableValue: gross, cgst: 0, sgst: 0, totalGst: 0 };
  }
  const taxableValue = round2(gross / (1 + gstRatePercent / 100));
  const totalGst = round2(gross - taxableValue);
  const cgst = round2(totalGst / 2);
  const sgst = round2(totalGst - cgst);
  return { gross, taxableValue, cgst, sgst, totalGst };
}

function formatInr(val: number): string {
  return `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function isoDateOffset(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function startOfThisMonthIso(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

function csvCell(val: string | number | null | undefined): string {
  const str = String(val ?? '');
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const lines = [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const PLAN_STYLE: Record<AdminPlanId, string> = {
  FREE_TRIAL: 'bg-amber-50 text-amber-800 border-amber-200',
  BASIC: 'bg-sky-50 text-sky-800 border-sky-200',
  PRO: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  ULTRA_PRO: 'bg-emerald-50 text-emerald-800 border-emerald-200',
};

export const AdminReportsSection: React.FC<AdminReportsSectionProps> = ({
  onInspectClient,
  onToast,
}) => {
  const [preset, setPreset] = useState<DatePreset>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [planFilter, setPlanFilter] = useState<'ALL' | AdminPlanId>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [methodFilter, setMethodFilter] = useState<string>('ALL');
  const [cycleFilter, setCycleFilter] = useState<string>('ALL');
  const [activeTab, setActiveTab] = useState<ReportTab>('gst');
  const [gstRate, setGstRate] = useState<number>(18);
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const joinedSort = useTableSort<'joinedAt' | 'businessName' | 'mobile' | 'planName' | 'status' | 'totalPaidInr'>('joinedAt', 'desc');
  const expiredSort = useTableSort<'expiryDate' | 'businessName' | 'mobile' | 'planName' | 'daysExpired' | 'totalPaidInr'>('expiryDate', 'desc');
  const paidSort = useTableSort<'paymentDate' | 'receiptNumber' | 'businessName' | 'planName' | 'method' | 'amount'>('paymentDate', 'desc');
  const dailySort = useTableSort<'date' | 'joined' | 'expired' | 'paidCount' | 'revenueInr'>('date', 'desc');
  const gstSort = useTableSort<'planName' | 'joinedCount' | 'expiredCount' | 'paidCount' | 'grossRevenue' | 'taxableValue' | 'cgst' | 'sgst' | 'totalGst'>('grossRevenue', 'desc');

  const [report, setReport] = useState<AdminReportsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applyPreset = (next: DatePreset) => {
    setPreset(next);
    setPage(1);
    const today = isoDateOffset(0);
    if (next === 'today') {
      setFromDate(today);
      setToDate(today);
    } else if (next === '7d') {
      setFromDate(isoDateOffset(-6));
      setToDate(today);
    } else if (next === '30d') {
      setFromDate(isoDateOffset(-29));
      setToDate(today);
    } else if (next === 'this_month') {
      setFromDate(startOfThisMonthIso());
      setToDate(today);
    } else if (next === 'all') {
      setFromDate('');
      setToDate('');
    }
  };

  const clearAllFilters = () => {
    setPreset('all');
    setFromDate('');
    setToDate('');
    setPlanFilter('ALL');
    setStatusFilter('ALL');
    setMethodFilter('ALL');
    setCycleFilter('ALL');
    setSearchQuery('');
    setPage(1);
  };

  const hasActiveFilters =
    Boolean(fromDate || toDate || searchQuery.trim()) ||
    planFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    methodFilter !== 'ALL' ||
    cycleFilter !== 'ALL';

  const fetchReport = useCallback(async () => {
    if (fromDate && toDate && fromDate > toDate) {
      setError('"From" date cannot be after "To" date.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await adminApi.getReports({
        from: fromDate || undefined,
        to: toDate || undefined,
        plan: planFilter,
      });
      setReport(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to load reports.');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, planFilter]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  useEffect(() => {
    setPage(1);
  }, [activeTab, searchQuery, planFilter, statusFilter, methodFilter, cycleFilter]);

  const q = searchQuery.trim().toLowerCase();

  const paymentMethods = useMemo(() => {
    const set = new Set<string>();
    for (const p of report?.paid || []) {
      if (p.method) set.add(p.method);
    }
    return Array.from(set).sort();
  }, [report]);

  const sortedJoined = useMemo(() => {
    const filtered = (report?.joined || []).filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.businessName.toLowerCase().includes(q) ||
        r.ownerName.toLowerCase().includes(q) ||
        r.mobile.toLowerCase().includes(q) ||
        r.ownerEmail.toLowerCase().includes(q) ||
        r.planName.toLowerCase().includes(q)
      );
    });
    return sortRows(filtered, joinedSort.sortKey, joinedSort.sortDir, (r, k) => r[k]);
  }, [report, q, statusFilter, joinedSort.sortKey, joinedSort.sortDir]);

  const sortedExpired = useMemo(() => {
    const filtered = (report?.expired || []).filter((r) => {
      if (!q) return true;
      return (
        r.businessName.toLowerCase().includes(q) ||
        r.ownerName.toLowerCase().includes(q) ||
        r.mobile.toLowerCase().includes(q) ||
        r.planName.toLowerCase().includes(q)
      );
    });
    return sortRows(filtered, expiredSort.sortKey, expiredSort.sortDir, (r, k) => r[k]);
  }, [report, q, expiredSort.sortKey, expiredSort.sortDir]);

  const sortedPaid = useMemo(() => {
    const filtered = (report?.paid || []).filter((r) => {
      if (methodFilter !== 'ALL' && r.method !== methodFilter) return false;
      if (cycleFilter !== 'ALL' && r.billingCycle.toLowerCase() !== cycleFilter.toLowerCase()) return false;
      if (!q) return true;
      return (
        r.businessName.toLowerCase().includes(q) ||
        r.ownerName.toLowerCase().includes(q) ||
        r.receiptNumber.toLowerCase().includes(q) ||
        r.transactionId.toLowerCase().includes(q) ||
        r.method.toLowerCase().includes(q)
      );
    });
    return sortRows(filtered, paidSort.sortKey, paidSort.sortDir, (r, k) => r[k]);
  }, [report, q, methodFilter, cycleFilter, paidSort.sortKey, paidSort.sortDir]);

  const sortedDaily = useMemo(() => {
    const filtered = (report?.dailySeries || []).filter((d) => {
      if (!q) return true;
      return d.date.includes(q);
    });
    return sortRows(filtered, dailySort.sortKey, dailySort.sortDir, (d, k) => d[k]);
  }, [report, q, dailySort.sortKey, dailySort.sortDir]);

  const joinedPage = useMemo(() => paginateRows(sortedJoined, page, pageSize), [sortedJoined, page, pageSize]);
  const expiredPage = useMemo(() => paginateRows(sortedExpired, page, pageSize), [sortedExpired, page, pageSize]);
  const paidPage = useMemo(() => paginateRows(sortedPaid, page, pageSize), [sortedPaid, page, pageSize]);
  const dailyPage = useMemo(() => paginateRows(sortedDaily, page, pageSize), [sortedDaily, page, pageSize]);

  // Plan-wise Revenue & GST calculation respecting date range, plan, method, cycle, search & GST rate
  const planGstRows = useMemo<AdminPlanGstRow[]>(() => {
    const planOrder: Array<{ id: AdminPlanId; name: string }> = [
      { id: 'FREE_TRIAL', name: '14-Day Free Trial' },
      { id: 'BASIC', name: 'Basic Plan' },
      { id: 'PRO', name: 'Pro Plan' },
      { id: 'ULTRA_PRO', name: 'Ultra Pro Plan' },
    ];
    const buckets = new Map<AdminPlanId, { planName: string; joinedCount: number; expiredCount: number; paidCount: number; grossRevenue: number }>();
    for (const p of planOrder) {
      if (planFilter !== 'ALL' && planFilter !== p.id) continue;
      buckets.set(p.id, { planName: p.name, joinedCount: 0, expiredCount: 0, paidCount: 0, grossRevenue: 0 });
    }
    for (const r of sortedJoined) {
      const b = buckets.get(r.planId);
      if (b) b.joinedCount += 1;
    }
    for (const r of sortedExpired) {
      const b = buckets.get(r.planId);
      if (b) b.expiredCount += 1;
    }
    for (const r of sortedPaid) {
      const b = buckets.get(r.planId);
      if (b) {
        b.paidCount += 1;
        b.grossRevenue = round2(b.grossRevenue + Number(r.amount || 0));
      }
    }
    const rows: AdminPlanGstRow[] = Array.from(buckets.entries())
      .map(([planId, b]) => {
        const g = calcInclusiveGst(b.grossRevenue, gstRate);
        return {
          planId,
          planName: b.planName,
          joinedCount: b.joinedCount,
          expiredCount: b.expiredCount,
          paidCount: b.paidCount,
          grossRevenue: g.gross,
          taxableValue: g.taxableValue,
          cgst: g.cgst,
          sgst: g.sgst,
          totalGst: g.totalGst,
        };
      });
    return sortRows(rows, gstSort.sortKey, gstSort.sortDir, (r, k) => r[k]);
  }, [planFilter, sortedJoined, sortedExpired, sortedPaid, gstRate, gstSort.sortKey, gstSort.sortDir]);

  const gstTotals = useMemo(() => {
    return planGstRows.reduce(
      (acc, r) => ({
        joinedCount: acc.joinedCount + r.joinedCount,
        expiredCount: acc.expiredCount + r.expiredCount,
        paidCount: acc.paidCount + r.paidCount,
        grossRevenue: round2(acc.grossRevenue + r.grossRevenue),
        taxableValue: round2(acc.taxableValue + r.taxableValue),
        cgst: round2(acc.cgst + r.cgst),
        sgst: round2(acc.sgst + r.sgst),
        totalGst: round2(acc.totalGst + r.totalGst),
      }),
      { joinedCount: 0, expiredCount: 0, paidCount: 0, grossRevenue: 0, taxableValue: 0, cgst: 0, sgst: 0, totalGst: 0 }
    );
  }, [planGstRows]);

  const halfGstRate = round2(gstRate / 2);

  const handleExportCsv = () => {
    if (!report) return;
    const suffix = `${fromDate || 'all'}_to_${toDate || 'now'}`;
    if (activeTab === 'joined') {
      downloadCsv(
        `nexaura-joined-report-${suffix}.csv`,
        ['Joined Date', 'Business Name', 'Owner', 'Mobile', 'Email', 'Plan', 'Status', 'Expiry Date', 'Total Paid (INR)'],
        sortedJoined.map((r) => [
          r.dateKey, r.businessName, r.ownerName, r.mobile, r.ownerEmail, r.planName, r.status, formatDate(r.expiryDate), r.totalPaidInr,
        ])
      );
      onToast('success', `Exported ${sortedJoined.length} joined record(s) to CSV.`);
    } else if (activeTab === 'expired') {
      downloadCsv(
        `nexaura-expired-report-${suffix}.csv`,
        ['Expiry Date', 'Business Name', 'Owner', 'Mobile', 'Plan', 'Days Expired', 'Total Paid (INR)'],
        sortedExpired.map((r) => [
          r.dateKey, r.businessName, r.ownerName, r.mobile, r.planName, r.daysExpired, r.totalPaidInr,
        ])
      );
      onToast('success', `Exported ${sortedExpired.length} expired record(s) to CSV.`);
    } else if (activeTab === 'paid') {
      downloadCsv(
        `nexaura-paid-report-${suffix}.csv`,
        ['Payment Date', 'Receipt #', 'Transaction ID', 'Business Name', 'Owner', 'Plan', 'Cycle', 'Method', 'Amount (INR)'],
        sortedPaid.map((r) => [
          r.dateKey, r.receiptNumber, r.transactionId, r.businessName, r.ownerName, r.planName, r.billingCycle, r.method, r.amount,
        ])
      );
      onToast('success', `Exported ${sortedPaid.length} payment record(s) to CSV.`);
    } else if (activeTab === 'gst') {
      downloadCsv(
        `nexaura-plan-gst-report-${suffix}.csv`,
        [
          'Plan',
          'Clients Joined',
          'Expired',
          'Paid Transactions',
          'Gross Revenue Incl GST (INR)',
          'Taxable Value (INR)',
          `CGST ${halfGstRate}% (INR)`,
          `SGST ${halfGstRate}% (INR)`,
          `Total GST ${gstRate}% (INR)`,
        ],
        [
          ...planGstRows.map((r) => [
            r.planName,
            r.joinedCount,
            r.expiredCount,
            r.paidCount,
            r.grossRevenue,
            r.taxableValue,
            r.cgst,
            r.sgst,
            r.totalGst,
          ]),
          [
            'TOTAL',
            gstTotals.joinedCount,
            gstTotals.expiredCount,
            gstTotals.paidCount,
            gstTotals.grossRevenue,
            gstTotals.taxableValue,
            gstTotals.cgst,
            gstTotals.sgst,
            gstTotals.totalGst,
          ],
        ]
      );
      onToast('success', `Exported Plan & GST Revenue report (${planGstRows.length} plans) to CSV.`);
    } else {
      downloadCsv(
        `nexaura-daily-summary-${suffix}.csv`,
        ['Date', 'Joined', 'Expired', 'Payments Count', 'Revenue (INR)'],
        sortedDaily.map((d) => [d.date, d.joined, d.expired, d.paidCount, d.revenueInr])
      );
      onToast('success', `Exported ${sortedDaily.length} daily summary row(s) to CSV.`);
    }
  };

  const handleExportPdf = () => {
    if (!report) return;
    try {
      const result = exportAdminReportPdf({
        tab: activeTab,
        report,
        fromDate,
        toDate,
        planFilter,
        statusFilter,
        methodFilter,
        cycleFilter,
        searchQuery,
        gstRate,
        joinedRows: sortedJoined,
        expiredRows: sortedExpired,
        paidRows: sortedPaid,
        dailyRows: sortedDaily,
        planGstRows,
      });
      onToast('success', `Downloaded PDF (${result.rowCount} row(s)): ${result.filename}`);
    } catch (err: any) {
      onToast('error', err?.message || 'Unable to generate PDF report.');
    }
  };

  const maxDailyCount = useMemo(() => {
    const list = report?.dailySeries || [];
    return Math.max(1, ...list.map((d) => Math.max(d.joined, d.expired, d.paidCount)));
  }, [report]);

  const summary = report?.summary;

  return (
    <div className="space-y-6">
      {/* Filter Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 mr-1">
              <Calendar className="h-3.5 w-3.5" />
              Range:
            </span>
            {(
              [
                ['today', 'Today'],
                ['7d', 'Last 7d'],
                ['30d', 'Last 30d'],
                ['this_month', 'This Month'],
                ['all', 'All Time'],
              ] as Array<[DatePreset, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => applyPreset(id)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  preset === id
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 whitespace-nowrap"
              >
                <X className="h-3.5 w-3.5" />
                Clear Filters
              </button>
            )}
            <button
              type="button"
              onClick={fetchReport}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!report}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={!report}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5" />
              Download PDF
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              From Date
            </label>
            <input
              type="date"
              aria-label="From Date"
              value={fromDate}
              onChange={(e) => {
                setPreset('custom');
                setFromDate(e.target.value);
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-slate-900 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              To Date
            </label>
            <input
              type="date"
              aria-label="To Date"
              value={toDate}
              onChange={(e) => {
                setPreset('custom');
                setToDate(e.target.value);
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-slate-900 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Plan Filter
            </label>
            <select
              aria-label="Plan Filter"
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value as 'ALL' | AdminPlanId)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium focus:border-slate-900 focus:outline-none"
            >
              <option value="ALL">All Plans</option>
              <option value="FREE_TRIAL">14-Day Free Trial</option>
              <option value="BASIC">Basic Plan</option>
              <option value="PRO">Pro Plan</option>
              <option value="ULTRA_PRO">Ultra Pro Plan</option>
            </select>
          </div>

          {activeTab === 'paid' || activeTab === 'gst' ? (
            <>
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Method
                </label>
                <select
                  aria-label="Payment method filter"
                  value={methodFilter}
                  onChange={(e) => setMethodFilter(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium focus:border-slate-900 focus:outline-none"
                >
                  <option value="ALL">All Methods</option>
                  {paymentMethods.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Cycle
                </label>
                <select
                  aria-label="Billing cycle filter"
                  value={cycleFilter}
                  onChange={(e) => setCycleFilter(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium focus:border-slate-900 focus:outline-none"
                >
                  <option value="ALL">All Cycles</option>
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </div>
            </>
          ) : (
            <div className="lg:col-span-2">
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Status Filter
              </label>
              <select
                aria-label="Subscription status filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                disabled={activeTab !== 'joined'}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium focus:border-slate-900 focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
              >
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="TRIAL">Trial</option>
                <option value="EXPIRING_SOON">Expiring Soon</option>
                <option value="EXPIRED">Expired</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>
          )}

          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Search Records
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Business, owner, receipt..."
                className="w-full rounded-lg border border-slate-300 py-2 pl-8 pr-3 text-xs focus:border-slate-900 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-800">
            {error}
          </div>
        )}
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-sky-800">Joined Businesses</span>
            <UserPlus className="h-4 w-4 text-sky-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {summary?.joinedCount ?? 0}
          </div>
          <div className="mt-1 text-xs text-slate-500">New signups in selected range</div>
        </div>

        <div className="rounded-xl border border-rose-200 bg-gradient-to-br from-rose-50 to-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-rose-800">Expired Subscriptions</span>
            <Ban className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {summary?.expiredCount ?? 0}
          </div>
          <div className="mt-1 text-xs text-slate-500">Need renewal follow-up</div>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-800">Paid Transactions</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {summary?.paidCount ?? 0}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {summary?.paidBusinessesCount ?? 0} unique paying client(s)
          </div>
        </div>

        <div className="rounded-xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-indigo-800">Collected Revenue</span>
            <IndianRupee className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatInr(summary?.totalRevenueInr ?? 0)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            GST ({gstRate}% incl.): {formatInr(calcInclusiveGst(summary?.totalRevenueInr ?? 0, gstRate).totalGst)} · Avg {formatInr(summary?.avgTicketInr ?? 0)}
          </div>
        </div>
      </div>

      {/* Plan Breakdown Strip */}
      {report && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {report.planBreakdown.map((pb) => (
            <div key={pb.planId} className={`rounded-xl border p-4 ${PLAN_STYLE[pb.planId]}`}>
              <div className="text-xs font-bold">{pb.planName}</div>
              <div className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
                <div>
                  <div className="opacity-70">Joined</div>
                  <div className="font-mono text-sm font-bold tabular-nums">{pb.joinedCount}</div>
                </div>
                <div>
                  <div className="opacity-70">Expired</div>
                  <div className="font-mono text-sm font-bold tabular-nums">{pb.expiredCount}</div>
                </div>
                <div>
                  <div className="opacity-70">Paid</div>
                  <div className="font-mono text-sm font-bold tabular-nums">{pb.paidCount}</div>
                </div>
              </div>
              <div className="mt-2 border-t border-current/15 pt-1.5 font-mono text-xs font-semibold tabular-nums">
                Revenue: {formatInr(pb.revenueInr)}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Report Tabs + Sortable Data Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1">
            {(
              [
                ['gst', `Plan & GST Revenue (${planGstRows.length})`],
                ['joined', `Joined (${sortedJoined.length})`],
                ['expired', `Expired (${sortedExpired.length})`],
                ['paid', `Paid (${sortedPaid.length})`],
                ['daily', `Date-Wise Summary (${sortedDaily.length})`],
              ] as Array<[ReportTab, string]>
            ).map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeTab === tab
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="text-[11px] font-medium text-slate-500">
            Click any column header to sort · {fromDate || toDate ? `${fromDate || 'start'} → ${toDate || 'today'}` : 'All dates'}
          </div>
        </div>

        {/* PLAN-WISE REVENUE & GST TAB */}
        {activeTab === 'gst' && (
          <div className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900">Plan-Wise Client, Revenue &amp; GST Summary</h4>
                <p className="text-xs text-slate-500">
                  Inclusive GST breakup computed live from filtered payments ({fromDate || toDate ? `${fromDate || 'start'} → ${toDate || 'today'}` : 'All Time'} · Plan: {planFilter}).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="admin-gst-rate" className="text-xs font-semibold text-slate-600">
                  GST Rate:
                </label>
                <select
                  id="admin-gst-rate"
                  aria-label="GST Rate"
                  value={gstRate}
                  onChange={(e) => setGstRate(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-slate-900 focus:outline-none"
                >
                  <option value={18}>18% Inclusive (Standard)</option>
                  <option value={12}>12% Inclusive</option>
                  <option value={5}>5% Inclusive</option>
                  <option value={0}>0% (GST Exempt)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4">
                <div className="text-[11px] font-semibold text-sky-800">Clients Added</div>
                <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">{gstTotals.joinedCount}</div>
                <div className="mt-0.5 text-[11px] text-slate-500">{gstTotals.paidCount} paid txn(s) · {gstTotals.expiredCount} expired</div>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                <div className="text-[11px] font-semibold text-emerald-800">Gross Revenue (Incl. GST)</div>
                <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">{formatInr(gstTotals.grossRevenue)}</div>
                <div className="mt-0.5 text-[11px] text-slate-500">Total collected in selected filter</div>
              </div>
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4">
                <div className="text-[11px] font-semibold text-indigo-800">Taxable Value (Net Base)</div>
                <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">{formatInr(gstTotals.taxableValue)}</div>
                <div className="mt-0.5 text-[11px] text-slate-500">Revenue excluding {gstRate}% GST</div>
              </div>
              <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-4">
                <div className="text-[11px] font-semibold text-violet-800">Total GST ({gstRate}%)</div>
                <div className="mt-1 font-mono text-xl font-bold text-violet-900 tabular-nums">{formatInr(gstTotals.totalGst)}</div>
                <div className="mt-0.5 font-mono text-[11px] text-violet-700">
                  CGST {formatInr(gstTotals.cgst)} + SGST {formatInr(gstTotals.sgst)}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/70">
                  <tr>
                    <SortableTh label="Plan" sortKey="planName" activeKey={gstSort.sortKey} direction={gstSort.sortDir} onSort={gstSort.toggleSort} />
                    <SortableTh label="Clients Joined" sortKey="joinedCount" activeKey={gstSort.sortKey} direction={gstSort.sortDir} onSort={gstSort.toggleSort} align="right" />
                    <SortableTh label="Expired" sortKey="expiredCount" activeKey={gstSort.sortKey} direction={gstSort.sortDir} onSort={gstSort.toggleSort} align="right" />
                    <SortableTh label="Paid Txns" sortKey="paidCount" activeKey={gstSort.sortKey} direction={gstSort.sortDir} onSort={gstSort.toggleSort} align="right" />
                    <SortableTh label="Gross Revenue" sortKey="grossRevenue" activeKey={gstSort.sortKey} direction={gstSort.sortDir} onSort={gstSort.toggleSort} align="right" />
                    <SortableTh label="Taxable Value" sortKey="taxableValue" activeKey={gstSort.sortKey} direction={gstSort.sortDir} onSort={gstSort.toggleSort} align="right" />
                    <SortableTh label={`CGST (${halfGstRate}%)`} sortKey="cgst" activeKey={gstSort.sortKey} direction={gstSort.sortDir} onSort={gstSort.toggleSort} align="right" />
                    <SortableTh label={`SGST (${halfGstRate}%)`} sortKey="sgst" activeKey={gstSort.sortKey} direction={gstSort.sortDir} onSort={gstSort.toggleSort} align="right" />
                    <SortableTh label={`Total GST (${gstRate}%)`} sortKey="totalGst" activeKey={gstSort.sortKey} direction={gstSort.sortDir} onSort={gstSort.toggleSort} align="right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {planGstRows.map((row) => (
                    <tr
                      key={row.planId}
                      onClick={() => setPlanFilter(planFilter === row.planId ? 'ALL' : row.planId)}
                      title="Click to filter report by this plan"
                      className="cursor-pointer hover:bg-violet-50/40 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <span className={`inline-block rounded-md border px-2 py-0.5 font-semibold ${PLAN_STYLE[row.planId]}`}>
                          {row.planName}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-sky-700 tabular-nums">{row.joinedCount}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-rose-700 tabular-nums">{row.expiredCount}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-slate-700 tabular-nums">{row.paidCount}</td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 tabular-nums">{formatInr(row.grossRevenue)}</td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">{formatInr(row.taxableValue)}</td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">{formatInr(row.cgst)}</td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">{formatInr(row.sgst)}</td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-violet-700 tabular-nums">{formatInr(row.totalGst)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-bold">
                  <tr>
                    <td className="px-4 py-3 text-slate-900">TOTAL</td>
                    <td className="px-4 py-3 text-right font-mono text-sky-800 tabular-nums">{gstTotals.joinedCount}</td>
                    <td className="px-4 py-3 text-right font-mono text-rose-800 tabular-nums">{gstTotals.expiredCount}</td>
                    <td className="px-4 py-3 text-right font-mono text-slate-800 tabular-nums">{gstTotals.paidCount}</td>
                    <td className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums">{formatInr(gstTotals.grossRevenue)}</td>
                    <td className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums">{formatInr(gstTotals.taxableValue)}</td>
                    <td className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums">{formatInr(gstTotals.cgst)}</td>
                    <td className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums">{formatInr(gstTotals.sgst)}</td>
                    <td className="px-4 py-3 text-right font-mono text-violet-900 tabular-nums">{formatInr(gstTotals.totalGst)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="space-y-2 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h5 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                  Transaction-Wise GST Breakdown ({sortedPaid.length})
                </h5>
                <span className="text-[11px] text-slate-500">
                  Interstate orders use IGST ({gstRate}%) equal to Total GST.
                </span>
              </div>
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full min-w-[820px] text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/70">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold text-slate-600">Date</th>
                      <th className="px-4 py-2.5 font-semibold text-slate-600">Receipt / Business</th>
                      <th className="px-4 py-2.5 font-semibold text-slate-600">Plan</th>
                      <th className="px-4 py-2.5 text-right font-semibold text-slate-600">Gross</th>
                      <th className="px-4 py-2.5 text-right font-semibold text-slate-600">Taxable</th>
                      <th className="px-4 py-2.5 text-right font-semibold text-slate-600">CGST ({halfGstRate}%)</th>
                      <th className="px-4 py-2.5 text-right font-semibold text-slate-600">SGST ({halfGstRate}%)</th>
                      <th className="px-4 py-2.5 text-right font-semibold text-slate-600">Total GST</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paidPage.items.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                          No paid transactions found matching the selected date range, plan, or search query.
                        </td>
                      </tr>
                    ) : (
                      paidPage.items.map((row) => {
                        const g = calcInclusiveGst(row.amount, gstRate);
                        return (
                          <tr
                            key={`gst_${row.id || row.transactionId}`}
                            onClick={() => onInspectClient(row.businessId)}
                            className="cursor-pointer hover:bg-violet-50/30 transition-colors"
                          >
                            <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">{formatDate(row.paymentDate)}</td>
                            <td className="px-4 py-2.5">
                              <div className="font-semibold text-slate-900">{row.businessName}</div>
                              <div className="font-mono text-[11px] text-slate-500">{row.receiptNumber || row.transactionId}</div>
                            </td>
                            <td className="px-4 py-2.5">
                              <span className={`inline-block rounded-md border px-2 py-0.5 font-semibold ${PLAN_STYLE[row.planId]}`}>
                                {row.planName}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums">{formatInr(g.gross)}</td>
                            <td className="px-4 py-2.5 text-right font-mono text-slate-700 tabular-nums">{formatInr(g.taxableValue)}</td>
                            <td className="px-4 py-2.5 text-right font-mono text-slate-700 tabular-nums">{formatInr(g.cgst)}</td>
                            <td className="px-4 py-2.5 text-right font-mono text-slate-700 tabular-nums">{formatInr(g.sgst)}</td>
                            <td className="px-4 py-2.5 text-right font-mono font-semibold text-violet-700 tabular-nums">{formatInr(g.totalGst)}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              <TablePagination total={sortedPaid.length} page={paidPage.safePage} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
            </div>
          </div>
        )}

        {/* JOINED TAB */}
        {activeTab === 'joined' && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/70">
                  <tr>
                    <SortableTh label="Joined Date" sortKey="joinedAt" activeKey={joinedSort.sortKey} direction={joinedSort.sortDir} onSort={joinedSort.toggleSort} />
                    <SortableTh label="Business & Owner" sortKey="businessName" activeKey={joinedSort.sortKey} direction={joinedSort.sortDir} onSort={joinedSort.toggleSort} />
                    <SortableTh label="Contact" sortKey="mobile" activeKey={joinedSort.sortKey} direction={joinedSort.sortDir} onSort={joinedSort.toggleSort} />
                    <SortableTh label="Plan" sortKey="planName" activeKey={joinedSort.sortKey} direction={joinedSort.sortDir} onSort={joinedSort.toggleSort} />
                    <SortableTh label="Status" sortKey="status" activeKey={joinedSort.sortKey} direction={joinedSort.sortDir} onSort={joinedSort.toggleSort} />
                    <SortableTh label="Total Paid" sortKey="totalPaidInr" activeKey={joinedSort.sortKey} direction={joinedSort.sortDir} onSort={joinedSort.toggleSort} align="right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {joinedPage.items.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                        No businesses joined matching the current filters.
                      </td>
                    </tr>
                  ) : (
                    joinedPage.items.map((row) => (
                      <tr
                        key={row.businessId}
                        onClick={() => onInspectClient(row.businessId)}
                        className="cursor-pointer hover:bg-slate-50 transition-colors"
                      >
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {formatDate(row.joinedAt)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{row.businessName}</div>
                          <div className="text-slate-500">{row.ownerName}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-mono text-slate-700">{row.mobile}</div>
                          <div className="text-slate-500 truncate max-w-[180px]">{row.ownerEmail || '—'}</div>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-block rounded-md border px-2 py-0.5 font-semibold ${PLAN_STYLE[row.planId]}`}>
                            {row.planName}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-700">{row.status}</td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {formatInr(row.totalPaidInr)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination total={sortedJoined.length} page={joinedPage.safePage} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </>
        )}

        {/* EXPIRED TAB */}
        {activeTab === 'expired' && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/70">
                  <tr>
                    <SortableTh label="Expiry Date" sortKey="expiryDate" activeKey={expiredSort.sortKey} direction={expiredSort.sortDir} onSort={expiredSort.toggleSort} />
                    <SortableTh label="Business & Owner" sortKey="businessName" activeKey={expiredSort.sortKey} direction={expiredSort.sortDir} onSort={expiredSort.toggleSort} />
                    <SortableTh label="Mobile" sortKey="mobile" activeKey={expiredSort.sortKey} direction={expiredSort.sortDir} onSort={expiredSort.toggleSort} />
                    <SortableTh label="Last Plan" sortKey="planName" activeKey={expiredSort.sortKey} direction={expiredSort.sortDir} onSort={expiredSort.toggleSort} />
                    <SortableTh label="Overdue" sortKey="daysExpired" activeKey={expiredSort.sortKey} direction={expiredSort.sortDir} onSort={expiredSort.toggleSort} />
                    <SortableTh label="Past Revenue" sortKey="totalPaidInr" activeKey={expiredSort.sortKey} direction={expiredSort.sortDir} onSort={expiredSort.toggleSort} align="right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expiredPage.items.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                        No expired subscriptions matching the current filters.
                      </td>
                    </tr>
                  ) : (
                    expiredPage.items.map((row) => (
                      <tr
                        key={row.businessId}
                        onClick={() => onInspectClient(row.businessId)}
                        className="cursor-pointer hover:bg-rose-50/40 transition-colors"
                      >
                        <td className="px-4 py-3 font-mono tabular-nums text-rose-700 font-semibold whitespace-nowrap">
                          {formatDate(row.expiryDate)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{row.businessName}</div>
                          <div className="text-slate-500">{row.ownerName}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-700">{row.mobile}</td>
                        <td className="px-4 py-3">
                          <span className={`inline-block rounded-md border px-2 py-0.5 font-semibold ${PLAN_STYLE[row.planId]}`}>
                            {row.planName}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold text-rose-700 tabular-nums">
                          {row.daysExpired}d ago
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {formatInr(row.totalPaidInr)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination total={sortedExpired.length} page={expiredPage.safePage} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </>
        )}

        {/* PAID TAB */}
        {activeTab === 'paid' && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/70">
                  <tr>
                    <SortableTh label="Payment Date" sortKey="paymentDate" activeKey={paidSort.sortKey} direction={paidSort.sortDir} onSort={paidSort.toggleSort} />
                    <SortableTh label="Receipt / Ref" sortKey="receiptNumber" activeKey={paidSort.sortKey} direction={paidSort.sortDir} onSort={paidSort.toggleSort} />
                    <SortableTh label="Business" sortKey="businessName" activeKey={paidSort.sortKey} direction={paidSort.sortDir} onSort={paidSort.toggleSort} />
                    <SortableTh label="Plan & Cycle" sortKey="planName" activeKey={paidSort.sortKey} direction={paidSort.sortDir} onSort={paidSort.toggleSort} />
                    <SortableTh label="Method" sortKey="method" activeKey={paidSort.sortKey} direction={paidSort.sortDir} onSort={paidSort.toggleSort} />
                    <SortableTh label="Amount" sortKey="amount" activeKey={paidSort.sortKey} direction={paidSort.sortDir} onSort={paidSort.toggleSort} align="right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paidPage.items.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                        No successful payments matching the current filters.
                      </td>
                    </tr>
                  ) : (
                    paidPage.items.map((row) => (
                      <tr
                        key={row.id || row.transactionId}
                        onClick={() => onInspectClient(row.businessId)}
                        className="cursor-pointer hover:bg-emerald-50/40 transition-colors"
                      >
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {formatDate(row.paymentDate)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-mono font-semibold text-indigo-700">{row.receiptNumber || row.transactionId}</div>
                          <div className="font-mono text-[11px] text-slate-500 truncate max-w-[180px]">{row.transactionId}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{row.businessName}</div>
                          <div className="text-slate-500">{row.ownerName}</div>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-block rounded-md border px-2 py-0.5 font-semibold ${PLAN_STYLE[row.planId]}`}>
                            {row.planName}
                          </span>
                          <span className="ml-1.5 capitalize text-slate-500">{row.billingCycle}</span>
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-700">{row.method}</td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700 tabular-nums">
                          {formatInr(row.amount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination total={sortedPaid.length} page={paidPage.safePage} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </>
        )}

        {/* DATE-WISE DAILY SUMMARY TAB */}
        {activeTab === 'daily' && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/70">
                  <tr>
                    <SortableTh label="Date" sortKey="date" activeKey={dailySort.sortKey} direction={dailySort.sortDir} onSort={dailySort.toggleSort} />
                    <SortableTh label="Joined" sortKey="joined" activeKey={dailySort.sortKey} direction={dailySort.sortDir} onSort={dailySort.toggleSort} />
                    <SortableTh label="Expired" sortKey="expired" activeKey={dailySort.sortKey} direction={dailySort.sortDir} onSort={dailySort.toggleSort} />
                    <SortableTh label="Payments" sortKey="paidCount" activeKey={dailySort.sortKey} direction={dailySort.sortDir} onSort={dailySort.toggleSort} />
                    <th className="px-4 py-3 font-semibold text-slate-600 w-48">Activity Bar</th>
                    <SortableTh label="Revenue" sortKey="revenueInr" activeKey={dailySort.sortKey} direction={dailySort.sortDir} onSort={dailySort.toggleSort} align="right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dailyPage.items.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                        No daily activity matching the current filters.
                      </td>
                    </tr>
                  ) : (
                    dailyPage.items.map((day) => (
                      <tr key={day.date} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                          {day.date}
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold text-sky-700 tabular-nums">
                          {day.joined}
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold text-rose-700 tabular-nums">
                          {day.expired}
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold text-emerald-700 tabular-nums">
                          {day.paidCount}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1">
                            <div
                              className="h-2 rounded-full bg-sky-500"
                              style={{ width: `${Math.round((day.joined / maxDailyCount) * 60)}px` }}
                              title={`Joined: ${day.joined}`}
                            />
                            <div
                              className="h-2 rounded-full bg-rose-500"
                              style={{ width: `${Math.round((day.expired / maxDailyCount) * 60)}px` }}
                              title={`Expired: ${day.expired}`}
                            />
                            <div
                              className="h-2 rounded-full bg-emerald-500"
                              style={{ width: `${Math.round((day.paidCount / maxDailyCount) * 60)}px` }}
                              title={`Paid: ${day.paidCount}`}
                            />
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                          {formatInr(day.revenueInr)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination total={sortedDaily.length} page={dailyPage.safePage} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </>
        )}
      </div>
    </div>
  );
};
