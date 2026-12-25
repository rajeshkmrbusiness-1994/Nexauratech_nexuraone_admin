import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  adminApi,
  AdminRole,
  isFirestoreAdminMode,
} from '../services/adminApi';
import {
  sendAdminPasswordReset,
  updateAdminFirebasePassword,
} from '../firebaseAdmin';
import {
  configureDeviceMpin,
  DeviceLockConfig,
  disableDeviceBiometric,
  disableDeviceMpin,
  enableDeviceBiometric,
  getDeviceLockConfig,
  isPlatformBiometricAvailable,
  setDeviceAutoLock,
} from '../services/adminDeviceLock';
import { AdminPasswordStrengthMeter } from './AdminPasswordStrengthMeter';

interface AdminProfileModalProps {
  open: boolean;
  identity: {
    userId: string;
    name: string;
    email: string;
    role: AdminRole;
  };
  onClose: () => void;
  onIdentityUpdated: (nextName: string) => void;
  onDeviceLockChanged?: () => void;
  onToast: (kind: 'success' | 'error', text: string) => void;
}

function getInitials(name: string): string {
  const parts = (name || 'NX').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const AdminProfileModal: React.FC<AdminProfileModalProps> = ({
  open,
  identity,
  onClose,
  onIdentityUpdated,
  onDeviceLockChanged,
  onToast,
}) => {
  const firestoreMode = isFirestoreAdminMode();

  const [displayName, setDisplayName] = useState(identity.name);
  const [savingName, setSavingName] = useState(false);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);

  // Device Lock (MPIN & Biometric) state
  const [lockCfg, setLockCfg] = useState<DeviceLockConfig | null>(null);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [mpinValue, setMpinValue] = useState('');
  const [mpinConfirm, setMpinConfirm] = useState('');
  const [savingMpin, setSavingMpin] = useState(false);
  const [savingBiometric, setSavingBiometric] = useState(false);

  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [copiedUid, setCopiedUid] = useState(false);

  useEffect(() => {
    if (open) {
      setDisplayName(identity.name);
      setNewPassword('');
      setConfirmPassword('');
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      setMpinValue('');
      setMpinConfirm('');
      setLockCfg(getDeviceLockConfig(identity.userId));
      setFeedback(null);
      setCopiedUid(false);
      void isPlatformBiometricAvailable().then((ok) => setBiometricAvailable(ok));
    }
  }, [open, identity.name, identity.userId]);

  if (!open) return null;

  const showStatus = (kind: 'success' | 'error', text: string) => {
    setFeedback({ kind, text });
    onToast(kind, text);
  };

  const handleCopyUid = async () => {
    try {
      await navigator.clipboard.writeText(identity.userId);
      setCopiedUid(true);
      window.setTimeout(() => setCopiedUid(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (trimmed.length < 2) {
      setFeedback({ kind: 'error', text: 'Display name must be at least 2 characters.' });
      return;
    }
    setSavingName(true);
    setFeedback(null);
    try {
      if (firestoreMode) {
        const res = await adminApi.updateMyProfile({ adminName: trimmed, role: identity.role });
        onIdentityUpdated(res.adminName);
        showStatus('success', 'Profile name updated successfully.');
      } else {
        await adminApi.updateTeamAccount(identity.userId, { adminName: trimmed });
        onIdentityUpdated(trimmed);
        showStatus('success', 'Profile name updated successfully.');
      }
    } catch (err: any) {
      showStatus('error', err?.message || 'Could not update profile name.');
    } finally {
      setSavingName(false);
    }
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (newPassword.length < 8) {
      setFeedback({ kind: 'error', text: 'New password must be at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ kind: 'error', text: 'Passwords do not match.' });
      return;
    }
    setSavingPassword(true);
    try {
      if (firestoreMode) {
        await updateAdminFirebasePassword(newPassword);
      } else {
        await adminApi.updateTeamAccount(identity.userId, { password: newPassword });
      }
      setNewPassword('');
      setConfirmPassword('');
      showStatus('success', 'Password updated successfully.');
    } catch (err: any) {
      showStatus('error', err?.message || 'Could not update password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSendResetEmail = async () => {
    setSendingReset(true);
    setFeedback(null);
    try {
      await sendAdminPasswordReset(identity.email);
      showStatus('success', `Password reset link sent to ${identity.email}.`);
    } catch (err: any) {
      showStatus('error', err?.message || 'Could not send password reset email.');
    } finally {
      setSendingReset(false);
    }
  };

  const handleSaveMpin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!/^\d{4}$|^\d{6}$/.test(mpinValue.trim())) {
      setFeedback({ kind: 'error', text: 'MPIN must be exactly 4 or 6 digits.' });
      return;
    }
    if (mpinValue.trim() !== mpinConfirm.trim()) {
      setFeedback({ kind: 'error', text: 'MPIN entries do not match.' });
      return;
    }
    setSavingMpin(true);
    try {
      const updated = await configureDeviceMpin({
        userId: identity.userId,
        email: identity.email,
        name: identity.name,
        pin: mpinValue.trim(),
      });
      setLockCfg(updated);
      setMpinValue('');
      setMpinConfirm('');
      onDeviceLockChanged?.();
      showStatus('success', `${updated.mpinLength}-digit MPIN enabled on this device.`);
    } catch (err: any) {
      showStatus('error', err?.message || 'Could not save MPIN.');
    } finally {
      setSavingMpin(false);
    }
  };

  const handleDisableMpin = () => {
    const updated = disableDeviceMpin(identity.userId);
    setLockCfg(updated);
    onDeviceLockChanged?.();
    showStatus('success', 'MPIN removed from this device.');
  };

  const handleToggleBiometric = async () => {
    setFeedback(null);
    if (lockCfg?.biometricEnabled) {
      const updated = disableDeviceBiometric(identity.userId);
      setLockCfg(updated);
      onDeviceLockChanged?.();
      showStatus('success', 'Biometric unlock disabled on this device.');
      return;
    }
    setSavingBiometric(true);
    try {
      const updated = await enableDeviceBiometric({
        userId: identity.userId,
        email: identity.email,
        name: identity.name,
      });
      setLockCfg(updated);
      onDeviceLockChanged?.();
      showStatus('success', 'Biometric unlock (Fingerprint / Face ID) enabled on this device.');
    } catch (err: any) {
      showStatus('error', err?.message || 'Could not enable biometric unlock.');
    } finally {
      setSavingBiometric(false);
    }
  };

  const handleToggleAutoLock = (checked: boolean) => {
    setDeviceAutoLock(identity.userId, checked);
    setLockCfg(getDeviceLockConfig(identity.userId));
    onDeviceLockChanged?.();
  };

  const hasMpin = Boolean(lockCfg?.mpinHash && lockCfg?.mpinSalt);
  const hasBiometric = Boolean(lockCfg?.biometricEnabled && lockCfg?.biometricCredentialId);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Admin Profile Settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-emerald-400">
              {getInitials(identity.name)}
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold text-slate-900">
                Profile &amp; Security
              </h2>
              <p className="truncate text-xs text-slate-500">
                {identity.email || 'Admin account'} · {identity.role.replace('_', ' ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile settings"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          {feedback && (
            <div
              className={`flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                feedback.kind === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {feedback.kind === 'success' && (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Account Details Read-only Summary */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                {firestoreMode ? 'Firebase Auth UID' : 'Admin User ID'}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyUid()}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-200 hover:text-slate-900"
              >
                <Copy className="h-3 w-3" />
                {copiedUid ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="mt-1 break-all font-mono text-[11px] text-slate-600">
              {identity.userId}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-2 text-[11px] text-slate-500">
              <span>Role: <strong className="text-slate-700">{identity.role.replace('_', ' ')}</strong></span>
              <span>Mode: <strong className="text-slate-700">{firestoreMode ? 'Shared Firestore (Google)' : 'Express Backend'}</strong></span>
            </div>
          </div>

          {/* Edit Display Name */}
          <form onSubmit={handleSaveName} className="space-y-3 rounded-xl border border-slate-200 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <UserIcon className="h-4 w-4 text-slate-600" />
              Edit Profile Name
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Display Name</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Enter your full name"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Email Address</label>
              <input
                type="email"
                disabled
                value={identity.email}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingName || displayName.trim() === identity.name}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {savingName ? 'Saving...' : 'Save Name'}
              </button>
            </div>
          </form>

          {/* Change / Set Password */}
          <form onSubmit={handleSavePassword} className="space-y-3 rounded-xl border border-slate-200 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <KeyRound className="h-4 w-4 text-slate-600" />
                {firestoreMode ? 'Set or Change Password' : 'Change Password'}
              </div>
              {firestoreMode && identity.email && (
                <button
                  type="button"
                  disabled={sendingReset}
                  onClick={() => void handleSendResetEmail()}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 disabled:opacity-50"
                >
                  <Mail className="h-3 w-3" />
                  {sendingReset ? 'Sending...' : 'Send Reset Link'}
                </button>
              )}
            </div>
            {firestoreMode && (
              <p className="text-[11px] text-slate-500">
                Updates your Firebase Auth password (may ask to confirm via Google popup). Requires Email/Password sign-in enabled in Firebase Console if used directly.
              </p>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-600">New Password</label>
              <div className="relative mt-1">
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 8 characters"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-9 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((v) => !v)}
                  aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
                >
                  {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <AdminPasswordStrengthMeter password={newPassword} />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Confirm New Password</label>
              <div className="relative mt-1">
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-9 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((v) => !v)}
                  aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingPassword || !newPassword || !confirmPassword}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {savingPassword ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          </form>

          {/* Mobile App Lock: MPIN & Biometric */}
          <div className="space-y-4 rounded-xl border border-slate-200 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <Lock className="h-4 w-4 text-emerald-600" />
                Mobile App Lock (MPIN &amp; Biometric)
              </div>
              {(hasMpin || hasBiometric) && (
                <span className="text-[11px] font-semibold text-emerald-700">Active on this device</span>
              )}
            </div>
            <p className="text-[11px] text-slate-500">
              Adds a fast device-only unlock screen when you reopen the Admin app. Your MPIN is salted and hashed locally; biometrics never leave your phone.
            </p>

            {/* Biometric Toggle */}
            <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <Fingerprint className={`h-5 w-5 shrink-0 ${hasBiometric ? 'text-emerald-600' : 'text-slate-400'}`} />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">Fingerprint / Face ID</div>
                  <div className="text-[11px] text-slate-500">
                    {biometricAvailable
                      ? hasBiometric
                        ? 'Enabled for quick unlock'
                        : 'Available on this device'
                      : 'Not supported on this browser or origin'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={savingBiometric || (!biometricAvailable && !hasBiometric)}
                onClick={() => void handleToggleBiometric()}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap disabled:opacity-50 ${
                  hasBiometric
                    ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                {savingBiometric ? 'Working...' : hasBiometric ? 'Disable' : 'Enable'}
              </button>
            </div>

            {/* MPIN Setup Form */}
            <form onSubmit={handleSaveMpin} className="space-y-3 border-t border-slate-100 pt-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800">
                  {hasMpin ? `Change ${lockCfg?.mpinLength}-digit MPIN` : 'Set 4 or 6-digit MPIN'}
                </span>
                {hasMpin && (
                  <button
                    type="button"
                    onClick={handleDisableMpin}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:text-rose-800"
                  >
                    <Trash2 className="h-3 w-3" />
                    Remove MPIN
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">New MPIN</label>
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    placeholder="4 or 6 digits"
                    value={mpinValue}
                    onChange={(e) => setMpinValue(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-sm tracking-widest text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">Confirm MPIN</label>
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    placeholder="Re-enter MPIN"
                    value={mpinConfirm}
                    onChange={(e) => setMpinConfirm(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-sm tracking-widest text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {(hasMpin || hasBiometric) ? (
                  <label className="inline-flex items-center gap-2 text-[11px] font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={Boolean(lockCfg?.autoLockOnResume)}
                      onChange={(e) => handleToggleAutoLock(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Auto-lock after 2 min in background
                  </label>
                ) : (
                  <span />
                )}
                <button
                  type="submit"
                  disabled={savingMpin || mpinValue.length < 4 || mpinConfirm.length < 4}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {savingMpin ? 'Saving...' : hasMpin ? 'Update MPIN' : 'Save MPIN'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
