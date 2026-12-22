import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateProfileCompletion,
  canAccessRoleArea,
  getDashboardRouteForRoles,
  getInitials,
  hasVerifiedDoctorPrivileges,
  MAX_AVATAR_BYTES,
  sanitizeSelfAssignableRole,
  validateAvatarFile,
  validateLoginForm,
  validatePhoneOptional,
  validateRegisterForm,
  validateResetPasswordForm,
} from './authValidation';

test('sanitizeSelfAssignableRole never permits admin self-assignment', () => {
  assert.equal(sanitizeSelfAssignableRole('doctor'), 'doctor');
  assert.equal(sanitizeSelfAssignableRole('patient'), 'patient');
  assert.equal(sanitizeSelfAssignableRole('admin'), 'patient');
  assert.equal(sanitizeSelfAssignableRole('superadmin'), 'patient');
  assert.equal(sanitizeSelfAssignableRole(''), 'patient');
});

test('validateLoginForm checks required fields and email format', () => {
  const empty = validateLoginForm('', '');
  assert.ok(empty.email);
  assert.ok(empty.password);

  const invalid = validateLoginForm('not-an-email', 'secret12');
  assert.ok(invalid.email);
  assert.equal(invalid.password, undefined);

  const valid = validateLoginForm('patient@example.com', 'secret12');
  assert.deepEqual(valid, {});
});

test('validateRegisterForm rejects admin role, weak passwords, and mismatches', () => {
  const adminAttempt = validateRegisterForm({
    displayName: 'Test User',
    email: 'test@example.com',
    password: 'Password1',
    confirmPassword: 'Password1',
    requestedRole: 'admin',
  });
  assert.ok(adminAttempt.requestedRole);

  const weakAndMismatch = validateRegisterForm({
    displayName: 'A',
    email: 'bad',
    password: 'onlyletters',
    confirmPassword: 'different',
    requestedRole: 'patient',
  });
  assert.ok(weakAndMismatch.displayName);
  assert.ok(weakAndMismatch.email);
  assert.ok(weakAndMismatch.password);
  assert.ok(weakAndMismatch.confirmPassword);

  const validDoctor = validateRegisterForm({
    displayName: 'Dr. Sita Rai',
    email: 'sita@example.com',
    password: 'Password1',
    confirmPassword: 'Password1',
    requestedRole: 'doctor',
  });
  assert.deepEqual(validDoctor, {});
});

test('validateResetPasswordForm enforces strength and confirmation', () => {
  assert.ok(validateResetPasswordForm('short1', 'short1').password);
  assert.ok(validateResetPasswordForm('Password1', 'Password2').confirmPassword);
  assert.deepEqual(validateResetPasswordForm('Password1', 'Password1'), {});
});

test('validatePhoneOptional accepts empty or valid numbers and rejects junk', () => {
  assert.equal(validatePhoneOptional(''), undefined);
  assert.equal(validatePhoneOptional('+977 9800000000'), undefined);
  assert.ok(validatePhoneOptional('abc-123'));
  assert.ok(validatePhoneOptional('12'));
});

test('validateAvatarFile rejects SVG, empty, and oversized files', () => {
  assert.equal(
    validateAvatarFile({ name: 'x.svg', type: 'image/svg+xml', size: 1024 }).valid,
    false
  );
  assert.equal(
    validateAvatarFile({ name: 'empty.png', type: 'image/png', size: 0 }).valid,
    false
  );
  assert.equal(
    validateAvatarFile({ name: 'big.jpg', type: 'image/jpeg', size: MAX_AVATAR_BYTES + 1 }).valid,
    false
  );
  const okPng = validateAvatarFile({ name: 'pic.png', type: 'image/png', size: 120000 });
  assert.equal(okPng.valid, true);
  assert.equal(okPng.extension, 'png');
  const okWebp = validateAvatarFile({ name: 'pic.webp', type: 'image/webp', size: 50000 });
  assert.equal(okWebp.valid, true);
  assert.equal(okWebp.extension, 'webp');
});

test('calculateProfileCompletion returns accurate percentage across 8 tracked fields', () => {
  assert.equal(calculateProfileCompletion(null), 0);
  assert.equal(calculateProfileCompletion({}), 0);
  assert.equal(
    calculateProfileCompletion({ display_name: 'Ram', phone: '9800000000' }),
    25
  );
  assert.equal(
    calculateProfileCompletion({
      display_name: 'Ram',
      phone: '9800000000',
      province: 'Bagmati Province',
      district: 'Kathmandu',
      municipality: 'Kathmandu Metro',
      date_of_birth: '1990-01-01',
      emergency_contact_name: 'Sita',
      emergency_contact_phone: '9800000001',
    }),
    100
  );
});

test('role access, doctor verification guard, dashboard routing, and initials work properly', () => {
  assert.equal(canAccessRoleArea(['patient'], 'patient'), true);
  assert.equal(canAccessRoleArea(['patient'], 'doctor'), false);
  assert.equal(canAccessRoleArea(['patient'], 'admin'), false);
  assert.equal(canAccessRoleArea(['doctor'], 'doctor'), true);
  assert.equal(canAccessRoleArea(['doctor'], 'admin'), false);
  assert.equal(canAccessRoleArea(['admin'], 'admin'), true);
  assert.equal(canAccessRoleArea(['admin'], 'doctor'), true);

  assert.equal(hasVerifiedDoctorPrivileges(['doctor'], 'pending'), false);
  assert.equal(hasVerifiedDoctorPrivileges(['doctor'], 'under_review'), false);
  assert.equal(hasVerifiedDoctorPrivileges(['doctor'], 'rejected'), false);
  assert.equal(hasVerifiedDoctorPrivileges(['patient'], 'verified'), false);
  assert.equal(hasVerifiedDoctorPrivileges(['doctor'], 'verified'), true);

  assert.equal(getDashboardRouteForRoles(['patient']), '/dashboard');
  assert.equal(getDashboardRouteForRoles(['doctor']), '/dashboard/doctor');
  assert.equal(getDashboardRouteForRoles(['doctor', 'admin']), '/dashboard/admin');

  assert.equal(getInitials(''), 'CC');
  assert.equal(getInitials('Asha'), 'AS');
  assert.equal(getInitials('Sita Devi Rai'), 'SR');
});
