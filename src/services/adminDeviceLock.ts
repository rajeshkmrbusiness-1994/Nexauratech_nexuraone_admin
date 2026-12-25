// Device-local MPIN (PBKDF2-SHA256) and Biometric (WebAuthn Platform Authenticator)
// quick-unlock service for Nexaura One Admin mobile app & desktop PWA.
// Security notes:
// - Raw MPIN is NEVER stored; only a random 16-byte salt + PBKDF2-SHA256 hash is saved.
// - Biometric unlock stores only the WebAuthn credential ID (never biometric data).
// - This acts as a fast device lock screen over an active authenticated session.

const LOCK_STORAGE_PREFIX = 'nexaura_admin_device_lock_v1:';
const PBKDF2_ITERATIONS = 100_000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 60_000;

export interface DeviceLockConfig {
  userId: string;
  email: string;
  name: string;
  mpinHash?: string;
  mpinSalt?: string;
  mpinLength?: 4 | 6;
  biometricCredentialId?: string;
  biometricEnabled?: boolean;
  autoLockOnResume: boolean;
  failedAttempts: number;
  lockedUntil: number;
  updatedAt: string;
}

function getStorageKey(userId: string): string {
  return `${LOCK_STORAGE_PREFIX}${userId}`;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

async function deriveMpinHash(pin: string, saltBase64: string): Promise<string> {
  if (!crypto?.subtle) {
    throw new Error('Secure Web Crypto API is required for MPIN setup.');
  }
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(pin),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltBytes = base64UrlToBytes(saltBase64);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToBase64Url(new Uint8Array(bits));
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function getDeviceLockConfig(userId: string): DeviceLockConfig | null {
  if (typeof window === 'undefined' || !userId) return null;
  try {
    const raw = window.localStorage.getItem(getStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DeviceLockConfig;
    if (!parsed || parsed.userId !== userId) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveDeviceLockConfig(config: DeviceLockConfig): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(getStorageKey(config.userId), JSON.stringify(config));
}

export function isDeviceLockActive(userId: string): boolean {
  const cfg = getDeviceLockConfig(userId);
  if (!cfg) return false;
  return Boolean((cfg.mpinHash && cfg.mpinSalt) || (cfg.biometricEnabled && cfg.biometricCredentialId));
}

export async function configureDeviceMpin(payload: {
  userId: string;
  email: string;
  name: string;
  pin: string;
}): Promise<DeviceLockConfig> {
  const cleanPin = payload.pin.trim();
  if (!/^\d{4}$|^\d{6}$/.test(cleanPin)) {
    throw new Error('MPIN must be exactly 4 or 6 digits.');
  }
  const salt = bytesToBase64Url(randomBytes(16));
  const hash = await deriveMpinHash(cleanPin, salt);
  const existing = getDeviceLockConfig(payload.userId);
  const next: DeviceLockConfig = {
    userId: payload.userId,
    email: payload.email,
    name: payload.name,
    mpinHash: hash,
    mpinSalt: salt,
    mpinLength: cleanPin.length as 4 | 6,
    biometricCredentialId: existing?.biometricCredentialId,
    biometricEnabled: existing?.biometricEnabled ?? false,
    autoLockOnResume: existing?.autoLockOnResume ?? true,
    failedAttempts: 0,
    lockedUntil: 0,
    updatedAt: new Date().toISOString(),
  };
  saveDeviceLockConfig(next);
  return next;
}

export function disableDeviceMpin(userId: string): DeviceLockConfig | null {
  const existing = getDeviceLockConfig(userId);
  if (!existing) return null;
  if (!existing.biometricEnabled) {
    window.localStorage.removeItem(getStorageKey(userId));
    return null;
  }
  const next: DeviceLockConfig = {
    ...existing,
    mpinHash: undefined,
    mpinSalt: undefined,
    mpinLength: undefined,
    failedAttempts: 0,
    lockedUntil: 0,
    updatedAt: new Date().toISOString(),
  };
  saveDeviceLockConfig(next);
  return next;
}

export async function verifyDeviceMpin(
  userId: string,
  pin: string
): Promise<{ ok: boolean; remainingAttempts?: number; lockedSeconds?: number; error?: string }> {
  const cfg = getDeviceLockConfig(userId);
  if (!cfg || !cfg.mpinHash || !cfg.mpinSalt) {
    return { ok: false, error: 'MPIN is not configured on this device.' };
  }
  const now = Date.now();
  if (cfg.lockedUntil && cfg.lockedUntil > now) {
    return {
      ok: false,
      lockedSeconds: Math.ceil((cfg.lockedUntil - now) / 1000),
      error: `Too many wrong attempts. Try again in ${Math.ceil((cfg.lockedUntil - now) / 1000)}s.`,
    };
  }
  const candidateHash = await deriveMpinHash(pin.trim(), cfg.mpinSalt);
  if (constantTimeEqual(candidateHash, cfg.mpinHash)) {
    saveDeviceLockConfig({
      ...cfg,
      failedAttempts: 0,
      lockedUntil: 0,
    });
    return { ok: true };
  }
  const failedAttempts = (cfg.failedAttempts || 0) + 1;
  if (failedAttempts >= MAX_FAILED_ATTEMPTS) {
    saveDeviceLockConfig({
      ...cfg,
      failedAttempts: 0,
      lockedUntil: now + LOCKOUT_MS,
    });
    return {
      ok: false,
      remainingAttempts: 0,
      lockedSeconds: Math.ceil(LOCKOUT_MS / 1000),
      error: 'Too many wrong attempts. Locked for 60 seconds.',
    };
  }
  saveDeviceLockConfig({
    ...cfg,
    failedAttempts,
    lockedUntil: 0,
  });
  const left = MAX_FAILED_ATTEMPTS - failedAttempts;
  return {
    ok: false,
    remainingAttempts: left,
    error: `Incorrect MPIN. ${left} attempt${left === 1 ? '' : 's'} remaining.`,
  };
}

export function setDeviceAutoLock(userId: string, enabled: boolean): void {
  const cfg = getDeviceLockConfig(userId);
  if (!cfg) return;
  saveDeviceLockConfig({
    ...cfg,
    autoLockOnResume: enabled,
    updatedAt: new Date().toISOString(),
  });
}

export async function isPlatformBiometricAvailable(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (!window.isSecureContext || !window.PublicKeyCredential || !navigator.credentials) {
    return false;
  }
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function enableDeviceBiometric(payload: {
  userId: string;
  email: string;
  name: string;
}): Promise<DeviceLockConfig> {
  const available = await isPlatformBiometricAvailable();
  if (!available) {
    throw new Error(
      'Biometric unlock (Fingerprint / Face ID) is not available on this device or browser. Ensure you are on HTTPS and have a screen lock enabled.'
    );
  }
  const challenge = randomBytes(32);
  const userIdBytes = new TextEncoder().encode(payload.userId.slice(0, 64));

  let credential: Credential | null;
  try {
    credential = await navigator.credentials.create({
      publicKey: {
        challenge: challenge.buffer as ArrayBuffer,
        rp: {
          name: 'Nexaura One Admin',
          id: window.location.hostname,
        },
        user: {
          id: userIdBytes.buffer as ArrayBuffer,
          name: payload.email || payload.userId,
          displayName: payload.name || payload.email || 'Admin User',
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 }, // ES256
          { type: 'public-key', alg: -257 }, // RS256
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60_000,
        attestation: 'none',
      },
    });
  } catch (err: any) {
    if (err?.name === 'NotAllowedError') {
      throw new Error('Biometric setup was cancelled or blocked by browser permissions.');
    }
    throw new Error(err?.message || 'Could not enable biometric unlock.');
  }

  if (!credential || credential.type !== 'public-key') {
    throw new Error('Device did not return a valid biometric credential.');
  }

  const pkCred = credential as PublicKeyCredential;
  const credentialId = bytesToBase64Url(new Uint8Array(pkCred.rawId));
  const existing = getDeviceLockConfig(payload.userId);
  const next: DeviceLockConfig = {
    userId: payload.userId,
    email: payload.email,
    name: payload.name,
    mpinHash: existing?.mpinHash,
    mpinSalt: existing?.mpinSalt,
    mpinLength: existing?.mpinLength,
    biometricCredentialId: credentialId,
    biometricEnabled: true,
    autoLockOnResume: existing?.autoLockOnResume ?? true,
    failedAttempts: 0,
    lockedUntil: 0,
    updatedAt: new Date().toISOString(),
  };
  saveDeviceLockConfig(next);
  return next;
}

export function disableDeviceBiometric(userId: string): DeviceLockConfig | null {
  const existing = getDeviceLockConfig(userId);
  if (!existing) return null;
  if (!existing.mpinHash) {
    window.localStorage.removeItem(getStorageKey(userId));
    return null;
  }
  const next: DeviceLockConfig = {
    ...existing,
    biometricCredentialId: undefined,
    biometricEnabled: false,
    updatedAt: new Date().toISOString(),
  };
  saveDeviceLockConfig(next);
  return next;
}

export async function verifyDeviceBiometric(
  userId: string
): Promise<{ ok: boolean; error?: string }> {
  const cfg = getDeviceLockConfig(userId);
  if (!cfg?.biometricEnabled || !cfg?.biometricCredentialId) {
    return { ok: false, error: 'Biometric unlock is not enabled on this device.' };
  }
  const available = await isPlatformBiometricAvailable();
  if (!available) {
    return { ok: false, error: 'Biometric unlock is unavailable on this device. Please use your MPIN.' };
  }
  const challenge = randomBytes(32);
  const credIdBytes = base64UrlToBytes(cfg.biometricCredentialId);
  try {
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: challenge.buffer as ArrayBuffer,
        rpId: window.location.hostname,
        allowCredentials: [
          {
            type: 'public-key',
            id: credIdBytes.buffer as ArrayBuffer,
          },
        ],
        userVerification: 'required',
        timeout: 60_000,
      },
    });
    if (!assertion) {
      return { ok: false, error: 'Biometric verification did not complete.' };
    }
    return { ok: true };
  } catch (err: any) {
    if (err?.name === 'NotAllowedError') {
      return { ok: false, error: 'Biometric prompt cancelled. Tap again or enter your MPIN.' };
    }
    return { ok: false, error: err?.message || 'Biometric verification failed.' };
  }
}

export function clearAllDeviceLockData(userId: string): void {
  if (typeof window === 'undefined' || !userId) return;
  window.localStorage.removeItem(getStorageKey(userId));
}
