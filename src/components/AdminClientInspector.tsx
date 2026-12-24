import React, { useEffect, useState } from 'react';
import {
  X,
  Phone,
  MessageSquare,
  CheckCircle2,
  AlertTriangle,
  Ban,
  Send,
  Calendar,
  CreditCard,
  FileText,
  LifeBuoy,
  Smartphone,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import {
  adminApi,
  AdminClientDetailPayload,
  AdminPlanId,
  AdminSubStatus,
} from '../services/adminApi';

interface AdminClientInspectorProps {
  businessId: string | null;
  onClose: () => void;
  onMutated: () => void;
  onOpenTicket: (ticketId: string) => void;
}

type InspectorTab = 'plan' | 'payments' | 'invoices' | 'tickets' | 'activity';

function formatInr(val: number): string {
  return `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function sanitizePhoneForWa(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export const AdminClientInspector: React.FC<AdminClientInspectorProps> = ({
  businessId,
  onClose,
  onMutated,
  onOpenTicket,
}) => {
  const [detail, setDetail] = useState<AdminClientDetailPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<InspectorTab>('plan');

  // Subscription editor state
  const [planId, setPlanId] = useState<AdminPlanId>('PRO');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [subStatus, setSubStatus] = useState<AdminSubStatus>('ACTIVE');
  const [expiryDateInput, setExpiryDateInput] = useState('');
  const [manualAmount, setManualAmount] = useState('');
  const [manualRef, setManualRef] = useState('');
  const [manualMethod, setManualMethod] = useState('UPI / Manual');
  const [subNote, setSubNote] = useState('');
  const [savingSub, setSavingSub] = useState(false);

  // Direct message state
  const [notifTitle, setNotifTitle] = useState('');
  const [notifBody, setNotifBody] = useState('');
  const [notifType, setNotifType] = useState<'SYSTEM' | 'REMINDER' | 'PAYMENT' | 'ANNOUNCEMENT'>('SYSTEM');
  const [sendingNotif, setSendingNotif] = useState(false);

  // Status feedback
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [updatingBizStatus, setUpdatingBizStatus] = useState(false);

  const loadDetail = async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminApi.getClientDetail(id);
      setDetail(data);
      setPlanId(data.client.subscription.planId);
      setBillingCycle(data.client.subscription.billingCycle || 'monthly');
      setSubStatus(data.client.subscription.status);
      setExpiryDateInput(data.client.subscription.expiryDate ? data.client.subscription.expiryDate.slice(0, 10) : '');
    } catch (err: any) {
      setError(err?.message || 'Unable to load client details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (businessId) {
      setActiveTab('plan');
      setFeedback(null);
      setManualAmount('');
      setManualRef('');
      setSubNote('');
      loadDetail(businessId);
    } else {
      setDetail(null);
    }
  }, [businessId]);

  if (!businessId) return null;

  const showToast = (kind: 'success' | 'error', text: string) => {
    setFeedback({ kind, text });
    window.setTimeout(() => {
      setFeedback((curr) => (curr?.text === text ? null : curr));
    }, 5000);
  };

  const handleQuickExtend = async (days: number) => {
    if (!detail) return;
    setSavingSub(true);
    try {
      await adminApi.updateClientSubscription(detail.client.businessId, {
        planId,
        billingCycle,
        status: planId === 'FREE_TRIAL' ? 'TRIAL' : 'ACTIVE',
        extendDays: days,
        note: `Extended validity by +${days} days from Admin Console`,
      });
      await loadDetail(detail.client.businessId);
      onMutated();
      showToast('success', `Extended ${detail.client.businessName} by +${days} days and notified client.`);
    } catch (err: any) {
      showToast('error', err?.message || 'Could not extend subscription.');
    } finally {
      setSavingSub(false);
    }
  };

  const handleSaveSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSavingSub(true);
    try {
      const parsedManual = manualAmount.trim() ? Number(manualAmount) : undefined;
      await adminApi.updateClientSubscription(detail.client.businessId, {
        planId,
        billingCycle,
        status: subStatus,
        expiryDate: expiryDateInput ? new Date(`${expiryDateInput}T23:59:59.000Z`).toISOString() : undefined,
        manualPaymentAmount: parsedManual && !Number.isNaN(parsedManual) ? parsedManual : undefined,
        manualPaymentRef: manualRef.trim() || undefined,
        manualPaymentMethod: manualMethod,
        note: subNote.trim() || undefined,
      });
      setManualAmount('');
      setManualRef('');
      setSubNote('');
      await loadDetail(detail.client.businessId);
      onMutated();
      showToast('success', 'Subscription updated & client notified in-app.');
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to update subscription.');
    } finally {
      setSavingSub(false);
    }
  };

  const handleBusinessDecision = async (status: 'VERIFIED' | 'SUSPENDED' | 'UNDER_REVIEW') => {
    if (!detail) return;
    setUpdatingBizStatus(true);
    try {
      await adminApi.updateBusinessStatus(detail.client.businessId, {
        status,
        reviewNotes:
          status === 'VERIFIED'
            ? 'Verified by Nexaura Owner Console'
            : status === 'SUSPENDED'
              ? 'Suspended pending compliance or billing review'
              : 'Moved to under-review queue',
      });
      await loadDetail(detail.client.businessId);
      onMutated();
      showToast('success', `Business status updated to ${status}.`);
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to update business status.');
    } finally {
      setUpdatingBizStatus(false);
    }
  };

  const handleSendDirectMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !notifTitle.trim() || !notifBody.trim()) return;
    setSendingNotif(true);
    try {
      await adminApi.sendClientNotification(detail.client.businessId, {
        title: notifTitle.trim(),
        message: notifBody.trim(),
        type: notifType,
      });
      setNotifTitle('');
      setNotifBody('');
      await loadDetail(detail.client.businessId);
      showToast('success', 'In-app notification delivered to client.');
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to send notification.');
    } finally {
      setSendingNotif(false);
    }
  };

  const client = detail?.client;
  const waDigits = client ? sanitizePhoneForWa(client.mobile) : '';

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Client Inspector"
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-mono">{client?.businessId || businessId}</span>
              {client?.gstin && (
                <>
                  <span>·</span>
                  <span className="font-mono text-slate-700">GSTIN {client.gstin}</span>
                </>
              )}
            </div>
            <h2 className="mt-1 truncate text-lg font-semibold text-slate-900">
              {client?.businessName || 'Loading client...'}
            </h2>
            {client && (
              <p className="mt-0.5 text-sm text-slate-600">
                {client.ownerName} · {client.mobile}
                {client.ownerEmail ? ` · ${client.ownerEmail}` : ''}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {client && (
              <>
                <a
                  href={`tel:${client.mobile.replace(/\s+/g, '')}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Phone className="h-3.5 w-3.5" />
                  Call
                </a>
                {waDigits && (
                  <a
                    href={`https://wa.me/${waDigits}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 whitespace-nowrap"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    WhatsApp
                  </a>
                )}
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close client inspector"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Feedback Banner */}
        {feedback && (
          <div
            className={`border-b px-6 py-2.5 text-sm font-medium ${
              feedback.kind === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Inspector Navigation Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 px-6">
          {(
            [
              { id: 'plan', label: 'Plan & Actions' },
              { id: 'payments', label: `Payments (${detail?.payments.length ?? 0})` },
              { id: 'invoices', label: `Invoices (${detail?.invoices.length ?? 0})` },
              { id: 'tickets', label: `Tickets (${detail?.tickets.length ?? 0})` },
              { id: 'activity', label: 'Devices & Audit' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`border-b-2 px-3 py-3 text-xs font-semibold whitespace-nowrap transition-colors ${
                activeTab === tab.id
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {loading && !detail ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
              <RefreshCw className="h-4 w-4 animate-spin" />
              Loading client telemetry...
            </div>
          ) : error ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              {error}
            </div>
          ) : client ? (
            <>
              {activeTab === 'plan' && (
                <div className="space-y-6">
                  {/* Compact Metrics Strip */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                      <div className="text-[11px] font-medium text-slate-500">Current Plan</div>
                      <div className="mt-1 text-sm font-semibold text-slate-900">
                        {client.subscription.planName}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-600 tabular-nums">
                        {client.subscription.remainingDays >= 0
                          ? `${client.subscription.remainingDays}d left`
                          : `Expired ${Math.abs(client.subscription.remainingDays)}d ago`}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                      <div className="text-[11px] font-medium text-slate-500">Sub. Paid</div>
                      <div className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                        {formatInr(client.metrics.totalSubscriptionPaid)}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-600 capitalize">
                        {client.subscription.billingCycle}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                      <div className="text-[11px] font-medium text-slate-500">Client Invoices</div>
                      <div className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                        {client.metrics.invoiceCount}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-600 tabular-nums">
                        {formatInr(client.metrics.totalBilledAmount)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                      <div className="text-[11px] font-medium text-slate-500">Verification</div>
                      <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                        {client.verificationStatus === 'VERIFIED' ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                        ) : client.verificationStatus === 'SUSPENDED' ? (
                          <Ban className="h-4 w-4 text-rose-600 shrink-0" />
                        ) : (
                          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                        )}
                        <span className="truncate">{client.verificationStatus}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-600">
                        {client.metrics.openTicketsCount} open issues
                      </div>
                    </div>
                  </div>

                  {/* Quick Validity Extend Bar */}
                  <div className="rounded-lg border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">Quick Subscription Extend</h3>
                        <p className="text-xs text-slate-500">
                          Current expiry: <span className="font-mono text-slate-800">{formatShortDate(client.subscription.expiryDate)}</span>
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[7, 30, 90, 365].map((days) => (
                          <button
                            key={days}
                            type="button"
                            disabled={savingSub}
                            onClick={() => handleQuickExtend(days)}
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 tabular-nums"
                          >
                            +{days}d
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Full Subscription & Offline Payment Activation Form */}
                  <form onSubmit={handleSaveSubscription} className="space-y-4 rounded-lg border border-slate-200 p-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Change Plan, Expiry & Record Offline Payment
                      </h3>
                      <Calendar className="h-4 w-4 text-slate-400" />
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-700">Plan Tier</label>
                        <select
                          value={planId}
                          onChange={(e) => setPlanId(e.target.value as AdminPlanId)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        >
                          <option value="FREE_TRIAL">14-Day Free Trial (₹0)</option>
                          <option value="BASIC">Basic Plan (₹149/mo · ₹1,499/yr)</option>
                          <option value="PRO">Pro Plan (₹199/mo · ₹1,999/yr)</option>
                          <option value="ULTRA_PRO">Ultra Pro Plan (₹249/mo · ₹2,499/yr)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700">Billing Cycle</label>
                        <select
                          value={billingCycle}
                          onChange={(e) => setBillingCycle(e.target.value as 'monthly' | 'yearly')}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        >
                          <option value="monthly">Monthly</option>
                          <option value="yearly">Yearly</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700">Subscription Status</label>
                        <select
                          value={subStatus}
                          onChange={(e) => setSubStatus(e.target.value as AdminSubStatus)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        >
                          <option value="ACTIVE">ACTIVE</option>
                          <option value="TRIAL">TRIAL</option>
                          <option value="EXPIRED">EXPIRED</option>
                          <option value="CANCELLED">CANCELLED</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700">Expiry Date</label>
                        <input
                          type="date"
                          value={expiryDateInput}
                          onChange={(e) => setExpiryDateInput(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                        />
                      </div>
                    </div>

                    <div className="border-t border-slate-100 pt-3">
                      <p className="text-xs font-medium text-slate-600">
                        Optional: Record offline payment (UPI / GPay / Bank Transfer / Cash)
                      </p>
                      <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600">Amount Received (₹)</label>
                          <input
                            type="number"
                            min={0}
                            step="1"
                            placeholder="e.g. 1999"
                            value={manualAmount}
                            onChange={(e) => setManualAmount(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600">UTR / Ref ID</label>
                          <input
                            type="text"
                            placeholder="UTR4092817..."
                            value={manualRef}
                            onChange={(e) => setManualRef(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600">Payment Mode</label>
                          <select
                            value={manualMethod}
                            onChange={(e) => setManualMethod(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                          >
                            <option value="UPI / Manual">UPI / GPay / PhonePe</option>
                            <option value="Bank Transfer">Bank Transfer (IMPS/NEFT)</option>
                            <option value="Cash">Cash</option>
                            <option value="Complimentary">Complimentary Credit</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700">Note for Client & Audit Log</label>
                      <input
                        type="text"
                        placeholder="e.g. Activated Yearly Pro plan after UPI verification"
                        value={subNote}
                        onChange={(e) => setSubNote(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={savingSub}
                        className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        <CreditCard className="h-4 w-4" />
                        {savingSub ? 'Saving...' : 'Save Subscription Update'}
                      </button>
                    </div>
                  </form>

                  {/* Account Verification Control */}
                  <div className="rounded-lg border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">Account Access & Verification</h3>
                        <p className="text-xs text-slate-500">
                          {client.address} · State Code {client.stateCode}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={updatingBizStatus || client.verificationStatus === 'VERIFIED'}
                          onClick={() => handleBusinessDecision('VERIFIED')}
                          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                        >
                          Approve / Verify
                        </button>
                        <button
                          type="button"
                          disabled={updatingBizStatus || client.verificationStatus === 'SUSPENDED'}
                          onClick={() => handleBusinessDecision('SUSPENDED')}
                          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                        >
                          Suspend Account
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Direct In-App Message to Client */}
                  <form onSubmit={handleSendDirectMessage} className="space-y-3 rounded-lg border border-slate-200 p-4">
                    <h3 className="text-sm font-semibold text-slate-900">Send Direct In-App Notification</h3>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <input
                        type="text"
                        required
                        placeholder="Title (e.g. Renewal Reminder)"
                        value={notifTitle}
                        onChange={(e) => setNotifTitle(e.target.value)}
                        className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                      <select
                        value={notifType}
                        onChange={(e) => setNotifType(e.target.value as any)}
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      >
                        <option value="SYSTEM">Support Notice</option>
                        <option value="REMINDER">Renewal Reminder</option>
                        <option value="PAYMENT">Billing Update</option>
                        <option value="ANNOUNCEMENT">Announcement</option>
                      </select>
                    </div>
                    <textarea
                      required
                      rows={2}
                      placeholder="Write a clear message that appears immediately inside the client's app notifications..."
                      value={notifBody}
                      onChange={(e) => setNotifBody(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={sendingNotif || !notifTitle.trim() || !notifBody.trim()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {sendingNotif ? 'Sending...' : 'Send to Client App'}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {activeTab === 'payments' && (
                <div className="space-y-3">
                  {detail.payments.length === 0 ? (
                    <div className="rounded-lg border border-slate-200 py-10 text-center text-sm text-slate-500">
                      No subscription payments recorded yet for this client.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                          <tr>
                            <th className="px-4 py-2.5">Date</th>
                            <th className="px-4 py-2.5">Plan & Ref</th>
                            <th className="px-4 py-2.5">Method</th>
                            <th className="px-4 py-2.5 text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {detail.payments.map((p) => (
                            <tr key={p.id}>
                              <td className="px-4 py-2.5 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                                {formatShortDate(p.paymentDate || p.createdAt)}
                              </td>
                              <td className="px-4 py-2.5">
                                <div className="font-medium text-slate-900">{p.planName}</div>
                                <div className="font-mono text-[11px] text-slate-500">
                                  {p.receiptNumber} · {p.transactionId}
                                </div>
                              </td>
                              <td className="px-4 py-2.5 text-xs text-slate-600">{p.method || 'Online'}</td>
                              <td className="px-4 py-2.5 text-right font-semibold text-slate-900 tabular-nums">
                                {formatInr(p.amount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'invoices' && (
                <div className="space-y-3">
                  {detail.invoices.length === 0 ? (
                    <div className="rounded-lg border border-slate-200 py-10 text-center text-sm text-slate-500">
                      This client has not issued any invoices yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                          <tr>
                            <th className="px-4 py-2.5">Invoice #</th>
                            <th className="px-4 py-2.5">Customer</th>
                            <th className="px-4 py-2.5">Status</th>
                            <th className="px-4 py-2.5 text-right">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {detail.invoices.map((inv) => (
                            <tr key={inv.id}>
                              <td className="px-4 py-2.5">
                                <div className="font-mono text-xs font-semibold text-slate-900">{inv.invoiceNumber}</div>
                                <div className="text-[11px] text-slate-500">{formatShortDate(inv.date)}</div>
                              </td>
                              <td className="px-4 py-2.5 text-sm text-slate-800">{inv.buyerName}</td>
                              <td className="px-4 py-2.5 text-xs font-medium text-slate-700">{inv.paymentStatus}</td>
                              <td className="px-4 py-2.5 text-right font-semibold text-slate-900 tabular-nums">
                                {formatInr(inv.grandTotal)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'tickets' && (
                <div className="space-y-3">
                  {detail.tickets.length === 0 ? (
                    <div className="rounded-lg border border-slate-200 py-10 text-center text-sm text-slate-500">
                      No support issues logged for this client.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                      {detail.tickets.map((t) => (
                        <div key={t.id} className="flex items-start justify-between gap-3 p-4">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs text-slate-500">
                              <span className="font-mono font-semibold text-slate-700">{t.ticketNumber}</span>
                              <span>·</span>
                              <span>{t.category}</span>
                              <span>·</span>
                              <span
                                className={
                                  t.status === 'RESOLVED' || t.status === 'CLOSED'
                                    ? 'font-semibold text-emerald-700'
                                    : t.status === 'IN_PROGRESS'
                                      ? 'font-semibold text-amber-700'
                                      : 'font-semibold text-rose-700'
                                }
                              >
                                {t.status.replace('_', ' ')}
                              </span>
                            </div>
                            <p className="mt-1 text-sm font-medium text-slate-900">{t.subject}</p>
                            <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{t.description}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenTicket(t.id);
                            }}
                            className="shrink-0 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                          >
                            Resolve
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'activity' && (
                <div className="space-y-5">
                  <div>
                    <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <Smartphone className="h-3.5 w-3.5" />
                      Active Logged-in Devices ({detail.activeDevices.length})
                    </h4>
                    {detail.activeDevices.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-500">No active multi-device sessions right now.</p>
                    ) : (
                      <div className="mt-2 divide-y divide-slate-200 rounded-lg border border-slate-200">
                        {detail.activeDevices.map((dev) => (
                          <div key={dev.deviceId} className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                            <span className="font-medium text-slate-800">{dev.deviceName}</span>
                            <span className="font-mono text-slate-500">{formatShortDate(dev.lastActiveAt)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Audit Trail ({detail.auditTrail.length})
                    </h4>
                    {detail.auditTrail.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-500">No audit events logged for this business yet.</p>
                    ) : (
                      <div className="mt-2 divide-y divide-slate-200 rounded-lg border border-slate-200">
                        {detail.auditTrail.map((ev) => (
                          <div key={ev.id} className="px-3.5 py-2.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-slate-800">{ev.action}</span>
                              <span className="font-mono text-[11px] text-slate-500">{formatShortDate(ev.timestamp)}</span>
                            </div>
                            <p className="mt-0.5 text-xs text-slate-600">{ev.details}</p>
                            <p className="mt-0.5 text-[11px] text-slate-400">By {ev.actor}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
