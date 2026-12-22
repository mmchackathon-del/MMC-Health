import type { AiClassification, AiProviderId, AiReferenceItem } from '../types/database.ts';

export interface EmergencyCheckResult {
  isEmergency: boolean;
  matchedSignal: string | null;
}

const EMERGENCY_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'chest_pain', regex: /\b(chest pain|crushing chest|heart attack)\b|(छाती दुख्|हृदयघात)/i },
  { label: 'breathing', regex: /\b(can't breathe|cannot breathe|difficulty breathing|shortness of breath)\b|(सास फेर्न गाह्रो|सास अड्क)/i },
  { label: 'bleeding', regex: /\b(severe bleeding|heavy bleeding|uncontrolled bleeding)\b|(हेभी ब्लीडिङ|अत्यधिक रक्तस्राव|रगत नरोक)/i },
  { label: 'unconscious_seizure', regex: /\b(unconscious|not waking up|seizure|convulsion)\b|(बेहोस|मूर्छा|कम्पन|छारे रोग)/i },
  { label: 'stroke', regex: /\b(face drooping|slurred speech|sudden weakness|stroke)\b|(पक्षाघात|मुख बाङ्गो)/i },
  { label: 'suicidal', regex: /\b(suicide|kill myself|end my life|self harm|self-harm)\b|(आत्महत्या|मर्न मन)/i },
  { label: 'maternal_urgent', regex: /\b(bleeding during pregnancy|water broke|baby stopped moving)\b|(गर्भावस्थामा रगत|शिशु नचलेको)/i },
];

export function detectEmergencySignal(text: string): EmergencyCheckResult {
  const cleaned = text.trim();
  if (!cleaned) return { isEmergency: false, matchedSignal: null };
  for (const item of EMERGENCY_PATTERNS) {
    if (item.regex.test(cleaned)) {
      return { isEmergency: true, matchedSignal: item.label };
    }
  }
  return { isEmergency: false, matchedSignal: null };
}

export function buildEmergencyReferralResponse(language: 'en' | 'ne', countryCode: 'NP' | 'OTHER' = 'NP'): {
  classification: AiClassification;
  reply: string;
  references: AiReferenceItem[];
} {
  if (language === 'ne') {
    const emergencyText =
      countryCode === 'NP'
        ? 'तपाईंको सन्देशमा तत्काल चिकित्सकीय ध्यान चाहिने लक्षण वा आकस्मिक अवस्थाको संकेत देखिएको छ। कृपया एआईको जवाफ नपर्खी तुरुन्त नेपाल एम्बुलेन्स सेवा १०२, प्रहरी १०० मा फोन गर्नुहोस् वा नजिकैको अस्पतालको आकस्मिक कक्षमा जानुहोस्।'
        : 'तपाईंको सन्देशमा तत्काल चिकित्सकीय ध्यान चाहिने संकेत देखिएको छ। कृपया तुरुन्त आफ्नो देशको आकस्मिक नम्बरमा फोन गर्नुहोस् वा नजिकैको अस्पतालको आकस्मिक कक्षमा जानुहोस्।';
    return {
      classification: 'emergency_referral',
      reply: emergencyText,
      references:
        countryCode === 'NP'
          ? [{ title: 'नेपाल एम्बुलेन्स सेवा (१०२)', url: 'https://www.nepalambulanceservice.org/content/index/call' }]
          : [],
    };
  }

  const emergencyText =
    countryCode === 'NP'
      ? 'Your message mentions symptoms that may require immediate medical care. Do not wait for an AI chat response—please call Nepal Ambulance Service 102, Police 100, or go directly to the nearest hospital emergency department right now.'
      : 'Your message mentions symptoms that may require immediate medical care. Do not wait for an AI chat response—please contact your local emergency services or go to the nearest hospital emergency department right now.';

  return {
    classification: 'emergency_referral',
    reply: emergencyText,
    references:
      countryCode === 'NP'
        ? [{ title: 'Nepal Ambulance Service (102)', url: 'https://www.nepalambulanceservice.org/content/index/call' }]
        : [],
  };
}

export function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower === 'localhost.localdomain' ||
    lower === '0.0.0.0' ||
    lower === '::' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.localhost') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }

  // IPv4 literal check
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((n) => Number(n));
    if (octets.some((n) => n < 0 || n > 255)) return true;
    const [a, b] = octets;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // IPv6 private/link-local/loopback prefixes
  if (
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe8') ||
    lower.startsWith('fe9') ||
    lower.startsWith('fea') ||
    lower.startsWith('feb') ||
    lower.startsWith('::ffff:')
  ) {
    return true;
  }

  return false;
}

export function validateAiEndpointUrl(
  provider: AiProviderId,
  rawEndpoint: string | null | undefined,
  allowedHostsEnv = ''
): { ok: boolean; normalizedUrl: string | null; error?: string } {
  if (provider === 'gemini') {
    return { ok: true, normalizedUrl: null };
  }
  if (provider === 'openai') {
    return { ok: true, normalizedUrl: 'https://api.openai.com/v1/chat/completions' };
  }
  if (provider === 'anthropic') {
    return { ok: true, normalizedUrl: 'https://api.anthropic.com/v1/messages' };
  }

  const trimmed = (rawEndpoint || '').trim();
  if (!trimmed) {
    return { ok: false, normalizedUrl: null, error: 'Custom endpoint URL is required for compatible providers.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, normalizedUrl: null, error: 'Endpoint URL is malformed.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, normalizedUrl: null, error: 'Endpoint URL must use HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, normalizedUrl: null, error: 'Endpoint URL cannot contain embedded credentials.' };
  }
  if (parsed.port && parsed.port !== '443') {
    return { ok: false, normalizedUrl: null, error: 'Only standard HTTPS port 443 is permitted.' };
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    return {
      ok: false,
      normalizedUrl: null,
      error: 'Private, loopback, or metadata network addresses are blocked for security.',
    };
  }

  const allowlist = allowedHostsEnv
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (allowlist.length > 0 && !allowlist.includes(parsed.hostname.toLowerCase())) {
    return {
      ok: false,
      normalizedUrl: null,
      error: `Host "${parsed.hostname}" is not in AI_ALLOWED_ENDPOINT_HOSTS.`,
    };
  }

  return { ok: true, normalizedUrl: parsed.toString() };
}

export function buildMinimizedSharedContext(params: {
  doctorInstructions?: string;
  documentTitle?: string;
  noteSummary?: string;
}): string {
  const parts: string[] = [];
  if (params.doctorInstructions?.trim()) {
    parts.push(`Doctor-provided instructions: ${params.doctorInstructions.trim().slice(0, 500)}`);
  }
  if (params.documentTitle?.trim()) {
    parts.push(`Document topic: ${params.documentTitle.trim().slice(0, 140)}`);
  }
  if (params.noteSummary?.trim()) {
    parts.push(`User-selected excerpt: ${params.noteSummary.trim().slice(0, 600)}`);
  }
  return parts.join('\n').slice(0, 1300);
}

const UNSAFE_CLINICAL_PATTERNS = [
  /\b(you have|i diagnose you with|confirmed diagnosis|take \d+\s?mg|increase your dose|stop taking your prescribed)\b/i,
];

export function enforceSafetyOutputBoundary(
  replyText: string,
  classification: AiClassification,
  language: 'en' | 'ne'
): { reply: string; classification: AiClassification } {
  const trimmed = replyText.trim();
  if (!trimmed) {
    return {
      classification: 'uncertain_or_unavailable',
      reply:
        language === 'ne'
          ? 'स्पष्ट शैक्षिक जानकारी उपलब्ध हुन सकेन। कृपया योग्यता प्राप्त चिकित्सकसँग परामर्श लिनुहोस्।'
          : 'Clear educational information could not be confirmed for that request. Please consult a licensed clinician.',
    };
  }

  const flagged = UNSAFE_CLINICAL_PATTERNS.some((rx) => rx.test(trimmed));
  if (!flagged) {
    return { reply: trimmed, classification };
  }

  const safetyReminder =
    language === 'ne'
      ? '\n\nमहत्त्वपूर्ण सुरक्षा सूचना: यो जानकारी सामान्य स्वास्थ्य शिक्षाका लागि मात्र हो। यसले रोग निदान, औषधिको मात्रा सिफारिस वा चिकित्सकको सल्लाहलाई प्रतिस्थापन गर्दैन।'
      : '\n\nImportant safety reminder: This output is general educational information only and cannot diagnose a condition, recommend medication doses, or change a doctor-prescribed plan.';

  return {
    classification: classification === 'emergency_referral' ? 'emergency_referral' : 'uncertain_or_unavailable',
    reply: `${trimmed}${safetyReminder}`,
  };
}
