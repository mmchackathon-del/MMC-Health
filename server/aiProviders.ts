import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { GoogleGenAI } from '@google/genai';
import { createClient } from '@supabase/supabase-js';
import type {
  AiClassification,
  AiProviderConfigSummary,
  AiProviderId,
  AiReferenceItem,
  AiStatusResponse,
} from '../src/types/database.ts';
import {
  buildEmergencyReferralResponse,
  detectEmergencySignal,
  enforceSafetyOutputBoundary,
  isPrivateOrLocalHostname,
  validateAiEndpointUrl,
} from '../src/utils/aiSafety.ts';

interface StoredDbAiConfig {
  id: string;
  provider: AiProviderId;
  label: string;
  model: string;
  endpoint_url: string | null;
  encrypted_api_key: string | null;
  key_hint: string | null;
  is_enabled: boolean;
  is_active: boolean;
  last_tested_at: string | null;
  last_test_status: 'passed' | 'failed' | 'untested' | null;
  last_error: string | null;
}

export interface ResolvedAiRuntimeConfig {
  provider: AiProviderId;
  label: string;
  model: string;
  endpointUrl: string | null;
  apiKey: string;
  source: 'database_encrypted' | 'server_env';
}

const VALID_PROVIDERS: readonly AiProviderId[] = [
  'gemini',
  'openai',
  'anthropic',
  'openai_compatible',
];

function getServiceSupabase() {
  const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function deriveEncryptionKey(): Buffer | null {
  const raw = (process.env.AI_CONFIG_ENCRYPTION_KEY || '').trim();
  if (!raw) return null;
  return crypto.scryptSync(raw, 'careconnect-ai-config-salt-v1', 32);
}

export function isSecretEncryptionReady(): boolean {
  return deriveEncryptionKey() !== null;
}

export function encryptApiSecret(plaintext: string): string {
  const key = deriveEncryptionKey();
  if (!key) {
    throw new Error(
      'AI_CONFIG_ENCRYPTION_KEY must be configured on the server before storing API keys in the database.'
    );
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptApiSecret(payload: string): string | null {
  const key = deriveEncryptionKey();
  if (!key) return null;
  const parts = payload.split('.');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], 'base64');
    const tag = Buffer.from(parts[1], 'base64');
    const ciphertext = Buffer.from(parts[2], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function buildKeyHint(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length <= 6) return 'Configured';
  return `••••${trimmed.slice(-4)}`;
}

async function assertPublicDnsResolution(urlString: string): Promise<void> {
  const parsed = new URL(urlString);
  const host = parsed.hostname;
  if (isPrivateOrLocalHostname(host)) {
    throw new Error('Blocked private or internal hostname.');
  }
  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Could not resolve external endpoint hostname.');
  }
  for (const record of records) {
    if (net.isIP(record.address) && isPrivateOrLocalHostname(record.address)) {
      throw new Error('Endpoint resolves to a blocked internal/private network address.');
    }
  }
}

function getEnvFallbackConfig(): ResolvedAiRuntimeConfig | null {
  const defaultProvider = (process.env.AI_PROVIDER_DEFAULT || '').trim().toLowerCase() as AiProviderId | '';
  const defaultModel = (process.env.AI_DEFAULT_MODEL || '').trim();
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const openAiKey = (process.env.OPENAI_API_KEY || '').trim();
  const anthropicKey = (process.env.ANTHROPIC_API_KEY || '').trim();
  const customEndpoint = (process.env.AI_CUSTOM_ENDPOINT || '').trim();
  const customKey = (process.env.AI_CUSTOM_API_KEY || '').trim();

  const candidateOrder: AiProviderId[] = defaultProvider && VALID_PROVIDERS.includes(defaultProvider as AiProviderId)
    ? [defaultProvider as AiProviderId]
    : ['gemini', 'openai', 'anthropic', 'openai_compatible'];

  for (const provider of candidateOrder) {
    if (provider === 'gemini' && geminiKey && geminiKey !== 'MY_GEMINI_API_KEY') {
      return {
        provider: 'gemini',
        label: 'Google Gemini (Server Environment)',
        model: defaultModel || 'gemini-helium',
        endpointUrl: null,
        apiKey: geminiKey,
        source: 'server_env',
      };
    }
    if (provider === 'openai' && openAiKey) {
      return {
        provider: 'openai',
        label: 'OpenAI (Server Environment)',
        model: defaultModel || 'gpt-4o-mini',
        endpointUrl: 'https://api.openai.com/v1/chat/completions',
        apiKey: openAiKey,
        source: 'server_env',
      };
    }
    if (provider === 'anthropic' && anthropicKey) {
      return {
        provider: 'anthropic',
        label: 'Anthropic (Server Environment)',
        model: defaultModel || 'claude-3-5-sonnet-latest',
        endpointUrl: 'https://api.anthropic.com/v1/messages',
        apiKey: anthropicKey,
        source: 'server_env',
      };
    }
    if (provider === 'openai_compatible' && customEndpoint && customKey) {
      const check = validateAiEndpointUrl('openai_compatible', customEndpoint, process.env.AI_ALLOWED_ENDPOINT_HOSTS || '');
      if (check.ok && check.normalizedUrl) {
        return {
          provider: 'openai_compatible',
          label: 'Compatible API (Server Environment)',
          model: defaultModel || 'gpt-4o-mini',
          endpointUrl: check.normalizedUrl,
          apiKey: customKey,
          source: 'server_env',
        };
      }
    }
  }

  return null;
}

async function readActiveDbConfig(): Promise<StoredDbAiConfig | null> {
  const adminClient = getServiceSupabase();
  if (!adminClient) return null;
  const { data, error } = await adminClient
    .from('ai_provider_configs')
    .select('*')
    .eq('is_active', true)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;
  return data as StoredDbAiConfig;
}

export async function getAdminAiConfigSummary(): Promise<AiProviderConfigSummary> {
  const dbRow = await readActiveDbConfig();
  const encryptionReady = isSecretEncryptionReady() && getServiceSupabase() !== null;

  if (dbRow) {
    return {
      provider: dbRow.provider,
      label: dbRow.label,
      model: dbRow.model,
      endpointUrl: dbRow.endpoint_url,
      hasKey: Boolean(dbRow.encrypted_api_key),
      keyHint: dbRow.key_hint,
      isEnabled: dbRow.is_enabled,
      lastTestedAt: dbRow.last_tested_at,
      lastTestStatus: dbRow.last_test_status,
      lastError: dbRow.last_error,
      storageMode: 'database_encrypted',
      encryptionReady,
    };
  }

  const envConfig = getEnvFallbackConfig();
  if (envConfig) {
    return {
      provider: envConfig.provider,
      label: envConfig.label,
      model: envConfig.model,
      endpointUrl: envConfig.endpointUrl,
      hasKey: true,
      keyHint: buildKeyHint(envConfig.apiKey),
      isEnabled: true,
      lastTestedAt: null,
      lastTestStatus: 'untested',
      lastError: null,
      storageMode: 'server_env',
      encryptionReady,
    };
  }

  return {
    provider: 'gemini',
    label: 'Unconfigured Provider',
    model: 'gemini-helium',
    endpointUrl: null,
    hasKey: false,
    keyHint: null,
    isEnabled: false,
    lastTestedAt: null,
    lastTestStatus: 'untested',
    lastError: null,
    storageMode: 'unconfigured',
    encryptionReady,
  };
}

export async function getPublicAiStatus(): Promise<AiStatusResponse> {
  const dbRow = await readActiveDbConfig();
  if (dbRow) {
    const hasUsableKey = Boolean(dbRow.encrypted_api_key && decryptApiSecret(dbRow.encrypted_api_key));
    const configured = hasUsableKey;
    return {
      configured,
      enabled: configured && dbRow.is_enabled,
      provider: dbRow.provider,
      providerLabel: dbRow.label,
      model: dbRow.model,
      storageMode: 'database_encrypted',
      notice: !configured
        ? 'An AI provider entry exists, but server encryption key (AI_CONFIG_ENCRYPTION_KEY) or API secret is missing.'
        : !dbRow.is_enabled
          ? 'The AI Health Assistant is currently disabled by an administrator.'
          : undefined,
    };
  }

  const envConfig = getEnvFallbackConfig();
  if (envConfig) {
    return {
      configured: true,
      enabled: true,
      provider: envConfig.provider,
      providerLabel: envConfig.label,
      model: envConfig.model,
      storageMode: 'server_env',
    };
  }

  return {
    configured: false,
    enabled: false,
    provider: null,
    providerLabel: null,
    model: null,
    storageMode: 'unconfigured',
    notice:
      'No AI provider API key is configured on the server yet. An administrator can add one in Admin Console -> AI Configuration, or set server environment variables.',
  };
}

export async function saveAdminAiConfig(params: {
  actorId: string;
  provider: AiProviderId;
  label: string;
  model: string;
  endpointUrl?: string | null;
  apiKey?: string | null;
  isEnabled: boolean;
}): Promise<AiProviderConfigSummary> {
  const adminClient = getServiceSupabase();
  if (!adminClient) {
    throw new Error(
      'Server-side Supabase service role key (SUPABASE_SERVICE_ROLE_KEY) is not configured. Configure provider environment variables on the server instead.'
    );
  }
  if (!VALID_PROVIDERS.includes(params.provider)) {
    throw new Error('Unsupported AI provider selected.');
  }

  const endpointCheck = validateAiEndpointUrl(
    params.provider,
    params.endpointUrl,
    process.env.AI_ALLOWED_ENDPOINT_HOSTS || ''
  );
  if (!endpointCheck.ok) {
    throw new Error(endpointCheck.error || 'Invalid AI provider endpoint.');
  }
  if (endpointCheck.normalizedUrl) {
    await assertPublicDnsResolution(endpointCheck.normalizedUrl);
  }

  const existing = await readActiveDbConfig();
  const cleanedKey = (params.apiKey || '').trim();
  let encryptedKey = existing?.encrypted_api_key ?? null;
  let keyHint = existing?.key_hint ?? null;

  if (cleanedKey) {
    encryptedKey = encryptApiSecret(cleanedKey);
    keyHint = buildKeyHint(cleanedKey);
  }

  if (!encryptedKey && params.isEnabled) {
    throw new Error('Please provide a valid API key before enabling the AI Health Assistant.');
  }

  const payload = {
    provider: params.provider,
    label: params.label.trim().slice(0, 120) || 'SwasthyaSetu AI Provider',
    model: params.model.trim().slice(0, 120),
    endpoint_url: endpointCheck.normalizedUrl,
    encrypted_api_key: encryptedKey,
    key_hint: keyHint,
    is_enabled: Boolean(params.isEnabled),
    is_active: true,
    updated_by: params.actorId,
  };

  if (existing) {
    const { error } = await adminClient
      .from('ai_provider_configs')
      .update(payload)
      .eq('id', existing.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await adminClient.from('ai_provider_configs').insert(payload);
    if (error) throw new Error(error.message);
  }

  await adminClient.from('platform_audit_logs').insert({
    actor_id: params.actorId,
    action_category: 'ai_config_change',
    target_type: 'ai_provider_configs',
    summary: `Updated AI provider config (${params.provider}, model ${payload.model}, enabled=${payload.is_enabled})`,
    metadata: { provider: params.provider, model: payload.model, is_enabled: payload.is_enabled },
  });

  return getAdminAiConfigSummary();
}

export async function deleteAdminAiConfig(actorId: string): Promise<AiProviderConfigSummary> {
  const adminClient = getServiceSupabase();
  if (!adminClient) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is required to delete stored database AI keys.');
  }
  const { error } = await adminClient.from('ai_provider_configs').delete().neq('id', '00000000-0000-0000-0000-000000000000');
  if (error) throw new Error(error.message);

  await adminClient.from('platform_audit_logs').insert({
    actor_id: actorId,
    action_category: 'ai_config_change',
    target_type: 'ai_provider_configs',
    summary: 'Deleted stored AI provider credentials from admin configuration',
    metadata: { action: 'deleted' },
  });

  return getAdminAiConfigSummary();
}

async function resolveRuntimeConfig(): Promise<ResolvedAiRuntimeConfig | null> {
  const dbRow = await readActiveDbConfig();
  if (dbRow) {
    if (!dbRow.is_enabled || !dbRow.encrypted_api_key) return null;
    const apiKey = decryptApiSecret(dbRow.encrypted_api_key);
    if (!apiKey) return null;
    return {
      provider: dbRow.provider,
      label: dbRow.label,
      model: dbRow.model,
      endpointUrl: dbRow.endpoint_url,
      apiKey,
      source: 'database_encrypted',
    };
  }
  return getEnvFallbackConfig();
}

const HEALTH_ASSISTANT_SYSTEM_PROMPT = `You are SwasthyaSetu AI Health Assistant — a strictly educational, non-clinical healthcare information companion built for Nepal and global users.

STRICT SAFETY RULES (NEVER VIOLATE):
1. You MUST state clearly that you are an AI assistant, NOT a licensed doctor or clinician.
2. NEVER diagnose a condition, confirm what disease a user has, or provide clinical assessment.
3. NEVER prescribe medicines, recommend specific medication dosages, adjust doctor-prescribed doses, or advise stopping prescribed treatment.
4. NEVER modify prescriptions or medical records.
5. NEVER fabricate citations, clinical studies, or URLs. Only include verified public health references when certain (e.g., https://www.who.int, https://mohp.gov.np, https://www.nepalambulanceservice.org). Otherwise return an empty references array.
6. NEVER offer false reassurance for red-flag symptoms. Direct emergencies in Nepal immediately to 102 Ambulance / 100 Police or the nearest hospital emergency department.
7. Clearly separate general educational health concepts from any doctor-provided instructions the user shared.
8. Respond in the user's requested language (English or Nepali/नेपाली).`;

interface ProviderStructuredReply {
  classification: AiClassification;
  reply: string;
  references: AiReferenceItem[];
}

async function executeProviderCompletion(
  config: ResolvedAiRuntimeConfig,
  params: {
    prompt: string;
    language: 'en' | 'ne';
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    sharedContextSummary?: string;
    isTestPing?: boolean;
  }
): Promise<ProviderStructuredReply> {
  const langLabel = params.language === 'ne' ? 'Nepali (नेपाली)' : 'English';
  const contextBlock = params.sharedContextSummary
    ? `\n\n[User-consented minimal doctor/document context for educational explanation only]:\n${params.sharedContextSummary}`
    : '';
  const userMessageText = params.isTestPing
    ? 'Respond with a single brief confirmation word: OK.'
    : `Requested response language: ${langLabel}.\nUser question: ${params.prompt}${contextBlock}`;

  if (config.provider === 'gemini') {
    const ai = new GoogleGenAI({
      apiKey: config.apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    if (params.isTestPing) {
      const ping = await ai.interactions.create({
        model: config.model || 'gemini-helium',
        input: userMessageText,
        store: false,
      });
      return {
        classification: 'general_health_info',
        reply: ping.output_text?.trim() || 'OK',
        references: [],
      };
    }

    const recentTurns = params.history.slice(-6).map((m) =>
      m.role === 'user'
        ? { type: 'user_input' as const, content: [{ type: 'text' as const, text: m.content }] }
        : { type: 'model_output' as const, content: [{ type: 'text' as const, text: m.content }] }
    );

    const interaction = await ai.interactions.create({
      model: config.model || 'gemini-helium',
      input: [
        ...recentTurns,
        { type: 'user_input', content: [{ type: 'text', text: userMessageText }] },
      ],
      system_instruction: HEALTH_ASSISTANT_SYSTEM_PROMPT,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            classification: {
              type: 'string',
              enum: [
                'general_health_info',
                'doctor_provided_info',
                'uncertain_or_unavailable',
                'emergency_referral',
              ],
            },
            reply: { type: 'string' },
            references: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  url: { type: 'string' },
                },
                required: ['title'],
              },
            },
          },
          required: ['classification', 'reply', 'references'],
        },
      },
    });

    const rawJson = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(rawJson) as Partial<ProviderStructuredReply>;
    return {
      classification: parsed.classification || 'general_health_info',
      reply: parsed.reply || '',
      references: Array.isArray(parsed.references) ? parsed.references.slice(0, 4) : [],
    };
  }

  // OpenAI / Anthropic / Allowlisted OpenAI-Compatible HTTPS Providers
  const endpointUrl = config.endpointUrl;
  if (!endpointUrl) {
    throw new Error('Missing endpoint URL for selected AI provider.');
  }
  await assertPublicDnsResolution(endpointUrl);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18_000);

  try {
    if (config.provider === 'anthropic') {
      const response = await fetch(endpointUrl, {
        method: 'POST',
        redirect: 'error',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': config.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: params.isTestPing ? 32 : 900,
          system: `${HEALTH_ASSISTANT_SYSTEM_PROMPT}\nReturn valid JSON with keys: classification ("general_health_info"|"doctor_provided_info"|"uncertain_or_unavailable"|"emergency_referral"), reply (string), references (array of {title, url}).`,
          messages: [
            ...params.history.slice(-6).map((m) => ({ role: m.role, content: m.content })),
            { role: 'user', content: userMessageText },
          ],
        }),
      });
      if (!response.ok) {
        const errBody = await response.text();
        throw new Error(`Provider returned HTTP ${response.status}: ${errBody.slice(0, 200)}`);
      }
      const data = (await response.json()) as { content?: Array<{ text?: string }> };
      const text = data.content?.map((c) => c.text || '').join('') || '';
      if (params.isTestPing) {
        return { classification: 'general_health_info', reply: text || 'OK', references: [] };
      }
      try {
        const parsed = JSON.parse(text) as Partial<ProviderStructuredReply>;
        return {
          classification: parsed.classification || 'general_health_info',
          reply: parsed.reply || text,
          references: Array.isArray(parsed.references) ? parsed.references.slice(0, 4) : [],
        };
      } catch {
        return { classification: 'general_health_info', reply: text, references: [] };
      }
    }

    // OpenAI / OpenAI-compatible
    const response = await fetch(endpointUrl, {
      method: 'POST',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        max_tokens: params.isTestPing ? 32 : 900,
        messages: [
          {
            role: 'system',
            content: `${HEALTH_ASSISTANT_SYSTEM_PROMPT}\nReturn valid JSON with keys: classification ("general_health_info"|"doctor_provided_info"|"uncertain_or_unavailable"|"emergency_referral"), reply (string), references (array of {title, url}).`,
          },
          ...params.history.slice(-6).map((m) => ({ role: m.role, content: m.content })),
          { role: 'user', content: userMessageText },
        ],
      }),
    });

    if (!response.ok) {
      const errBody = await response.text();
      throw new Error(`Provider returned HTTP ${response.status}: ${errBody.slice(0, 200)}`);
    }
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content?.trim() || '';
    if (params.isTestPing) {
      return { classification: 'general_health_info', reply: text || 'OK', references: [] };
    }
    try {
      const parsed = JSON.parse(text) as Partial<ProviderStructuredReply>;
      return {
        classification: parsed.classification || 'general_health_info',
        reply: parsed.reply || text,
        references: Array.isArray(parsed.references) ? parsed.references.slice(0, 4) : [],
      };
    } catch {
      return { classification: 'general_health_info', reply: text, references: [] };
    }
  } finally {
    clearTimeout(timeout);
  }
}

export async function testAdminAiConnection(actorId: string): Promise<{
  ok: boolean;
  summary: AiProviderConfigSummary;
  error?: string;
}> {
  const adminClient = getServiceSupabase();
  const dbRow = await readActiveDbConfig();
  let config: ResolvedAiRuntimeConfig | null = null;

  if (dbRow) {
    const key = dbRow.encrypted_api_key ? decryptApiSecret(dbRow.encrypted_api_key) : null;
    if (!key) {
      throw new Error('Cannot decrypt stored API key. Ensure AI_CONFIG_ENCRYPTION_KEY matches or re-enter the API key.');
    }
    config = {
      provider: dbRow.provider,
      label: dbRow.label,
      model: dbRow.model,
      endpointUrl: dbRow.endpoint_url,
      apiKey: key,
      source: 'database_encrypted',
    };
  } else {
    config = getEnvFallbackConfig();
  }

  if (!config) {
    throw new Error('No AI provider credentials configured to test.');
  }

  try {
    await executeProviderCompletion(config, {
      prompt: 'OK',
      language: 'en',
      history: [],
      isTestPing: true,
    });
    if (adminClient && dbRow) {
      await adminClient
        .from('ai_provider_configs')
        .update({
          last_tested_at: new Date().toISOString(),
          last_test_status: 'passed',
          last_error: null,
          updated_by: actorId,
        })
        .eq('id', dbRow.id);
    }
    return { ok: true, summary: await getAdminAiConfigSummary() };
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 350) : 'Connection test failed.';
    if (adminClient && dbRow) {
      await adminClient
        .from('ai_provider_configs')
        .update({
          last_tested_at: new Date().toISOString(),
          last_test_status: 'failed',
          last_error: msg,
          updated_by: actorId,
        })
        .eq('id', dbRow.id);
    }
    return { ok: false, error: msg, summary: await getAdminAiConfigSummary() };
  }
}

export async function runHealthAssistantQuery(params: {
  prompt: string;
  language: 'en' | 'ne';
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  sharedContextConsent: boolean;
  sharedContextSummary?: string;
}): Promise<{
  ok: boolean;
  statusCode: number;
  classification?: AiClassification;
  reply?: string;
  references?: AiReferenceItem[];
  providerLabel?: string;
  model?: string;
  error?: string;
}> {
  // 1. Immediate deterministic emergency short-circuit (never delays through external AI calls)
  const emergencyCheck = detectEmergencySignal(`${params.prompt}\n${params.sharedContextSummary || ''}`);
  if (emergencyCheck.isEmergency) {
    const ref = buildEmergencyReferralResponse(params.language, 'NP');
    return {
      ok: true,
      statusCode: 200,
      classification: ref.classification,
      reply: ref.reply,
      references: ref.references,
      providerLabel: 'SwasthyaSetu Emergency Safety Rule',
      model: 'safety-guard',
    };
  }

  // 2. Enforce strict runtime configuration check (never simulate AI output)
  const config = await resolveRuntimeConfig();
  if (!config) {
    return {
      ok: false,
      statusCode: 503,
      error:
        params.language === 'ne'
          ? 'एआई स्वास्थ्य सहायक अझै प्रशासकद्वारा सक्रिय वा कन्फिगर गरिएको छैन। कृपया पोर्टल गाइड प्रयोग गर्नुहोस् वा प्रमाणित चिकित्सकसँग परामर्श लिनुहोस्।'
          : 'The AI Health Assistant is not currently configured or enabled by an administrator. Please use the Portal Guide for navigation or consult a verified doctor.',
    };
  }

  // 3. Enforce strict consent gate for any shared medical instructions/records
  const safeSharedContext =
    params.sharedContextConsent && params.sharedContextSummary
      ? params.sharedContextSummary.trim().slice(0, 1300)
      : undefined;

  try {
    const raw = await executeProviderCompletion(config, {
      prompt: params.prompt,
      language: params.language,
      history: params.history,
      sharedContextSummary: safeSharedContext,
    });
    const bounded = enforceSafetyOutputBoundary(raw.reply, raw.classification, params.language);
    const sanitizedRefs = raw.references
      .filter((r) => typeof r.title === 'string' && r.title.trim().length > 0)
      .map((r) => ({
        title: r.title.trim().slice(0, 140),
        url: r.url && r.url.startsWith('https://') ? r.url : undefined,
      }));

    return {
      ok: true,
      statusCode: 200,
      classification: bounded.classification,
      reply: bounded.reply,
      references: sanitizedRefs,
      providerLabel: config.label,
      model: config.model,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'External AI provider unavailable.';
    return {
      ok: false,
      statusCode: 502,
      error: `AI provider request failed cleanly: ${msg.slice(0, 220)}`,
    };
  }
}
