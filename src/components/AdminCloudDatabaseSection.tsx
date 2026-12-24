import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Cloud,
  CloudUpload,
  Database,
  DownloadCloud,
  HardDrive,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  LogOut,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Archive,
  Eye,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  adminApi,
  AdminCloudFleetPayload,
  AdminCloudFleetRow,
} from '../services/adminApi';
import {
  firebaseAdminMeta,
  signInAdminGoogle,
  signOutAdminGoogle,
  subscribeAdminFirebaseAuth,
} from '../firebaseAdmin';
import {
  AdminFirestoreStats,
  loadAdminCloudStatsFromFirestore,
  restoreAdminServerFromFirestore,
  syncAdminConsoleToFirestore,
} from '../services/adminCloudSyncService';

interface AdminCloudDatabaseSectionProps {
  onInspectClient: (businessId: string) => void;
  onDataRestored: () => Promise<void> | void;
  onToast: (kind: 'success' | 'error', text: string) => void;
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Never';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function extractReadableError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Operation failed');
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error) {
      if (String(parsed.error).includes('Missing or insufficient permissions')) {
        return 'Firestore permission denied. Sign in with the verified Owner Google account (rajeshkmr.business@gmail.com) or an authorized /admins account.';
      }
      return String(parsed.error);
    }
  } catch {
    // Plain error string
  }
  return raw;
}

export const AdminCloudDatabaseSection: React.FC<AdminCloudDatabaseSectionProps> = ({
  onInspectClient,
  onDataRestored,
  onToast,
}) => {
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [fleetData, setFleetData] = useState<AdminCloudFleetPayload | null>(null);
  const [loadingFleet, setLoadingFleet] = useState(true);
  const [fleetError, setFleetError] = useState<string | null>(null);

  const [cloudStats, setCloudStats] = useState<AdminFirestoreStats | null>(null);
  const [loadingCloudStats, setLoadingCloudStats] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  const [syncingToCloud, setSyncingToCloud] = useState(false);
  const [restoringFromCloud, setRestoringFromCloud] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'ALL' | 'HYBRID_CLOUD' | 'LOCAL_ONLY'>('ALL');

  const fetchFleet = useCallback(async () => {
    setLoadingFleet(true);
    setFleetError(null);
    try {
      const data = await adminApi.getCloudFleet();
      setFleetData(data);
    } catch (err: any) {
      setFleetError(err?.message || 'Unable to load hybrid cloud fleet status.');
    } finally {
      setLoadingFleet(false);
    }
  }, []);

  const fetchFirestoreStats = useCallback(async () => {
    setLoadingCloudStats(true);
    setCloudError(null);
    try {
      const stats = await loadAdminCloudStatsFromFirestore();
      setCloudStats(stats);
    } catch (err) {
      setCloudError(extractReadableError(err));
    } finally {
      setLoadingCloudStats(false);
    }
  }, []);

  useEffect(() => {
    void fetchFleet();
  }, [fetchFleet]);

  useEffect(() => {
    const unsub = subscribeAdminFirebaseAuth((user) => {
      setFbUser(user);
      if (user && user.emailVerified) {
        void fetchFirestoreStats();
      } else {
        setCloudStats(null);
        setCloudError(null);
      }
    });
    return () => unsub();
  }, [fetchFirestoreStats]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setCloudError(null);
    try {
      const cred = await signInAdminGoogle();
      onToast('success', `Connected to Firestore Enterprise as ${cred.user.email || 'Admin'}.`);
    } catch (err) {
      const msg = extractReadableError(err);
      setCloudError(msg);
      onToast('error', msg);
    } finally {
      setSigningIn(false);
    }
  };

  const handleGoogleSignOut = async () => {
    try {
      await signOutAdminGoogle();
      setCloudStats(null);
      onToast('success', 'Disconnected Google Firestore session.');
    } catch (err) {
      onToast('error', extractReadableError(err));
    }
  };

  const handleSyncToFirestore = async () => {
    setSyncingToCloud(true);
    setCloudError(null);
    try {
      const freshFleet = await adminApi.getCloudFleet();
      setFleetData(freshFleet);
      const res = await syncAdminConsoleToFirestore(freshFleet);
      onToast(
        'success',
        `Synced ${res.clientsSynced} clients, ${res.paymentsInserted} new payments, ${res.ticketsSynced} tickets & ${res.announcementsSynced} broadcasts to Firestore.`
      );
      await fetchFirestoreStats();
    } catch (err) {
      const msg = extractReadableError(err);
      setCloudError(msg);
      onToast('error', msg);
    } finally {
      setSyncingToCloud(false);
    }
  };

  const handleRestoreFromFirestore = async () => {
    setRestoringFromCloud(true);
    setCloudError(null);
    try {
      const res = await restoreAdminServerFromFirestore();
      onToast('success', res.message || 'Restored Admin operational state from Firestore.');
      await fetchFleet();
      await onDataRestored();
    } catch (err) {
      const msg = extractReadableError(err);
      setCloudError(msg);
      onToast('error', msg);
    } finally {
      setRestoringFromCloud(false);
    }
  };

  const filteredFleet = useMemo<AdminCloudFleetRow[]>(() => {
    const rows = fleetData?.fleet || [];
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((row) => {
      if (modeFilter !== 'ALL' && row.storageMode !== modeFilter) return false;
      if (!q) return true;
      return (
        row.businessName.toLowerCase().includes(q) ||
        row.ownerName.toLowerCase().includes(q) ||
        row.businessId.toLowerCase().includes(q) ||
        row.planName.toLowerCase().includes(q)
      );
    });
  }, [fleetData, searchQuery, modeFilter]);

  const summary = fleetData?.summary;

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Cloud Database &amp; Hybrid Sync
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Persist Admin Web &amp; Admin App records to Firestore Enterprise and monitor Ultra Pro client cloud sync.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void fetchFleet();
            if (fbUser?.emailVerified) void fetchFirestoreStats();
          }}
          disabled={loadingFleet || loadingCloudStats}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loadingFleet || loadingCloudStats ? 'animate-spin' : ''}`} />
          Refresh Status
        </button>
      </div>

      {/* Firestore Enterprise Connection & Sync Controls */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Database className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  Firebase Firestore Enterprise (Admin Persistence)
                </h2>
                {fbUser?.emailVerified ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3 w-3" />
                    Connected
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                    <Clock className="h-3 w-3" />
                    Sign-In Required
                  </span>
                )}
              </div>
              <p className="mt-1 break-all font-mono text-[11px] text-slate-500">
                DB: {firebaseAdminMeta.firestoreDatabaseId} · Project: {firebaseAdminMeta.projectId}
              </p>
              {fbUser ? (
                <p className="mt-1 text-xs text-slate-600">
                  Signed in as <span className="font-semibold text-slate-900">{fbUser.email}</span>{' '}
                  {fbUser.emailVerified ? '(Verified Admin Identity)' : '(Email not verified)'}
                </p>
              ) : (
                <p className="mt-1 text-xs text-slate-500">
                  Connect your verified Owner Google account to sync clients, payments, tickets, and announcements to Firestore.
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!fbUser ? (
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={signingIn}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <ShieldCheck className="h-4 w-4" />
                {signingIn ? 'Connecting...' : 'Sign In with Google (Admin)'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleSyncToFirestore}
                  disabled={syncingToCloud || restoringFromCloud}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <CloudUpload className="h-3.5 w-3.5" />
                  {syncingToCloud ? 'Syncing...' : 'Sync Admin Data to Firestore'}
                </button>
                <button
                  type="button"
                  onClick={handleRestoreFromFirestore}
                  disabled={restoringFromCloud || syncingToCloud}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  <DownloadCloud className="h-3.5 w-3.5" />
                  {restoringFromCloud ? 'Restoring...' : 'Restore Server from Cloud'}
                </button>
                <button
                  type="button"
                  onClick={handleGoogleSignOut}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                  title="Disconnect Google Firestore session"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Disconnect
                </button>
              </>
            )}
          </div>
        </div>

        {cloudError && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{cloudError}</span>
          </div>
        )}

        {/* Firestore Stored Admin Collections Row */}
        {fbUser?.emailVerified && (
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-5">
            <div className="rounded-lg bg-slate-50 px-3 py-2.5">
              <div className="text-[11px] font-medium text-slate-500">admin_clients</div>
              <div className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
                {cloudStats ? cloudStats.clientsCount : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 px-3 py-2.5">
              <div className="text-[11px] font-medium text-slate-500">admin_payments</div>
              <div className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
                {cloudStats ? cloudStats.paymentsCount : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 px-3 py-2.5">
              <div className="text-[11px] font-medium text-slate-500">admin_tickets</div>
              <div className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
                {cloudStats ? cloudStats.ticketsCount : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 px-3 py-2.5">
              <div className="text-[11px] font-medium text-slate-500">admin_announcements</div>
              <div className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
                {cloudStats ? cloudStats.announcementsCount : '—'}
              </div>
            </div>
            <div className="col-span-2 rounded-lg bg-slate-50 px-3 py-2.5 sm:col-span-1">
              <div className="text-[11px] font-medium text-slate-500">Sync Snapshots</div>
              <div className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
                {cloudStats ? cloudStats.snapshotsCount : '—'}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Fleet Hybrid Cloud KPI Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Cloud className="h-3.5 w-3.5 text-emerald-600" />
            Ultra Pro Cloud
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900">
            {summary?.activeCloudClients ?? 0}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Active hybrid sync</div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <HardDrive className="h-3.5 w-3.5 text-slate-500" />
            Local-Only Plans
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900">
            {summary?.localOnlyClients ?? 0}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Basic, Pro &amp; Trial</div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Database className="h-3.5 w-3.5 text-indigo-600" />
            Cloud Records
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900">
            {(summary?.totalCloudRecords ?? 0).toLocaleString('en-IN')}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Across 16 tenant tables</div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Smartphone className="h-3.5 w-3.5 text-blue-600" />
            Synced Devices
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900">
            {summary?.totalSyncedDevices ?? 0}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Multi-device active</div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            Cloud Backups
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900">
            {summary?.totalVerifiedBackups ?? 0}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Checksum verified</div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Archive className="h-3.5 w-3.5 text-amber-600" />
            Preserved Records
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900">
            {(summary?.totalPreservedRecordsOnNonCloud ?? 0).toLocaleString('en-IN')}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Retained after expiry</div>
        </div>
      </div>

      {/* Per-Client Hybrid Storage Fleet Table */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Client Storage Architecture Fleet ({filteredFleet.length})
            </h3>
            <p className="text-xs text-slate-500">
              Ultra Pro tenants sync locally + cloud; Basic &amp; Pro remain strictly local-only.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search client or plan..."
                className="w-48 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:bg-white focus:outline-none sm:w-56"
              />
            </div>
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value as any)}
              aria-label="Filter storage mode"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-slate-400 focus:outline-none"
            >
              <option value="ALL">All Modes</option>
              <option value="HYBRID_CLOUD">Ultra Pro Hybrid Cloud</option>
              <option value="LOCAL_ONLY">Local-Only</option>
            </select>
          </div>
        </div>

        {fleetError ? (
          <div className="p-5 text-xs text-rose-700">{fleetError}</div>
        ) : loadingFleet && !fleetData ? (
          <div className="p-8 text-center text-xs text-slate-500">Loading client storage fleet...</div>
        ) : filteredFleet.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">No clients match the selected filter.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3">Business / Owner</th>
                  <th className="px-4 py-3">Plan &amp; Status</th>
                  <th className="px-4 py-3">Storage Mode</th>
                  <th className="px-4 py-3 text-right">Cloud Records</th>
                  <th className="px-4 py-3 text-right">Devices</th>
                  <th className="px-4 py-3 text-right">Backups</th>
                  <th className="px-4 py-3">Last Synced</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredFleet.map((row) => (
                  <tr key={row.businessId} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{row.businessName}</div>
                      <div className="text-[11px] text-slate-500">{row.ownerName}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-800">{row.planName}</div>
                      <div className="text-[11px] text-slate-500">{row.subStatus}</div>
                    </td>
                    <td className="px-4 py-3">
                      {row.storageMode === 'HYBRID_CLOUD' ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          <Cloud className="h-3 w-3" />
                          Hybrid Cloud
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                          <HardDrive className="h-3 w-3" />
                          Local Only
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                      {row.totalCloudRecords.toLocaleString('en-IN')}
                      {row.storageMode === 'LOCAL_ONLY' && row.preservedCloudRecords > 0 && (
                        <div className="text-[10px] font-normal text-amber-700">
                          {row.preservedCloudRecords} preserved
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {row.syncedDevicesCount}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {row.backupCount}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{formatDateTime(row.lastSyncedAt)}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => onInspectClient(row.businessId)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Eye className="h-3 w-3" />
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Recent Admin Firestore Sync Snapshots */}
      {fbUser?.emailVerified && (
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 p-4">
            <h3 className="text-sm font-bold text-slate-900">
              Recent Admin Cloud Sync Checkpoints
            </h3>
            <p className="text-xs text-slate-500">
              Append-only audit checkpoints stored in Firestore <code className="font-mono">admin_cloud_snapshots</code>.
            </p>
          </div>
          {!cloudStats || cloudStats.latestSnapshots.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No Admin cloud snapshots yet. Click <span className="font-semibold text-slate-700">Sync Admin Data to Firestore</span> above to create the first persistent checkpoint.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="px-4 py-2.5">Snapshot ID</th>
                    <th className="px-4 py-2.5">Admin Account</th>
                    <th className="px-4 py-2.5 text-right">Clients</th>
                    <th className="px-4 py-2.5 text-right">Payments</th>
                    <th className="px-4 py-2.5 text-right">Tickets</th>
                    <th className="px-4 py-2.5 text-right">Broadcasts</th>
                    <th className="px-4 py-2.5">Checksum</th>
                    <th className="px-4 py-2.5">Synced At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cloudStats.latestSnapshots.map((snap) => (
                    <tr key={snap.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-slate-800">
                        {snap.id}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">{snap.adminEmail}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-900">
                        {snap.clientsCount}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-900">
                        {snap.paymentsCount}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-900">
                        {snap.ticketsCount}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-900">
                        {snap.announcementsCount}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">
                        {snap.checksum}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{formatDateTime(snap.createdAtIso)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
