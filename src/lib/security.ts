import type { StaffMember } from '../types/pos';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateSalt(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(bytes);
}

/**
 * Computes a salted SHA-256 hex digest using Web Crypto (works in browser and Node 20+).
 */
export async function hashPin(pin: string, salt: string): Promise<string> {
  const normalized = `${salt}:${pin.trim()}`;
  const encoder = new TextEncoder();
  const data = encoder.encode(normalized);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

export async function createPinCredential(pin: string): Promise<{
  pinHash: string;
  pinSalt: string;
}> {
  const salt = generateSalt(16);
  const hash = await hashPin(pin, salt);
  return { pinHash: hash, pinSalt: salt };
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Verifies a staff PIN against salted SHA-256 hash when present,
 * falling back cleanly to legacy plaintext pinCode for older records.
 */
export async function verifyStaffPin(
  inputPin: string,
  member: Pick<StaffMember, 'pinHash' | 'pinSalt' | 'pinCode'>
): Promise<{ valid: boolean; needsUpgrade: boolean }> {
  const trimmed = inputPin.trim();
  if (!trimmed) return { valid: false, needsUpgrade: false };

  if (member.pinHash && member.pinSalt) {
    const computed = await hashPin(trimmed, member.pinSalt);
    return {
      valid: constantTimeEquals(computed, member.pinHash),
      needsUpgrade: false,
    };
  }

  if (member.pinCode) {
    const valid = constantTimeEquals(trimmed, member.pinCode.trim());
    return { valid, needsUpgrade: valid };
  }

  return { valid: false, needsUpgrade: false };
}

/**
 * Validates that an identifier matches the strict Firestore document ID pattern.
 */
export function isSafeDocId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= 128 &&
    /^[a-zA-Z0-9_-]+$/.test(value)
  );
}

/**
 * Strips any legacy plaintext PIN when writing staff records to backups or logs.
 */
export function sanitizeStaffForExport(member: StaffMember): StaffMember {
  return {
    ...member,
    pinCode: undefined,
  };
}

/**
 * Simple in-memory lockout tracker to slow repeated PIN guessing on a terminal.
 */
export interface PinAttemptState {
  failures: number;
  lockedUntil: number;
}

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 30_000;

export function checkPinLockout(
  state: PinAttemptState | undefined,
  now = Date.now()
): { locked: boolean; remainingSeconds: number } {
  if (!state || state.lockedUntil <= now) {
    return { locked: false, remainingSeconds: 0 };
  }
  return {
    locked: true,
    remainingSeconds: Math.ceil((state.lockedUntil - now) / 1000),
  };
}

export function recordPinFailure(
  prev: PinAttemptState | undefined,
  now = Date.now()
): PinAttemptState {
  const baseFailures = prev && prev.lockedUntil > now ? prev.failures : (prev?.failures ?? 0);
  const nextFailures = baseFailures + 1;
  if (nextFailures >= MAX_FAILED_ATTEMPTS) {
    return { failures: 0, lockedUntil: now + LOCKOUT_MS };
  }
  return { failures: nextFailures, lockedUntil: 0 };
}
