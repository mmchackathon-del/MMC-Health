import {
  deleteAdminAiConfig,
  getAdminAiConfigSummary,
  getPublicAiStatus,
  runHealthAssistantQuery,
  saveAdminAiConfig,
  testAdminAiConnection,
} from './aiProviders.ts';
import { createRateLimiter, verifyBearerUser } from './auth.ts';
import {
  enforceHttpMethod,
  getHeader,
  readJsonBody,
  sendJson,
  type NodeHttpRequest,
  type NodeHttpResponse,
} from './httpUtils.ts';

const checkAiRateLimit = createRateLimiter(15, 60_000);

export async function handlePublicAiStatusRequest(
  req: NodeHttpRequest,
  res: NodeHttpResponse
): Promise<void> {
  if (!enforceHttpMethod(req, res, ['GET'])) return;
  try {
    const status = await getPublicAiStatus();
    sendJson(res, 200, status, 'no-store');
  } catch {
    sendJson(res, 500, { configured: false, enabled: false, storageMode: 'unconfigured' }, 'no-store');
  }
}

export async function handleHealthAssistantRequest(
  req: NodeHttpRequest,
  res: NodeHttpResponse
): Promise<void> {
  if (!enforceHttpMethod(req, res, ['POST'])) return;

  const verified = await verifyBearerUser(getHeader(req, 'authorization'));
  if (!verified) {
    sendJson(res, 401, { error: 'Please sign in to use the AI Health Assistant.' });
    return;
  }
  if (verified.isSuspended) {
    sendJson(res, 403, { error: 'This account is suspended. Please contact support.' });
    return;
  }
  if (!checkAiRateLimit(verified.userId)) {
    sendJson(res, 429, { error: 'Rate limit exceeded. Please wait a minute before asking another question.' });
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid request payload.' });
    return;
  }

  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  const language = body.language === 'ne' ? 'ne' : 'en';
  const disclaimerAccepted = body.disclaimerAccepted === true;
  const sharedContextConsent = body.sharedContextConsent === true;
  const sharedContextSummary =
    typeof body.sharedContextSummary === 'string' ? body.sharedContextSummary.trim() : undefined;
  const rawHistory = Array.isArray(body.history) ? body.history : [];
  const history = rawHistory
    .filter(
      (item): item is { role: 'user' | 'assistant'; content: string } =>
        typeof item === 'object' &&
        item !== null &&
        ((item as { role?: unknown }).role === 'user' || (item as { role?: unknown }).role === 'assistant') &&
        typeof (item as { content?: unknown }).content === 'string'
    )
    .slice(-8)
    .map((item) => ({ role: item.role, content: item.content.slice(0, 1500) }));

  if (!disclaimerAccepted) {
    sendJson(res, 400, { error: 'Safety disclaimer confirmation is required before asking questions.' });
    return;
  }
  if (!prompt || prompt.length < 2 || prompt.length > 1500) {
    sendJson(res, 400, { error: 'Question must be between 2 and 1,500 characters.' });
    return;
  }
  if (sharedContextSummary && !sharedContextConsent) {
    sendJson(res, 400, { error: 'Explicit user consent is required before sharing any health context.' });
    return;
  }

  const result = await runHealthAssistantQuery({
    prompt,
    language,
    history,
    sharedContextConsent,
    sharedContextSummary,
  });

  if (!result.ok) {
    sendJson(res, result.statusCode, { error: result.error }, 'no-store');
    return;
  }

  sendJson(
    res,
    200,
    {
      classification: result.classification,
      reply: result.reply,
      references: result.references ?? [],
      providerLabel: result.providerLabel,
      model: result.model,
    },
    'no-store'
  );
}

export async function handleAdminAiConfigRequest(
  req: NodeHttpRequest,
  res: NodeHttpResponse
): Promise<void> {
  if (!enforceHttpMethod(req, res, ['GET', 'POST', 'DELETE'])) return;

  const verified = await verifyBearerUser(getHeader(req, 'authorization'));
  if (!verified || !verified.isAdmin) {
    sendJson(res, 403, { error: 'Administrator privileges required.' });
    return;
  }

  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET') {
    const summary = await getAdminAiConfigSummary();
    sendJson(res, 200, summary, 'no-store');
    return;
  }

  if (method === 'DELETE') {
    try {
      const summary = await deleteAdminAiConfig(verified.userId);
      sendJson(res, 200, summary, 'no-store');
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Unable to delete credentials.' });
    }
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid request payload.' });
    return;
  }

  try {
    const summary = await saveAdminAiConfig({
      actorId: verified.userId,
      provider: body.provider as 'gemini' | 'openai' | 'anthropic' | 'openai_compatible',
      label: typeof body.label === 'string' ? body.label : 'SwasthyaSetu AI Provider',
      model: typeof body.model === 'string' ? body.model : 'gemini-helium',
      endpointUrl: typeof body.endpointUrl === 'string' ? body.endpointUrl : null,
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : null,
      isEnabled: Boolean(body.isEnabled),
    });
    sendJson(res, 200, summary, 'no-store');
  } catch (err) {
    sendJson(res, 400, { error: err instanceof Error ? err.message : 'Unable to save AI configuration.' });
  }
}

export async function handleAdminAiConfigTestRequest(
  req: NodeHttpRequest,
  res: NodeHttpResponse
): Promise<void> {
  if (!enforceHttpMethod(req, res, ['POST'])) return;

  const verified = await verifyBearerUser(getHeader(req, 'authorization'));
  if (!verified || !verified.isAdmin) {
    sendJson(res, 403, { error: 'Administrator privileges required.' });
    return;
  }

  try {
    const testRes = await testAdminAiConnection(verified.userId);
    sendJson(res, testRes.ok ? 200 : 400, testRes, 'no-store');
  } catch (err) {
    sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Connection test failed.' });
  }
}
