import type { AppRole, DoctorVerificationStatus, ProfileRecord } from '../types/database';
import { sanitizeSingleLine } from './validation';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_PATTERN = /^[+\d][\d\s-]{6,18}$/;

export const ALLOWED_AVATAR_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB

export interface RegisterValidationInput {
  displayName: string;
  email: string;
  password: string;
  confirmPassword: string;
  requestedRole: string;
}

export interface AuthValidationErrors {
  displayName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  requestedRole?: string;
}

export function sanitizeSelfAssignableRole(raw: string): 'patient' | 'doctor' {
  // Admin accounts can NEVER be self-assigned.
  return raw === 'doctor' ? 'doctor' : 'patient';
}

export function validatePasswordStrength(password: string): string | undefined {
  if (!password) return 'Please enter a password.';
  if (password.length < 8) return 'Password must be at least 8 characters long.';
  if (password.length > 128) return 'Password must be 128 characters or fewer.';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return 'Password must include both letters and numbers.';
  }
  return undefined;
}

export function validateLoginForm(email: string, password: string): AuthValidationErrors {
  const errors: AuthValidationErrors = {};
  const cleanEmail = sanitizeSingleLine(email);
  if (!cleanEmail) {
    errors.email = 'Please enter your email address.';
  } else if (!EMAIL_PATTERN.test(cleanEmail)) {
    errors.email = 'Please enter a valid email address.';
  }
  if (!password) {
    errors.password = 'Please enter your password.';
  }
  return errors;
}

export function validateRegisterForm(input: RegisterValidationInput): AuthValidationErrors {
  const errors: AuthValidationErrors = {};
  const name = sanitizeSingleLine(input.displayName);
  const email = sanitizeSingleLine(input.email);

  if (!name) {
    errors.displayName = 'Please enter your full name.';
  } else if (name.length < 2) {
    errors.displayName = 'Name must be at least 2 characters.';
  } else if (name.length > 100) {
    errors.displayName = 'Name must be 100 characters or fewer.';
  }

  if (!email) {
    errors.email = 'Please enter your email address.';
  } else if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    errors.email = 'Please enter a valid email address.';
  }

  const pwError = validatePasswordStrength(input.password);
  if (pwError) {
    errors.password = pwError;
  }

  if (!input.confirmPassword) {
    errors.confirmPassword = 'Please confirm your password.';
  } else if (input.password !== input.confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  if (input.requestedRole === 'admin') {
    errors.requestedRole = 'Administrator accounts cannot be self-registered.';
  } else if (input.requestedRole !== 'patient' && input.requestedRole !== 'doctor') {
    errors.requestedRole = 'Please choose Patient or Doctor.';
  }

  return errors;
}

export function validateResetPasswordForm(
  password: string,
  confirmPassword: string
): AuthValidationErrors {
  const errors: AuthValidationErrors = {};
  const pwError = validatePasswordStrength(password);
  if (pwError) errors.password = pwError;
  if (password !== confirmPassword) errors.confirmPassword = 'Passwords do not match.';
  return errors;
}

export function validatePhoneOptional(phone: string): string | undefined {
  const clean = sanitizeSingleLine(phone);
  if (!clean) return undefined;
  if (!PHONE_PATTERN.test(clean)) {
    return 'Enter a valid phone number (7–19 digits, e.g., +977 98XXXXXXXX).';
  }
  return undefined;
}

export function validateAvatarFile(file: {
  name: string;
  type: string;
  size: number;
}): { valid: boolean; error?: string; extension?: 'jpg' | 'png' | 'webp' } {
  const mime = file.type.toLowerCase();
  if (!ALLOWED_AVATAR_MIME_TYPES.includes(mime as (typeof ALLOWED_AVATAR_MIME_TYPES)[number])) {
    return {
      valid: false,
      error: 'Only JPEG, PNG, or WebP images are permitted.',
    };
  }
  if (file.size <= 0) {
    return { valid: false, error: 'Selected image file is empty.' };
  }
  if (file.size > MAX_AVATAR_BYTES) {
    return { valid: false, error: 'Avatar image must be 2 MB or smaller.' };
  }
  const extension: 'jpg' | 'png' | 'webp' =
    mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  return { valid: true, extension };
}

export function calculateProfileCompletion(profile: Partial<ProfileRecord> | null): number {
  if (!profile) return 0;
  const fields: Array<keyof ProfileRecord> = [
    'display_name',
    'phone',
    'province',
    'district',
    'municipality',
    'date_of_birth',
    'emergency_contact_name',
    'emergency_contact_phone',
  ];
  const filled = fields.filter((key) => {
    const val = profile[key];
    return typeof val === 'string' && val.trim().length > 0;
  }).length;
  return Math.round((filled / fields.length) * 100);
}

export function getPrimaryRole(roles: readonly AppRole[]): AppRole {
  if (roles.includes('admin')) return 'admin';
  if (roles.includes('doctor')) return 'doctor';
  return 'patient';
}

export function canAccessRoleArea(
  userRoles: readonly AppRole[],
  requiredRole: AppRole
): boolean {
  if (userRoles.includes('admin')) return requiredRole === 'admin' || requiredRole === 'doctor' || requiredRole === 'patient';
  return userRoles.includes(requiredRole);
}

export function hasVerifiedDoctorPrivileges(
  userRoles: readonly AppRole[],
  verificationStatus: DoctorVerificationStatus | null | undefined
): boolean {
  return userRoles.includes('doctor') && verificationStatus === 'verified';
}

export function getDashboardRouteForRoles(roles: readonly AppRole[]): '/dashboard' | '/dashboard/doctor' | '/dashboard/admin' {
  const primary = getPrimaryRole(roles);
  if (primary === 'admin') return '/dashboard/admin';
  if (primary === 'doctor') return '/dashboard/doctor';
  return '/dashboard';
}

export function getInitials(displayName: string): string {
  const parts = sanitizeSingleLine(displayName).split(' ').filter(Boolean);
  if (parts.length === 0) return 'CC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}
