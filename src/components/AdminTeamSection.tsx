import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { UserPlus, ShieldCheck, KeyRound, CheckCircle2, Ban, RefreshCw, Search, X, Eye, EyeOff, Trash2, Mail } from 'lucide-react';
import { adminApi, AdminRole, AdminTeamAccount, isFirestoreAdminMode } from '../services/adminApi';
import { createFirebaseStaffAuthAccount, sendAdminPasswordReset } from '../firebaseAdmin';
import { AdminPasswordStrengthMeter } from './AdminPasswordStrengthMeter';
import {
  paginateRows,
  SortableTh,
  sortRows,
  TablePagination,
  useTableSort,
} from './AdminTableControls';

interface AdminTeamSectionProps {
  currentUserId: string;
  onToast: (kind: 'success' | 'error', text: string) => void;
}

function formatDate(iso?: string): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export const AdminTeamSection: React.FC<AdminTeamSectionProps> = ({ currentUserId, onToast }) => {
  const firestoreMode = isFirestoreAdminMode();
  const [accounts, setAccounts] = useState<AdminTeamAccount[]>([]);
  const [loading, setLoading] = useState(false);

  // Search, filters, sorting, pagination
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | AdminRole>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'DISABLED'>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const teamSort = useTableSort<'userId' | 'role' | 'active' | 'lastLoginAt'>('userId', 'asc');

  // Create staff form
  const [provisionMode, setProvisionMode] = useState<'email_password' | 'existing_uid'>('email_password');
  const [userId, setUserId] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [role, setRole] = useState<AdminRole>('BILLING_MANAGER');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [creating, setCreating] = useState(false);

  // Reset password state
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getTeamAccounts();
      setAccounts(res.accounts || []);
    } catch (err: any) {
      onToast('error', err?.message || 'Unable to load admin team accounts.');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  useEffect(() => {
    setPage(1);
  }, [query, roleFilter, statusFilter]);

  const sortedAccounts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = accounts.filter((acc) => {
      if (roleFilter !== 'ALL' && acc.role !== roleFilter) return false;
      if (statusFilter === 'ACTIVE' && !acc.active) return false;
      if (statusFilter === 'DISABLED' && acc.active) return false;
      if (!q) return true;
      return (
        acc.userId.toLowerCase().includes(q) ||
        acc.adminName.toLowerCase().includes(q) ||
        acc.adminEmail.toLowerCase().includes(q) ||
        acc.role.toLowerCase().includes(q)
      );
    });
    return sortRows(filtered, teamSort.sortKey, teamSort.sortDir, (acc, key) => {
      if (key === 'lastLoginAt') return acc.lastLoginAt || '';
      return acc[key];
    });
  }, [accounts, query, roleFilter, statusFilter, teamSort.sortKey, teamSort.sortDir]);

  const paged = useMemo(
    () => paginateRows(sortedAccounts, page, pageSize),
    [sortedAccounts, page, pageSize]
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const creatingEmailAccount = !firestoreMode || provisionMode === 'email_password';
    if (!adminName.trim() || !adminEmail.trim()) {
      onToast('error', 'Please enter full name and email address.');
      return;
    }
    if (firestoreMode && provisionMode === 'existing_uid' && !userId.trim()) {
      onToast('error', 'Please enter the staff member Firebase Auth UID.');
      return;
    }
    if (creatingEmailAccount && password.length < 8) {
      onToast('error', 'Please set an initial password of at least 8 characters.');
      return;
    }

    setCreating(true);
    try {
      let resolvedUserId = userId.trim();
      if (firestoreMode && provisionMode === 'email_password') {
        const createdAuth = await createFirebaseStaffAuthAccount({
          email: adminEmail.trim(),
          password,
          displayName: adminName.trim(),
        });
        resolvedUserId = createdAuth.uid;
      }

      const res = await adminApi.createTeamAccount({
        userId: resolvedUserId,
        adminName: adminName.trim(),
        adminEmail: adminEmail.trim(),
        role,
        password: creatingEmailAccount ? password : 'google-auth-uid',
      });
      setUserId('');
      setAdminName('');
      setAdminEmail('');
      setPassword('');
      await loadAccounts();
      onToast(
        'success',
        firestoreMode && provisionMode === 'email_password'
          ? `Staff login created for ${res.account.adminEmail} (${res.account.role.replace('_', ' ')}). They can sign in now with Email & Password.`
          : `Authorized admin login "${res.account.userId}" (${res.account.role.replace('_', ' ')}).`
      );
    } catch (err: any) {
      onToast('error', err?.message || 'Could not create staff admin login.');
    } finally {
      setCreating(false);
    }
  };

  const handleSendResetLink = async (acc: AdminTeamAccount) => {
    if (!acc.adminEmail) {
      onToast('error', 'No email address saved for this staff account.');
      return;
    }
    setSavingId(acc.id);
    try {
      await sendAdminPasswordReset(acc.adminEmail);
      onToast('success', `Password reset link sent to ${acc.adminEmail}.`);
    } catch (err: any) {
      onToast('error', err?.message || 'Could not send reset email.');
    } finally {
      setSavingId(null);
    }
  };

  const handleToggleActive = async (acc: AdminTeamAccount) => {
    setSavingId(acc.id);
    try {
      await adminApi.updateTeamAccount(acc.id, { active: !acc.active });
      await loadAccounts();
      onToast('success', `${acc.userId} ${acc.active ? 'deactivated' : 'reactivated'}.`);
    } catch (err: any) {
      onToast('error', err?.message || 'Could not update account status.');
    } finally {
      setSavingId(null);
    }
  };

  const handleDeleteAdmin = async (acc: AdminTeamAccount) => {
    setSavingId(acc.id);
    try {
      await adminApi.deleteTeamAccount(acc.id);
      await loadAccounts();
      onToast('success', `Removed admin "${acc.adminEmail || acc.userId}".`);
    } catch (err: any) {
      onToast('error', err?.message || 'Could not remove admin.');
    } finally {
      setSavingId(null);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTargetId || resetPasswordVal.length < 8) {
      onToast('error', 'New password must be at least 8 characters.');
      return;
    }
    setSavingId(resetTargetId);
    try {
      await adminApi.updateTeamAccount(resetTargetId, { password: resetPasswordVal });
      setResetTargetId(null);
      setResetPasswordVal('');
      onToast('success', 'Password updated successfully.');
    } catch (err: any) {
      onToast('error', err?.message || 'Could not reset password.');
    } finally {
      setSavingId(null);
    }
  };

  const needsPasswordField = !firestoreMode || provisionMode === 'email_password';
  const needsUidField = !firestoreMode || provisionMode === 'existing_uid';

  return (
    <div className="space-y-6">
      {/* Add Staff Admin Login Form */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-slate-600" />
              <h2 className="text-sm font-semibold text-slate-900">Create Admin / Cash &amp; Support Staff Login</h2>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {firestoreMode
                ? 'Issue separate Email & Password logins for Cash / Billing Managers and Support staff without signing yourself out.'
                : 'Issue separate User ID & Password credentials for support staff or billing managers to sign in to the Nexaura Admin App.'}
            </p>
          </div>
          {firestoreMode && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setProvisionMode('email_password')}
                className={`rounded-md px-2.5 py-1 transition ${
                  provisionMode === 'email_password' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Email &amp; Password
              </button>
              <button
                type="button"
                onClick={() => setProvisionMode('existing_uid')}
                className={`rounded-md px-2.5 py-1 transition ${
                  provisionMode === 'existing_uid' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Existing UID
              </button>
            </div>
          )}
        </div>

        <form onSubmit={handleCreate} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {needsUidField && (
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {firestoreMode ? 'Firebase Auth UID' : 'User ID'}
              </label>
              <input
                type="text"
                required
                minLength={3}
                placeholder={firestoreMode ? 'e.g. aBcDeFg123456...' : 'e.g. cash.karthik'}
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-slate-900 focus:outline-none"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-slate-700">Full Name</label>
            <input
              type="text"
              required
              placeholder="e.g. Karthik Selvam"
              value={adminName}
              onChange={(e) => setAdminName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Staff Email ID</label>
            <input
              type="email"
              required
              placeholder="cash@nexauratech.in"
              value={adminEmail}
              onChange={(e) => setAdminEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Role</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as AdminRole)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="BILLING_MANAGER">Billing / Cash Manager (Payments &amp; Subscriptions)</option>
              <option value="SUPPORT_AGENT">Support Agent (Clients &amp; Tickets)</option>
              <option value="OWNER">Owner (Full Admin &amp; Team Control)</option>
            </select>
          </div>
          {needsPasswordField && (
            <div>
              <label className="block text-xs font-semibold text-slate-700">Initial Password (min 8 chars)</label>
              <div className="relative mt-1">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  placeholder="Set strong password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-9 text-sm focus:border-slate-900 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-2 p-0.5 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <AdminPasswordStrengthMeter password={password} />
            </div>
          )}
          <div className="flex items-end">
            <button
              type="submit"
              disabled={creating}
              className="w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {creating
                ? 'Creating...'
                : firestoreMode && provisionMode === 'email_password'
                  ? 'Create Staff Email Login'
                  : 'Authorize Admin Login'}
            </button>
          </div>
        </form>
      </section>

      {/* Existing Admin Accounts Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-slate-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Authorized Admin App Users ({sortedAccounts.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={loadAccounts}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            Sync
          </button>
        </div>

        {/* Search & Filter Toolbar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-3">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search user ID, name, or email..."
              className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs focus:border-slate-900 focus:outline-none"
            />
          </div>
          <select
            aria-label="Filter team by role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'ALL' | AdminRole)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="ALL">All Roles</option>
            <option value="OWNER">Owner</option>
            <option value="BILLING_MANAGER">Billing Manager</option>
            <option value="SUPPORT_AGENT">Support Agent</option>
          </select>
          <select
            aria-label="Filter team by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'DISABLED')}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="DISABLED">Deactivated</option>
          </select>
          {(query.trim() !== '' || roleFilter !== 'ALL' || statusFilter !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setRoleFilter('ALL');
                setStatusFilter('ALL');
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            >
              <X className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
        </div>

        {sortedAccounts.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-slate-500">
            No admin accounts match your current search or filters.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <SortableTh label="User ID & Name" sortKey="userId" activeKey={teamSort.sortKey} direction={teamSort.sortDir} onSort={teamSort.toggleSort} />
                    <SortableTh label="Role" sortKey="role" activeKey={teamSort.sortKey} direction={teamSort.sortDir} onSort={teamSort.toggleSort} />
                    <SortableTh label="Status" sortKey="active" activeKey={teamSort.sortKey} direction={teamSort.sortDir} onSort={teamSort.toggleSort} />
                    <SortableTh label="Last Sign-In" sortKey="lastLoginAt" activeKey={teamSort.sortKey} direction={teamSort.sortDir} onSort={teamSort.toggleSort} />
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {paged.items.map((acc) => {
                    const isSelf = acc.userId === currentUserId;
                    return (
                      <tr key={acc.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-semibold text-slate-900">
                            {acc.userId}
                            {isSelf && <span className="ml-1.5 font-sans text-[11px] font-medium text-emerald-700">(You)</span>}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-600">
                            {acc.adminName} · {acc.adminEmail}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold text-slate-800">{acc.role.replace('_', ' ')}</td>
                        <td className="px-4 py-3">
                          {acc.active ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Active
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700">
                              <Ban className="h-3.5 w-3.5" />
                              Deactivated
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-500 whitespace-nowrap">
                          {formatDate(acc.lastLoginAt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {firestoreMode && acc.adminEmail && (
                              <button
                                type="button"
                                disabled={savingId === acc.id}
                                onClick={() => void handleSendResetLink(acc)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap disabled:opacity-50"
                              >
                                <Mail className="h-3 w-3" />
                                Reset Link
                              </button>
                            )}
                            {!firestoreMode && (
                              <button
                                type="button"
                                onClick={() => {
                                  setResetTargetId(resetTargetId === acc.id ? null : acc.id);
                                  setResetPasswordVal('');
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                              >
                                <KeyRound className="h-3 w-3" />
                                Reset Password
                              </button>
                            )}
                            {!isSelf && (
                              <>
                                <button
                                  type="button"
                                  disabled={savingId === acc.id}
                                  onClick={() => handleToggleActive(acc)}
                                  className={`rounded-md px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${
                                    acc.active
                                      ? 'border border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100'
                                      : 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                  }`}
                                >
                                  {acc.active ? 'Disable' : 'Enable'}
                                </button>
                                {firestoreMode && (
                                  <button
                                    type="button"
                                    disabled={savingId === acc.id}
                                    onClick={() => void handleDeleteAdmin(acc)}
                                    title="Remove admin from /admins"
                                    className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <TablePagination total={sortedAccounts.length} page={paged.safePage} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </>
        )}

        {resetTargetId && (
          <form
            onSubmit={handleResetPassword}
            className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3"
          >
            <span className="text-xs font-semibold text-slate-700">Set new password:</span>
            <div className="relative">
              <input
                type={showResetPassword ? 'text' : 'password'}
                required
                minLength={8}
                placeholder="Min 8 characters"
                value={resetPasswordVal}
                onChange={(e) => setResetPasswordVal(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 pr-8 text-xs focus:border-slate-900 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowResetPassword((v) => !v)}
                aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1.5 p-0.5 text-slate-400 hover:text-slate-700"
              >
                {showResetPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
            <div className="w-full max-w-xs">
              <AdminPasswordStrengthMeter password={resetPasswordVal} />
            </div>
            <button
              type="submit"
              disabled={Boolean(savingId)}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Save Password
            </button>
            <button
              type="button"
              onClick={() => setResetTargetId(null)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600"
            >
              Cancel
            </button>
          </form>
        )}
      </section>
    </div>
  );
};
