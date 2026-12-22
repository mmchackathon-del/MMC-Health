import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getCronSecret,
  getEncryptionEnvStatus,
  getSupabaseServerEnv,
  getTurnEnvConfig,
  getVapidEnvConfig,
} from './env.ts';
import { verifyCronSecretHeader } from './auth.ts';

test('getSupabaseServerEnv detects missing vs configured keys cleanly', () => {
  const empty = getSupabaseServerEnv({});
  assert.equal(empty.hasPublicConfig, false);
  assert.equal(empty.hasServiceRoleKey, false);

  const partial = getSupabaseServerEnv({
    VITE_SUPABASE_URL: 'https://demo.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'anon-jwt-value',
  });
  assert.equal(partial.hasPublicConfig, true);
  assert.equal(partial.hasServiceRoleKey, false);

  const full = getSupabaseServerEnv({
    SUPABASE_URL: 'https://demo.supabase.co',
    SUPABASE_ANON_KEY: 'anon-jwt-value',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-secret-value-over-20-chars',
  });
  assert.equal(full.hasPublicConfig, true);
  assert.equal(full.hasServiceRoleKey, true);
});

test('getVapidEnvConfig validates key presence and safe subject fallback', () => {
  const unset = getVapidEnvConfig({});
  assert.equal(unset.configured, false);
  assert.equal(unset.subject, 'mailto:support@swasthyasetu.health');

  const valid = getVapidEnvConfig({
    VAPID_PUBLIC_KEY: 'B'.repeat(40),
    VAPID_PRIVATE_KEY: 'P'.repeat(32),
    APP_URL: 'https://swasthyasetu.example.org',
  });
  assert.equal(valid.configured, true);
  assert.equal(valid.subject, 'https://swasthyasetu.example.org');
});

test('getTurnEnvConfig resolves mode priority and clamps TTL bounds', () => {
  const stunOnly = getTurnEnvConfig({});
  assert.equal(stunOnly.mode, 'stun_only');
  assert.equal(stunOnly.configured, false);
  assert.ok(stunOnly.stunUrls.length >= 1);

  const hmac = getTurnEnvConfig({
    TURN_URLS: 'turn:turn.example.com:3478?transport=udp, http://bad.example.com',
    TURN_SHARED_SECRET: 'super-secret',
    TURN_TTL_SECONDS: '99999',
  });
  assert.equal(hmac.mode, 'ephemeral_hmac');
  assert.equal(hmac.configured, true);
  assert.deepEqual(hmac.turnUrls, ['turn:turn.example.com:3478?transport=udp']);
  assert.equal(hmac.ttlSeconds, 3600);
});

test('getEncryptionEnvStatus enforces 32-char recommendation', () => {
  assert.equal(getEncryptionEnvStatus({}).configured, false);
  assert.equal(getEncryptionEnvStatus({ AI_CONFIG_ENCRYPTION_KEY: 'short-key' }).meetsRecommendedLength, false);
  assert.equal(getEncryptionEnvStatus({ AI_CONFIG_ENCRYPTION_KEY: 'x'.repeat(32) }).meetsRecommendedLength, true);
});

test('verifyCronSecretHeader uses timing-safe Bearer match and rejects weak/empty secrets', () => {
  const secret = 'cron-secret-with-strong-length-1234';
  assert.equal(getCronSecret({ CRON_SECRET: ` ${secret} ` }), secret);
  assert.equal(verifyCronSecretHeader(`Bearer ${secret}`, secret), true);
  assert.equal(verifyCronSecretHeader('Bearer wrong-secret', secret), false);
  assert.equal(verifyCronSecretHeader(`Bearer ${secret}`, 'short'), false);
  assert.equal(verifyCronSecretHeader(undefined, secret), false);
});
