import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import {
  adminAuth,
  adminDb,
  handleFirestoreError,
  OperationType,
  updateAdminFirebaseDisplayName,
} from '../firebaseAdmin';
import type {
  AdminAnnouncement,
  AdminBotAskResponse,
  AdminBusinessGstReportPayload,
  AdminClientDetailPayload,
  AdminClientRow,
  AdminCloudFleetPayload,
  AdminCloudFleetRow,
  AdminFraudCenterPayload,
  AdminGstDashboardPayload,
  AdminOverviewPayload,
  AdminPaymentRow,
  AdminPlanId,
  AdminReportsPayload,
  AdminRole,
  AdminSubStatus,
  AdminSupportTicket,
  AdminTeamAccount,
  AdminTicketMessage,
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from './adminApi';

export const PRIMARY_OWNER_EMAIL = 'rajeshkmr.business@gmail.com';

const PLAN_META: Record<AdminPlanId, { name: string; monthly: number; yearly: number }> = {
  FREE_TRIAL: { name: 'Free Trial', monthly: 0, yearly: 0 },
  BASIC: { name: 'Basic', monthly: 299, yearly: 2999 },
  PRO: { name: 'Pro', monthly: 599, yearly: 5999 },
  ULTRA_PRO: { name: 'Ultra Pro', monthly: 999, yearly: 9999 },
};

const VALID_VERIFICATION = new Set<AdminClientRow['verificationStatus']>([
  'PENDING',
  'UNDER_REVIEW',
  'VERIFIED',
  'REJECTED',
  'SUSPENDED',
]);
const VALID_PLANS = new Set<AdminPlanId>(['FREE_TRIAL', 'BASIC', 'PRO', 'ULTRA_PRO']);
const VALID_SUB_STATUS = new Set<AdminSubStatus>([
  'ACTIVE',
  'EXPIRING_SOON',
  'EXPIRED',
  'CANCELLED',
  'TRIAL',
]);
const VALID_TICKET_CAT = new Set<TicketCategory>([
  'BILLING',
  'SUBSCRIPTION',
  'GST',
  'TECHNICAL',
  'ACCOUNT',
]);
const VALID_TICKET_PRI = new Set<TicketPriority>(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);
const VALID_TICKET_STATUS = new Set<TicketStatus>(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']);
const VALID_ROLES = new Set<AdminRole>(['OWNER', 'SUPPORT_AGENT', 'BILLING_MANAGER']);

const businessOwnerUidCache = new Map<string, string>();
const businessNameCache = new Map<string, string>();

function sanitizeId(raw: string, prefix: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 128);
  return cleaned || `${prefix}_${Date.now()}`;
}

function clamp(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function toIso(value: unknown, fallback = ''): string {
  if (!value) return fallback;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'object' && typeof (value as any).toDate === 'function') {
    try {
      return (value as any).toDate().toISOString();
    } catch {
      return fallback;
    }
  }
  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return fallback;
}

function computeRemainingDays(expiryIso: string): number {
  if (!expiryIso) return 0;
  const ms = new Date(expiryIso).getTime() - Date.now();
  if (Number.isNaN(ms)) return 0;
  return Math.ceil(ms / 86400000);
}

function resolvePlanId(raw: unknown): AdminPlanId {
  const upper = String(raw || 'FREE_TRIAL').toUpperCase() as AdminPlanId;
  return VALID_PLANS.has(upper) ? upper : 'FREE_TRIAL';
}

function resolveSubStatus(raw: unknown, planId: AdminPlanId, remainingDays: number): AdminSubStatus {
  const upper = String(raw || '').toUpperCase() as AdminSubStatus;
  if (upper === 'CANCELLED') return 'CANCELLED';
  if (remainingDays < 0) return 'EXPIRED';
  if (VALID_SUB_STATUS.has(upper)) {
    if (upper === 'ACTIVE' && remainingDays <= 7) return 'EXPIRING_SOON';
    return upper;
  }
  if (planId === 'FREE_TRIAL') return 'TRIAL';
  return remainingDays <= 7 ? 'EXPIRING_SOON' : 'ACTIVE';
}

function resolveVerificationStatus(raw: unknown): AdminClientRow['verificationStatus'] {
  const upper = String(raw || 'PENDING').toUpperCase() as AdminClientRow['verificationStatus'];
  return VALID_VERIFICATION.has(upper) ? upper : 'PENDING';
}

function requireSignedInAdminUser(): User {
  const user = adminAuth.currentUser;
  if (!user || !user.uid) {
    throw new Error('Please sign in with your verified Owner or Admin Google account.');
  }
  if (!user.emailVerified) {
    throw new Error('A verified Google email address is required for Admin Firestore access.');
  }
  return user;
}

export interface VerifiedFirestoreAdminIdentity {
  uid: string;
  userId: string;
  adminName: string;
  adminEmail: string;
  role: AdminRole;
}

export async function verifyFirestoreAdminAccess(
  user: User
): Promise<VerifiedFirestoreAdminIdentity | null> {
  if (!user?.uid || !user.emailVerified) return null;

  const email = (user.email || '').trim().toLowerCase();
  if (email === PRIMARY_OWNER_EMAIL) {
    return {
      uid: user.uid,
      userId: user.uid,
      adminName: user.displayName || 'Nexaura Owner',
      adminEmail: user.email || PRIMARY_OWNER_EMAIL,
      role: 'OWNER',
    };
  }

  try {
    const adminSnap = await getDoc(doc(adminDb, 'admins', user.uid));
    if (!adminSnap.exists()) return null;
    const data = adminSnap.data() || {};
    if (data.active === false) return null;
    const rawRole = String(data.role || 'SUPPORT_AGENT').toUpperCase() as AdminRole;
    const role: AdminRole = VALID_ROLES.has(rawRole) ? rawRole : 'SUPPORT_AGENT';
    return {
      uid: user.uid,
      userId: String(data.userId || user.uid),
      adminName: String(data.adminName || data.name || user.displayName || 'Admin Staff'),
      adminEmail: String(data.adminEmail || data.email || user.email || ''),
      role,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission')) {
      return null;
    }
    handleFirestoreError(err, OperationType.GET, `admins/${user.uid}`);
  }
}

async function safeGetCollectionDocs(colPath: string, maxDocs: number) {
  try {
    return await getDocs(query(collection(adminDb, colPath), limit(maxDocs)));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission')) {
      console.warn(`Optional Firestore collection "${colPath}" skipped due to permissions.`);
      return null;
    }
    throw err;
  }
}

async function readCurrentSubscriptionDoc(businessId: string): Promise<Record<string, any> | null> {
  try {
    const snap = await getDoc(doc(adminDb, 'businesses', businessId, 'subscriptions', 'current'));
    return snap.exists() ? snap.data() || null : null;
  } catch {
    return null;
  }
}

function mapPaymentDoc(id: string, d: Record<string, any>): AdminPaymentRow {
  const paymentDate = toIso(d.paymentDate || d.createdAt, new Date().toISOString());
  return {
    id: String(d.id || id),
    businessId: String(d.businessId || ''),
    businessName: String(d.businessName || businessNameCache.get(String(d.businessId || '')) || ''),
    subscriptionId: String(d.subscriptionId || 'current'),
    transactionId: String(d.transactionId || id),
    planName: String(d.planName || 'Subscription'),
    amount: Math.max(0, Number(d.amount || 0)),
    currency: String(d.currency || 'INR'),
    paymentStatus: String(d.paymentStatus || 'SUCCESS'),
    paymentDate,
    createdAt: toIso(d.createdAt, paymentDate),
    receiptNumber: String(d.receiptNumber || `RCPT-${id.slice(-6).toUpperCase()}`),
    method: String(d.method || 'UPI / Manual'),
    billingCycle: String(d.billingCycle || 'monthly'),
  };
}

function mapTicketDoc(id: string, d: Record<string, any>): AdminSupportTicket {
  const cat = String(d.category || 'ACCOUNT').toUpperCase() as TicketCategory;
  const pri = String(d.priority || 'MEDIUM').toUpperCase() as TicketPriority;
  const st = String(d.status || 'OPEN').toUpperCase() as TicketStatus;
  const createdAt = toIso(d.createdAt, new Date().toISOString());
  const updatedAt = toIso(d.updatedAt, createdAt);
  const rawMsgs = Array.isArray(d.messages) ? d.messages : [];
  const messages: AdminTicketMessage[] = rawMsgs.slice(0, 100).map((m: any, idx: number) => ({
    id: String(m?.id || `msg_${idx}`),
    authorRole: m?.authorRole === 'CLIENT' ? 'CLIENT' : 'ADMIN',
    authorName: String(m?.authorName || 'Admin'),
    text: String(m?.text || ''),
    isInternal: Boolean(m?.isInternal),
    createdAt: toIso(m?.createdAt, updatedAt),
  }));
  return {
    id: String(d.id || id),
    ticketNumber: String(d.ticketNumber || id),
    businessId: String(d.businessId || ''),
    businessName: String(d.businessName || businessNameCache.get(String(d.businessId || '')) || ''),
    ownerName: String(d.ownerName || ''),
    mobile: String(d.mobile || ''),
    category: VALID_TICKET_CAT.has(cat) ? cat : 'ACCOUNT',
    priority: VALID_TICKET_PRI.has(pri) ? pri : 'MEDIUM',
    status: VALID_TICKET_STATUS.has(st) ? st : 'OPEN',
    subject: String(d.subject || 'Support Request'),
    description: String(d.description || ''),
    messages,
    resolutionSummary: d.resolutionSummary ? String(d.resolutionSummary) : undefined,
    assignedTo: d.assignedTo ? String(d.assignedTo) : undefined,
    createdAt,
    updatedAt,
    resolvedAt: d.resolvedAt ? toIso(d.resolvedAt) : undefined,
  };
}

function mapAnnouncementDoc(id: string, d: Record<string, any>): AdminAnnouncement {
  const createdAt = toIso(d.createdAt, new Date().toISOString());
  return {
    id: String(d.id || id),
    title: String(d.title || 'Announcement'),
    message: String(d.message || ''),
    category: String(d.category || 'GENERAL'),
    targetAudience: String(d.targetAudience || 'ALL'),
    isPublished: Boolean(d.isPublished),
    publishedAt: d.publishedAt ? toIso(d.publishedAt) : undefined,
    createdAt,
    createdBy: String(d.createdBy || d.updatedByUid || 'Admin'),
  };
}

function buildClientRow(
  bizId: string,
  biz: Record<string, any>,
  mirror: Record<string, any> | undefined,
  sub: Record<string, any> | null | undefined,
  paymentsByBiz: Map<string, AdminPaymentRow[]>,
  ticketsByBiz: Map<string, AdminSupportTicket[]>
): AdminClientRow {
  const ownerUid = String(biz.ownerUid || biz.ownerId || sub?.ownerUid || mirror?.ownerUid || '');
  if (ownerUid) businessOwnerUidCache.set(bizId, ownerUid);

  const businessName = String(
    biz.businessName || biz.tradeName || biz.name || mirror?.businessName || bizId
  );
  businessNameCache.set(bizId, businessName);

  const planId = resolvePlanId(sub?.planId || biz.planId || mirror?.planId);
  const billingCycle: 'monthly' | 'yearly' =
    sub?.billingCycle === 'yearly' || mirror?.billingCycle === 'yearly' || biz.billingCycle === 'yearly'
      ? 'yearly'
      : 'monthly';
  const planMeta = PLAN_META[planId];

  const createdAt = toIso(biz.createdAt || mirror?.createdAt, new Date().toISOString());
  const defaultExpiry = new Date(new Date(createdAt).getTime() + 14 * 86400000).toISOString();
  const expiryDate = toIso(sub?.expiryDate || biz.expiryDate || mirror?.expiryDate, defaultExpiry);
  const remainingDays = computeRemainingDays(expiryDate);
  const status = resolveSubStatus(sub?.status || mirror?.subStatus || biz.subStatus, planId, remainingDays);

  const bizPayments = paymentsByBiz.get(bizId) || [];
  const bizTickets = ticketsByBiz.get(bizId) || [];
  const totalPaidFromPayments = bizPayments
    .filter((p) => p.paymentStatus.toUpperCase() === 'SUCCESS' || p.paymentStatus.toUpperCase() === 'PAID')
    .reduce((sum, p) => sum + p.amount, 0);

  const defaultFee = billingCycle === 'yearly' ? planMeta.yearly : planMeta.monthly;

  return {
    businessId: bizId,
    tenantId: String(biz.tenantId || ownerUid || bizId),
    businessName,
    legalName: String(biz.legalName || businessName),
    ownerName: String(biz.ownerName || mirror?.ownerName || ''),
    ownerEmail: String(biz.ownerEmail || biz.email || mirror?.ownerEmail || ''),
    mobile: String(biz.mobile || biz.phone || mirror?.mobile || ''),
    address: String(biz.address || biz.city || ''),
    stateCode: String(biz.stateCode || ''),
    businessType: String(biz.businessType || 'General'),
    gstin: String(biz.gstin || ''),
    isMsmeRegistered: Boolean(biz.isMsmeRegistered),
    msmeNumber: String(biz.msmeNumber || ''),
    verificationStatus: resolveVerificationStatus(biz.verificationStatus || mirror?.verificationStatus),
    createdAt,
    verifiedAt: biz.verifiedAt ? toIso(biz.verifiedAt) : null,
    subscription: {
      id: String(sub?.id || 'current'),
      planId,
      planName: String(sub?.planName || planMeta.name),
      billingCycle,
      amount: Number(sub?.amount ?? defaultFee),
      renewalAmount: Number(sub?.renewalAmount ?? defaultFee),
      status,
      startDate: toIso(sub?.startDate || sub?.createdAt, createdAt),
      expiryDate,
      remainingDays,
      autoRenew: Boolean(sub?.autoRenew),
    },
    metrics: {
      invoiceCount: Number(biz.invoiceCount || mirror?.invoiceCount || 0),
      totalBilledAmount: Number(biz.totalBilledAmount || mirror?.totalBilledAmount || 0),
      pendingAmount: Number(biz.pendingAmount || mirror?.pendingAmount || 0),
      totalSubscriptionPaid:
        totalPaidFromPayments || Number(mirror?.totalPaidInr || biz.totalSubscriptionPaid || 0),
      openTicketsCount: bizTickets.filter((t) => t.status === 'OPEN' || t.status === 'IN_PROGRESS').length,
      totalTicketsCount: bizTickets.length,
      activeDevicesCount: Number(mirror?.syncedDevicesCount || biz.activeDevicesCount || 0),
    },
  };
}

async function fetchClientsBundle() {
  requireSignedInAdminUser();

  const bizMap = new Map<string, Record<string, any>>();
  const mirrorMap = new Map<string, Record<string, any>>();
  const payments: AdminPaymentRow[] = [];
  const tickets: AdminSupportTicket[] = [];
  const announcements: AdminAnnouncement[] = [];

  try {
    const bizSnap = await getDocs(query(collection(adminDb, 'businesses'), limit(200)));
    bizSnap.forEach((d) => {
      bizMap.set(d.id, d.data() || {});
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'businesses');
  }

  const [mirrorSnap, paySnap, tktSnap, annSnap] = await Promise.all([
    safeGetCollectionDocs('admin_clients', 200),
    safeGetCollectionDocs('admin_payments', 200),
    safeGetCollectionDocs('admin_tickets', 200),
    safeGetCollectionDocs('admin_announcements', 100),
  ]);

  mirrorSnap?.forEach((d) => {
    mirrorMap.set(d.id, d.data() || {});
  });

  // Include any client mirrored in admin_clients if missing in businesses
  mirrorMap.forEach((m, id) => {
    if (!bizMap.has(id)) {
      bizMap.set(id, m);
    }
  });

  paySnap?.forEach((d) => {
    payments.push(mapPaymentDoc(d.id, d.data() || {}));
  });
  payments.sort((a, b) => new Date(b.paymentDate).getTime() - new Date(a.paymentDate).getTime());

  tktSnap?.forEach((d) => {
    tickets.push(mapTicketDoc(d.id, d.data() || {}));
  });
  tickets.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  annSnap?.forEach((d) => {
    announcements.push(mapAnnouncementDoc(d.id, d.data() || {}));
  });
  announcements.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  // Bounded batched reads for /businesses/{id}/subscriptions/current (max 100 businesses, 10 at a time)
  const bizIds = Array.from(bizMap.keys()).slice(0, 100);
  const subsMap = new Map<string, Record<string, any> | null>();
  const chunkSize = 10;
  for (let i = 0; i < bizIds.length; i += chunkSize) {
    const chunk = bizIds.slice(i, i + chunkSize);
    const results = await Promise.all(
      chunk.map(async (id) => ({ id, sub: await readCurrentSubscriptionDoc(id) }))
    );
    results.forEach(({ id, sub }) => subsMap.set(id, sub));
  }

  const paymentsByBiz = new Map<string, AdminPaymentRow[]>();
  payments.forEach((p) => {
    const list = paymentsByBiz.get(p.businessId) || [];
    list.push(p);
    paymentsByBiz.set(p.businessId, list);
  });

  const ticketsByBiz = new Map<string, AdminSupportTicket[]>();
  tickets.forEach((t) => {
    const list = ticketsByBiz.get(t.businessId) || [];
    list.push(t);
    ticketsByBiz.set(t.businessId, list);
  });

  const clients: AdminClientRow[] = [];
  bizMap.forEach((biz, bizId) => {
    clients.push(buildClientRow(bizId, biz, mirrorMap.get(bizId), subsMap.get(bizId), paymentsByBiz, ticketsByBiz));
  });
  clients.sort((a, b) => a.businessName.localeCompare(b.businessName));

  return { clients, payments, tickets, announcements, mirrorMap };
}

async function resolveOwnerUidForBusiness(businessId: string): Promise<string> {
  const cached = businessOwnerUidCache.get(businessId);
  if (cached) return cached;
  try {
    const snap = await getDoc(doc(adminDb, 'businesses', businessId));
    if (snap.exists()) {
      const data = snap.data() || {};
      const ownerUid = String(data.ownerUid || data.ownerId || '');
      if (ownerUid) {
        businessOwnerUidCache.set(businessId, ownerUid);
        return ownerUid;
      }
    }
  } catch {
    // Fall through to empty string
  }
  return '';
}

export const adminFirestoreService = {
  async getOverview(): Promise<AdminOverviewPayload> {
    const { clients, payments, tickets } = await fetchClientsBundle();

    const verifiedClients = clients.filter((c) => c.verificationStatus === 'VERIFIED').length;
    const pendingVerificationCount = clients.filter(
      (c) => c.verificationStatus === 'PENDING' || c.verificationStatus === 'UNDER_REVIEW'
    ).length;
    const suspendedClients = clients.filter((c) => c.verificationStatus === 'SUSPENDED').length;

    const activePaidSubscriptions = clients.filter(
      (c) =>
        c.subscription.planId !== 'FREE_TRIAL' &&
        c.subscription.remainingDays >= 0 &&
        c.subscription.status !== 'CANCELLED'
    ).length;
    const trialSubscriptions = clients.filter((c) => c.subscription.planId === 'FREE_TRIAL').length;
    const expiringSoonCount = clients.filter(
      (c) =>
        c.subscription.remainingDays >= 0 &&
        c.subscription.remainingDays <= 7 &&
        c.subscription.status !== 'CANCELLED'
    ).length;
    const expiredSubscriptions = clients.filter(
      (c) => c.subscription.status === 'EXPIRED' || c.subscription.remainingDays < 0
    ).length;

    const totalRevenueInr = payments
      .filter((p) => ['SUCCESS', 'PAID'].includes(p.paymentStatus.toUpperCase()))
      .reduce((sum, p) => sum + p.amount, 0);

    const mrrEstimateInr = clients.reduce((sum, c) => {
      if (
        c.subscription.planId === 'FREE_TRIAL' ||
        c.subscription.status === 'CANCELLED' ||
        c.subscription.remainingDays < 0
      ) {
        return sum;
      }
      const monthlyValue =
        c.subscription.billingCycle === 'yearly'
          ? c.subscription.renewalAmount / 12
          : c.subscription.renewalAmount;
      return sum + monthlyValue;
    }, 0);

    return {
      summary: {
        totalClients: clients.length,
        verifiedClients,
        pendingVerificationCount,
        suspendedClients,
        activePaidSubscriptions,
        trialSubscriptions,
        expiringSoonCount,
        expiredSubscriptions,
        totalRevenueInr,
        mrrEstimateInr: Math.round(mrrEstimateInr),
        openTicketsCount: tickets.filter((t) => t.status === 'OPEN').length,
        inProgressTicketsCount: tickets.filter((t) => t.status === 'IN_PROGRESS').length,
        resolvedTicketsCount: tickets.filter((t) => t.status === 'RESOLVED' || t.status === 'CLOSED').length,
        urgentTicketsCount: tickets.filter(
          (t) => t.priority === 'URGENT' && t.status !== 'RESOLVED' && t.status !== 'CLOSED'
        ).length,
        openFraudAlertsCount: 0,
        totalInvoicesIssued: clients.reduce((s, c) => s + c.metrics.invoiceCount, 0),
        totalGmvInr: clients.reduce((s, c) => s + c.metrics.totalBilledAmount, 0),
      },
      clients,
      recentPayments: payments.slice(0, 100),
      recentTickets: tickets.slice(0, 50),
      recentAudit: [],
    };
  },

  async getClientDetail(businessId: string): Promise<AdminClientDetailPayload> {
    requireSignedInAdminUser();
    const bizId = sanitizeId(businessId, 'biz');

    let bizData: Record<string, any> | null = null;
    try {
      const snap = await getDoc(doc(adminDb, 'businesses', bizId));
      if (snap.exists()) bizData = snap.data() || {};
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `businesses/${bizId}`);
    }

    let mirrorData: Record<string, any> | undefined;
    try {
      const mSnap = await getDoc(doc(adminDb, 'admin_clients', bizId));
      if (mSnap.exists()) mirrorData = mSnap.data() || {};
    } catch {
      // Optional mirror doc
    }

    if (!bizData && mirrorData) {
      bizData = mirrorData;
    }
    if (!bizData) {
      throw new Error(`Client "${bizId}" was not found in Firestore.`);
    }

    const subData = await readCurrentSubscriptionDoc(bizId);

    const payments: AdminPaymentRow[] = [];
    try {
      const pSnap = await getDocs(
        query(collection(adminDb, 'admin_payments'), where('businessId', '==', bizId), limit(100))
      );
      pSnap.forEach((d) => payments.push(mapPaymentDoc(d.id, d.data() || {})));
      payments.sort((a, b) => new Date(b.paymentDate).getTime() - new Date(a.paymentDate).getTime());
    } catch {
      // Optional payments collection
    }

    const tickets: AdminSupportTicket[] = [];
    try {
      const tSnap = await getDocs(
        query(collection(adminDb, 'admin_tickets'), where('businessId', '==', bizId), limit(100))
      );
      tSnap.forEach((d) => tickets.push(mapTicketDoc(d.id, d.data() || {})));
      tickets.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    } catch {
      // Optional tickets collection
    }

    const paymentsByBiz = new Map<string, AdminPaymentRow[]>([[bizId, payments]]);
    const ticketsByBiz = new Map<string, AdminSupportTicket[]>([[bizId, tickets]]);

    const invoices: AdminClientDetailPayload['invoices'] = [];
    try {
      const invSnap = await getDocs(
        query(collection(adminDb, 'businesses', bizId, 'invoices'), limit(50))
      );
      invSnap.forEach((d) => {
        const inv = d.data() || {};
        invoices.push({
          id: d.id,
          invoiceNumber: String(inv.invoiceNumber || d.id),
          buyerName: String(inv.buyerName || inv.customerName || '—'),
          date: toIso(inv.date || inv.invoiceDate || inv.createdAt),
          grandTotal: Number(inv.grandTotal || inv.totalAmount || 0),
          paymentStatus: String(inv.paymentStatus || 'PAID'),
          status: String(inv.status || 'ISSUED'),
        });
      });
    } catch {
      // Optional invoices subcollection
    }

    return {
      client: buildClientRow(bizId, bizData, mirrorData, subData, paymentsByBiz, ticketsByBiz),
      payments,
      invoices,
      tickets,
      activeDevices: [],
      auditTrail: [],
    };
  },

  async updateBusinessStatus(
    businessId: string,
    payload: {
      status: 'VERIFIED' | 'REJECTED' | 'SUSPENDED' | 'UNDER_REVIEW';
      reviewNotes?: string;
      rejectionReason?: string;
    }
  ) {
    const user = requireSignedInAdminUser();
    const bizId = sanitizeId(businessId, 'biz');
    const verificationStatus = resolveVerificationStatus(payload.status);

    const bizUpdate: Record<string, unknown> = {
      verificationStatus,
      updatedByUid: user.uid,
      updatedAt: serverTimestamp(),
    };
    if (verificationStatus === 'VERIFIED') {
      bizUpdate.verifiedAt = serverTimestamp();
    }
    const reviewNotes = clamp(payload.reviewNotes, 500);
    if (reviewNotes) bizUpdate.reviewNotes = reviewNotes;
    const rejectionReason = clamp(payload.rejectionReason, 500);
    if (rejectionReason) bizUpdate.rejectionReason = rejectionReason;

    try {
      await updateDoc(doc(adminDb, 'businesses', bizId), bizUpdate);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${bizId}`);
    }

    const mirrorPayload: Record<string, unknown> = {
      businessId: bizId,
      verificationStatus,
      updatedByUid: user.uid,
      updatedAt: serverTimestamp(),
    };
    const knownName = businessNameCache.get(bizId);
    if (knownName) mirrorPayload.businessName = knownName;

    try {
      await setDoc(doc(adminDb, 'admin_clients', bizId), mirrorPayload, { merge: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admin_clients/${bizId}`);
    }

    return { success: true, business: { businessId: bizId, verificationStatus } };
  },

  async updateClientSubscription(
    businessId: string,
    payload: {
      planId?: AdminPlanId;
      billingCycle?: 'monthly' | 'yearly';
      status?: AdminSubStatus;
      extendDays?: number;
      expiryDate?: string;
      autoRenew?: boolean;
      manualPaymentAmount?: number;
      manualPaymentRef?: string;
      manualPaymentMethod?: string;
      note?: string;
    }
  ) {
    const user = requireSignedInAdminUser();
    const bizId = sanitizeId(businessId, 'biz');
    const existingSub = await readCurrentSubscriptionDoc(bizId);
    const ownerUid = String(existingSub?.ownerUid || (await resolveOwnerUidForBusiness(bizId)));

    const planId = resolvePlanId(payload.planId || existingSub?.planId || 'FREE_TRIAL');
    const billingCycle: 'monthly' | 'yearly' =
      payload.billingCycle || (existingSub?.billingCycle === 'yearly' ? 'yearly' : 'monthly');
    const planMeta = PLAN_META[planId];
    const defaultFee = billingCycle === 'yearly' ? planMeta.yearly : planMeta.monthly;

    let expiryDateIso = payload.expiryDate
      ? toIso(payload.expiryDate)
      : toIso(existingSub?.expiryDate, new Date(Date.now() + 30 * 86400000).toISOString());

    if (payload.extendDays && Number.isFinite(payload.extendDays)) {
      const currentMs = new Date(expiryDateIso).getTime();
      const baseMs = Number.isNaN(currentMs) ? Date.now() : Math.max(Date.now(), currentMs);
      expiryDateIso = new Date(baseMs + payload.extendDays * 86400000).toISOString();
    }

    const remainingDays = computeRemainingDays(expiryDateIso);
    const status = resolveSubStatus(
      payload.status || existingSub?.status || (planId === 'FREE_TRIAL' ? 'TRIAL' : 'ACTIVE'),
      planId,
      remainingDays
    );

    const subPayload: Record<string, unknown> = {
      businessId: bizId,
      ownerUid,
      planId,
      planName: planMeta.name,
      billingCycle,
      status,
      amount: defaultFee,
      renewalAmount: defaultFee,
      expiryDate: expiryDateIso,
      autoRenew: payload.autoRenew ?? Boolean(existingSub?.autoRenew),
      updatedByUid: user.uid,
      updatedAt: serverTimestamp(),
    };
    if (!existingSub) {
      subPayload.id = 'current';
      subPayload.startDate = new Date().toISOString();
      subPayload.createdAt = serverTimestamp();
    }
    const note = clamp(payload.note, 500);
    if (note) subPayload.note = note;

    try {
      await setDoc(doc(adminDb, 'businesses', bizId, 'subscriptions', 'current'), subPayload, {
        merge: true,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `businesses/${bizId}/subscriptions/current`);
    }

    try {
      await updateDoc(doc(adminDb, 'businesses', bizId), {
        planId,
        expiryDate: expiryDateIso,
        updatedByUid: user.uid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${bizId}`);
    }

    try {
      const mirrorPayload: Record<string, unknown> = {
        businessId: bizId,
        planId,
        subStatus: status,
        billingCycle,
        expiryDate: expiryDateIso,
        updatedByUid: user.uid,
        updatedAt: serverTimestamp(),
      };
      const knownName = businessNameCache.get(bizId);
      if (knownName) mirrorPayload.businessName = knownName;
      await setDoc(doc(adminDb, 'admin_clients', bizId), mirrorPayload, { merge: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admin_clients/${bizId}`);
    }

    let paymentRecord: AdminPaymentRow | null = null;
    if (payload.manualPaymentAmount && payload.manualPaymentAmount > 0) {
      const payId = `pay_${Date.now()}`;
      const txnId = clamp(payload.manualPaymentRef, 120) || `TXN-${Date.now()}`;
      const receiptNumber = `RCPT-${String(Date.now()).slice(-6)}`;
      const paymentDate = new Date().toISOString();
      const businessName = businessNameCache.get(bizId) || bizId;
      const payDoc = {
        id: payId,
        businessId: bizId,
        businessName: businessName.slice(0, 160),
        subscriptionId: 'current',
        transactionId: txnId,
        receiptNumber,
        planName: planMeta.name,
        billingCycle,
        method: clamp(payload.manualPaymentMethod, 40) || 'UPI / Manual',
        amount: Math.max(0, Number(payload.manualPaymentAmount)),
        currency: 'INR',
        paymentStatus: 'SUCCESS',
        paymentDate,
        updatedByUid: user.uid,
        createdAt: serverTimestamp(),
      };
      try {
        await setDoc(doc(adminDb, 'admin_payments', payId), payDoc);
        paymentRecord = mapPaymentDoc(payId, { ...payDoc, paymentDate });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `admin_payments/${payId}`);
      }
    }

    return {
      success: true,
      subscription: { ...subPayload, expiryDate: expiryDateIso },
      paymentRecord,
    };
  },

  async sendClientNotification(
    businessId: string,
    payload: {
      title: string;
      message: string;
      type?: 'SYSTEM' | 'REMINDER' | 'ANNOUNCEMENT' | 'PAYMENT' | 'SECURITY';
      link?: string;
    }
  ) {
    const user = requireSignedInAdminUser();
    const bizId = sanitizeId(businessId, 'biz');
    const ownerUid = await resolveOwnerUidForBusiness(bizId);
    const notifId = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const notifDoc = {
      id: notifId,
      businessId: bizId,
      ownerUid,
      notificationType: payload.type || 'SYSTEM',
      title: clamp(payload.title, 200) || 'Notification',
      message: clamp(payload.message, 2000) || '',
      isRead: false,
      link: clamp(payload.link, 300) || '/',
      createdByUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(adminDb, 'businesses', bizId, 'notifications', notifId), notifDoc);
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.CREATE,
        `businesses/${bizId}/notifications/${notifId}`
      );
    }

    return { success: true, notification: notifDoc };
  },

  async getTickets(params?: { status?: string; priority?: string; q?: string }) {
    requireSignedInAdminUser();
    const all: AdminSupportTicket[] = [];
    try {
      const snap = await getDocs(query(collection(adminDb, 'admin_tickets'), limit(200)));
      snap.forEach((d) => all.push(mapTicketDoc(d.id, d.data() || {})));
      all.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'admin_tickets');
    }

    const counts = {
      all: all.length,
      open: all.filter((t) => t.status === 'OPEN').length,
      inProgress: all.filter((t) => t.status === 'IN_PROGRESS').length,
      resolved: all.filter((t) => t.status === 'RESOLVED' || t.status === 'CLOSED').length,
    };

    const q = (params?.q || '').trim().toLowerCase();
    const filtered = all.filter((t) => {
      if (params?.status && params.status !== 'ALL') {
        if (params.status === 'RESOLVED') {
          if (t.status !== 'RESOLVED' && t.status !== 'CLOSED') return false;
        } else if (t.status !== params.status) {
          return false;
        }
      }
      if (params?.priority && params.priority !== 'ALL' && t.priority !== params.priority) {
        return false;
      }
      if (!q) return true;
      return (
        t.ticketNumber.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        t.businessName.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q)
      );
    });

    return { tickets: filtered, counts };
  },

  async createTicket(payload: {
    businessId: string;
    category: TicketCategory;
    priority: TicketPriority;
    subject: string;
    description: string;
    notifyClient?: boolean;
  }) {
    const user = requireSignedInAdminUser();
    const bizId = sanitizeId(payload.businessId, 'biz');
    const ticketId = `tkt_${Date.now()}`;
    const ticketNumber = `NX-${String(Date.now()).slice(-6)}`;
    const businessName = businessNameCache.get(bizId) || bizId;

    const category = VALID_TICKET_CAT.has(payload.category) ? payload.category : 'ACCOUNT';
    const priority = VALID_TICKET_PRI.has(payload.priority) ? payload.priority : 'MEDIUM';

    const docData = {
      id: ticketId,
      ticketNumber,
      businessId: bizId,
      businessName: businessName.slice(0, 160),
      category,
      priority,
      status: 'OPEN' as TicketStatus,
      subject: clamp(payload.subject, 200) || 'Support Request',
      description: clamp(payload.description, 1500),
      messages: [],
      updatedByUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(adminDb, 'admin_tickets', ticketId), docData);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `admin_tickets/${ticketId}`);
    }

    if (payload.notifyClient) {
      void this.sendClientNotification(bizId, {
        title: `Support Ticket ${ticketNumber}`,
        message: docData.subject,
        type: 'SYSTEM',
      }).catch(() => {});
    }

    return { success: true, ticket: mapTicketDoc(ticketId, { ...docData, createdAt: new Date().toISOString() }) };
  },

  async updateTicket(
    ticketId: string,
    payload: {
      status?: TicketStatus;
      priority?: TicketPriority;
      assignedTo?: string;
      resolutionSummary?: string;
      replyText?: string;
      isInternal?: boolean;
    }
  ) {
    const user = requireSignedInAdminUser();
    const id = sanitizeId(ticketId, 'tkt');
    const ref = doc(adminDb, 'admin_tickets', id);

    let existing: Record<string, any> = {};
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) existing = snap.data() || {};
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `admin_tickets/${id}`);
    }

    const updates: Record<string, unknown> = {
      updatedByUid: user.uid,
      updatedAt: serverTimestamp(),
    };

    if (payload.status && VALID_TICKET_STATUS.has(payload.status)) {
      updates.status = payload.status;
      if (payload.status === 'RESOLVED' || payload.status === 'CLOSED') {
        updates.resolvedAt = serverTimestamp();
      }
    }
    if (payload.priority && VALID_TICKET_PRI.has(payload.priority)) {
      updates.priority = payload.priority;
    }
    if (payload.assignedTo !== undefined) {
      updates.assignedTo = clamp(payload.assignedTo, 120);
    }
    if (payload.resolutionSummary !== undefined) {
      updates.resolutionSummary = clamp(payload.resolutionSummary, 800);
    }

    if (payload.replyText && payload.replyText.trim()) {
      const prevMsgs = Array.isArray(existing.messages) ? existing.messages : [];
      const newMsg = {
        id: `msg_${Date.now()}`,
        authorRole: 'ADMIN',
        authorName: user.displayName || user.email || 'Admin',
        text: clamp(payload.replyText, 1500),
        isInternal: Boolean(payload.isInternal),
        createdAt: new Date().toISOString(),
      };
      updates.messages = [...prevMsgs.slice(-99), newMsg];
    }

    try {
      await updateDoc(ref, updates);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `admin_tickets/${id}`);
    }

    const merged = {
      ...existing,
      ...updates,
      updatedAt: new Date().toISOString(),
      resolvedAt:
        updates.resolvedAt !== undefined ? new Date().toISOString() : existing.resolvedAt,
    };
    return { success: true, ticket: mapTicketDoc(id, merged) };
  },

  async getAnnouncements(): Promise<{ announcements: AdminAnnouncement[] }> {
    requireSignedInAdminUser();
    const list: AdminAnnouncement[] = [];
    try {
      const snap = await getDocs(query(collection(adminDb, 'admin_announcements'), limit(100)));
      snap.forEach((d) => list.push(mapAnnouncementDoc(d.id, d.data() || {})));
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'admin_announcements');
    }
    return { announcements: list };
  },

  async createAnnouncement(payload: {
    title: string;
    message: string;
    category: string;
    targetAudience: string;
    publishImmediately?: boolean;
  }) {
    const user = requireSignedInAdminUser();
    const id = `ann_${Date.now()}`;
    const isPublished = Boolean(payload.publishImmediately);
    const docData: Record<string, unknown> = {
      id,
      title: clamp(payload.title, 200) || 'Announcement',
      message: clamp(payload.message, 2000),
      category: clamp(payload.category, 64) || 'GENERAL',
      targetAudience: clamp(payload.targetAudience, 64) || 'ALL',
      isPublished,
      createdBy: user.displayName || user.email || 'Admin',
      updatedByUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (isPublished) {
      docData.publishedAt = serverTimestamp();
    }

    try {
      await setDoc(doc(adminDb, 'admin_announcements', id), docData);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `admin_announcements/${id}`);
    }

    return {
      success: true,
      announcement: mapAnnouncementDoc(id, {
        ...docData,
        createdAt: new Date().toISOString(),
        publishedAt: isPublished ? new Date().toISOString() : undefined,
      }),
    };
  },

  async publishAnnouncement(id: string) {
    const user = requireSignedInAdminUser();
    const annId = sanitizeId(id, 'ann');
    try {
      await updateDoc(doc(adminDb, 'admin_announcements', annId), {
        isPublished: true,
        publishedAt: serverTimestamp(),
        updatedByUid: user.uid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `admin_announcements/${annId}`);
    }
    return { success: true };
  },

  async deleteAnnouncement(id: string) {
    requireSignedInAdminUser();
    const annId = sanitizeId(id, 'ann');
    try {
      await deleteDoc(doc(adminDb, 'admin_announcements', annId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `admin_announcements/${annId}`);
    }
    return { success: true };
  },

  async getTeamAccounts(): Promise<{ accounts: AdminTeamAccount[] }> {
    const user = requireSignedInAdminUser();
    const accounts: AdminTeamAccount[] = [];
    let hasPrimaryOwner = false;

    try {
      const snap = await getDocs(query(collection(adminDb, 'admins'), limit(100)));
      snap.forEach((d) => {
        const data = d.data() || {};
        const roleRaw = String(data.role || 'SUPPORT_AGENT').toUpperCase() as AdminRole;
        const email = String(data.adminEmail || data.email || '');
        if (email.toLowerCase() === PRIMARY_OWNER_EMAIL) hasPrimaryOwner = true;
        accounts.push({
          id: d.id,
          userId: String(data.userId || d.id),
          adminName: String(data.adminName || data.name || 'Admin Staff'),
          adminEmail: email,
          role: VALID_ROLES.has(roleRaw) ? roleRaw : 'SUPPORT_AGENT',
          active: data.active !== false,
          createdAt: toIso(data.createdAt, new Date().toISOString()),
          lastLoginAt: data.lastLoginAt ? toIso(data.lastLoginAt) : undefined,
        });
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'admins');
    }

    if (!hasPrimaryOwner) {
      accounts.unshift({
        id: user.email?.toLowerCase() === PRIMARY_OWNER_EMAIL ? user.uid : 'owner',
        userId: user.email?.toLowerCase() === PRIMARY_OWNER_EMAIL ? user.uid : 'owner',
        adminName: user.email?.toLowerCase() === PRIMARY_OWNER_EMAIL ? user.displayName || 'Rajesh Kumar' : 'Primary Owner',
        adminEmail: PRIMARY_OWNER_EMAIL,
        role: 'OWNER',
        active: true,
        createdAt: new Date().toISOString(),
        lastLoginAt: user.email?.toLowerCase() === PRIMARY_OWNER_EMAIL ? new Date().toISOString() : undefined,
      });
    }

    return { accounts };
  },

  async createTeamAccount(payload: {
    userId: string;
    adminName: string;
    adminEmail: string;
    role: AdminRole;
  }) {
    const user = requireSignedInAdminUser();
    const uid = sanitizeId(payload.userId, 'adm');
    const role: AdminRole = VALID_ROLES.has(payload.role) ? payload.role : 'SUPPORT_AGENT';
    const docData = {
      uid,
      userId: uid,
      adminName: clamp(payload.adminName, 120) || 'Admin Staff',
      adminEmail: clamp(payload.adminEmail, 160),
      role,
      active: true,
      updatedByUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(adminDb, 'admins', uid), docData);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `admins/${uid}`);
    }
    return {
      success: true,
      account: {
        id: uid,
        userId: uid,
        adminName: docData.adminName,
        adminEmail: docData.adminEmail,
        role,
        active: true,
        createdAt: new Date().toISOString(),
      },
    };
  },

  async updateTeamAccount(
    id: string,
    payload: { active?: boolean; role?: AdminRole; adminName?: string }
  ) {
    const user = requireSignedInAdminUser();
    const uid = sanitizeId(id, 'adm');
    const updates: Record<string, unknown> = {
      updatedByUid: user.uid,
      updatedAt: serverTimestamp(),
    };
    if (payload.active !== undefined) updates.active = Boolean(payload.active);
    if (payload.role && VALID_ROLES.has(payload.role)) updates.role = payload.role;
    if (payload.adminName !== undefined) updates.adminName = clamp(payload.adminName, 120);

    try {
      await updateDoc(doc(adminDb, 'admins', uid), updates);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `admins/${uid}`);
    }
    return {
      success: true,
      account: {
        id: uid,
        userId: uid,
        adminName: String(updates.adminName || ''),
        adminEmail: '',
        role: (updates.role as AdminRole) || 'SUPPORT_AGENT',
        active: payload.active ?? true,
        createdAt: new Date().toISOString(),
      },
    };
  },

  async deleteTeamAccount(id: string) {
    requireSignedInAdminUser();
    const uid = sanitizeId(id, 'adm');
    try {
      await deleteDoc(doc(adminDb, 'admins', uid));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `admins/${uid}`);
    }
    return { success: true };
  },

  async updateMyProfile(payload: { adminName: string; role?: AdminRole }) {
    const user = requireSignedInAdminUser();
    const cleanName = clamp(payload.adminName, 120);
    if (!cleanName) {
      throw new Error('Display name cannot be empty.');
    }
    await updateAdminFirebaseDisplayName(cleanName);

    const role: AdminRole =
      payload.role && VALID_ROLES.has(payload.role)
        ? payload.role
        : user.email?.toLowerCase() === PRIMARY_OWNER_EMAIL
          ? 'OWNER'
          : 'SUPPORT_AGENT';

    try {
      await setDoc(
        doc(adminDb, 'admins', user.uid),
        {
          uid: user.uid,
          userId: user.uid,
          adminName: cleanName,
          adminEmail: user.email || '',
          role,
          active: true,
          updatedByUid: user.uid,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      // Non-fatal if rules restrict /admins writes for non-owner staff; Auth displayName is already saved
      console.warn('Could not mirror profile name to /admins:', err);
    }

    return { success: true, adminName: cleanName };
  },

  async getFraudCenter(): Promise<AdminFraudCenterPayload> {
    const { clients } = await fetchClientsBundle();
    return {
      pendingVerifications: clients
        .filter((c) => c.verificationStatus === 'PENDING' || c.verificationStatus === 'UNDER_REVIEW')
        .map((c) => ({
          businessId: c.businessId,
          businessName: c.businessName,
          ownerName: c.ownerName,
          mobile: c.mobile,
          gstin: c.gstin,
          verificationStatus: c.verificationStatus,
          createdAt: c.createdAt,
        })),
      suspendedBusinesses: clients
        .filter((c) => c.verificationStatus === 'SUSPENDED')
        .map((c) => ({
          businessId: c.businessId,
          businessName: c.businessName,
          ownerName: c.ownerName,
          mobile: c.mobile,
          verificationStatus: c.verificationStatus,
        })),
      fraudAlerts: [],
      auditEvents: [],
    };
  },

  async getReports(params?: { from?: string; to?: string; plan?: string }): Promise<AdminReportsPayload> {
    const { clients, payments } = await fetchClientsBundle();
    const now = new Date();
    const defaultFrom = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
    const defaultTo = now.toISOString().slice(0, 10);
    const from = params?.from || defaultFrom;
    const to = params?.to || defaultTo;
    const planFilter = params?.plan && params.plan !== 'ALL' ? params.plan : 'ALL';

    const inRange = (iso: string) => {
      const key = iso ? iso.slice(0, 10) : '';
      return Boolean(key) && key >= from && key <= to;
    };

    const filteredClients =
      planFilter === 'ALL' ? clients : clients.filter((c) => c.subscription.planId === planFilter);

    const joined = filteredClients
      .filter((c) => inRange(c.createdAt))
      .map((c) => ({
        businessId: c.businessId,
        businessName: c.businessName,
        ownerName: c.ownerName,
        ownerEmail: c.ownerEmail,
        mobile: c.mobile,
        planId: c.subscription.planId,
        planName: c.subscription.planName,
        status: c.subscription.status,
        verificationStatus: c.verificationStatus,
        joinedAt: c.createdAt,
        dateKey: c.createdAt.slice(0, 10),
        expiryDate: c.subscription.expiryDate,
        totalPaidInr: c.metrics.totalSubscriptionPaid,
      }));

    const expired = filteredClients
      .filter((c) => c.subscription.remainingDays < 0 && inRange(c.subscription.expiryDate))
      .map((c) => ({
        businessId: c.businessId,
        businessName: c.businessName,
        ownerName: c.ownerName,
        ownerEmail: c.ownerEmail,
        mobile: c.mobile,
        planId: c.subscription.planId,
        planName: c.subscription.planName,
        status: c.subscription.status,
        joinedAt: c.createdAt,
        expiryDate: c.subscription.expiryDate,
        dateKey: c.subscription.expiryDate.slice(0, 10),
        daysExpired: Math.abs(c.subscription.remainingDays),
        totalPaidInr: c.metrics.totalSubscriptionPaid,
      }));

    const clientById = new Map(clients.map((c) => [c.businessId, c]));
    const paid = payments
      .filter((p) => inRange(p.paymentDate) && ['SUCCESS', 'PAID'].includes(p.paymentStatus.toUpperCase()))
      .filter((p) => {
        if (planFilter === 'ALL') return true;
        return clientById.get(p.businessId)?.subscription.planId === planFilter;
      })
      .map((p) => {
        const c = clientById.get(p.businessId);
        return {
          id: p.id,
          transactionId: p.transactionId,
          receiptNumber: p.receiptNumber,
          businessId: p.businessId,
          businessName: p.businessName || c?.businessName || p.businessId,
          ownerName: c?.ownerName || '',
          mobile: c?.mobile || '',
          planId: c?.subscription.planId || 'BASIC',
          planName: p.planName,
          billingCycle: p.billingCycle || 'monthly',
          billingAction: 'RENEWAL',
          method: p.method || 'UPI / Manual',
          amount: p.amount,
          currency: p.currency,
          paymentStatus: p.paymentStatus,
          paymentDate: p.paymentDate,
          dateKey: p.paymentDate.slice(0, 10),
        };
      });

    const totalRevenueInr = paid.reduce((s, p) => s + p.amount, 0);
    const planIds: AdminPlanId[] = ['FREE_TRIAL', 'BASIC', 'PRO', 'ULTRA_PRO'];
    const planBreakdown = planIds.map((pid) => ({
      planId: pid,
      planName: PLAN_META[pid].name,
      joinedCount: joined.filter((j) => j.planId === pid).length,
      expiredCount: expired.filter((e) => e.planId === pid).length,
      paidCount: paid.filter((p) => p.planId === pid).length,
      revenueInr: paid.filter((p) => p.planId === pid).reduce((s, p) => s + p.amount, 0),
    }));

    const dayMap = new Map<string, { date: string; joined: number; expired: number; paidCount: number; revenueInr: number }>();
    const touchDay = (key: string) => {
      let row = dayMap.get(key);
      if (!row) {
        row = { date: key, joined: 0, expired: 0, paidCount: 0, revenueInr: 0 };
        dayMap.set(key, row);
      }
      return row;
    };
    joined.forEach((j) => touchDay(j.dateKey).joined++);
    expired.forEach((e) => touchDay(e.dateKey).expired++);
    paid.forEach((p) => {
      const row = touchDay(p.dateKey);
      row.paidCount++;
      row.revenueInr += p.amount;
    });

    return {
      range: { from, to, plan: planFilter },
      summary: {
        joinedCount: joined.length,
        expiredCount: expired.length,
        paidCount: paid.length,
        paidBusinessesCount: new Set(paid.map((p) => p.businessId)).size,
        totalRevenueInr,
        avgTicketInr: paid.length ? Math.round(totalRevenueInr / paid.length) : 0,
      },
      planBreakdown,
      dailySeries: Array.from(dayMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
      joined,
      expired,
      paid,
    };
  },

  async getCloudFleet(): Promise<AdminCloudFleetPayload> {
    const { clients, payments, tickets, announcements, mirrorMap } = await fetchClientsBundle();
    const fleet: AdminCloudFleetRow[] = clients.map((c) => {
      const m = mirrorMap.get(c.businessId);
      const storageMode = m?.storageMode === 'LOCAL_ONLY' ? 'LOCAL_ONLY' : 'HYBRID_CLOUD';
      return {
        businessId: c.businessId,
        businessName: c.businessName,
        ownerName: c.ownerName,
        planId: c.subscription.planId,
        planName: c.subscription.planName,
        subStatus: c.subscription.status,
        storageMode,
        totalCloudRecords: Number(m?.totalCloudRecords || c.metrics.invoiceCount || 0),
        preservedCloudRecords: 0,
        syncedDevicesCount: Number(m?.syncedDevicesCount || c.metrics.activeDevicesCount || 0),
        backupCount: 0,
        lastSyncedAt: m?.updatedAt ? toIso(m.updatedAt) : null,
        latestMigrationVerified: true,
      };
    });

    return {
      success: true,
      summary: {
        totalClients: fleet.length,
        activeCloudClients: fleet.filter((f) => f.storageMode === 'HYBRID_CLOUD').length,
        localOnlyClients: fleet.filter((f) => f.storageMode === 'LOCAL_ONLY').length,
        totalCloudRecords: fleet.reduce((s, f) => s + f.totalCloudRecords, 0),
        totalPreservedRecordsOnNonCloud: 0,
        totalSyncedDevices: fleet.reduce((s, f) => s + f.syncedDevicesCount, 0),
        totalVerifiedBackups: 0,
      },
      fleet,
      syncPayload: {
        clients,
        payments,
        tickets,
        announcements,
      },
      generatedAt: new Date().toISOString(),
    };
  },

  async getGstDashboard(params?: {
    startDate?: string;
    endDate?: string;
    category?: string;
  }): Promise<AdminGstDashboardPayload> {
    const { clients } = await fetchClientsBundle();
    const startDate =
      params?.startDate || new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
    const endDate = params?.endDate || new Date().toISOString().slice(0, 10);
    const gstRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

    const rows = clients.map((c) => {
      const hasGstin = Boolean(c.gstin.trim());
      const valid = hasGstin && gstRegex.test(c.gstin.trim().toUpperCase());
      const registrationCategory = hasGstin ? 'REGULAR' : 'NON_GST';
      const categoryLabel = hasGstin ? 'Regular GST' : 'Unregistered / Non-GST';
      return {
        businessId: c.businessId,
        businessName: c.businessName,
        ownerName: c.ownerName,
        mobile: c.mobile,
        planId: c.subscription.planId,
        subscriptionStatus: c.subscription.status,
        registrationCategory,
        categoryLabel,
        gstin: c.gstin,
        gstinValid: valid,
        annualTurnoverSlab: '—',
        applicableFormCodes: hasGstin ? ['GSTR-1', 'GSTR-3B'] : [],
        filedFormsCount: 0,
        pendingFormsCount: 0,
        periodInvoicesCount: c.metrics.invoiceCount,
        periodTaxableSales: c.metrics.totalBilledAmount,
        periodOutputTax: 0,
        periodEligibleItc: 0,
        periodNetCashTax: 0,
        compositionTaxPayable: 0,
        complianceScorePercent: hasGstin ? (valid ? 85 : 40) : 100,
        mismatchAlertsCount: hasGstin && !valid ? 1 : 0,
      };
    });

    const filtered =
      params?.category && params.category !== 'ALL'
        ? rows.filter((r) => r.registrationCategory === params.category)
        : rows;

    const regRows = rows.filter((r) => r.registrationCategory === 'REGULAR');
    const nonGstRows = rows.filter((r) => r.registrationCategory === 'NON_GST');

    return {
      success: true,
      period: { startDate, endDate, label: `${startDate} to ${endDate}` },
      summary: {
        totalBusinesses: rows.length,
        gstRegisteredCount: regRows.length,
        nonGstCount: nonGstRows.length,
        validGstinCount: regRows.filter((r) => r.gstinValid).length,
        totalPlatformTaxableSales: rows.reduce((s, r) => s + r.periodTaxableSales, 0),
        totalPlatformOutputTax: 0,
        totalPlatformNetCashTax: 0,
        totalComplianceIssues: rows.reduce((s, r) => s + r.mismatchAlertsCount, 0),
      },
      categoryBreakdown: [
        {
          category: 'REGULAR',
          label: 'Regular GST',
          count: regRows.length,
          totalSales: regRows.reduce((s, r) => s + r.periodTaxableSales, 0),
          totalTax: 0,
        },
        {
          category: 'NON_GST',
          label: 'Unregistered / Non-GST',
          count: nonGstRows.length,
          totalSales: nonGstRows.reduce((s, r) => s + r.periodTaxableSales, 0),
          totalTax: 0,
        },
      ],
      clients: filtered,
    };
  },

  async getBusinessCategoryGstReport(
    businessId: string,
    params?: { startDate?: string; endDate?: string }
  ): Promise<AdminBusinessGstReportPayload> {
    const detail = await this.getClientDetail(businessId);
    const startDate =
      params?.startDate || new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
    const endDate = params?.endDate || new Date().toISOString().slice(0, 10);
    const hasGstin = Boolean(detail.client.gstin.trim());
    return {
      success: true,
      business: detail.client,
      report: {
        generatedAt: new Date().toISOString(),
        profile: {
          legalName: detail.client.legalName || detail.client.businessName,
          gstin: detail.client.gstin,
        },
        categoryMeta: {
          label: hasGstin ? 'Regular GST' : 'Unregistered / Non-GST',
        },
        period: { startDate, endDate, label: `${startDate} to ${endDate}` },
        kpis: {
          complianceScorePercent: hasGstin ? 85 : 100,
          totalTaxableSales: detail.client.metrics.totalBilledAmount,
          outputCgst: 0,
          outputSgst: 0,
          outputIgst: 0,
          totalOutputTax: 0,
          totalEligibleItc: 0,
          ineligibleItc: 0,
          rcmTaxLiability: 0,
          compositionTaxPayable: 0,
          netTotalCashPayable: 0,
          closingItcCreditCarryForward: 0,
        },
        applicableForms: hasGstin
          ? [
              { formCode: 'GSTR-1', frequency: 'Monthly', dueDateRule: '11th of next month', mandatory: true, reason: 'Outward supplies' },
              { formCode: 'GSTR-3B', frequency: 'Monthly', dueDateRule: '20th of next month', mandatory: true, reason: 'Summary return & tax payment' },
            ]
          : [],
        salesRegister: detail.invoices.map((inv) => ({
          invoiceNumber: inv.invoiceNumber,
          date: inv.date,
          customerName: inv.buyerName,
          customerGstin: '',
          placeOfSupply: detail.client.stateCode || '',
          supplyType: 'B2C',
          rcm: 'NO',
          taxableValue: inv.grandTotal,
          cgst: 0,
          sgst: 0,
          igst: 0,
          grandTotal: inv.grandTotal,
        })),
      },
      filingStatuses: [],
      eInvoices: [],
      eWayBills: [],
      tailoredReportKeys: ['salesRegister'],
    };
  },

  async triggerExpiryReminders() {
    const { clients } = await fetchClientsBundle();
    const expiring = clients.filter(
      (c) =>
        c.subscription.remainingDays >= 0 &&
        c.subscription.remainingDays <= 7 &&
        c.subscription.status !== 'CANCELLED'
    );
    let sent = 0;
    for (const c of expiring.slice(0, 25)) {
      await this.sendClientNotification(c.businessId, {
        title: `Subscription Expiring Soon (${c.subscription.remainingDays}d left)`,
        message: `Your ${c.subscription.planName} plan for ${c.businessName} expires on ${c.subscription.expiryDate.slice(0, 10)}. Please renew to avoid interruption.`,
        type: 'REMINDER',
      });
      sent++;
    }
    return { success: true, evaluatedCount: clients.length, remindersSent: sent };
  },

  async askBot(payload: { question: string }): Promise<AdminBotAskResponse> {
    const ov = await this.getOverview();
    const q = payload.question.trim().toLowerCase();
    const matched = ov.clients
      .filter(
        (c) =>
          q.length > 2 &&
          (c.businessName.toLowerCase().includes(q) ||
            c.ownerName.toLowerCase().includes(q) ||
            c.mobile.includes(q))
      )
      .slice(0, 5)
      .map((c) => ({
        businessId: c.businessId,
        businessName: c.businessName,
        ownerName: c.ownerName,
        planName: c.subscription.planName,
        subStatus: c.subscription.status,
      }));

    return {
      success: true,
      answer:
        `Live Firestore snapshot: ${ov.summary.totalClients} clients (${ov.summary.activePaidSubscriptions} paid active, ${ov.summary.trialSubscriptions} trial, ${ov.summary.expiringSoonCount} expiring within 7 days, ${ov.summary.expiredSubscriptions} expired). Open/in-progress tickets: ${ov.summary.openTicketsCount + ov.summary.inProgressTicketsCount}. Total recorded subscription revenue: ₹${ov.summary.totalRevenueInr.toLocaleString('en-IN')}. (Connect an Express backend URL for full AI Q&A.)`,
      matchedClients: matched,
      suggestedSection: 'overview',
      followUps: ['Show expiring clients', 'Check open support tickets', 'Review pending verifications'],
      modelUsed: 'firestore-summary',
      generatedAt: new Date().toISOString(),
    };
  },
};
