import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  adminAuth,
  adminDb,
  handleFirestoreError,
  OperationType,
} from '../firebaseAdmin';
import {
  adminApi,
  AdminCloudFleetPayload,
  AdminCloudRestoreResponse,
} from './adminApi';

export interface AdminCloudSnapshotItem {
  id: string;
  adminEmail: string;
  adminUid: string;
  clientsCount: number;
  paymentsCount: number;
  ticketsCount: number;
  announcementsCount: number;
  checksum: string;
  createdAtIso: string;
}

export interface AdminFirestoreStats {
  clientsCount: number;
  paymentsCount: number;
  ticketsCount: number;
  announcementsCount: number;
  snapshotsCount: number;
  latestSnapshots: AdminCloudSnapshotItem[];
}

export interface AdminCloudSyncResult {
  clientsSynced: number;
  paymentsInserted: number;
  paymentsSkipped: number;
  ticketsSynced: number;
  announcementsSynced: number;
  snapshotId: string;
  checksum: string;
}

const VALID_VERIFICATION = new Set([
  'PENDING',
  'UNDER_REVIEW',
  'VERIFIED',
  'REJECTED',
  'SUSPENDED',
]);
const VALID_PLANS = new Set(['FREE_TRIAL', 'BASIC', 'PRO', 'ULTRA_PRO']);
const VALID_SUB_STATUS = new Set(['ACTIVE', 'EXPIRING_SOON', 'EXPIRED', 'CANCELLED', 'TRIAL']);
const VALID_TICKET_CAT = new Set(['BILLING', 'SUBSCRIPTION', 'GST', 'TECHNICAL', 'ACCOUNT']);
const VALID_TICKET_PRI = new Set(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);
const VALID_TICKET_STATUS = new Set(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']);

function sanitizeDocId(raw: string, fallbackPrefix: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return cleaned.length > 0 ? cleaned : `${fallbackPrefix}_${Date.now()}`;
}

function clampString(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function computeSimpleChecksum(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex =
    ((h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0'));
  return `nxadm_${hex}`;
}

function timestampToIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (value && typeof value === 'object' && typeof (value as any).toDate === 'function') {
    return (value as any).toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function ensureAdminFirebaseSignedIn() {
  const user = adminAuth.currentUser;
  if (!user || !user.uid) {
    throw new Error('Sign in with your verified Owner/Admin Google account first to access Firestore.');
  }
  if (!user.emailVerified) {
    throw new Error('Verified email is required to read or write Admin Firestore collections.');
  }
  return user;
}

export async function loadAdminCloudStatsFromFirestore(): Promise<AdminFirestoreStats> {
  ensureAdminFirebaseSignedIn();

  let clientsCount = 0;
  let paymentsCount = 0;
  let ticketsCount = 0;
  let announcementsCount = 0;
  const latestSnapshots: AdminCloudSnapshotItem[] = [];

  try {
    const snap = await getDocs(query(collection(adminDb, 'admin_clients'), limit(200)));
    clientsCount = snap.size;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_clients');
  }

  try {
    const snap = await getDocs(query(collection(adminDb, 'admin_payments'), limit(200)));
    paymentsCount = snap.size;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_payments');
  }

  try {
    const snap = await getDocs(query(collection(adminDb, 'admin_tickets'), limit(200)));
    ticketsCount = snap.size;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_tickets');
  }

  try {
    const snap = await getDocs(query(collection(adminDb, 'admin_announcements'), limit(100)));
    announcementsCount = snap.size;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_announcements');
  }

  try {
    const snap = await getDocs(query(collection(adminDb, 'admin_cloud_snapshots'), limit(50)));
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      latestSnapshots.push({
        id: String(d.id || docSnap.id),
        adminEmail: String(d.adminEmail || ''),
        adminUid: String(d.adminUid || ''),
        clientsCount: Number(d.clientsCount || 0),
        paymentsCount: Number(d.paymentsCount || 0),
        ticketsCount: Number(d.ticketsCount || 0),
        announcementsCount: Number(d.announcementsCount || 0),
        checksum: String(d.checksum || ''),
        createdAtIso: timestampToIso(d.createdAt),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_cloud_snapshots');
  }

  latestSnapshots.sort(
    (a, b) => new Date(b.createdAtIso).getTime() - new Date(a.createdAtIso).getTime()
  );

  return {
    clientsCount,
    paymentsCount,
    ticketsCount,
    announcementsCount,
    snapshotsCount: latestSnapshots.length,
    latestSnapshots: latestSnapshots.slice(0, 15),
  };
}

export async function syncAdminConsoleToFirestore(
  fleetPayload: AdminCloudFleetPayload
): Promise<AdminCloudSyncResult> {
  const user = ensureAdminFirebaseSignedIn();
  const uid = user.uid;
  const adminEmail = (user.email || 'rajeshkmr.business@gmail.com').slice(0, 160);

  const fleetByBizId = new Map(fleetPayload.fleet.map((f) => [f.businessId, f]));

  let clientsSynced = 0;
  let paymentsInserted = 0;
  let paymentsSkipped = 0;
  let ticketsSynced = 0;
  let announcementsSynced = 0;

  // 1. Sync admin_clients/{businessId}
  for (const client of fleetPayload.syncPayload.clients || []) {
    const bizId = sanitizeDocId(client.businessId, 'biz');
    const fleetRow = fleetByBizId.get(client.businessId);
    const ref = doc(adminDb, 'admin_clients', bizId);

    const verificationStatus = VALID_VERIFICATION.has(client.verificationStatus)
      ? client.verificationStatus
      : 'PENDING';
    const planId = VALID_PLANS.has(client.subscription?.planId)
      ? client.subscription.planId
      : 'FREE_TRIAL';
    const subStatus = VALID_SUB_STATUS.has(client.subscription?.status)
      ? client.subscription.status
      : 'TRIAL';
    const storageMode = fleetRow?.storageMode === 'HYBRID_CLOUD' ? 'HYBRID_CLOUD' : 'LOCAL_ONLY';

    const updatableFields: Record<string, unknown> = {
      businessName: (client.businessName || bizId).trim().slice(0, 160),
      verificationStatus,
      planId,
      subStatus,
      storageMode,
      totalCloudRecords: Math.max(0, Number(fleetRow?.totalCloudRecords || 0)),
      syncedDevicesCount: Math.max(0, Number(fleetRow?.syncedDevicesCount || 0)),
      totalPaidInr: Math.max(0, Number(client.metrics?.totalSubscriptionPaid || 0)),
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    };

    const ownerName = clampString(client.ownerName, 120);
    if (ownerName) updatableFields.ownerName = ownerName;
    const ownerEmail = clampString(client.ownerEmail, 160);
    if (ownerEmail) updatableFields.ownerEmail = ownerEmail;
    const mobile = clampString(client.mobile, 24);
    if (mobile) updatableFields.mobile = mobile;
    if (client.subscription?.billingCycle === 'monthly' || client.subscription?.billingCycle === 'yearly') {
      updatableFields.billingCycle = client.subscription.billingCycle;
    }
    const expiryDate = clampString(client.subscription?.expiryDate, 64);
    if (expiryDate) updatableFields.expiryDate = expiryDate;

    try {
      const existing = await getDoc(ref);
      if (existing.exists()) {
        await updateDoc(ref, updatableFields);
      } else {
        await setDoc(ref, {
          businessId: bizId,
          ...updatableFields,
          createdAt: serverTimestamp(),
        });
      }
      clientsSynced++;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admin_clients/${bizId}`);
    }
  }

  // 2. Append-only admin_payments/{paymentId}
  for (const pay of fleetPayload.syncPayload.payments || []) {
    const payId = sanitizeDocId(pay.id, 'pay');
    const bizId = sanitizeDocId(pay.businessId, 'biz');
    const ref = doc(adminDb, 'admin_payments', payId);

    try {
      const existing = await getDoc(ref);
      if (existing.exists()) {
        paymentsSkipped++;
        continue;
      }

      const payload: Record<string, unknown> = {
        id: payId,
        businessId: bizId,
        transactionId: (pay.transactionId || payId).trim().slice(0, 128),
        planName: (pay.planName || 'Subscription').trim().slice(0, 80),
        amount: Math.max(0, Number(pay.amount || 0)),
        paymentStatus: (pay.paymentStatus || 'SUCCESS').trim().slice(0, 32),
        updatedByUid: uid,
        createdAt: serverTimestamp(),
      };
      const businessName = clampString(pay.businessName, 160);
      if (businessName) payload.businessName = businessName;
      const receiptNumber = clampString(pay.receiptNumber, 64);
      if (receiptNumber) payload.receiptNumber = receiptNumber;
      const currency = clampString(pay.currency, 8);
      if (currency) payload.currency = currency;
      const method = clampString(pay.method, 40);
      if (method) payload.method = method;
      const paymentDate = clampString(pay.paymentDate, 64);
      if (paymentDate) payload.paymentDate = paymentDate;

      await setDoc(ref, payload);
      paymentsInserted++;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `admin_payments/${payId}`);
    }
  }

  // 3. Sync admin_tickets/{ticketId}
  for (const tkt of fleetPayload.syncPayload.tickets || []) {
    const ticketId = sanitizeDocId(tkt.id, 'tkt');
    const bizId = sanitizeDocId(tkt.businessId, 'biz');
    const ref = doc(adminDb, 'admin_tickets', ticketId);

    const category = VALID_TICKET_CAT.has(tkt.category) ? tkt.category : 'ACCOUNT';
    const priority = VALID_TICKET_PRI.has(tkt.priority) ? tkt.priority : 'MEDIUM';
    const status = VALID_TICKET_STATUS.has(tkt.status) ? tkt.status : 'OPEN';

    const updatableFields: Record<string, unknown> = {
      category,
      priority,
      status,
      subject: (tkt.subject || 'Support Request').trim().slice(0, 200),
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    };
    const businessName = clampString(tkt.businessName, 160);
    if (businessName) updatableFields.businessName = businessName;
    const description = clampString(tkt.description, 1500);
    if (description) updatableFields.description = description;
    const resolutionSummary = clampString(tkt.resolutionSummary, 800);
    if (resolutionSummary) updatableFields.resolutionSummary = resolutionSummary;

    try {
      const existing = await getDoc(ref);
      if (existing.exists()) {
        await updateDoc(ref, updatableFields);
      } else {
        await setDoc(ref, {
          id: ticketId,
          ticketNumber: (tkt.ticketNumber || ticketId).trim().slice(0, 64),
          businessId: bizId,
          ...updatableFields,
          createdAt: serverTimestamp(),
        });
      }
      ticketsSynced++;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admin_tickets/${ticketId}`);
    }
  }

  // 4. Sync admin_announcements/{announcementId}
  for (const ann of fleetPayload.syncPayload.announcements || []) {
    const annId = sanitizeDocId(ann.id, 'ann');
    const ref = doc(adminDb, 'admin_announcements', annId);

    const updatableFields: Record<string, unknown> = {
      title: (ann.title || 'Announcement').trim().slice(0, 200),
      message: (ann.message || 'Update').trim().slice(0, 2000),
      isPublished: Boolean(ann.isPublished),
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    };
    const category = clampString(ann.category, 64);
    if (category) updatableFields.category = category;
    const targetAudience = clampString(ann.targetAudience, 64);
    if (targetAudience) updatableFields.targetAudience = targetAudience;
    const createdBy = clampString(ann.createdBy, 120);
    if (createdBy) updatableFields.createdBy = createdBy;

    try {
      const existing = await getDoc(ref);
      if (existing.exists()) {
        await updateDoc(ref, updatableFields);
      } else {
        await setDoc(ref, {
          id: annId,
          ...updatableFields,
          createdAt: serverTimestamp(),
        });
      }
      announcementsSynced++;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admin_announcements/${annId}`);
    }
  }

  // 5. Write append-only checkpoint in admin_cloud_snapshots/{snapshotId}
  const snapshotId = `asnp_${Date.now()}`;
  const checksum = computeSimpleChecksum(
    JSON.stringify({
      clientsSynced,
      paymentsTotal: paymentsInserted + paymentsSkipped,
      ticketsSynced,
      announcementsSynced,
      ts: Math.floor(Date.now() / 1000),
    })
  );

  try {
    await setDoc(doc(adminDb, 'admin_cloud_snapshots', snapshotId), {
      id: snapshotId,
      adminEmail,
      adminUid: uid,
      clientsCount: clientsSynced,
      paymentsCount: paymentsInserted + paymentsSkipped,
      ticketsCount: ticketsSynced,
      announcementsCount: announcementsSynced,
      checksum,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `admin_cloud_snapshots/${snapshotId}`);
  }

  return {
    clientsSynced,
    paymentsInserted,
    paymentsSkipped,
    ticketsSynced,
    announcementsSynced,
    snapshotId,
    checksum,
  };
}

export async function restoreAdminServerFromFirestore(): Promise<AdminCloudRestoreResponse> {
  ensureAdminFirebaseSignedIn();

  const clients: Array<{
    businessId: string;
    verificationStatus?: string;
    planId?: string;
    subStatus?: string;
    billingCycle?: string;
    expiryDate?: string;
  }> = [];

  const tickets: Array<{
    id: string;
    ticketNumber?: string;
    businessId: string;
    businessName?: string;
    category?: string;
    priority?: string;
    status?: string;
    subject?: string;
    description?: string;
    resolutionSummary?: string;
  }> = [];

  const announcements: Array<{
    id: string;
    title: string;
    message: string;
    category?: string;
    targetAudience?: string;
    isPublished?: boolean;
    createdBy?: string;
  }> = [];

  try {
    const clientSnaps = await getDocs(query(collection(adminDb, 'admin_clients'), limit(200)));
    clientSnaps.forEach((d) => {
      const row = d.data();
      if (typeof row.businessId === 'string') {
        clients.push({
          businessId: row.businessId,
          verificationStatus: typeof row.verificationStatus === 'string' ? row.verificationStatus : undefined,
          planId: typeof row.planId === 'string' ? row.planId : undefined,
          subStatus: typeof row.subStatus === 'string' ? row.subStatus : undefined,
          billingCycle: typeof row.billingCycle === 'string' ? row.billingCycle : undefined,
          expiryDate: typeof row.expiryDate === 'string' ? row.expiryDate : undefined,
        });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_clients');
  }

  try {
    const ticketSnaps = await getDocs(query(collection(adminDb, 'admin_tickets'), limit(200)));
    ticketSnaps.forEach((d) => {
      const row = d.data();
      if (typeof row.id === 'string' && typeof row.businessId === 'string') {
        tickets.push({
          id: row.id,
          ticketNumber: typeof row.ticketNumber === 'string' ? row.ticketNumber : undefined,
          businessId: row.businessId,
          businessName: typeof row.businessName === 'string' ? row.businessName : undefined,
          category: typeof row.category === 'string' ? row.category : undefined,
          priority: typeof row.priority === 'string' ? row.priority : undefined,
          status: typeof row.status === 'string' ? row.status : undefined,
          subject: typeof row.subject === 'string' ? row.subject : undefined,
          description: typeof row.description === 'string' ? row.description : undefined,
          resolutionSummary: typeof row.resolutionSummary === 'string' ? row.resolutionSummary : undefined,
        });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_tickets');
  }

  try {
    const annSnaps = await getDocs(query(collection(adminDb, 'admin_announcements'), limit(100)));
    annSnaps.forEach((d) => {
      const row = d.data();
      if (typeof row.id === 'string' && typeof row.title === 'string' && typeof row.message === 'string') {
        announcements.push({
          id: row.id,
          title: row.title,
          message: row.message,
          category: typeof row.category === 'string' ? row.category : undefined,
          targetAudience: typeof row.targetAudience === 'string' ? row.targetAudience : undefined,
          isPublished: Boolean(row.isPublished),
          createdBy: typeof row.createdBy === 'string' ? row.createdBy : undefined,
        });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_announcements');
  }

  return adminApi.restoreFromCloud({ clients, tickets, announcements });
}
