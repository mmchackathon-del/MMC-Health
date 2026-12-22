import { isSupabaseConfigured, supabase } from './supabase';
import type { ServiceResult } from './authService';
import type {
  AiClassification,
  AiConversationRecord,
  AiMessageRecord,
  AiReferenceItem,
  AiStatusResponse,
} from '../types/database';

function isSchemaPendingError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const msg = (err.message ?? '').toLowerCase();
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

async function getBearerHeader(): Promise<Record<string, string>> {
  if (!supabase) return {};
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function fetchAiProviderStatus(): Promise<ServiceResult<AiStatusResponse>> {
  try {
    const res = await fetch('/api/ai/status', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const data = (await res.json()) as AiStatusResponse;
    if (!res.ok) {
      return {
        ok: false,
        code: 'network',
        error: data.notice || 'Unable to inspect AI provider status.',
      };
    }
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      code: 'network',
      error: 'Network error while checking server AI status.',
    };
  }
}

export async function fetchUserAiConversations(
  userId: string
): Promise<ServiceResult<AiConversationRecord[]>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: true, data: [] };
  }
  const { data, error } = await supabase
    .from('ai_conversations')
    .select('*')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(25);

  if (error) {
    if (isSchemaPendingError(error)) {
      return { ok: false, code: 'schema_pending', data: [], error: 'Phase 8 SQL migration pending.' };
    }
    return { ok: false, code: 'network', data: [], error: error.message };
  }
  return { ok: true, data: (data ?? []) as AiConversationRecord[] };
}

export async function createAiConversation(params: {
  userId: string;
  title: string;
  language: 'en' | 'ne';
}): Promise<ServiceResult<AiConversationRecord>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: 'Supabase not configured.' };
  }
  const { data, error } = await supabase
    .from('ai_conversations')
    .insert({
      user_id: params.userId,
      title: params.title.trim().slice(0, 140) || 'Health Education Chat',
      language: params.language,
      disclaimer_accepted_at: new Date().toISOString(),
    })
    .select()
    .single();

  if (error || !data) {
    return {
      ok: false,
      code: isSchemaPendingError(error) ? 'schema_pending' : 'network',
      error: error?.message ?? 'Unable to create conversation.',
    };
  }
  return { ok: true, data: data as AiConversationRecord };
}

export async function fetchAiMessages(
  conversationId: string
): Promise<ServiceResult<AiMessageRecord[]>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: true, data: [] };
  }
  const { data, error } = await supabase
    .from('ai_messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true });

  if (error) {
    return {
      ok: false,
      code: isSchemaPendingError(error) ? 'schema_pending' : 'network',
      data: [],
      error: error.message,
    };
  }
  return { ok: true, data: (data ?? []) as AiMessageRecord[] };
}

export async function deleteAiConversation(conversationId: string): Promise<ServiceResult<null>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: true, data: null };
  }
  const { error } = await supabase.from('ai_conversations').delete().eq('id', conversationId);
  if (error) {
    return { ok: false, code: 'network', error: error.message };
  }
  return { ok: true, data: null };
}

export async function fetchOptionalUserContextSnippets(userId: string): Promise<{
  prescriptions: Array<{ id: string; medicineName: string; instructions: string }>;
  documents: Array<{ id: string; title: string }>;
}> {
  if (!isSupabaseConfigured || !supabase) {
    return { prescriptions: [], documents: [] };
  }
  try {
    const [rxRes, docRes] = await Promise.all([
      supabase
        .from('prescriptions')
        .select('id, medicine_name, instructions')
        .eq('patient_id', userId)
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(8),
      supabase
        .from('medical_records')
        .select('id, title')
        .eq('patient_id', userId)
        .order('created_at', { ascending: false })
        .limit(8),
    ]);

    return {
      prescriptions: Array.isArray(rxRes.data)
        ? rxRes.data.map((r) => ({
            id: String((r as { id: string }).id),
            medicineName: String((r as { medicine_name?: string }).medicine_name || ''),
            instructions: String((r as { instructions?: string }).instructions || ''),
          }))
        : [],
      documents: Array.isArray(docRes.data)
        ? docRes.data.map((d) => ({
            id: String((d as { id: string }).id),
            title: String((d as { title?: string }).title || ''),
          }))
        : [],
    };
  } catch {
    return { prescriptions: [], documents: [] };
  }
}

export async function sendHealthAssistantPrompt(params: {
  userId: string;
  conversationId: string | null;
  prompt: string;
  language: 'en' | 'ne';
  disclaimerAccepted: boolean;
  sharedContextConsent: boolean;
  sharedContextSummary?: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<
  ServiceResult<{
    classification: AiClassification;
    reply: string;
    references: AiReferenceItem[];
    providerLabel?: string;
    model?: string;
    conversationId: string | null;
  }>
> {
  const headers = await getBearerHeader();
  if (!headers.Authorization) {
    return { ok: false, code: 'unauthorized', error: 'Please sign in to ask the AI Health Assistant.' };
  }

  try {
    const response = await fetch('/api/ai/health-assistant', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({
        prompt: params.prompt,
        language: params.language,
        disclaimerAccepted: params.disclaimerAccepted,
        sharedContextConsent: params.sharedContextConsent,
        sharedContextSummary: params.sharedContextConsent ? params.sharedContextSummary : undefined,
        history: params.history,
      }),
    });

    const data = (await response.json()) as {
      error?: string;
      classification?: AiClassification;
      reply?: string;
      references?: AiReferenceItem[];
      providerLabel?: string;
      model?: string;
    };

    if (!response.ok || !data.reply) {
      return {
        ok: false,
        code: response.status === 401 || response.status === 403 ? 'unauthorized' : 'network',
        error: data.error || 'AI Health Assistant could not process the request.',
      };
    }

    const classification = data.classification ?? 'general_health_info';
    const references = Array.isArray(data.references) ? data.references : [];

    let savedConversationId = params.conversationId;
    if (isSupabaseConfigured && supabase) {
      if (!savedConversationId) {
        const created = await createAiConversation({
          userId: params.userId,
          title: params.prompt.trim().slice(0, 72),
          language: params.language,
        });
        if (created.ok && created.data) {
          savedConversationId = created.data.id;
        }
      }

      if (savedConversationId) {
        await supabase.from('ai_messages').insert([
          {
            conversation_id: savedConversationId,
            user_id: params.userId,
            role: 'user',
            content: params.prompt,
            classification: 'general_health_info',
            sources: [],
            shared_context_consent: params.sharedContextConsent,
            shared_context_summary: params.sharedContextConsent
              ? (params.sharedContextSummary ?? '').slice(0, 1300)
              : null,
          },
          {
            conversation_id: savedConversationId,
            user_id: params.userId,
            role: 'assistant',
            content: data.reply,
            classification,
            sources: references,
            shared_context_consent: false,
            shared_context_summary: null,
          },
        ]);
        await supabase
          .from('ai_conversations')
          .update({ updated_at: new Date().toISOString() })
          .eq('id', savedConversationId);
      }
    }

    return {
      ok: true,
      data: {
        classification,
        reply: data.reply,
        references,
        providerLabel: data.providerLabel,
        model: data.model,
        conversationId: savedConversationId,
      },
    };
  } catch {
    return {
      ok: false,
      code: 'network',
      error: 'Unable to reach AI Health Assistant server endpoint.',
    };
  }
}
