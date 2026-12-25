// Dedicated API client for the Nexaura Owner Admin Console.
// Security: Admin Bearer session token is held strictly in JS module memory
// (never persisted to localStorage or sessionStorage).

import { adminFirestoreService } from './adminFirestoreService';
import { signOutAdminGoogle } from '../firebaseAdmin';

export type AdminDataMode = 'express' | 'firestore';

export type AdminPlanId = 'FREE_TRIAL' | 'BASIC' | 'PRO' | 'ULTRA_PRO';
export type AdminSubStatus = 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED' | 'CANCELLED' | 'TRIAL';
export type TicketCategory = 'BILLING' | 'SUBSCRIPTION' | 'GST' | 'TECHNICAL' | 'ACCOUNT';
export type TicketPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';

export type AdminRole = 'OWNER' | 'SUPPORT_AGENT' | 'BILLING_MANAGER';

export interface AdminTeamAccount {
  id: string;
  userId: string;
  adminName: string;
  adminEmail: string;
  role: AdminRole;
  active: boolean;
  createdAt: string;
  lastLoginAt?: string;
}

export interface AdminAuthStatus {
  configured: boolean;
  mode: 'env_key' | 'claimed_password' | 'setup_required';
  ownerUserId?: string;
  adminName: string;
  adminEmail: string;
  adminCount?: number;
  authenticated: boolean;
  session?: {
    userId: string;
    adminName: string;
    adminEmail: string;
    role: AdminRole;
    expiresAt: number;
  };
}

export interface AdminClientRow {
  businessId: string;
  tenantId: string;
  businessName: string;
  legalName: string;
  ownerName: string;
  ownerEmail: string;
  mobile: string;
  address: string;
  stateCode: string;
  businessType: string;
  gstin: string;
  isMsmeRegistered: boolean;
  msmeNumber: string;
  verificationStatus: 'PENDING' | 'UNDER_REVIEW' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';
  createdAt: string;
  verifiedAt: string | null;
  subscription: {
    id: string;
    planId: AdminPlanId;
    planName: string;
    billingCycle: 'monthly' | 'yearly';
    amount: number;
    renewalAmount: number;
    status: AdminSubStatus;
    startDate: string;
    expiryDate: string;
    remainingDays: number;
    autoRenew: boolean;
  };
  metrics: {
    invoiceCount: number;
    totalBilledAmount: number;
    pendingAmount: number;
    totalSubscriptionPaid: number;
    openTicketsCount: number;
    totalTicketsCount: number;
    activeDevicesCount: number;
  };
}

export interface AdminPaymentRow {
  id: string;
  businessId: string;
  businessName?: string;
  subscriptionId: string;
  transactionId: string;
  planName: string;
  amount: number;
  currency: string;
  paymentStatus: string;
  paymentDate: string;
  createdAt?: string;
  receiptNumber: string;
  method?: string;
  billingCycle?: string;
}

export interface AdminTicketMessage {
  id: string;
  authorRole: 'CLIENT' | 'ADMIN';
  authorName: string;
  text: string;
  isInternal: boolean;
  createdAt: string;
}

export interface AdminSupportTicket {
  id: string;
  ticketNumber: string;
  businessId: string;
  businessName: string;
  ownerName: string;
  mobile: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  subject: string;
  description: string;
  messages: AdminTicketMessage[];
  resolutionSummary?: string;
  assignedTo?: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string;
}

export interface AdminAuditEvent {
  id: string;
  businessId: string;
  action: string;
  actor: string;
  details: string;
  timestamp: string;
  eventHash?: string;
}

export interface AdminOverviewPayload {
  summary: {
    totalClients: number;
    verifiedClients: number;
    pendingVerificationCount: number;
    suspendedClients: number;
    activePaidSubscriptions: number;
    trialSubscriptions: number;
    expiringSoonCount: number;
    expiredSubscriptions: number;
    totalRevenueInr: number;
    mrrEstimateInr: number;
    openTicketsCount: number;
    inProgressTicketsCount: number;
    resolvedTicketsCount: number;
    urgentTicketsCount: number;
    openFraudAlertsCount: number;
    totalInvoicesIssued: number;
    totalGmvInr: number;
  };
  clients: AdminClientRow[];
  recentPayments: AdminPaymentRow[];
  recentTickets: AdminSupportTicket[];
  recentAudit: AdminAuditEvent[];
}

export interface AdminClientDetailPayload {
  client: AdminClientRow;
  payments: AdminPaymentRow[];
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    buyerName: string;
    date: string;
    grandTotal: number;
    paymentStatus: string;
    status: string;
  }>;
  tickets: AdminSupportTicket[];
  activeDevices: Array<{
    deviceId: string;
    deviceName: string;
    lastActiveAt: string;
  }>;
  auditTrail: AdminAuditEvent[];
}

export interface AdminFraudCenterPayload {
  pendingVerifications: any[];
  suspendedBusinesses: any[];
  fraudAlerts: Array<{
    id: string;
    businessId: string;
    businessName: string;
    alertType: string;
    severity: string;
    description: string;
    status: string;
    reviewNotes?: string;
    createdAt: string;
  }>;
  auditEvents: AdminAuditEvent[];
}

export interface AdminAnnouncement {
  id: string;
  title: string;
  message: string;
  category: string;
  targetAudience: string;
  isPublished: boolean;
  publishedAt?: string;
  createdAt: string;
  createdBy: string;
}

export interface AdminReportJoinedRow {
  businessId: string;
  businessName: string;
  ownerName: string;
  ownerEmail: string;
  mobile: string;
  planId: AdminPlanId;
  planName: string;
  status: AdminSubStatus;
  verificationStatus: string;
  joinedAt: string;
  dateKey: string;
  expiryDate: string;
  totalPaidInr: number;
}

export interface AdminReportExpiredRow {
  businessId: string;
  businessName: string;
  ownerName: string;
  ownerEmail: string;
  mobile: string;
  planId: AdminPlanId;
  planName: string;
  status: AdminSubStatus;
  joinedAt: string;
  expiryDate: string;
  dateKey: string;
  daysExpired: number;
  totalPaidInr: number;
}

export interface AdminReportPaidRow {
  id: string;
  transactionId: string;
  receiptNumber: string;
  businessId: string;
  businessName: string;
  ownerName: string;
  mobile: string;
  planId: AdminPlanId;
  planName: string;
  billingCycle: string;
  billingAction: string;
  method: string;
  amount: number;
  currency: string;
  paymentStatus: string;
  paymentDate: string;
  dateKey: string;
}

export interface AdminReportsPayload {
  range: { from: string; to: string; plan: string };
  summary: {
    joinedCount: number;
    expiredCount: number;
    paidCount: number;
    paidBusinessesCount: number;
    totalRevenueInr: number;
    avgTicketInr: number;
  };
  planBreakdown: Array<{
    planId: AdminPlanId;
    planName: string;
    joinedCount: number;
    expiredCount: number;
    paidCount: number;
    revenueInr: number;
  }>;
  dailySeries: Array<{
    date: string;
    joined: number;
    expired: number;
    paidCount: number;
    revenueInr: number;
  }>;
  joined: AdminReportJoinedRow[];
  expired: AdminReportExpiredRow[];
  paid: AdminReportPaidRow[];
}

export interface AdminBotHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

export interface AdminBotMatchedClient {
  businessId: string;
  businessName: string;
  ownerName: string;
  planName: string;
  subStatus: string;
}

export type AdminBotSuggestedSection =
  | 'none'
  | 'overview'
  | 'clients'
  | 'subscriptions'
  | 'reports'
  | 'support'
  | 'compliance';

export interface AdminBotAskResponse {
  success: boolean;
  answer: string;
  matchedClients: AdminBotMatchedClient[];
  suggestedSection: AdminBotSuggestedSection;
  followUps: string[];
  modelUsed: string;
  generatedAt: string;
}

let memoryAdminToken: string | null = null;
let currentAdminMode: AdminDataMode = 'express';
let onAdminAuthExpiredHandler: ((message: string) => void) | null = null;

export function setAdminDataMode(mode: AdminDataMode) {
  currentAdminMode = mode;
}

export function getAdminDataMode(): AdminDataMode {
  return currentAdminMode;
}

export function isFirestoreAdminMode(): boolean {
  return currentAdminMode === 'firestore';
}

export function setAdminSessionToken(token: string | null) {
  memoryAdminToken = token;
}

export function getAdminSessionToken(): string | null {
  return memoryAdminToken;
}

export function setAdminAuthExpiredHandler(handler: ((message: string) => void) | null) {
  onAdminAuthExpiredHandler = handler;
}

const API_BASE_STORAGE_KEY = 'nexaura_admin_api_base_url';

function normalizeApiBaseUrl(raw: string): string {
  return String(raw || '').trim().replace(/\/+$/, '');
}

function getEnvApiBaseUrl(): string {
  return normalizeApiBaseUrl(import.meta.env?.VITE_API_BASE_URL || '');
}

export function getAdminApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    try {
      const saved = normalizeApiBaseUrl(window.localStorage.getItem(API_BASE_STORAGE_KEY) || '');
      if (saved) return saved;
    } catch {
      // Ignore storage access errors in restricted contexts
    }
  }
  return getEnvApiBaseUrl();
}

export function hasCustomAdminApiBaseUrl(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(normalizeApiBaseUrl(window.localStorage.getItem(API_BASE_STORAGE_KEY) || ''));
  } catch {
    return false;
  }
}

export function setAdminApiBaseUrl(raw: string): string {
  const normalized = normalizeApiBaseUrl(raw);
  if (!normalized) {
    resetAdminApiBaseUrl();
    return getEnvApiBaseUrl();
  }
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('Please enter a valid URL starting with https:// (or http://localhost).');
  }
  const isLocalHost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalHost)) {
    throw new Error('Backend URL must use https:// (http:// is only allowed for localhost).');
  }
  const cleanOrigin = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(API_BASE_STORAGE_KEY, cleanOrigin);
    } catch {
      throw new Error('Unable to save backend URL in browser storage.');
    }
  }
  return cleanOrigin;
}

export function resetAdminApiBaseUrl(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(API_BASE_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

function resolveAdminApiUrl(path: string): string {
  const configuredBase = getAdminApiBaseUrl();
  if (!configuredBase) return path;
  return `${configuredBase}${path}`;
}

async function adminFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (memoryAdminToken) {
    headers['Authorization'] = `Bearer ${memoryAdminToken}`;
  }

  const configuredBase = getAdminApiBaseUrl();
  let res: Response;
  try {
    res = await fetch(resolveAdminApiUrl(path), {
      ...init,
      headers,
    });
  } catch {
    throw new Error(
      configuredBase
        ? `Could not connect to ${configuredBase}. Verify the server is live and allows ${window.location.origin} in ADMIN_ALLOWED_ORIGINS.`
        : 'Nexaura One backend API is not reachable. Set your live Backend Server URL below (or configure VITE_API_BASE_URL).'
    );
  }

  const text = await res.text();
  const contentType = res.headers.get('content-type') || '';
  const trimmed = text.trimStart().toLowerCase();
  const looksLikeHtml =
    contentType.includes('text/html') ||
    trimmed.startsWith('<!doctype html') ||
    trimmed.startsWith('<html');

  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    if (looksLikeHtml) {
      throw new Error(
        configuredBase
          ? `Backend API at ${configuredBase} returned HTML (${res.status}) instead of JSON. Make sure the main Nexaura One app is published and reachable.`
          : 'Nexaura One backend API is not reachable. Set your live Backend Server URL below (or configure VITE_API_BASE_URL).'
      );
    }
    data = { error: text || `HTTP ${res.status}` };
  }

  if (!res.ok) {
    const code = data?.code;
    const msg =
      data?.error ||
      (res.status === 404
        ? configuredBase
          ? `Backend endpoint not found (404) at ${configuredBase}. Verify your main Nexaura One backend is published and live.`
          : 'No backend server URL configured (404). Set your live Backend Server URL below (or configure VITE_API_BASE_URL).'
        : `Request failed (${res.status})`);
    if (
      res.status === 401 &&
      !path.startsWith('/api/admin/auth/') &&
      (code === 'ADMIN_SESSION_EXPIRED' || code === 'ADMIN_AUTH_REQUIRED')
    ) {
      memoryAdminToken = null;
      if (onAdminAuthExpiredHandler) {
        onAdminAuthExpiredHandler(msg);
      }
    }
    const err: any = new Error(msg);
    err.status = res.status;
    err.code = code;
    throw err;
  }

  return data as T;
}

export const adminApi = {
  getAuthStatus() {
    return adminFetch<AdminAuthStatus>('/api/admin/auth/status');
  },

  async setupFirstRunAdmin(payload: { userId: string; adminName: string; adminEmail: string; password: string }) {
    const res = await adminFetch<{
      success: boolean;
      token: string;
      userId: string;
      adminName: string;
      adminEmail: string;
      role: AdminRole;
      expiresAt: number;
    }>('/api/admin/auth/setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setAdminSessionToken(res.token);
    return res;
  },

  async login(payload: { userId: string; password: string }) {
    const res = await adminFetch<{
      success: boolean;
      token: string;
      userId: string;
      adminName: string;
      adminEmail: string;
      role: AdminRole;
      expiresAt: number;
    }>('/api/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify({ userId: payload.userId, password: payload.password }),
    });
    setAdminSessionToken(res.token);
    return res;
  },

  getTeamAccounts() {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.getTeamAccounts();
    }
    return adminFetch<{ accounts: AdminTeamAccount[] }>('/api/admin/team');
  },

  createTeamAccount(payload: {
    userId: string;
    adminName: string;
    adminEmail: string;
    role: AdminRole;
    password: string;
  }) {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.createTeamAccount({
        userId: payload.userId,
        adminName: payload.adminName,
        adminEmail: payload.adminEmail,
        role: payload.role,
      });
    }
    return adminFetch<{ success: boolean; account: AdminTeamAccount }>('/api/admin/team', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateTeamAccount(
    id: string,
    payload: { active?: boolean; role?: AdminRole; password?: string; adminName?: string }
  ) {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.updateTeamAccount(id, {
        active: payload.active,
        role: payload.role,
        adminName: payload.adminName,
      });
    }
    return adminFetch<{ success: boolean; account: AdminTeamAccount }>(`/api/admin/team/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteTeamAccount(id: string) {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.deleteTeamAccount(id);
    }
    return adminFetch<{ success: boolean }>(`/api/admin/team/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  updateMyProfile(payload: { userId?: string; adminName: string; role?: AdminRole }) {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.updateMyProfile({
        adminName: payload.adminName,
        role: payload.role,
      });
    }
    if (!payload.userId) {
      return Promise.reject(new Error('Missing admin user ID for profile update.'));
    }
    return adminFetch<{ success: boolean; account: AdminTeamAccount }>(
      `/api/admin/team/${encodeURIComponent(payload.userId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ adminName: payload.adminName }),
      }
    ).then((res) => ({ success: res.success, adminName: res.account?.adminName || payload.adminName }));
  },

  async logout() {
    if (currentAdminMode === 'firestore') {
      currentAdminMode = 'express';
      setAdminSessionToken(null);
      await signOutAdminGoogle().catch(() => {});
      return;
    }
    try {
      await adminFetch('/api/admin/auth/logout', { method: 'POST' });
    } finally {
      setAdminSessionToken(null);
    }
  },

  getOverview() {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.getOverview();
    }
    return adminFetch<AdminOverviewPayload>('/api/admin/overview');
  },

  getReports(params?: { from?: string; to?: string; plan?: string }) {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.getReports(params);
    }
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.plan && params.plan !== 'ALL') qs.set('plan', params.plan);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return adminFetch<AdminReportsPayload>(`/api/admin/reports${suffix}`);
  },

  getClientDetail(businessId: string) {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.getClientDetail(businessId);
    }
    return adminFetch<AdminClientDetailPayload>(`/api/admin/clients/${encodeURIComponent(businessId)}`);
  },

  updateClientSubscription(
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
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.updateClientSubscription(businessId, payload);
    }
    return adminFetch<{ success: boolean; subscription: any; paymentRecord: AdminPaymentRow | null }>(
      `/api/admin/clients/${encodeURIComponent(businessId)}/subscription`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  updateBusinessStatus(
    businessId: string,
    payload: {
      status: 'VERIFIED' | 'REJECTED' | 'SUSPENDED' | 'UNDER_REVIEW';
      reviewNotes?: string;
      rejectionReason?: string;
    }
  ) {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.updateBusinessStatus(businessId, payload);
    }
    return adminFetch<{ success: boolean; business: any }>(
      `/api/admin/businesses/${encodeURIComponent(businessId)}/status`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  sendClientNotification(
    businessId: string,
    payload: {
      title: string;
      message: string;
      type?: 'SYSTEM' | 'REMINDER' | 'ANNOUNCEMENT' | 'PAYMENT' | 'SECURITY';
      link?: string;
    }
  ) {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.sendClientNotification(businessId, payload);
    }
    return adminFetch<{ success: boolean; notification: any }>(
      `/api/admin/clients/${encodeURIComponent(businessId)}/notify`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  getTickets(params?: { status?: string; priority?: string; q?: string }) {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.getTickets(params);
    }
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.priority && params.priority !== 'ALL') qs.set('priority', params.priority);
    if (params?.q) qs.set('q', params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return adminFetch<{
      tickets: AdminSupportTicket[];
      counts: { all: number; open: number; inProgress: number; resolved: number };
    }>(`/api/admin/tickets${suffix}`);
  },

  createTicket(payload: {
    businessId: string;
    category: TicketCategory;
    priority: TicketPriority;
    subject: string;
    description: string;
    notifyClient?: boolean;
  }) {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.createTicket(payload);
    }
    return adminFetch<{ success: boolean; ticket: AdminSupportTicket }>('/api/admin/tickets', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateTicket(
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
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.updateTicket(ticketId, payload);
    }
    return adminFetch<{ success: boolean; ticket: AdminSupportTicket }>(
      `/api/admin/tickets/${encodeURIComponent(ticketId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
  },

  getFraudCenter() {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.getFraudCenter();
    }
    return adminFetch<AdminFraudCenterPayload>('/api/admin/fraud-center');
  },

  resolveFraudAlert(alertId: string, payload: { status: 'RESOLVED' | 'INVESTIGATING' | 'DISMISSED'; notes?: string }) {
    if (currentAdminMode === 'firestore') {
      return Promise.resolve({ success: true, alert: { id: alertId, ...payload } });
    }
    return adminFetch<{ success: boolean; alert: any }>(
      `/api/admin/fraud-alerts/${encodeURIComponent(alertId)}/resolve`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  getAnnouncements() {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.getAnnouncements();
    }
    return adminFetch<{ announcements: AdminAnnouncement[] }>('/api/admin/announcements');
  },

  createAnnouncement(payload: {
    title: string;
    message: string;
    category: string;
    targetAudience: string;
    publishImmediately?: boolean;
  }) {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.createAnnouncement(payload);
    }
    return adminFetch<{ success: boolean; announcement: AdminAnnouncement }>('/api/admin/announcements', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  publishAnnouncement(id: string) {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.publishAnnouncement(id);
    }
    return adminFetch<{ success: boolean; deliveredCount?: number }>(
      `/api/admin/announcements/${encodeURIComponent(id)}/publish`,
      { method: 'POST' }
    );
  },

  deleteAnnouncement(id: string) {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.deleteAnnouncement(id);
    }
    return adminFetch<{ success: boolean }>(
      `/api/admin/announcements/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
  },

  triggerExpiryReminders() {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.triggerExpiryReminders();
    }
    return adminFetch<{ success?: boolean; evaluatedCount: number; remindersSent: number }>('/api/reminders/check', {
      method: 'POST',
    });
  },

  askBot(payload: { question: string; history?: AdminBotHistoryItem[]; gstRate?: number }) {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.askBot(payload);
    }
    return adminFetch<AdminBotAskResponse>('/api/admin/bot/ask', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getCloudFleet() {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.getCloudFleet();
    }
    return adminFetch<AdminCloudFleetPayload>('/api/admin/cloud/fleet');
  },

  restoreFromCloud(payload: {
    clients?: Array<{
      businessId: string;
      verificationStatus?: string;
      planId?: string;
      subStatus?: string;
      billingCycle?: string;
      expiryDate?: string;
    }>;
    tickets?: Array<{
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
    }>;
    announcements?: Array<{
      id: string;
      title: string;
      message: string;
      category?: string;
      targetAudience?: string;
      isPublished?: boolean;
      createdBy?: string;
    }>;
  }) {
    if (currentAdminMode === 'firestore') {
      return Promise.resolve({
        success: true,
        restoredClients: 0,
        restoredTickets: 0,
        restoredAnnouncements: 0,
        message: 'You are already connected directly to the live shared Firestore database.',
      });
    }
    return adminFetch<AdminCloudRestoreResponse>('/api/admin/cloud/restore', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getGstDashboard(params?: { startDate?: string; endDate?: string; category?: string }) {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.getGstDashboard(params);
    }
    const qs = new URLSearchParams();
    if (params?.startDate) qs.set('startDate', params.startDate);
    if (params?.endDate) qs.set('endDate', params.endDate);
    if (params?.category) qs.set('category', params.category);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return adminFetch<AdminGstDashboardPayload>(`/api/admin/gst/dashboard${suffix}`);
  },

  getBusinessCategoryGstReport(businessId: string, params?: { startDate?: string; endDate?: string }) {
    if (currentAdminMode === 'firestore') {
      return adminFirestoreService.getBusinessCategoryGstReport(businessId, params);
    }
    const qs = new URLSearchParams();
    if (params?.startDate) qs.set('startDate', params.startDate);
    if (params?.endDate) qs.set('endDate', params.endDate);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return adminFetch<AdminBusinessGstReportPayload>(
      `/api/admin/gst/business/${encodeURIComponent(businessId)}/report${suffix}`
    );
  },
};

export interface AdminCloudFleetRow {
  businessId: string;
  businessName: string;
  ownerName: string;
  planId: AdminPlanId;
  planName: string;
  subStatus: AdminSubStatus;
  storageMode: 'HYBRID_CLOUD' | 'LOCAL_ONLY';
  totalCloudRecords: number;
  preservedCloudRecords: number;
  syncedDevicesCount: number;
  backupCount: number;
  lastSyncedAt: string | null;
  latestMigrationVerified: boolean;
}

export interface AdminCloudFleetPayload {
  success: boolean;
  summary: {
    totalClients: number;
    activeCloudClients: number;
    localOnlyClients: number;
    totalCloudRecords: number;
    totalPreservedRecordsOnNonCloud: number;
    totalSyncedDevices: number;
    totalVerifiedBackups: number;
  };
  fleet: AdminCloudFleetRow[];
  syncPayload: {
    clients: AdminClientRow[];
    payments: AdminPaymentRow[];
    tickets: AdminSupportTicket[];
    announcements: AdminAnnouncement[];
  };
  generatedAt: string;
}

export interface AdminCloudRestoreResponse {
  success: boolean;
  restoredClients: number;
  restoredTickets: number;
  restoredAnnouncements: number;
  message: string;
}

export interface AdminGstFleetClientRow {
  businessId: string;
  businessName: string;
  ownerName: string;
  mobile: string;
  planId: string;
  subscriptionStatus: string;
  registrationCategory: string;
  categoryLabel: string;
  gstin: string;
  gstinValid: boolean;
  annualTurnoverSlab: string;
  applicableFormCodes: string[];
  filedFormsCount: number;
  pendingFormsCount: number;
  periodInvoicesCount: number;
  periodTaxableSales: number;
  periodOutputTax: number;
  periodEligibleItc: number;
  periodNetCashTax: number;
  compositionTaxPayable: number;
  complianceScorePercent: number;
  mismatchAlertsCount: number;
  auditorName?: string;
}

export interface AdminGstDashboardPayload {
  success: boolean;
  period: { startDate: string; endDate: string; label: string };
  summary: {
    totalBusinesses: number;
    gstRegisteredCount: number;
    nonGstCount: number;
    validGstinCount: number;
    totalPlatformTaxableSales: number;
    totalPlatformOutputTax: number;
    totalPlatformNetCashTax: number;
    totalComplianceIssues: number;
  };
  categoryBreakdown: Array<{
    category: string;
    label: string;
    count: number;
    totalSales: number;
    totalTax: number;
  }>;
  clients: AdminGstFleetClientRow[];
}

export interface AdminBusinessGstReportPayload {
  success: boolean;
  business: any;
  report: any;
  filingStatuses: any[];
  eInvoices: any[];
  eWayBills: any[];
  tailoredReportKeys: string[];
}

