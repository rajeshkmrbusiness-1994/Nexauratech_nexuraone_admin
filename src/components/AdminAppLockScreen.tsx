import React, { useCallback, useEffect, useState } from 'react';
import { Delete, Fingerprint, Lock, LogOut, ShieldCheck } from 'lucide-react';
import {
  getDeviceLockConfig,
  isPlatformBiometricAvailable,
  verifyDeviceBiometric,
  verifyDeviceMpin,
} from '../services/adminDeviceLock';
import type { AdminRole } from '../services/adminApi';

interface AdminAppLockScreenProps {
  identity: {
    userId: string;
    name: string;
    email: string;
    role: AdminRole;
  };
  onUnlock: () => void;
  onSignOut: () => void;
}

const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export const AdminAppLockScreen: React.FC<AdminAppLockScreenProps> = ({
  identity,
  onUnlock,
  onSignOut,
}) => {
  const lockCfg = getDeviceLockConfig(identity.userId);
  const hasMpin = Boolean(lockCfg?.mpinHash && lockCfg?.mpinSalt);
  const expectedLength = lockCfg?.mpinLength === 6 ? 6 : 4;
  const hasBiometric = Boolean(lockCfg?.biometricEnabled && lockCfg?.biometricCredentialId);

  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [lockoutSeconds, setLockoutSeconds] = useState(() => {
    const until = lockCfg?.lockedUntil || 0;
    return until > Date.now() ? Math.ceil((until - Date.now()) / 1000) : 0;
  });

  useEffect(() => {
    let active = true;
    void isPlatformBiometricAvailable().then((ok) => {
      if (active) setBiometricAvailable(ok);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setLockoutSeconds((prev) => {
        if (prev <= 1) {
          setError(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSeconds]);

  const handleBiometricUnlock = useCallback(async () => {
    if (verifying) return;
    setError(null);
    setVerifying(true);
    try {
      const res = await verifyDeviceBiometric(identity.userId);
      if (res.ok) {
        onUnlock();
      } else if (res.error) {
        setError(res.error);
      }
    } finally {
      setVerifying(false);
    }
  }, [identity.userId, onUnlock, verifying]);

  const submitPin = useCallback(
    async (candidate: string) => {
      if (verifying || lockoutSeconds > 0) return;
      setVerifying(true);
      setError(null);
      try {
        const res = await verifyDeviceMpin(identity.userId, candidate);
        if (res.ok) {
          setPin('');
          onUnlock();
          return;
        }
        setPin('');
        if (res.lockedSeconds && res.lockedSeconds > 0) {
          setLockoutSeconds(res.lockedSeconds);
        }
        setError(res.error || 'Incorrect MPIN.');
      } finally {
        setVerifying(false);
      }
    },
    [identity.userId, lockoutSeconds, onUnlock, verifying]
  );

  const handleDigit = useCallback(
    (digit: string) => {
      if (verifying || lockoutSeconds > 0 || !hasMpin) return;
      if (pin.length >= expectedLength) return;
      const next = pin + digit;
      setError(null);
      setPin(next);
      if (next.length === expectedLength) {
        void submitPin(next);
      }
    },
    [expectedLength, hasMpin, lockoutSeconds, pin, submitPin, verifying]
  );

  const handleBackspace = useCallback(() => {
    if (verifying) return;
    setPin((prev) => prev.slice(0, -1));
  }, [verifying]);

  // Allow physical keyboard entry on desktop/tablets
  useEffect(() => {
    if (!hasMpin) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        handleBackspace();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleBackspace, handleDigit, hasMpin]);

  const initials = (identity.name || 'NX')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  return (
    <div className="admin-portal-surface flex min-h-screen flex-col items-center justify-center bg-slate-950 px-4 py-8 text-white">
      <div className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
        {/* Identity Header */}
        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/15 text-base font-bold text-emerald-400 ring-1 ring-emerald-500/30">
            {initials || 'NX'}
          </div>
          <div className="mt-3 inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
            <Lock className="h-3 w-3" />
            Admin App Locked
          </div>
          <h1 className="mt-1.5 text-lg font-bold text-white">{identity.name}</h1>
          <p className="mt-0.5 text-xs text-slate-400">
            {identity.email} · {identity.role.replace('_', ' ')}
          </p>
        </div>

        {/* Error / Lockout Banner */}
        {error && (
          <div className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-center text-xs font-medium text-rose-200">
            {error}
          </div>
        )}

        {/* MPIN Dot Indicator + Keypad */}
        {hasMpin && (
          <div className="mt-6">
            <p className="text-center text-xs font-medium text-slate-400">
              {lockoutSeconds > 0
                ? `Wait ${lockoutSeconds}s before trying again`
                : `Enter your ${expectedLength}-digit MPIN`}
            </p>
            <div className="mt-3 flex items-center justify-center gap-3">
              {Array.from({ length: expectedLength }).map((_, idx) => {
                const filled = idx < pin.length;
                return (
                  <span
                    key={idx}
                    className={`h-3.5 w-3.5 rounded-full border transition-all ${
                      filled
                        ? 'scale-110 border-emerald-400 bg-emerald-400'
                        : 'border-slate-600 bg-transparent'
                    }`}
                  />
                );
              })}
            </div>

            <div className="mt-6 grid grid-cols-3 gap-3">
              {KEYPAD_DIGITS.map((digit) => (
                <button
                  key={digit}
                  type="button"
                  disabled={verifying || lockoutSeconds > 0}
                  onClick={() => handleDigit(digit)}
                  className="flex h-14 items-center justify-center rounded-xl border border-slate-800 bg-slate-800/70 text-xl font-semibold text-white transition active:scale-95 hover:bg-slate-700 disabled:opacity-40"
                >
                  {digit}
                </button>
              ))}

              {/* Bottom Left: Biometric shortcut if enabled */}
              {hasBiometric && biometricAvailable ? (
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => void handleBiometricUnlock()}
                  aria-label="Unlock with Fingerprint or Face ID"
                  className="flex h-14 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 transition active:scale-95 hover:bg-emerald-500/25 disabled:opacity-40"
                >
                  <Fingerprint className="h-6 w-6" />
                </button>
              ) : (
                <div className="h-14" />
              )}

              <button
                type="button"
                disabled={verifying || lockoutSeconds > 0}
                onClick={() => handleDigit('0')}
                className="flex h-14 items-center justify-center rounded-xl border border-slate-800 bg-slate-800/70 text-xl font-semibold text-white transition active:scale-95 hover:bg-slate-700 disabled:opacity-40"
              >
                0
              </button>

              <button
                type="button"
                disabled={verifying || pin.length === 0}
                onClick={handleBackspace}
                aria-label="Delete last digit"
                className="flex h-14 items-center justify-center rounded-xl border border-slate-800 bg-slate-800/40 text-slate-300 transition active:scale-95 hover:bg-slate-700 disabled:opacity-30"
              >
                <Delete className="h-5 w-5" />
              </button>
            </div>
          </div>
        )}

        {/* Prominent Biometric CTA when no MPIN or as quick action */}
        {hasBiometric && (!hasMpin || !biometricAvailable) && (
          <button
            type="button"
            disabled={verifying || !biometricAvailable}
            onClick={() => void handleBiometricUnlock()}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            <Fingerprint className="h-5 w-5" />
            {verifying ? 'Verifying...' : 'Unlock with Fingerprint / Face ID'}
          </button>
        )}

        {hasBiometric && hasMpin && biometricAvailable && (
          <button
            type="button"
            disabled={verifying}
            onClick={() => void handleBiometricUnlock()}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
          >
            <Fingerprint className="h-4 w-4" />
            {verifying ? 'Verifying Biometric...' : 'Use Fingerprint / Face ID'}
          </button>
        )}

        <div className="mt-6 flex items-center justify-between border-t border-slate-800 pt-4 text-xs">
          <span className="inline-flex items-center gap-1 text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            Device Lock
          </span>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 font-semibold text-slate-300 hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out / Switch
          </button>
        </div>
      </div>
    </div>
  );
};
