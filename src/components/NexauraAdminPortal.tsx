import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  Building2,
  CreditCard,
  LifeBuoy,
  ShieldAlert,
  RefreshCw,
  LogOut,
  Search,
  Plus,
  Phone,
  MessageSquare,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Ban,
  Send,
  Lock,
  Eye,
  EyeOff,
  Menu,
  X,
  ArrowUpRight,
  Bell,
  Megaphone,
  FileCheck2,
  Smartphone,
  Users,
  BarChart3,
  Bot,
  Database,
  Landmark,
  Trash2,
  UserCog,
} from 'lucide-react';
import {
  adminApi,
  AdminAuthStatus,
  AdminClientRow,
  AdminOverviewPayload,
  AdminSupportTicket,
  AdminFraudCenterPayload,
  AdminAnnouncement,
  AdminRole,
  TicketCategory,
  TicketPriority,
  TicketStatus,
  setAdminSessionToken,
  setAdminAuthExpiredHandler,
  setAdminDataMode,
  isFirestoreAdminMode,
  getAdminApiBaseUrl,
  hasCustomAdminApiBaseUrl,
  setAdminApiBaseUrl,
  resetAdminApiBaseUrl,
} from '../services/adminApi';
import {
  firebaseAdminMeta,
  sendAdminPasswordReset,
  signInAdminEmailPassword,
  signInAdminGoogle,
  signOutAdminGoogle,
  subscribeAdminFirebaseAuth,
} from '../firebaseAdmin';
import { verifyFirestoreAdminAccess } from '../services/adminFirestoreService';
import {
  getDeviceLockConfig,
  isDeviceLockActive,
} from '../services/adminDeviceLock';
import { AdminClientInspector } from './AdminClientInspector';
import { AdminAppInstallButton, AdminOfflineBanner } from './AdminAppInstallButton';
import { AdminTeamSection } from './AdminTeamSection';
import { AdminReportsSection } from './AdminReportsSection';
import { AdminPasswordStrengthMeter } from './AdminPasswordStrengthMeter';
import { AdminAssistantBot } from './AdminAssistantBot';
import { AdminCloudDatabaseSection } from './AdminCloudDatabaseSection';
import { AdminGstDashboardSection } from './AdminGstDashboardSection';
import { AdminProfileModal } from './AdminProfileModal';
import { AdminAppLockScreen } from './AdminAppLockScreen';
import {
  paginateRows,
  SortableTh,
  sortRows,
  TablePagination,
  useTableSort,
} from './AdminTableControls';

type AdminSection =
  | 'overview'
  | 'clients'
  | 'subscriptions'
  | 'reports'
  | 'gst'
  | 'support'
  | 'compliance'
  | 'cloud'
  | 'team';

interface NexauraAdminPortalProps {
  onOpenClientApp: () => void;
}

function formatInr(val: number): string {
  return `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '—';
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(1, Math.floor(diffMs / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function sanitizePhoneForWa(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function SubscriptionStatusInline({
  status,
  remainingDays,
}: {
  status: AdminClientRow['subscription']['status'];
  remainingDays: number;
}) {
  if (status === 'EXPIRED' || remainingDays < 0) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700">
        <Ban className="h-3.5 w-3.5 shrink-0" />
        Expired {Math.abs(remainingDays)}d ago
      </span>
    );
  }
  if (status === 'CANCELLED') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
        <Ban className="h-3.5 w-3.5 shrink-0" />
        Cancelled
      </span>
    );
  }
  if (remainingDays <= 7) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 tabular-nums">
        <Clock className="h-3.5 w-3.5 shrink-0" />
        {status === 'TRIAL' ? 'Trial' : 'Expiring'} · {remainingDays}d left
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 tabular-nums">
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
      {status === 'TRIAL' ? 'Trial' : 'Active'} · {remainingDays}d left
    </span>
  );
}

function TicketStatusInline({ status }: { status: TicketStatus }) {
  if (status === 'RESOLVED' || status === 'CLOSED') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        {status === 'RESOLVED' ? 'Resolved' : 'Closed'}
      </span>
    );
  }
  if (status === 'IN_PROGRESS') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
        <Clock className="h-3.5 w-3.5 shrink-0" />
        In Progress
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700">
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
      Open
    </span>
  );
}

export const NexauraAdminPortal: React.FC<NexauraAdminPortalProps> = ({ onOpenClientApp }) => {
  // Auth state
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [adminIdentity, setAdminIdentity] = useState<{
    userId: string;
    name: string;
    email: string;
    role: AdminRole;
  }>({
    userId: 'owner',
    name: 'Nexaura Owner',
    email: 'rajeshkmr.business@gmail.com',
    role: 'OWNER',
  });

  // Auth form fields (User ID + Password)
  const [setupUserId, setSetupUserId] = useState('owner');
  const [setupName, setSetupName] = useState('Rajesh Kumar');
  const [setupEmail, setSetupEmail] = useState('rajeshkmr.business@gmail.com');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [loginUserId, setLoginUserId] = useState('');
  const [loginPasscode, setLoginPasscode] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [showExpressLogin, setShowExpressLogin] = useState(() => Boolean(getAdminApiBaseUrl()));
  const [serverUrlInput, setServerUrlInput] = useState(() => getAdminApiBaseUrl());
  const [serverUrlError, setServerUrlError] = useState<string | null>(null);
  const [deletingAnnId, setDeletingAnnId] = useState<string | null>(null);
  const [sendingResetLink, setSendingResetLink] = useState(false);

  // Device lock (MPIN / Biometric) state
  const [appLocked, setAppLocked] = useState(false);
  const [hasDeviceLock, setHasDeviceLock] = useState(false);
  const hiddenAtRef = React.useRef<number | null>(null);

  // Navigation & shell state
  const [section, setSection] = useState<AdminSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [inspectedBusinessId, setInspectedBusinessId] = useState<string | null>(null);
  const [isBotOpen, setIsBotOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  // Live data state
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [tickets, setTickets] = useState<AdminSupportTicket[]>([]);
  const [fraudCenter, setFraudCenter] = useState<AdminFraudCenterPayload | null>(null);
  const [announcements, setAnnouncements] = useState<AdminAnnouncement[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  // Clients filters, sorting & pagination
  const [clientQuery, setClientQuery] = useState('');
  const [clientPlanFilter, setClientPlanFilter] = useState('ALL');
  const [clientStatusFilter, setClientStatusFilter] = useState('ALL');
  const [clientSubStatusFilter, setClientSubStatusFilter] = useState('ALL');
  const [clientPage, setClientPage] = useState(1);
  const [clientPageSize, setClientPageSize] = useState(25);
  const clientSort = useTableSort<'businessName' | 'expiryDate' | 'totalBilledAmount' | 'verificationStatus'>(
    'businessName',
    'asc'
  );

  // Subscriptions filters, sorting & pagination
  const [subTab, setSubTab] = useState<'ALL' | 'ACTIVE_PAID' | 'EXPIRING' | 'TRIAL' | 'EXPIRED'>('ALL');
  const [subQuery, setSubQuery] = useState('');
  const [subPlanFilter, setSubPlanFilter] = useState('ALL');
  const [subCycleFilter, setSubCycleFilter] = useState('ALL');
  const [subPage, setSubPage] = useState(1);
  const [subPageSize, setSubPageSize] = useState(25);
  const subSort = useTableSort<'businessName' | 'renewalAmount' | 'expiryDate' | 'remainingDays'>(
    'remainingDays',
    'asc'
  );

  // Payments ledger filters, sorting & pagination
  const [payQuery, setPayQuery] = useState('');
  const [payMethodFilter, setPayMethodFilter] = useState('ALL');
  const [payPage, setPayPage] = useState(1);
  const [payPageSize, setPayPageSize] = useState(25);
  const paySort = useTableSort<'paymentDate' | 'businessName' | 'planName' | 'method' | 'amount'>(
    'paymentDate',
    'desc'
  );

  const [runningReminders, setRunningReminders] = useState(false);
  const [quickExtendingId, setQuickExtendingId] = useState<string | null>(null);

  // Support Desk state
  const [ticketFilter, setTicketFilter] = useState<'ALL' | 'OPEN' | 'IN_PROGRESS' | 'RESOLVED'>('ALL');
  const [ticketQuery, setTicketQuery] = useState('');
  const [ticketCategoryFilter, setTicketCategoryFilter] = useState('ALL');
  const [ticketPriorityFilter, setTicketPriorityFilter] = useState('ALL');
  const [ticketSortBy, setTicketSortBy] = useState<'newest' | 'oldest' | 'priority' | 'status'>('newest');
  const [ticketPage, setTicketPage] = useState(1);
  const [ticketPageSize, setTicketPageSize] = useState(25);

  // Audit Log filters, sorting & pagination
  const [auditQuery, setAuditQuery] = useState('');
  const [auditActorFilter, setAuditActorFilter] = useState('ALL');
  const [auditPage, setAuditPage] = useState(1);
  const [auditPageSize, setAuditPageSize] = useState(25);
  const auditSort = useTableSort<'timestamp' | 'action' | 'actor' | 'details'>('timestamp', 'desc');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyInternal, setReplyInternal] = useState(false);
  const [resolutionNote, setResolutionNote] = useState('');
  const [savingTicket, setSavingTicket] = useState(false);
  const [newTicketModalOpen, setNewTicketModalOpen] = useState(false);
  const [newTktBizId, setNewTktBizId] = useState('');
  const [newTktCategory, setNewTktCategory] = useState<TicketCategory>('TECHNICAL');
  const [newTktPriority, setNewTktPriority] = useState<TicketPriority>('MEDIUM');
  const [newTktSubject, setNewTktSubject] = useState('');
  const [newTktDesc, setNewTktDesc] = useState('');
  const [creatingTicket, setCreatingTicket] = useState(false);

  // Broadcast announcement state
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');
  const [annCategory, setAnnCategory] = useState('GENERAL');
  const [annAudience, setAnnAudience] = useState('ALL');
  const [publishingAnn, setPublishingAnn] = useState(false);

  const pushToast = useCallback((kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  }, []);

  const checkAuthStatus = useCallback(async (options?: { manual?: boolean }) => {
    const manual = Boolean(options?.manual);
    const configuredBase = getAdminApiBaseUrl();

    if (!configuredBase && !manual) {
      setAuthenticated(false);
      setAuthError(null);
      setAuthChecking(false);
      return;
    }

    setAuthChecking(true);
    setAuthError(null);
    try {
      const status = await adminApi.getAuthStatus();
      setAuthStatus(status);
      if (status.authenticated) {
        setAdminDataMode('express');
        setAuthenticated(true);
        setAdminIdentity({
          userId: status.session?.userId || status.ownerUserId || 'owner',
          name: status.session?.adminName || status.adminName || 'Nexaura Owner',
          email: status.session?.adminEmail || status.adminEmail || 'admin@nexauratech.in',
          role: status.session?.role || 'OWNER',
        });
      } else {
        setAuthenticated(false);
      }
    } catch (err: any) {
      if (manual) {
        setAuthError(err?.message || 'Unable to reach Nexaura server.');
        setShowServerConfig(true);
      } else {
        // Stay cleanly on Google / Firestore sign-in when no Express backend is live
        setAuthError(null);
        setShowServerConfig(false);
      }
    } finally {
      setAuthChecking(false);
    }
  }, []);

  const handleGoogleAdminSignIn = async () => {
    setAuthError(null);
    setGoogleSubmitting(true);
    try {
      const cred = await signInAdminGoogle();
      const verified = await verifyFirestoreAdminAccess(cred.user);
      if (!verified) {
        await signOutAdminGoogle().catch(() => {});
        setAuthError(
          `Account "${cred.user.email || 'unknown'}" is not authorized. Sign in as rajeshkmr.business@gmail.com or an active /admins/{uid} user.`
        );
        return;
      }
      setAdminDataMode('firestore');
      setAdminSessionToken(null);
      setAdminIdentity({
        userId: verified.userId,
        name: verified.adminName,
        email: verified.adminEmail,
        role: verified.role,
      });
      setSection('overview');
      setAuthenticated(true);
      setShowServerConfig(false);
      pushToast('success', `Signed in to shared Firestore as ${verified.adminEmail} (${verified.role}).`);
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Google sign-in popup was closed before completing.');
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'admin.one.nexauratech.in';
        setAuthError(
          `Domain "${host}" is not yet authorized in Firebase project "${firebaseAdminMeta.projectId}". Add "${host}" (without https://) under Authentication → Settings → Authorized domains, wait 1–2 minutes, and refresh.`
        );
      } else {
        setAuthError(err?.message || 'Google sign-in failed.');
      }
    } finally {
      setGoogleSubmitting(false);
    }
  };

  const handleFirebaseEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthInfo(null);
    const email = loginUserId.trim();
    if (!email || !loginPasscode) {
      setAuthError('Please enter your Email ID and Password.');
      return;
    }
    setAuthSubmitting(true);
    try {
      const cred = await signInAdminEmailPassword(email, loginPasscode);
      const verified = await verifyFirestoreAdminAccess(cred.user);
      if (!verified) {
        await signOutAdminGoogle().catch(() => {});
        setAuthError(
          `Account "${cred.user.email || email}" is not authorized for Nexaura Admin. Ask the Owner to add your account under Admin Team & Logins.`
        );
        return;
      }
      setAdminDataMode('firestore');
      setAdminSessionToken(null);
      setAdminIdentity({
        userId: verified.userId,
        name: verified.adminName,
        email: verified.adminEmail,
        role: verified.role,
      });
      setHasDeviceLock(isDeviceLockActive(verified.userId));
      setAppLocked(false);
      setSection('overview');
      setLoginPasscode('');
      setAuthenticated(true);
      setShowServerConfig(false);
      pushToast('success', `Signed in as ${verified.adminName} (${verified.role.replace('_', ' ')}).`);
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'admin.one.nexauratech.in';
        setAuthError(
          `Domain "${host}" is not yet authorized in Firebase project "${firebaseAdminMeta.projectId}". Add "${host}" (without https://) under Authentication → Settings → Authorized domains.`
        );
      } else {
        setAuthError(err?.message || 'Email & password sign-in failed.');
      }
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    setAuthError(null);
    setAuthInfo(null);
    const email = loginUserId.trim();
    if (!email || !email.includes('@')) {
      setAuthError('Enter your Email ID above first, then click Forgot Password.');
      return;
    }
    setSendingResetLink(true);
    try {
      await sendAdminPasswordReset(email);
      setAuthInfo(`Password reset link sent to ${email}. Check your inbox and spam folder.`);
    } catch (err: any) {
      setAuthError(err?.message || 'Could not send password reset email.');
    } finally {
      setSendingResetLink(false);
    }
  };

  const refreshDeviceLockState = useCallback(() => {
    setHasDeviceLock(isDeviceLockActive(adminIdentity.userId));
  }, [adminIdentity.userId]);

  useEffect(() => {
    if (authenticated) {
      setHasDeviceLock(isDeviceLockActive(adminIdentity.userId));
    }
  }, [authenticated, adminIdentity.userId]);

  useEffect(() => {
    if (!authenticated || !hasDeviceLock) return;
    const onVisibility = () => {
      const cfg = getDeviceLockConfig(adminIdentity.userId);
      if (!cfg?.autoLockOnResume) return;
      if (document.hidden) {
        hiddenAtRef.current = Date.now();
      } else if (hiddenAtRef.current && Date.now() - hiddenAtRef.current >= 120_000) {
        hiddenAtRef.current = null;
        setAppLocked(true);
      } else {
        hiddenAtRef.current = null;
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [authenticated, hasDeviceLock, adminIdentity.userId]);

  const loadAllConsoleData = useCallback(async () => {
    setLoadingData(true);
    setDataError(null);
    try {
      const [ov, tktRes, frd, ann] = await Promise.all([
        adminApi.getOverview(),
        adminApi.getTickets(),
        adminApi.getFraudCenter(),
        adminApi.getAnnouncements().catch(() => ({ announcements: [] })),
      ]);
      setOverview(ov);
      setTickets(tktRes.tickets);
      setFraudCenter(frd);
      setAnnouncements(ann.announcements || []);
      if (tktRes.tickets.length > 0 && !selectedTicketId) {
        setSelectedTicketId(tktRes.tickets[0].id);
      }
      if (ov.clients.length > 0 && !newTktBizId) {
        setNewTktBizId(ov.clients[0].businessId);
      }
    } catch (err: any) {
      if (err?.status === 401 || err?.status === 403) {
        setAdminSessionToken(null);
        setAuthenticated(false);
        setAuthError('Your admin session expired. Please sign in again.');
      } else {
        setDataError(err?.message || 'Unable to load console data.');
      }
    } finally {
      setLoadingData(false);
    }
  }, [selectedTicketId, newTktBizId]);

  useEffect(() => {
    setAdminAuthExpiredHandler((message) => {
      setInspectedBusinessId(null);
      setAuthenticated(false);
      setAuthError(message || 'Your admin session expired. Please sign in again.');
      checkAuthStatus();
    });
    return () => setAdminAuthExpiredHandler(null);
  }, [checkAuthStatus]);

  useEffect(() => {
    checkAuthStatus();
  }, [checkAuthStatus]);

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeAdminFirebaseAuth(async (fbUser) => {
      if (!active || !fbUser || isFirestoreAdminMode()) return;
      if (authenticated) return;
      try {
        const verified = await verifyFirestoreAdminAccess(fbUser);
        if (!active || !verified) return;
        setAdminDataMode('firestore');
        setAdminSessionToken(null);
        setAdminIdentity({
          userId: verified.userId,
          name: verified.adminName,
          email: verified.adminEmail,
          role: verified.role,
        });
        const lockEnabled = isDeviceLockActive(verified.userId);
        setHasDeviceLock(lockEnabled);
        setAppLocked(lockEnabled);
        setAuthError(null);
        setShowServerConfig(false);
        setAuthenticated(true);
      } catch {
        // Leave user on Sign In screen
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [authenticated]);

  useEffect(() => {
    if (authenticated && !appLocked) {
      loadAllConsoleData();
    }
  }, [authenticated, appLocked, loadAllConsoleData]);

  // Auth handlers
  const handleFirstRunSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (setupPassword.length < 8) {
      setAuthError('Please choose a password with at least 8 characters.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setAuthError('Passwords do not match.');
      return;
    }
    if (setupUserId.trim().length < 3) {
      setAuthError('Owner User ID must be at least 3 characters.');
      return;
    }
    setAuthSubmitting(true);
    try {
      const res = await adminApi.setupFirstRunAdmin({
        userId: setupUserId.trim(),
        adminName: setupName.trim(),
        adminEmail: setupEmail.trim(),
        password: setupPassword,
      });
      setAdminIdentity({
        userId: res.userId,
        name: res.adminName,
        email: res.adminEmail,
        role: res.role || 'OWNER',
      });
      setAuthenticated(true);
      setSetupPassword('');
      setSetupConfirm('');
      pushToast('success', `Owner account "${res.userId}" created & signed in.`);
    } catch (err: any) {
      setAuthError(err?.message || 'Setup failed.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!getAdminApiBaseUrl()) {
      setShowServerConfig(true);
      setAuthError(
        'Email & password login requires a live Express Backend Server URL. For direct Firestore access, click "Sign in with Google (Owner / Admin)" above.'
      );
      return;
    }
    if (!loginUserId.trim() && authStatus?.mode !== 'env_key') {
      setAuthError('Please enter your Admin User ID or Email.');
      return;
    }
    if (!loginPasscode.trim()) {
      setAuthError('Please enter your password.');
      return;
    }
    setAuthSubmitting(true);
    try {
      const res = await adminApi.login({
        userId: loginUserId.trim(),
        password: loginPasscode,
      });
      setAdminIdentity({
        userId: res.userId,
        name: res.adminName,
        email: res.adminEmail,
        role: res.role || 'OWNER',
      });
      setSection('overview');
      setAuthenticated(true);
      setLoginPasscode('');
    } catch (err: any) {
      setAuthError(err?.message || 'Sign-in failed.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await adminApi.logout();
    setAdminDataMode('express');
    setAuthenticated(false);
    setAppLocked(false);
    setSection('overview');
    setOverview(null);
    setTickets([]);
    setAnnouncements([]);
    setFraudCenter(null);
    setInspectedBusinessId(null);
    await checkAuthStatus();
  };

  // Filtered & sorted lists
  const filteredClients = useMemo(() => {
    const list = overview?.clients || [];
    const q = clientQuery.trim().toLowerCase();
    const filtered = list.filter((c) => {
      if (clientPlanFilter !== 'ALL' && c.subscription.planId !== clientPlanFilter) return false;
      if (clientStatusFilter !== 'ALL' && c.verificationStatus !== clientStatusFilter) return false;
      if (clientSubStatusFilter !== 'ALL') {
        const subStatus = c.subscription.status;
        const rem = c.subscription.remainingDays;
        if (clientSubStatusFilter === 'EXPIRING_SOON') {
          if (!(rem >= 0 && rem <= 7 && subStatus !== 'CANCELLED')) return false;
        } else if (clientSubStatusFilter === 'EXPIRED') {
          if (!(subStatus === 'EXPIRED' || rem < 0)) return false;
        } else if (subStatus !== clientSubStatusFilter) {
          return false;
        }
      }
      if (!q) return true;
      return (
        c.businessName.toLowerCase().includes(q) ||
        c.ownerName.toLowerCase().includes(q) ||
        c.mobile.toLowerCase().includes(q) ||
        c.gstin.toLowerCase().includes(q) ||
        c.ownerEmail.toLowerCase().includes(q) ||
        c.businessId.toLowerCase().includes(q)
      );
    });
    return sortRows(filtered, clientSort.sortKey, clientSort.sortDir, (c, key) => {
      if (key === 'businessName') return c.businessName;
      if (key === 'expiryDate') return c.subscription.expiryDate || '';
      if (key === 'totalBilledAmount') return c.metrics.totalBilledAmount || 0;
      if (key === 'verificationStatus') return c.verificationStatus;
      return '';
    });
  }, [
    overview?.clients,
    clientQuery,
    clientPlanFilter,
    clientStatusFilter,
    clientSubStatusFilter,
    clientSort.sortKey,
    clientSort.sortDir,
  ]);

  const paginatedClients = useMemo(
    () => paginateRows(filteredClients, clientPage, clientPageSize),
    [filteredClients, clientPage, clientPageSize]
  );

  useEffect(() => {
    setClientPage(1);
  }, [clientQuery, clientPlanFilter, clientStatusFilter, clientSubStatusFilter, clientSort.sortKey, clientSort.sortDir]);

  const hasClientFilters =
    clientQuery.trim() !== '' ||
    clientPlanFilter !== 'ALL' ||
    clientStatusFilter !== 'ALL' ||
    clientSubStatusFilter !== 'ALL';

  const filteredSubscriptionClients = useMemo(() => {
    const list = overview?.clients || [];
    const q = subQuery.trim().toLowerCase();
    const filtered = list.filter((c) => {
      if (subTab === 'ACTIVE_PAID') {
        if (!(c.subscription.planId !== 'FREE_TRIAL' && c.subscription.remainingDays >= 0 && c.subscription.status !== 'CANCELLED')) {
          return false;
        }
      } else if (subTab === 'EXPIRING') {
        if (!(c.subscription.remainingDays >= 0 && c.subscription.remainingDays <= 7)) return false;
      } else if (subTab === 'TRIAL') {
        if (c.subscription.planId !== 'FREE_TRIAL') return false;
      } else if (subTab === 'EXPIRED') {
        if (!(c.subscription.status === 'EXPIRED' || c.subscription.remainingDays < 0)) return false;
      }
      if (subPlanFilter !== 'ALL' && c.subscription.planId !== subPlanFilter) return false;
      if (subCycleFilter !== 'ALL' && c.subscription.billingCycle !== subCycleFilter) return false;
      if (!q) return true;
      return (
        c.businessName.toLowerCase().includes(q) ||
        c.ownerName.toLowerCase().includes(q) ||
        c.mobile.toLowerCase().includes(q) ||
        c.gstin.toLowerCase().includes(q) ||
        c.ownerEmail.toLowerCase().includes(q) ||
        c.subscription.planName.toLowerCase().includes(q)
      );
    });
    return sortRows(filtered, subSort.sortKey, subSort.sortDir, (c, key) => {
      if (key === 'businessName') return c.businessName;
      if (key === 'renewalAmount') return c.subscription.renewalAmount || 0;
      if (key === 'expiryDate') return c.subscription.expiryDate || '';
      if (key === 'remainingDays') return c.subscription.remainingDays;
      return '';
    });
  }, [
    overview?.clients,
    subTab,
    subQuery,
    subPlanFilter,
    subCycleFilter,
    subSort.sortKey,
    subSort.sortDir,
  ]);

  const paginatedSubscriptions = useMemo(
    () => paginateRows(filteredSubscriptionClients, subPage, subPageSize),
    [filteredSubscriptionClients, subPage, subPageSize]
  );

  useEffect(() => {
    setSubPage(1);
  }, [subTab, subQuery, subPlanFilter, subCycleFilter, subSort.sortKey, subSort.sortDir]);

  const hasSubFilters = subQuery.trim() !== '' || subPlanFilter !== 'ALL' || subCycleFilter !== 'ALL';

  const payMethodOptions = useMemo(() => {
    const set = new Set<string>();
    (overview?.recentPayments || []).forEach((p) => set.add(p.method || 'Online'));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [overview?.recentPayments]);

  const filteredPayments = useMemo(() => {
    const list = overview?.recentPayments || [];
    const q = payQuery.trim().toLowerCase();
    const filtered = list.filter((p) => {
      const method = p.method || 'Online';
      if (payMethodFilter !== 'ALL' && method !== payMethodFilter) return false;
      if (!q) return true;
      return (
        (p.businessName || '').toLowerCase().includes(q) ||
        (p.businessId || '').toLowerCase().includes(q) ||
        (p.planName || '').toLowerCase().includes(q) ||
        (p.receiptNumber || '').toLowerCase().includes(q) ||
        (p.transactionId || '').toLowerCase().includes(q) ||
        method.toLowerCase().includes(q)
      );
    });
    return sortRows(filtered, paySort.sortKey, paySort.sortDir, (p, key) => {
      if (key === 'paymentDate') return p.paymentDate || p.createdAt || '';
      if (key === 'businessName') return p.businessName || p.businessId || '';
      if (key === 'planName') return p.planName || '';
      if (key === 'method') return p.method || 'Online';
      if (key === 'amount') return Number(p.amount || 0);
      return '';
    });
  }, [overview?.recentPayments, payQuery, payMethodFilter, paySort.sortKey, paySort.sortDir]);

  const paginatedPayments = useMemo(
    () => paginateRows(filteredPayments, payPage, payPageSize),
    [filteredPayments, payPage, payPageSize]
  );

  useEffect(() => {
    setPayPage(1);
  }, [payQuery, payMethodFilter, paySort.sortKey, paySort.sortDir]);

  const hasPayFilters = payQuery.trim() !== '' || payMethodFilter !== 'ALL';

  const ticketCategoryOptions = useMemo(() => {
    const set = new Set<string>(['BILLING', 'TECHNICAL', 'SUBSCRIPTION', 'ACCOUNT', 'FEATURE']);
    tickets.forEach((t) => {
      if (t.category) set.add(t.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [tickets]);

  const filteredTickets = useMemo(() => {
    const q = ticketQuery.trim().toLowerCase();
    const filtered = tickets.filter((t) => {
      if (ticketFilter === 'OPEN' && t.status !== 'OPEN') return false;
      if (ticketFilter === 'IN_PROGRESS' && t.status !== 'IN_PROGRESS') return false;
      if (ticketFilter === 'RESOLVED' && t.status !== 'RESOLVED' && t.status !== 'CLOSED') return false;
      if (ticketCategoryFilter !== 'ALL' && t.category !== ticketCategoryFilter) return false;
      if (ticketPriorityFilter !== 'ALL' && t.priority !== ticketPriorityFilter) return false;
      if (!q) return true;
      return (
        t.ticketNumber.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        t.businessName.toLowerCase().includes(q) ||
        t.ownerName.toLowerCase().includes(q) ||
        t.mobile.toLowerCase().includes(q) ||
        (t.category || '').toLowerCase().includes(q)
      );
    });
    const priorityRank: Record<string, number> = { URGENT: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
    const statusRank: Record<string, number> = { OPEN: 1, IN_PROGRESS: 2, RESOLVED: 3, CLOSED: 4 };
    return [...filtered].sort((a, b) => {
      if (ticketSortBy === 'oldest') {
        return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
      }
      if (ticketSortBy === 'priority') {
        const diff = (priorityRank[b.priority] || 0) - (priorityRank[a.priority] || 0);
        return diff !== 0 ? diff : new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      }
      if (ticketSortBy === 'status') {
        const diff = (statusRank[a.status] || 9) - (statusRank[b.status] || 9);
        return diff !== 0 ? diff : new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      }
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });
  }, [tickets, ticketFilter, ticketQuery, ticketCategoryFilter, ticketPriorityFilter, ticketSortBy]);

  const paginatedTickets = useMemo(
    () => paginateRows(filteredTickets, ticketPage, ticketPageSize),
    [filteredTickets, ticketPage, ticketPageSize]
  );

  useEffect(() => {
    setTicketPage(1);
  }, [ticketFilter, ticketQuery, ticketCategoryFilter, ticketPriorityFilter, ticketSortBy]);

  const hasTicketFilters =
    ticketQuery.trim() !== '' || ticketCategoryFilter !== 'ALL' || ticketPriorityFilter !== 'ALL';

  const auditActorOptions = useMemo(() => {
    const set = new Set<string>();
    (overview?.recentAudit || []).forEach((ev) => {
      if (ev.actor) set.add(ev.actor);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [overview?.recentAudit]);

  const filteredAudit = useMemo(() => {
    const list = overview?.recentAudit || [];
    const q = auditQuery.trim().toLowerCase();
    const filtered = list.filter((ev) => {
      if (auditActorFilter !== 'ALL' && ev.actor !== auditActorFilter) return false;
      if (!q) return true;
      return (
        (ev.action || '').toLowerCase().includes(q) ||
        (ev.actor || '').toLowerCase().includes(q) ||
        (ev.details || '').toLowerCase().includes(q)
      );
    });
    return sortRows(filtered, auditSort.sortKey, auditSort.sortDir, (ev, key) => {
      if (key === 'timestamp') return ev.timestamp || '';
      if (key === 'action') return ev.action || '';
      if (key === 'actor') return ev.actor || '';
      if (key === 'details') return ev.details || '';
      return '';
    });
  }, [overview?.recentAudit, auditQuery, auditActorFilter, auditSort.sortKey, auditSort.sortDir]);

  const paginatedAudit = useMemo(
    () => paginateRows(filteredAudit, auditPage, auditPageSize),
    [filteredAudit, auditPage, auditPageSize]
  );

  useEffect(() => {
    setAuditPage(1);
  }, [auditQuery, auditActorFilter, auditSort.sortKey, auditSort.sortDir]);

  const hasAuditFilters = auditQuery.trim() !== '' || auditActorFilter !== 'ALL';

  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedTicketId) || paginatedTickets.items[0] || filteredTickets[0] || null,
    [tickets, selectedTicketId, paginatedTickets.items, filteredTickets]
  );

  useEffect(() => {
    if (selectedTicket) {
      setResolutionNote(selectedTicket.resolutionSummary || '');
    }
  }, [selectedTicket?.id]);

  // Operational handlers
  const handleQuickExtendClient = async (client: AdminClientRow, days: number) => {
    setQuickExtendingId(client.businessId);
    try {
      await adminApi.updateClientSubscription(client.businessId, {
        planId: client.subscription.planId,
        billingCycle: client.subscription.billingCycle,
        status: client.subscription.planId === 'FREE_TRIAL' ? 'TRIAL' : 'ACTIVE',
        extendDays: days,
        note: `Quick +${days}d renewal extension by owner`,
      });
      await loadAllConsoleData();
      pushToast('success', `Extended ${client.businessName} by +${days} days.`);
    } catch (err: any) {
      pushToast('error', err?.message || 'Could not extend subscription.');
    } finally {
      setQuickExtendingId(null);
    }
  };

  const handleRunExpiryReminders = async () => {
    setRunningReminders(true);
    try {
      const res = await adminApi.triggerExpiryReminders();
      pushToast(
        'success',
        `Evaluated ${res.evaluatedCount} subscriptions · Dispatched ${res.remindersSent} renewal reminders.`
      );
    } catch (err: any) {
      pushToast('error', err?.message || 'Could not run expiry reminder check.');
    } finally {
      setRunningReminders(false);
    }
  };

  const handleReplyTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyText.trim()) return;
    setSavingTicket(true);
    try {
      await adminApi.updateTicket(selectedTicket.id, {
        replyText: replyText.trim(),
        isInternal: replyInternal,
      });
      setReplyText('');
      await loadAllConsoleData();
      pushToast(
        'success',
        replyInternal ? 'Internal note added to ticket.' : 'Reply sent and client notified in-app.'
      );
    } catch (err: any) {
      pushToast('error', err?.message || 'Failed to post reply.');
    } finally {
      setSavingTicket(false);
    }
  };

  const handleTicketStatusChange = async (ticket: AdminSupportTicket, nextStatus: TicketStatus) => {
    setSavingTicket(true);
    try {
      await adminApi.updateTicket(ticket.id, {
        status: nextStatus,
        resolutionSummary: nextStatus === 'RESOLVED' ? resolutionNote.trim() || undefined : undefined,
      });
      await loadAllConsoleData();
      pushToast('success', `${ticket.ticketNumber} marked as ${nextStatus.replace('_', ' ')}.`);
    } catch (err: any) {
      pushToast('error', err?.message || 'Failed to update ticket status.');
    } finally {
      setSavingTicket(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTktBizId || !newTktSubject.trim() || !newTktDesc.trim()) return;
    setCreatingTicket(true);
    try {
      const res = await adminApi.createTicket({
        businessId: newTktBizId,
        category: newTktCategory,
        priority: newTktPriority,
        subject: newTktSubject.trim(),
        description: newTktDesc.trim(),
        notifyClient: true,
      });
      setNewTicketModalOpen(false);
      setNewTktSubject('');
      setNewTktDesc('');
      await loadAllConsoleData();
      setSelectedTicketId(res.ticket.id);
      setSection('support');
      pushToast('success', `Logged ${res.ticket.ticketNumber} and notified client.`);
    } catch (err: any) {
      pushToast('error', err?.message || 'Failed to create ticket.');
    } finally {
      setCreatingTicket(false);
    }
  };

  const handleQuickVerifyBusiness = async (businessId: string, status: 'VERIFIED' | 'SUSPENDED' | 'REJECTED') => {
    try {
      await adminApi.updateBusinessStatus(businessId, {
        status,
        reviewNotes: `Updated to ${status} from Compliance Queue`,
      });
      await loadAllConsoleData();
      pushToast('success', `Business status updated to ${status}.`);
    } catch (err: any) {
      pushToast('error', err?.message || 'Failed to update verification status.');
    }
  };

  const handleResolveFraud = async (alertId: string, status: 'RESOLVED' | 'INVESTIGATING' | 'DISMISSED') => {
    try {
      await adminApi.resolveFraudAlert(alertId, {
        status,
        notes: `Marked ${status} by Nexaura Owner`,
      });
      await loadAllConsoleData();
      pushToast('success', `Alert updated to ${status}.`);
    } catch (err: any) {
      pushToast('error', err?.message || 'Failed to update fraud alert.');
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annMessage.trim()) return;
    setPublishingAnn(true);
    try {
      const created = await adminApi.createAnnouncement({
        title: annTitle.trim(),
        message: annMessage.trim(),
        category: annCategory,
        targetAudience: annAudience,
        publishImmediately: true,
      });
      if (created?.announcement?.id && !created.announcement.isPublished) {
        await adminApi.publishAnnouncement(created.announcement.id);
      }
      setAnnTitle('');
      setAnnMessage('');
      await loadAllConsoleData();
      pushToast('success', 'Broadcast published to client apps.');
    } catch (err: any) {
      pushToast('error', err?.message || 'Could not publish broadcast.');
    } finally {
      setPublishingAnn(false);
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    setDeletingAnnId(id);
    try {
      await adminApi.deleteAnnouncement(id);
      await loadAllConsoleData();
      pushToast('success', 'Announcement deleted.');
    } catch (err: any) {
      pushToast('error', err?.message || 'Could not delete announcement.');
    } finally {
      setDeletingAnnId(null);
    }
  };

  const openTicketFromElsewhere = (ticketId: string) => {
    setSelectedTicketId(ticketId);
    setTicketFilter('ALL');
    setSection('support');
  };

  const sectionLabels: Record<AdminSection, string> = {
    overview: 'Overview',
    clients: 'Clients',
    subscriptions: 'Subscriptions',
    reports: 'Reports',
    gst: 'GST Compliance',
    support: 'Support Desk',
    compliance: 'Compliance & Broadcasts',
    cloud: 'Cloud Database',
    team: 'Admin Team & Logins',
  };

  // =========================================================================
  // AUTH GATE (First-Run Owner User ID + Password Claim OR Admin Sign-In)
  // =========================================================================
  if (authChecking) {
    return (
      <div className="admin-portal-surface flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="flex items-center gap-2.5 text-sm font-medium text-slate-600">
          <RefreshCw className="h-4 w-4 animate-spin text-slate-500" />
          Connecting to Nexaura One Admin...
        </div>
      </div>
    );
  }

  if (!authenticated) {
    const isSetupRequired = authStatus?.mode === 'setup_required';
    return (
      <div className="admin-portal-surface flex min-h-screen flex-col justify-between bg-slate-50">
        <AdminOfflineBanner />
        <div className="flex flex-1 flex-col justify-between px-4 py-8 sm:px-6">
          <div className="mx-auto flex w-full max-w-md items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold text-emerald-400">
                NX
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-bold tracking-tight text-slate-900">Nexaura One Admin</div>
                <div className="truncate text-[11px] text-slate-500">Product Operations · Separate Login</div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <AdminAppInstallButton variant="primary" />
              <button
                type="button"
                onClick={onOpenClientApp}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                Client App
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="mx-auto my-8 w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-emerald-700">
              <Lock className="h-3.5 w-3.5" />
              {isSetupRequired ? 'First-Time Owner Setup' : 'Admin App Sign In'}
            </div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
              {isSetupRequired ? 'Create Owner User ID & Password' : 'Sign in to Nexaura One Admin'}
            </h1>
            <p className="mt-1.5 text-sm text-slate-600">
              {isSetupRequired
                ? 'Set your private Owner User ID and password. Once unlocked, you can also create separate User ID & password logins for your support staff.'
                : authStatus?.mode === 'env_key'
                  ? 'Enter your Admin User ID and configured server admin key to sign in.'
                  : 'Enter your Admin User ID (or email) and password to access client & subscription operations.'}
            </p>

            <div className="mt-5">
              <button
                type="button"
                onClick={() => void handleGoogleAdminSignIn()}
                disabled={googleSubmitting || authSubmitting}
                className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 shadow-2xs transition hover:bg-slate-50 disabled:opacity-50"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                {googleSubmitting ? 'Verifying Google Account...' : 'Sign in with Google (Owner / Admin)'}
              </button>
              <p className="mt-1.5 text-center text-[11px] text-slate-500">
                Owner, Cash / Billing Manager &amp; Support Staff access
              </p>
            </div>

            {authInfo && (
              <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
                {authInfo}
              </div>
            )}

            {authError && (
              <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                <div>{authError}</div>
                {showExpressLogin && !authError.includes('Firebase project') && !authError.includes('not authorized') && (
                  <div className="mt-2 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void checkAuthStatus({ manual: true })}
                      className="inline-flex items-center gap-1 font-semibold text-rose-900 underline underline-offset-2 hover:text-rose-700"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Retry Connection
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowServerConfig((prev) => !prev)}
                      className="font-semibold text-rose-900 underline underline-offset-2 hover:text-rose-700"
                    >
                      {showServerConfig ? 'Hide Server URL' : 'Set Backend URL'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {!showExpressLogin && (
              <>
                <div className="my-4 flex items-center gap-3">
                  <div className="h-px flex-1 bg-slate-200" />
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Or Email &amp; Password Login
                  </span>
                  <div className="h-px flex-1 bg-slate-200" />
                </div>

                <form onSubmit={(e) => void handleFirebaseEmailSignIn(e)} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Email ID</label>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      placeholder="owner or staff email (e.g. cash@nexauratech.in)"
                      value={loginUserId}
                      onChange={(e) => setLoginUserId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-semibold text-slate-700">Password</label>
                      <button
                        type="button"
                        disabled={sendingResetLink}
                        onClick={() => void handleForgotPassword()}
                        className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 disabled:opacity-50"
                      >
                        {sendingResetLink ? 'Sending...' : 'Forgot Password?'}
                      </button>
                    </div>
                    <div className="relative mt-1">
                      <input
                        type={showPass ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        placeholder="Enter your password"
                        value={loginPasscode}
                        onChange={(e) => setLoginPasscode(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 pr-10 text-sm focus:border-slate-900 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass((v) => !v)}
                        aria-label="Toggle password visibility"
                        className="absolute right-2.5 top-2.5 p-0.5 text-slate-400 hover:text-slate-700"
                      >
                        {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={authSubmitting || googleSubmitting}
                    className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    {authSubmitting ? 'Signing in...' : 'Sign In with Email & Password'}
                  </button>
                  <p className="text-center text-[11px] text-slate-500">
                    Cash / Billing &amp; Support staff logins are created by Owner in Admin Team.
                  </p>
                </form>
              </>
            )}

            {showServerConfig && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setServerUrlError(null);
                  try {
                    const saved = setAdminApiBaseUrl(serverUrlInput);
                    setServerUrlInput(saved);
                    void checkAuthStatus({ manual: true });
                  } catch (err: any) {
                    setServerUrlError(err?.message || 'Invalid backend URL.');
                  }
                }}
                className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5"
              >
                <label className="block text-xs font-semibold text-slate-700">
                  Backend Server URL
                </label>
                <input
                  type="url"
                  placeholder="https://your-nexaura-backend.run.app"
                  value={serverUrlInput}
                  onChange={(e) => {
                    setServerUrlInput(e.target.value);
                    if (serverUrlError) setServerUrlError(null);
                  }}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-slate-900 focus:outline-none"
                />
                {serverUrlError && (
                  <p className="mt-1.5 text-[11px] font-medium text-rose-700">{serverUrlError}</p>
                )}
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <button
                    type="submit"
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Save &amp; Connect
                  </button>
                  {hasCustomAdminApiBaseUrl() && (
                    <button
                      type="button"
                      onClick={() => {
                        resetAdminApiBaseUrl();
                        setServerUrlInput(getAdminApiBaseUrl());
                        setServerUrlError(null);
                        void checkAuthStatus({ manual: true });
                      }}
                      className="text-[11px] font-semibold text-slate-600 hover:text-slate-900"
                    >
                      Reset to default
                    </button>
                  )}
                </div>
              </form>
            )}

            {showExpressLogin && (
              <>
                <div className="my-4 flex items-center gap-3">
                  <div className="h-px flex-1 bg-slate-200" />
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Or Express Backend Login
                  </span>
                  <div className="h-px flex-1 bg-slate-200" />
                </div>

                {isSetupRequired ? (
                  <form onSubmit={handleFirstRunSetup} className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Owner User ID</label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    placeholder="e.g. owner or rajesh.admin"
                    value={setupUserId}
                    onChange={(e) => setSetupUserId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm font-mono focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Owner Name</label>
                    <input
                      type="text"
                      required
                      value={setupName}
                      onChange={(e) => setSetupName(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Owner Email</label>
                    <input
                      type="email"
                      required
                      value={setupEmail}
                      onChange={(e) => setSetupEmail(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Create Password (min 8 chars)</label>
                  <div className="relative mt-1">
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      minLength={8}
                      placeholder="Choose a strong password"
                      value={setupPassword}
                      onChange={(e) => setSetupPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 pr-10 text-sm focus:border-slate-900 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      aria-label={showPass ? 'Hide password' : 'Show password'}
                      title={showPass ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-2.5 p-0.5 text-slate-400 hover:text-slate-700"
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <AdminPasswordStrengthMeter password={setupPassword} />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Confirm Password</label>
                  <div className="relative mt-1">
                    <input
                      type={showConfirmPass ? 'text' : 'password'}
                      required
                      minLength={8}
                      placeholder="Re-enter password"
                      value={setupConfirm}
                      onChange={(e) => setSetupConfirm(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 pr-10 text-sm focus:border-slate-900 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPass((v) => !v)}
                      aria-label={showConfirmPass ? 'Hide confirm password' : 'Show confirm password'}
                      title={showConfirmPass ? 'Hide confirm password' : 'Show confirm password'}
                      className="absolute right-2.5 top-2.5 p-0.5 text-slate-400 hover:text-slate-700"
                    >
                      {showConfirmPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {setupConfirm.length > 0 && (
                    <p
                      className={`mt-1 text-[11px] font-semibold ${
                        setupPassword === setupConfirm ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {setupPassword === setupConfirm ? 'Passwords match' : 'Passwords do not match'}
                    </p>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {authSubmitting ? 'Creating Owner Account...' : 'Create Owner Login & Open App'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleAdminLogin} className="mt-6 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">User ID or Email</label>
                  <input
                    type="text"
                    required={authStatus?.mode !== 'env_key'}
                    autoComplete="username"
                    placeholder="e.g. owner or rajeshkmr.business@gmail.com"
                    value={loginUserId}
                    onChange={(e) => setLoginUserId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm font-mono focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {authStatus?.mode === 'env_key' ? 'Password / Admin Key' : 'Password'}
                  </label>
                  <div className="relative mt-1">
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      value={loginPasscode}
                      onChange={(e) => setLoginPasscode(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 pr-10 text-sm focus:border-slate-900 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      aria-label="Toggle password visibility"
                      className="absolute right-2.5 top-2.5 p-0.5 text-slate-400 hover:text-slate-700"
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {authSubmitting ? 'Verifying Credentials...' : 'Sign In to Nexaura One Admin'}
                </button>
              </form>
                )}
              </>
            )}

            <div className="mt-5 flex items-center justify-center border-t border-slate-100 pt-3.5 text-[11px] text-slate-500">
              <button
                type="button"
                onClick={() => {
                  const next = !showExpressLogin;
                  setShowExpressLogin(next);
                  setShowServerConfig(next && !getAdminApiBaseUrl());
                  setServerUrlInput(getAdminApiBaseUrl());
                  setAuthError(null);
                }}
                className="font-semibold text-slate-600 hover:text-slate-900"
              >
                {showExpressLogin
                  ? 'Hide Express Backend Login'
                  : getAdminApiBaseUrl()
                    ? `Use Express Backend (${getAdminApiBaseUrl()})`
                    : 'Connect Express Backend Server (Optional)'}
              </button>
            </div>
          </div>

          <p className="mx-auto text-center text-xs text-slate-500">
            Nexaura One Admin App · Dedicated login for Nexaura One · Separate from Client App
          </p>
        </div>
      </div>
    );
  }

  if (appLocked) {
    return (
      <AdminAppLockScreen
        identity={adminIdentity}
        onUnlock={() => setAppLocked(false)}
        onSignOut={() => void handleLogout()}
      />
    );
  }

  const summary = overview?.summary;
  const openTicketsTotal = (summary?.openTicketsCount || 0) + (summary?.inProgressTicketsCount || 0);
  const attentionClients = (overview?.clients || []).filter(
    (c) =>
      c.subscription.remainingDays <= 7 ||
      c.subscription.planId === 'FREE_TRIAL' ||
      c.subscription.status === 'EXPIRED'
  );

  const navItems: Array<{
    id: AdminSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'clients', label: 'Clients', icon: Building2, count: summary?.totalClients },
    { id: 'subscriptions', label: 'Subscriptions', icon: CreditCard, count: summary?.expiringSoonCount || undefined },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
    { id: 'gst', label: 'GST Compliance', icon: Landmark },
    { id: 'support', label: 'Support Desk', icon: LifeBuoy, count: openTicketsTotal || undefined },
    {
      id: 'compliance',
      label: 'Compliance & Broadcasts',
      icon: ShieldAlert,
      count: (summary?.pendingVerificationCount || 0) + (summary?.openFraudAlertsCount || 0) || undefined,
    },
    { id: 'cloud', label: 'Cloud Database', icon: Database },
    ...(adminIdentity.role === 'OWNER'
      ? [{ id: 'team' as AdminSection, label: 'Admin Team & Logins', icon: Users }]
      : []),
  ];

  // =========================================================================
  // AUTHENTICATED WORKSPACE SHELL
  // =========================================================================
  return (
    <div className="admin-portal-surface flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Left Sidebar (256px) */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold text-white">
            NX
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-bold tracking-tight text-slate-900">Nexaura One</div>
            <div className="truncate text-[11px] text-slate-500">Admin Console</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Admin navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span
                    className={`ml-2 font-mono text-xs tabular-nums ${
                      active ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4">
          <button
            type="button"
            onClick={() => setProfileModalOpen(true)}
            className="flex w-full items-center justify-between gap-2 rounded-lg p-1.5 -mx-1.5 text-left transition-colors hover:bg-slate-100"
            title="Edit profile & password"
          >
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-slate-900">{adminIdentity.name}</div>
              <div className="truncate font-mono text-[11px] text-slate-500">
                @{adminIdentity.userId} · {adminIdentity.role.replace('_', ' ')}
              </div>
            </div>
            <UserCog className="h-4 w-4 shrink-0 text-slate-400" />
          </button>
          <button
            type="button"
            onClick={() => setIsBotOpen(true)}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
          >
            <Bot className="h-3.5 w-3.5 text-emerald-400" />
            Admin Assistant Bot
          </button>
          <button
            type="button"
            onClick={onOpenClientApp}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Smartphone className="h-3.5 w-3.5" />
            Open Client App
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative z-10 flex w-64 flex-col bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
              <span className="text-sm font-bold text-slate-900">Nexaura One Admin</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium ${
                      active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" />
                      {item.label}
                    </span>
                    {typeof item.count === 'number' && item.count > 0 && (
                      <span className="font-mono text-xs tabular-nums">{item.count}</span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="space-y-2 border-t border-slate-200 p-4">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setProfileModalOpen(true);
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                <span className="truncate">{adminIdentity.name}</span>
                <UserCog className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setIsBotOpen(true);
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white whitespace-nowrap"
              >
                <Bot className="h-3.5 w-3.5 text-emerald-400" />
                Admin Assistant Bot
              </button>
              <button
                type="button"
                onClick={onOpenClientApp}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700"
              >
                <Smartphone className="h-3.5 w-3.5" />
                Open Client App
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <AdminOfflineBanner />
        {/* Top Bar Contract: Breadcrumb Left, Crisp Single-Line Actions Right */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-slate-500 sm:inline">Nexaura One Admin</span>
              <span className="hidden text-slate-300 sm:inline">/</span>
              <h1 className="truncate font-semibold text-slate-900">{sectionLabels[section]}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <AdminAppInstallButton />
            <button
              type="button"
              onClick={loadAllConsoleData}
              disabled={loadingData}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => setProfileModalOpen(true)}
              aria-label="Edit profile and password"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <UserCog className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Profile</span>
            </button>
            {hasDeviceLock && (
              <button
                type="button"
                onClick={() => setAppLocked(true)}
                aria-label="Lock Admin App"
                title="Lock with MPIN / Biometric"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Lock className="h-3.5 w-3.5 text-emerald-600" />
                <span className="hidden sm:inline">Lock</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </header>

        {/* Feedback Toast */}
        {toast && (
          <div
            className={`border-b px-4 py-2.5 text-xs font-semibold sm:px-6 ${
              toast.kind === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {toast.text}
          </div>
        )}

        {dataError && (
          <div className="mx-4 mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 sm:mx-6">
            {dataError}
          </div>
        )}

        {/* Active Workspace Canvas */}
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
          {/* =============================================================== */}
          {/* 1. OVERVIEW WORKSPACE                                           */}
          {/* =============================================================== */}
          {section === 'overview' && (
            <div className="space-y-6">
              {/* 4 KPI Summary Tiles */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">Total Clients</div>
                  <div className="mt-2 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                    {summary?.totalClients ?? 0}
                  </div>
                  <div className="mt-2 text-xs text-slate-600 tabular-nums">
                    {summary?.verifiedClients ?? 0} verified · {summary?.pendingVerificationCount ?? 0} pending review
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">Active Paid & MRR</div>
                  <div className="mt-2 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                    {formatInr(summary?.mrrEstimateInr ?? 0)}
                  </div>
                  <div className="mt-2 text-xs text-slate-600 tabular-nums">
                    {summary?.activePaidSubscriptions ?? 0} paid · {formatInr(summary?.totalRevenueInr ?? 0)} collected
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">Renewals & Trials (≤7d)</div>
                  <div className="mt-2 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                    {summary?.expiringSoonCount ?? 0}
                  </div>
                  <div className="mt-2 text-xs text-slate-600 tabular-nums">
                    {summary?.trialSubscriptions ?? 0} on trial · {summary?.expiredSubscriptions ?? 0} expired
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">Open Support Issues</div>
                  <div className="mt-2 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                    {openTicketsTotal}
                  </div>
                  <div className="mt-2 text-xs text-slate-600 tabular-nums">
                    {summary?.urgentTicketsCount ?? 0} high priority · {summary?.resolvedTicketsCount ?? 0} resolved
                  </div>
                </div>
              </div>

              {/* 2-Column Operational Queues */}
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                {/* Subscriptions Needing Follow-Up */}
                <section className="rounded-xl border border-slate-200 bg-white">
                  <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">Subscriptions Needing Follow-Up</h2>
                      <p className="text-xs text-slate-500">Trials, expiring within 7 days, or expired accounts</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSection('subscriptions')}
                      className="text-xs font-semibold text-slate-700 hover:text-slate-900 whitespace-nowrap"
                    >
                      View all →
                    </button>
                  </div>

                  {attentionClients.length === 0 ? (
                    <div className="px-5 py-10 text-center text-sm text-slate-500">
                      All client subscriptions are healthy and active.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200">
                      {attentionClients.slice(0, 6).map((c) => (
                        <div key={c.businessId} className="flex items-center justify-between gap-3 px-5 py-3.5">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-slate-900">{c.businessName}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                              <span>{c.ownerName}</span>
                              <span>·</span>
                              <span>{c.subscription.planName}</span>
                              <span>·</span>
                              <SubscriptionStatusInline
                                status={c.subscription.status}
                                remainingDays={c.subscription.remainingDays}
                              />
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={quickExtendingId === c.businessId}
                              onClick={() => handleQuickExtendClient(c, 30)}
                              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                            >
                              {quickExtendingId === c.businessId ? '...' : '+30d'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setInspectedBusinessId(c.businessId)}
                              className="rounded-md bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                            >
                              Manage
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Open Support Issues Queue */}
                <section className="rounded-xl border border-slate-200 bg-white">
                  <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">Client Support Queue</h2>
                      <p className="text-xs text-slate-500">Latest issues raised by clients</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSection('support')}
                      className="text-xs font-semibold text-slate-700 hover:text-slate-900 whitespace-nowrap"
                    >
                      Open Support Desk →
                    </button>
                  </div>

                  {tickets.length === 0 ? (
                    <div className="px-5 py-10 text-center text-sm text-slate-500">
                      No client support tickets right now.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200">
                      {tickets.slice(0, 6).map((t) => (
                        <div key={t.id} className="flex items-start justify-between gap-3 px-5 py-3.5">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                              <span className="font-mono font-semibold text-slate-700">{t.ticketNumber}</span>
                              <span>·</span>
                              <span>{t.businessName}</span>
                              <span>·</span>
                              <TicketStatusInline status={t.status} />
                            </div>
                            <div className="mt-1 truncate text-sm font-medium text-slate-900">{t.subject}</div>
                            <div className="mt-0.5 text-xs text-slate-500">
                              {t.category} · Priority {t.priority} · Updated {formatRelativeTime(t.updatedAt)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => openTicketFromElsewhere(t.id)}
                            className="shrink-0 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                          >
                            Resolve
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* 2. CLIENTS DIRECTORY                                            */}
          {/* =============================================================== */}
          {section === 'clients' && (
            <div className="space-y-4">
              {/* Filter Bar */}
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="relative flex-1 max-w-md">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search business, owner, phone, email, GSTIN, or ID..."
                    value={clientQuery}
                    onChange={(e) => setClientQuery(e.target.value)}
                    aria-label="Search clients"
                    className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={clientPlanFilter}
                    onChange={(e) => setClientPlanFilter(e.target.value)}
                    aria-label="Filter by plan"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
                  >
                    <option value="ALL">All Plans</option>
                    <option value="FREE_TRIAL">Free Trial</option>
                    <option value="BASIC">Basic</option>
                    <option value="PRO">Pro</option>
                    <option value="ULTRA_PRO">Ultra Pro</option>
                  </select>
                  <select
                    value={clientSubStatusFilter}
                    onChange={(e) => setClientSubStatusFilter(e.target.value)}
                    aria-label="Filter by subscription status"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
                  >
                    <option value="ALL">All Sub Status</option>
                    <option value="ACTIVE">Active</option>
                    <option value="TRIAL">Trial</option>
                    <option value="EXPIRING_SOON">Expiring ≤7d</option>
                    <option value="EXPIRED">Expired</option>
                    <option value="CANCELLED">Cancelled</option>
                  </select>
                  <select
                    value={clientStatusFilter}
                    onChange={(e) => setClientStatusFilter(e.target.value)}
                    aria-label="Filter by verification status"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
                  >
                    <option value="ALL">All Verification</option>
                    <option value="VERIFIED">Verified</option>
                    <option value="UNDER_REVIEW">Under Review</option>
                    <option value="PENDING">Pending</option>
                    <option value="SUSPENDED">Suspended</option>
                  </select>
                  {hasClientFilters && (
                    <button
                      type="button"
                      onClick={() => {
                        setClientQuery('');
                        setClientPlanFilter('ALL');
                        setClientSubStatusFilter('ALL');
                        setClientStatusFilter('ALL');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                    >
                      <X className="h-3.5 w-3.5" />
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* Clients Table */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                {filteredClients.length === 0 ? (
                  <div className="py-12 text-center text-sm text-slate-500">
                    No clients match your current search or filters.
                  </div>
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                          <tr>
                            <SortableTh
                              label="Client Business & Owner"
                              sortKey="businessName"
                              activeKey={clientSort.sortKey}
                              direction={clientSort.sortDir}
                              onSort={clientSort.toggleSort}
                            />
                            <SortableTh
                              label="Subscription"
                              sortKey="expiryDate"
                              activeKey={clientSort.sortKey}
                              direction={clientSort.sortDir}
                              onSort={clientSort.toggleSort}
                            />
                            <SortableTh
                              label="Usage"
                              sortKey="totalBilledAmount"
                              activeKey={clientSort.sortKey}
                              direction={clientSort.sortDir}
                              onSort={clientSort.toggleSort}
                            />
                            <SortableTh
                              label="Issues & Status"
                              sortKey="verificationStatus"
                              activeKey={clientSort.sortKey}
                              direction={clientSort.sortDir}
                              onSort={clientSort.toggleSort}
                            />
                            <th className="px-4 py-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {paginatedClients.items.map((c) => {
                            const wa = sanitizePhoneForWa(c.mobile);
                          return (
                            <tr key={c.businessId} className="hover:bg-slate-50/70">
                              <td className="px-4 py-3.5">
                                <div className="font-semibold text-slate-900">{c.businessName}</div>
                                <div className="mt-0.5 text-xs text-slate-600">
                                  {c.ownerName} · {c.mobile}
                                </div>
                                {c.gstin && (
                                  <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                                    GSTIN {c.gstin}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3.5">
                                <div className="text-xs font-semibold text-slate-900">
                                  {c.subscription.planName}
                                  <span className="ml-1 font-normal text-slate-500">
                                    ({c.subscription.billingCycle})
                                  </span>
                                </div>
                                <div className="mt-1">
                                  <SubscriptionStatusInline
                                    status={c.subscription.status}
                                    remainingDays={c.subscription.remainingDays}
                                  />
                                </div>
                                <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                                  Exp {formatShortDate(c.subscription.expiryDate)}
                                </div>
                              </td>
                              <td className="px-4 py-3.5 tabular-nums">
                                <div className="text-xs font-semibold text-slate-900">
                                  {c.metrics.invoiceCount} invoices · {formatInr(c.metrics.totalBilledAmount)}
                                </div>
                                <div className="mt-0.5 text-xs text-slate-500">
                                  Paid to Nexaura: {formatInr(c.metrics.totalSubscriptionPaid)}
                                </div>
                              </td>
                              <td className="px-4 py-3.5">
                                <div className="text-xs font-semibold text-slate-800">{c.verificationStatus}</div>
                                <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                                  {c.metrics.openTicketsCount} open tickets · {c.metrics.activeDevicesCount} devices
                                </div>
                              </td>
                              <td className="px-4 py-3.5 text-right">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <a
                                    href={`tel:${c.mobile.replace(/\s+/g, '')}`}
                                    title="Call owner"
                                    className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                                  >
                                    <Phone className="h-3.5 w-3.5" />
                                  </a>
                                  {wa && (
                                    <a
                                      href={`https://wa.me/${wa}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="WhatsApp owner"
                                      className="rounded-md border border-slate-200 p-1.5 text-emerald-700 hover:bg-emerald-50"
                                    >
                                      <MessageSquare className="h-3.5 w-3.5" />
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setInspectedBusinessId(c.businessId)}
                                    className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                                  >
                                    Inspect
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        </tbody>
                      </table>
                    </div>
                    <TablePagination
                      total={filteredClients.length}
                      page={paginatedClients.safePage}
                      pageSize={clientPageSize}
                      onPageChange={setClientPage}
                      onPageSizeChange={setClientPageSize}
                    />
                  </>
                )}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* 3. SUBSCRIPTIONS & PAYMENTS                                     */}
          {/* =============================================================== */}
          {section === 'subscriptions' && (
            <div className="space-y-6">
              {/* Filter Tabs + Reminder Trigger */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
                  {(
                    [
                      { id: 'ALL', label: `All (${overview?.clients.length ?? 0})` },
                      { id: 'ACTIVE_PAID', label: `Paid (${summary?.activePaidSubscriptions ?? 0})` },
                      { id: 'EXPIRING', label: `Expiring ≤7d (${summary?.expiringSoonCount ?? 0})` },
                      { id: 'TRIAL', label: `Trial (${summary?.trialSubscriptions ?? 0})` },
                      { id: 'EXPIRED', label: `Expired (${summary?.expiredSubscriptions ?? 0})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSubTab(t.id)}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                        subTab === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={runningReminders}
                  onClick={handleRunExpiryReminders}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  <Bell className="h-3.5 w-3.5" />
                  {runningReminders ? 'Checking...' : 'Run Expiry Reminders'}
                </button>
              </div>

              {/* Subscription Search & Filters */}
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="relative flex-1 max-w-md">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search client, owner, phone, GSTIN, or plan..."
                    value={subQuery}
                    onChange={(e) => setSubQuery(e.target.value)}
                    aria-label="Search subscriptions"
                    className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={subPlanFilter}
                    onChange={(e) => setSubPlanFilter(e.target.value)}
                    aria-label="Filter subscriptions by plan"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
                  >
                    <option value="ALL">All Plans</option>
                    <option value="FREE_TRIAL">Free Trial</option>
                    <option value="BASIC">Basic</option>
                    <option value="PRO">Pro</option>
                    <option value="ULTRA_PRO">Ultra Pro</option>
                  </select>
                  <select
                    value={subCycleFilter}
                    onChange={(e) => setSubCycleFilter(e.target.value)}
                    aria-label="Filter subscriptions by billing cycle"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
                  >
                    <option value="ALL">All Cycles</option>
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                  {hasSubFilters && (
                    <button
                      type="button"
                      onClick={() => {
                        setSubQuery('');
                        setSubPlanFilter('ALL');
                        setSubCycleFilter('ALL');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                    >
                      <X className="h-3.5 w-3.5" />
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* Subscription Roster */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                {filteredSubscriptionClients.length === 0 ? (
                  <div className="py-12 text-center text-sm text-slate-500">
                    No subscriptions match your current search or filters.
                  </div>
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                          <tr>
                            <SortableTh
                              label="Client"
                              sortKey="businessName"
                              activeKey={subSort.sortKey}
                              direction={subSort.sortDir}
                              onSort={subSort.toggleSort}
                            />
                            <SortableTh
                              label="Plan & Cycle"
                              sortKey="renewalAmount"
                              activeKey={subSort.sortKey}
                              direction={subSort.sortDir}
                              onSort={subSort.toggleSort}
                            />
                            <SortableTh
                              label="Validity"
                              sortKey="expiryDate"
                              activeKey={subSort.sortKey}
                              direction={subSort.sortDir}
                              onSort={subSort.toggleSort}
                            />
                            <SortableTh
                              label="Status"
                              sortKey="remainingDays"
                              activeKey={subSort.sortKey}
                              direction={subSort.sortDir}
                              onSort={subSort.toggleSort}
                            />
                            <th className="px-4 py-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {paginatedSubscriptions.items.map((c) => (
                            <tr key={c.businessId} className="hover:bg-slate-50/70">
                              <td className="px-4 py-3.5">
                                <div className="font-semibold text-slate-900">{c.businessName}</div>
                                <div className="text-xs text-slate-500">
                                  {c.ownerName} · {c.mobile}
                                </div>
                              </td>
                              <td className="px-4 py-3.5">
                                <div className="text-xs font-semibold text-slate-900">{c.subscription.planName}</div>
                                <div className="text-xs text-slate-500 tabular-nums capitalize">
                                  {c.subscription.billingCycle} · {formatInr(c.subscription.renewalAmount)}
                                </div>
                              </td>
                              <td className="px-4 py-3.5 font-mono text-xs text-slate-700 tabular-nums">
                                {formatShortDate(c.subscription.expiryDate)}
                              </td>
                              <td className="px-4 py-3.5">
                                <SubscriptionStatusInline
                                  status={c.subscription.status}
                                  remainingDays={c.subscription.remainingDays}
                                />
                              </td>
                              <td className="px-4 py-3.5 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={quickExtendingId === c.businessId}
                                    onClick={() => handleQuickExtendClient(c, 30)}
                                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                                  >
                                    +30d
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setInspectedBusinessId(c.businessId)}
                                    className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                                  >
                                    Manage Plan
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <TablePagination
                      total={filteredSubscriptionClients.length}
                      page={paginatedSubscriptions.safePage}
                      pageSize={subPageSize}
                      onPageChange={setSubPage}
                      onPageSizeChange={setSubPageSize}
                    />
                  </>
                )}
              </div>

              {/* Recent Subscription Payments Ledger */}
              <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">Recent Subscription Payments</h2>
                    <p className="text-xs text-slate-500">
                      Online and manual offline renewals recorded across all clients
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-full sm:w-64">
                      <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="text"
                        placeholder="Search client, receipt, UTR, or plan..."
                        value={payQuery}
                        onChange={(e) => setPayQuery(e.target.value)}
                        aria-label="Search payments"
                        className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs focus:border-slate-900 focus:outline-none"
                      />
                    </div>
                    <select
                      value={payMethodFilter}
                      onChange={(e) => setPayMethodFilter(e.target.value)}
                      aria-label="Filter payments by method"
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                    >
                      <option value="ALL">All Methods</option>
                      {payMethodOptions.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                    {hasPayFilters && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayQuery('');
                          setPayMethodFilter('ALL');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                      >
                        <X className="h-3.5 w-3.5" />
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                {filteredPayments.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-500">
                    {!overview?.recentPayments?.length
                      ? 'No subscription payments logged yet.'
                      : 'No payments match your search or method filter.'}
                  </div>
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                          <tr>
                            <SortableTh
                              label="Date"
                              sortKey="paymentDate"
                              activeKey={paySort.sortKey}
                              direction={paySort.sortDir}
                              onSort={paySort.toggleSort}
                            />
                            <SortableTh
                              label="Client"
                              sortKey="businessName"
                              activeKey={paySort.sortKey}
                              direction={paySort.sortDir}
                              onSort={paySort.toggleSort}
                            />
                            <SortableTh
                              label="Plan & Receipt"
                              sortKey="planName"
                              activeKey={paySort.sortKey}
                              direction={paySort.sortDir}
                              onSort={paySort.toggleSort}
                            />
                            <SortableTh
                              label="Method"
                              sortKey="method"
                              activeKey={paySort.sortKey}
                              direction={paySort.sortDir}
                              onSort={paySort.toggleSort}
                            />
                            <SortableTh
                              label="Amount"
                              sortKey="amount"
                              activeKey={paySort.sortKey}
                              direction={paySort.sortDir}
                              onSort={paySort.toggleSort}
                              align="right"
                            />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {paginatedPayments.items.map((p) => (
                            <tr key={p.id}>
                              <td className="px-4 py-3 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                                {formatShortDate(p.paymentDate || p.createdAt)}
                              </td>
                              <td className="px-4 py-3 text-sm font-medium text-slate-900">
                                {p.businessName || p.businessId}
                              </td>
                              <td className="px-4 py-3">
                                <div className="text-xs font-semibold text-slate-800">{p.planName}</div>
                                <div className="font-mono text-[11px] text-slate-500">
                                  {p.receiptNumber} · {p.transactionId}
                                </div>
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-600">{p.method || 'Online'}</td>
                              <td className="px-4 py-3 text-right font-semibold text-slate-900 tabular-nums">
                                {formatInr(p.amount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <TablePagination
                      total={filteredPayments.length}
                      page={paginatedPayments.safePage}
                      pageSize={payPageSize}
                      onPageChange={setPayPage}
                      onPageSizeChange={setPayPageSize}
                    />
                  </>
                )}
              </section>
            </div>
          )}

          {/* =============================================================== */}
          {/* 4. SUPPORT DESK (Track & Resolve Client Issues)                 */}
          {/* =============================================================== */}
          {section === 'support' && (
            <div className="space-y-4">
              {/* Support Toolbar */}
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
                    {(
                      [
                        { id: 'ALL', label: `All (${tickets.length})` },
                        { id: 'OPEN', label: `Open (${summary?.openTicketsCount ?? 0})` },
                        { id: 'IN_PROGRESS', label: `In Progress (${summary?.inProgressTicketsCount ?? 0})` },
                        { id: 'RESOLVED', label: `Resolved (${summary?.resolvedTicketsCount ?? 0})` },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTicketFilter(t.id)}
                        className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                          ticketFilter === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Search ticket #, client, issue..."
                      value={ticketQuery}
                      onChange={(e) => setTicketQuery(e.target.value)}
                      aria-label="Search tickets"
                      className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setNewTicketModalOpen(true)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Log Client Issue
                </button>
              </div>

              {/* Support Secondary Filters & Sort */}
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={ticketCategoryFilter}
                  onChange={(e) => setTicketCategoryFilter(e.target.value)}
                  aria-label="Filter tickets by category"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  <option value="ALL">All Categories</option>
                  {ticketCategoryOptions.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                <select
                  value={ticketPriorityFilter}
                  onChange={(e) => setTicketPriorityFilter(e.target.value)}
                  aria-label="Filter tickets by priority"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  <option value="ALL">All Priorities</option>
                  <option value="URGENT">Urgent</option>
                  <option value="HIGH">High</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="LOW">Low</option>
                </select>
                <select
                  value={ticketSortBy}
                  onChange={(e) => setTicketSortBy(e.target.value as 'newest' | 'oldest' | 'priority' | 'status')}
                  aria-label="Sort tickets"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  <option value="newest">Sort: Newest First</option>
                  <option value="oldest">Sort: Oldest First</option>
                  <option value="priority">Sort: Highest Priority</option>
                  <option value="status">Sort: Status</option>
                </select>
                {hasTicketFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setTicketQuery('');
                      setTicketCategoryFilter('ALL');
                      setTicketPriorityFilter('ALL');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  >
                    <X className="h-3.5 w-3.5" />
                    Clear
                  </button>
                )}
              </div>

              {/* Split Pane: Queue Left, Conversation & Resolution Right */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                {/* Ticket List */}
                <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-5">
                  {filteredTickets.length === 0 ? (
                    <div className="px-5 py-12 text-center text-sm text-slate-500">
                      No tickets match your filter.
                    </div>
                  ) : (
                    <>
                      <div className="divide-y divide-slate-200 max-h-[620px] overflow-y-auto">
                        {paginatedTickets.items.map((t) => {
                          const active = selectedTicket?.id === t.id;
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setSelectedTicketId(t.id)}
                              className={`block w-full px-4 py-3.5 text-left transition-colors ${
                                active ? 'bg-slate-100/90' : 'hover:bg-slate-50'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-mono font-semibold text-slate-700">{t.ticketNumber}</span>
                                <TicketStatusInline status={t.status} />
                              </div>
                              <div className="mt-1 line-clamp-1 text-sm font-semibold text-slate-900">{t.subject}</div>
                              <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                                <span className="font-medium text-slate-700">{t.businessName}</span>
                                <span>·</span>
                                <span>{t.category}</span>
                                <span>·</span>
                                <span
                                  className={
                                    t.priority === 'URGENT' || t.priority === 'HIGH'
                                      ? 'font-semibold text-rose-700'
                                      : ''
                                  }
                                >
                                  {t.priority}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                      <TablePagination
                        total={filteredTickets.length}
                        page={paginatedTickets.safePage}
                        pageSize={ticketPageSize}
                        onPageChange={setTicketPage}
                        onPageSizeChange={setTicketPageSize}
                      />
                    </>
                  )}
                </div>

                {/* Selected Ticket Thread & Resolution Workspace */}
                <div className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
                  {!selectedTicket ? (
                    <div className="flex h-80 items-center justify-center p-6 text-sm text-slate-500">
                      Select a client issue on the left to inspect conversation and resolve it.
                    </div>
                  ) : (
                    <div className="flex h-full flex-col">
                      {/* Ticket Header */}
                      <div className="border-b border-slate-200 p-5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                              <span className="font-mono font-semibold text-slate-800">
                                {selectedTicket.ticketNumber}
                              </span>
                              <span>·</span>
                              <span>{selectedTicket.category}</span>
                              <span>·</span>
                              <span>Priority {selectedTicket.priority}</span>
                            </div>
                            <h2 className="mt-1 text-base font-bold text-slate-900">{selectedTicket.subject}</h2>
                            <p className="mt-1 text-xs text-slate-600">
                              {selectedTicket.businessName} ({selectedTicket.ownerName} · {selectedTicket.mobile})
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setInspectedBusinessId(selectedTicket.businessId)}
                              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                            >
                              Inspect Client
                            </button>
                            <a
                              href={`https://wa.me/${sanitizePhoneForWa(selectedTicket.mobile)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 whitespace-nowrap"
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                              WhatsApp
                            </a>
                          </div>
                        </div>

                        {/* Status Action Row */}
                        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                          <span className="text-xs font-medium text-slate-500">Status:</span>
                          {(['OPEN', 'IN_PROGRESS', 'RESOLVED'] as TicketStatus[]).map((st) => (
                            <button
                              key={st}
                              type="button"
                              disabled={savingTicket || selectedTicket.status === st}
                              onClick={() => handleTicketStatusChange(selectedTicket, st)}
                              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                                selectedTicket.status === st
                                  ? st === 'RESOLVED'
                                    ? 'bg-emerald-700 text-white'
                                    : st === 'IN_PROGRESS'
                                      ? 'bg-amber-600 text-white'
                                      : 'bg-slate-900 text-white'
                                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {st === 'IN_PROGRESS' ? 'In Progress' : st === 'RESOLVED' ? 'Mark Resolved' : 'Open'}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Messages Thread */}
                      <div className="flex-1 space-y-3 overflow-y-auto p-5 max-h-[360px]">
                        {selectedTicket.messages.map((m) => (
                          <div
                            key={m.id}
                            className={`rounded-lg border p-3.5 text-sm ${
                              m.isInternal
                                ? 'border-amber-200 bg-amber-50/70'
                                : m.authorRole === 'ADMIN'
                                  ? 'border-slate-200 bg-slate-50'
                                  : 'border-slate-200 bg-white'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-slate-900">
                                {m.authorName}
                                <span className="ml-1.5 font-normal text-slate-500">
                                  ({m.isInternal ? 'Internal Staff Note · Hidden from client' : m.authorRole === 'ADMIN' ? 'Nexaura Support' : 'Client'})
                                </span>
                              </span>
                              <span className="font-mono text-[11px] text-slate-500">
                                {formatRelativeTime(m.createdAt)}
                              </span>
                            </div>
                            <p className="mt-1.5 whitespace-pre-wrap text-sm text-slate-800">{m.text}</p>
                          </div>
                        ))}
                      </div>

                      {/* Reply & Resolution Form */}
                      <form onSubmit={handleReplyTicket} className="space-y-3 border-t border-slate-200 bg-slate-50/60 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="text-xs font-semibold text-slate-700">
                            {replyInternal ? 'Add Private Internal Note' : 'Reply to Client (sends in-app notification)'}
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={replyInternal}
                              onChange={(e) => setReplyInternal(e.target.checked)}
                              className="rounded border-slate-300"
                            />
                            Internal staff note only
                          </label>
                        </div>

                        <textarea
                          rows={3}
                          placeholder={
                            replyInternal
                              ? 'Write an internal note for your team (client will NOT see this)...'
                              : 'Write your reply or troubleshooting steps for the client...'
                          }
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                        />

                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <input
                            type="text"
                            placeholder="Optional resolution summary when marking resolved..."
                            value={resolutionNote}
                            onChange={(e) => setResolutionNote(e.target.value)}
                            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={savingTicket || !replyText.trim()}
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                          >
                            <Send className="h-3.5 w-3.5" />
                            {savingTicket ? 'Sending...' : replyInternal ? 'Save Internal Note' : 'Send Reply'}
                          </button>
                        </div>
                      </form>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* 5. COMPLIANCE, FRAUD & PLATFORM BROADCASTS                      */}
          {/* =============================================================== */}
          {section === 'compliance' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                {/* Pending Business Verifications */}
                <section className="rounded-xl border border-slate-200 bg-white">
                  <div className="border-b border-slate-200 px-5 py-4">
                    <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <FileCheck2 className="h-4 w-4 text-slate-500" />
                      Pending Business Verifications ({fraudCenter?.pendingVerifications.length ?? 0})
                    </h2>
                  </div>
                  {!fraudCenter?.pendingVerifications.length ? (
                    <div className="px-5 py-10 text-center text-sm text-slate-500">
                      No pending business verifications in the queue.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200">
                      {fraudCenter.pendingVerifications.map((biz: any) => (
                        <div key={biz.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-slate-900">{biz.businessName}</div>
                            <div className="text-xs text-slate-500">
                              {biz.ownerName} · {biz.mobile}
                              {biz.gstin ? ` · GSTIN ${biz.gstin}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleQuickVerifyBusiness(biz.id, 'VERIFIED')}
                              className="rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickVerifyBusiness(biz.id, 'SUSPENDED')}
                              className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                            >
                              Suspend
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Fraud & Security Alerts */}
                <section className="rounded-xl border border-slate-200 bg-white">
                  <div className="border-b border-slate-200 px-5 py-4">
                    <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <ShieldAlert className="h-4 w-4 text-slate-500" />
                      Risk & Fraud Alerts ({fraudCenter?.fraudAlerts.length ?? 0})
                    </h2>
                  </div>
                  {!fraudCenter?.fraudAlerts.length ? (
                    <div className="px-5 py-10 text-center text-sm text-slate-500">No fraud alerts detected.</div>
                  ) : (
                    <div className="divide-y divide-slate-200">
                      {fraudCenter.fraudAlerts.map((alert) => (
                        <div key={alert.id} className="p-4">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-slate-900">{alert.businessName}</span>
                            <span
                              className={`font-semibold ${
                                alert.status === 'RESOLVED' || alert.status === 'DISMISSED'
                                  ? 'text-emerald-700'
                                  : 'text-rose-700'
                              }`}
                            >
                              {alert.severity} · {alert.status}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-600">{alert.description}</p>
                          {alert.status !== 'RESOLVED' && alert.status !== 'DISMISSED' && (
                            <div className="mt-2.5 flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleResolveFraud(alert.id, 'RESOLVED')}
                                className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                              >
                                Mark Resolved
                              </button>
                              <button
                                type="button"
                                onClick={() => handleResolveFraud(alert.id, 'DISMISSED')}
                                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                Dismiss
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {/* Platform Broadcast Composer */}
              <section className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center gap-2">
                  <Megaphone className="h-4 w-4 text-slate-500" />
                  <h2 className="text-sm font-semibold text-slate-900">Broadcast Announcement to Client Apps</h2>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Publish feature releases, maintenance notices, or renewal offers directly to clients' Notification Center.
                </p>

                <form onSubmit={handlePublishAnnouncement} className="mt-4 space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <input
                      type="text"
                      required
                      placeholder="Announcement title"
                      value={annTitle}
                      onChange={(e) => setAnnTitle(e.target.value)}
                      className="sm:col-span-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <select
                      value={annCategory}
                      onChange={(e) => setAnnCategory(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="GENERAL">General Notice</option>
                      <option value="NEW_FEATURE">New Feature</option>
                      <option value="SPECIAL_OFFER">Special Offer</option>
                      <option value="MAINTENANCE">Maintenance</option>
                      <option value="VERSION_UPDATE">Version Update</option>
                    </select>
                    <select
                      value={annAudience}
                      onChange={(e) => setAnnAudience(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="ALL">All Clients</option>
                      <option value="BASIC">Basic Plan Clients</option>
                      <option value="PRO">Pro Plan Clients</option>
                      <option value="EXPIRED">Expired Clients</option>
                    </select>
                  </div>
                  <textarea
                    required
                    rows={2}
                    placeholder="Write announcement message..."
                    value={annMessage}
                    onChange={(e) => setAnnMessage(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={publishingAnn || !annTitle.trim() || !annMessage.trim()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {publishingAnn ? 'Publishing...' : 'Publish Broadcast'}
                    </button>
                  </div>
                </form>

                {announcements.length > 0 && (
                  <div className="mt-5 border-t border-slate-200 pt-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Recent Broadcasts ({announcements.length})
                    </h3>
                    <div className="mt-2 divide-y divide-slate-200 rounded-lg border border-slate-200">
                      {announcements.slice(0, 15).map((a) => (
                        <div key={a.id} className="px-3.5 py-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="truncate font-semibold text-slate-900">{a.title}</span>
                              {!a.isPublished && (
                                <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                  Draft
                                </span>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <span className="text-slate-500">
                                {a.targetAudience} · {formatShortDate(a.publishedAt || a.createdAt)}
                              </span>
                              <button
                                type="button"
                                disabled={deletingAnnId === a.id}
                                onClick={() => void handleDeleteAnnouncement(a.id)}
                                title="Delete announcement"
                                className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                          <p className="mt-0.5 text-slate-600">{a.message}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* Tamper-Evident Audit Trail */}
              <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                  <h2 className="text-sm font-semibold text-slate-900">Recent Admin & Compliance Audit Log</h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-full sm:w-64">
                      <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="text"
                        placeholder="Search action, actor, or details..."
                        value={auditQuery}
                        onChange={(e) => setAuditQuery(e.target.value)}
                        aria-label="Search audit log"
                        className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs focus:border-slate-900 focus:outline-none"
                      />
                    </div>
                    <select
                      value={auditActorFilter}
                      onChange={(e) => setAuditActorFilter(e.target.value)}
                      aria-label="Filter audit log by actor"
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                    >
                      <option value="ALL">All Actors</option>
                      {auditActorOptions.map((actor) => (
                        <option key={actor} value={actor}>
                          {actor}
                        </option>
                      ))}
                    </select>
                    {hasAuditFilters && (
                      <button
                        type="button"
                        onClick={() => {
                          setAuditQuery('');
                          setAuditActorFilter('ALL');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                      >
                        <X className="h-3.5 w-3.5" />
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                {filteredAudit.length === 0 ? (
                  <div className="py-8 text-center text-sm text-slate-500">
                    {!overview?.recentAudit?.length
                      ? 'No audit events logged yet.'
                      : 'No audit events match your search or actor filter.'}
                  </div>
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                          <tr>
                            <SortableTh
                              label="Date"
                              sortKey="timestamp"
                              activeKey={auditSort.sortKey}
                              direction={auditSort.sortDir}
                              onSort={auditSort.toggleSort}
                            />
                            <SortableTh
                              label="Action"
                              sortKey="action"
                              activeKey={auditSort.sortKey}
                              direction={auditSort.sortDir}
                              onSort={auditSort.toggleSort}
                            />
                            <SortableTh
                              label="Actor"
                              sortKey="actor"
                              activeKey={auditSort.sortKey}
                              direction={auditSort.sortDir}
                              onSort={auditSort.toggleSort}
                            />
                            <SortableTh
                              label="Details"
                              sortKey="details"
                              activeKey={auditSort.sortKey}
                              direction={auditSort.sortDir}
                              onSort={auditSort.toggleSort}
                            />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {paginatedAudit.items.map((ev) => (
                            <tr key={ev.id}>
                              <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap">
                                {formatShortDate(ev.timestamp)}
                              </td>
                              <td className="px-4 py-2.5 font-semibold text-slate-800 whitespace-nowrap">{ev.action}</td>
                              <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">{ev.actor}</td>
                              <td className="px-4 py-2.5 text-slate-600">{ev.details}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <TablePagination
                      total={filteredAudit.length}
                      page={paginatedAudit.safePage}
                      pageSize={auditPageSize}
                      onPageChange={setAuditPage}
                      onPageSizeChange={setAuditPageSize}
                    />
                  </>
                )}
              </section>
            </div>
          )}

          {section === 'reports' && (
            <AdminReportsSection
              onInspectClient={(bizId) => setInspectedBusinessId(bizId)}
              onToast={pushToast}
            />
          )}

          {section === 'gst' && (
            <AdminGstDashboardSection
              onInspectClient={(bizId) => setInspectedBusinessId(bizId)}
              onToast={pushToast}
            />
          )}

          {section === 'cloud' && (
            <AdminCloudDatabaseSection
              onInspectClient={(bizId) => setInspectedBusinessId(bizId)}
              onDataRestored={loadAllConsoleData}
              onToast={pushToast}
            />
          )}

          {/* =============================================================== */}
          {/* 6. ADMIN TEAM & STAFF LOGINS (OWNER ONLY)                       */}
          {/* =============================================================== */}
          {section === 'team' && adminIdentity.role === 'OWNER' && (
            <AdminTeamSection currentUserId={adminIdentity.userId} onToast={pushToast} />
          )}
        </main>
      </div>

      {/* Slide-Over Client Inspector */}
      <AdminClientInspector
        businessId={inspectedBusinessId}
        onClose={() => setInspectedBusinessId(null)}
        onMutated={loadAllConsoleData}
        onOpenTicket={openTicketFromElsewhere}
      />

      {/* Admin AI Operations Assistant Bot (Admin Web & Admin App) */}
      <AdminAssistantBot
        isOpen={isBotOpen}
        onOpen={() => setIsBotOpen(true)}
        onClose={() => setIsBotOpen(false)}
        adminName={adminIdentity.name}
        summary={overview?.summary}
        onInspectClient={(businessId) => setInspectedBusinessId(businessId)}
        onNavigateSection={(target) => setSection(target)}
      />

      {/* Admin Profile & Security Edit Modal */}
      <AdminProfileModal
        open={profileModalOpen}
        identity={adminIdentity}
        onClose={() => setProfileModalOpen(false)}
        onIdentityUpdated={(nextName) =>
          setAdminIdentity((prev) => ({ ...prev, name: nextName }))
        }
        onDeviceLockChanged={refreshDeviceLockState}
        onToast={pushToast}
      />

      {/* New Client Issue Modal */}
      {newTicketModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Log Client Issue"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Log Client Issue</h2>
              <button
                type="button"
                onClick={() => setNewTicketModalOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Record an issue reported via phone or WhatsApp and automatically notify the client in-app.
            </p>

            <form onSubmit={handleCreateTicket} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Client Business</label>
                <select
                  required
                  value={newTktBizId}
                  onChange={(e) => setNewTktBizId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {(overview?.clients || []).map((c) => (
                    <option key={c.businessId} value={c.businessId}>
                      {c.businessName} ({c.ownerName})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Category</label>
                  <select
                    value={newTktCategory}
                    onChange={(e) => setNewTktCategory(e.target.value as TicketCategory)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="SUBSCRIPTION">Subscription / Renewal</option>
                    <option value="BILLING">Billing / Printer</option>
                    <option value="GST">GST / Tax Filing</option>
                    <option value="TECHNICAL">Technical Issue</option>
                    <option value="ACCOUNT">Account / Login</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Priority</label>
                  <select
                    value={newTktPriority}
                    onChange={(e) => setNewTktPriority(e.target.value as TicketPriority)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="URGENT">Urgent</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Subject</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  placeholder="Brief summary of the client issue"
                  value={newTktSubject}
                  onChange={(e) => setNewTktSubject(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Issue Details</label>
                <textarea
                  required
                  minLength={5}
                  rows={3}
                  placeholder="Describe the issue and any steps already checked..."
                  value={newTktDesc}
                  onChange={(e) => setNewTktDesc(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setNewTicketModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingTicket}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {creatingTicket ? 'Logging...' : 'Create Support Ticket'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
