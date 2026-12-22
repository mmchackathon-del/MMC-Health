import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEmergencyReferralResponse,
  buildMinimizedSharedContext,
  detectEmergencySignal,
  enforceSafetyOutputBoundary,
  isPrivateOrLocalHostname,
  validateAiEndpointUrl,
} from './aiSafety';

test('AI safety detects emergency signals in both English and Nepali', () => {
  assert.equal(detectEmergencySignal('severe chest pain since morning').isEmergency, true);
  assert.equal(detectEmergencySignal('सास फेर्न गाह्रो भइरहेको छ').isEmergency, true);
  assert.equal(detectEmergencySignal('What does HbA1c test measure?').isEmergency, false);
});

test('Emergency referral uses Nepal 102 only when NP selected and country-neutral otherwise', () => {
  const np = buildEmergencyReferralResponse('en', 'NP');
  assert.equal(np.classification, 'emergency_referral');
  assert.ok(np.reply.includes('102'));

  const other = buildEmergencyReferralResponse('en', 'OTHER');
  assert.equal(other.classification, 'emergency_referral');
  assert.equal(other.reply.includes('102'), false);
});

test('SSRF validator rejects private IPs, localhost, HTTP, and metadata services', () => {
  assert.equal(isPrivateOrLocalHostname('127.0.0.1'), true);
  assert.equal(isPrivateOrLocalHostname('169.254.169.254'), true);
  assert.equal(isPrivateOrLocalHostname('10.0.0.5'), true);
  assert.equal(isPrivateOrLocalHostname('192.168.1.1'), true);
  assert.equal(isPrivateOrLocalHostname('api.openai.com'), false);

  assert.equal(validateAiEndpointUrl('openai_compatible', 'http://127.0.0.1:8080/v1').ok, false);
  assert.equal(validateAiEndpointUrl('openai_compatible', 'https://metadata.google.internal/v1').ok, false);
  assert.equal(validateAiEndpointUrl('openai_compatible', 'https://api.together.xyz/v1/chat/completions', 'api.together.xyz').ok, true);
  assert.equal(validateAiEndpointUrl('openai_compatible', 'https://evil.example/v1', 'api.together.xyz').ok, false);
});

test('Safety boundary flags prescriptive or diagnostic directives cleanly', () => {
  const bounded = enforceSafetyOutputBoundary(
    'I diagnose you with bronchitis and you should increase your dose.',
    'general_health_info',
    'en'
  );
  assert.equal(bounded.classification, 'uncertain_or_unavailable');
  assert.ok(bounded.reply.includes('cannot diagnose a condition'));
});

test('Shared context minimizer builds concise doctor/document context within bounds', () => {
  const ctx = buildMinimizedSharedContext({
    doctorInstructions: 'Take 1 tablet after dinner.',
    documentTitle: 'CBC Report Jan 2026',
  });
  assert.ok(ctx.includes('Take 1 tablet after dinner.'));
  assert.ok(ctx.includes('CBC Report Jan 2026'));
});
