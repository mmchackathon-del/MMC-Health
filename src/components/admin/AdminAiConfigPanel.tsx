import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Lock,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  deleteAdminAiKeyClient,
  fetchAdminAiConfig,
  saveAdminAiConfigClient,
  testAdminAiConnectionClient,
} from '../../lib/adminService';
import type { AiProviderConfigSummary, AiProviderId } from '../../types/database';
import { Button } from '../ui/Button';

const DEFAULT_MODELS: Record<AiProviderId, string> = {
  gemini: 'gemini-helium',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
  openai_compatible: 'gpt-4o-mini',
};

export function AdminAiConfigPanel() {
  const { p8, pushToast } = useApp();
  const [summary, setSummary] = useState<AiProviderConfigSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const [provider, setProvider] = useState<AiProviderId>('gemini');
  const [label, setLabel] = useState('SwasthyaSetu AI Provider');
  const [model, setModel] = useState('gemini-helium');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [isEnabled, setIsEnabled] = useState(false);

  const load = async () => {
    setLoading(true);
    const res = await fetchAdminAiConfig();
    if (res.ok && res.data) {
      setSummary(res.data);
      setProvider(res.data.provider);
      setLabel(res.data.label);
      setModel(res.data.model);
      setEndpointUrl(res.data.endpointUrl ?? '');
      setIsEnabled(res.data.isEnabled);
    }
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const handleProviderChange = (next: AiProviderId) => {
    setProvider(next);
    setModel(DEFAULT_MODELS[next]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await saveAdminAiConfigClient({
      provider,
      label,
      model,
      endpointUrl: provider === 'openai_compatible' ? endpointUrl.trim() || null : null,
      apiKey: apiKeyInput.trim() ? apiKeyInput.trim() : null,
      isEnabled,
    });
    setSaving(false);
    if (!res.ok || !res.data) {
      pushToast({ title: res.error ?? 'Failed to save AI configuration.', tone: 'error' });
      return;
    }
    setSummary(res.data);
    setApiKeyInput('');
    pushToast({ title: 'Server AI configuration saved.', tone: 'success' });
  };

  const handleTest = async () => {
    setTesting(true);
    const res = await testAdminAiConnectionClient();
    setTesting(false);
    if (!res.ok) {
      pushToast({ title: res.error ?? 'AI connection test failed.', tone: 'error' });
    } else {
      pushToast({ title: res.data?.message ?? 'AI provider connected successfully.', tone: 'success' });
    }
    await load();
  };

  const handleDeleteKey = async () => {
    setSaving(true);
    const res = await deleteAdminAiKeyClient();
    setSaving(false);
    if (!res.ok) {
      pushToast({ title: res.error ?? 'Failed to remove key.', tone: 'error' });
      return;
    }
    if (res.data) setSummary(res.data);
    setApiKeyInput('');
    pushToast({ title: 'Stored API key deleted.', tone: 'info' });
  };

  return (
    <div className="mt-6 space-y-6">
      <div className="rounded-xl border border-border bg-surface p-5">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
          <Sparkles className="h-5 w-5 text-brand" aria-hidden="true" />
          <span>{p8.admin.aiConfigTab.title}</span>
        </h2>
        <p className="mt-1.5 text-sm text-ink-secondary">{p8.admin.aiConfigTab.subtitle}</p>
        <p className="mt-2 flex items-center gap-2 text-xs text-ink-muted">
          <Lock className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
          <span>{p8.admin.aiConfigTab.securityNote}</span>
        </p>
      </div>

      {summary && !summary.encryptionReady ? (
        <div className="flex items-start gap-3 rounded-xl border border-warning/40 bg-warning-soft p-4 text-xs text-ink">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          <span>{p8.admin.aiConfigTab.encryptionMissingNotice}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-sm text-ink-muted">
          Loading AI configuration...
        </div>
      ) : (
        <form onSubmit={(e) => void handleSave(e)} className="space-y-5 rounded-xl border border-border bg-surface p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-ink">
                {p8.admin.aiConfigTab.providerLabel}
              </label>
              <select
                value={provider}
                onChange={(e) => handleProviderChange(e.target.value as AiProviderId)}
                className="mt-1.5 min-h-10 w-full rounded-lg border border-border-strong bg-canvas px-3 text-sm text-ink"
              >
                <option value="gemini">Google Gemini (Server SDK)</option>
                <option value="openai">OpenAI (Chat Completions)</option>
                <option value="anthropic">Anthropic (Messages API)</option>
                <option value="openai_compatible">Custom HTTPS OpenAI-Compatible</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink">
                {p8.admin.aiConfigTab.displayNameLabel}
              </label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="mt-1.5 min-h-10 w-full rounded-lg border border-border-strong bg-canvas px-3 text-sm text-ink"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink">
                {p8.admin.aiConfigTab.modelLabel}
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="gemini-helium"
                className="mt-1.5 min-h-10 w-full rounded-lg border border-border-strong bg-canvas px-3 text-sm text-ink"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink">
                {p8.admin.aiConfigTab.apiKeyLabel}
              </label>
              <div className="relative mt-1.5">
                <KeyRound
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
                  aria-hidden="true"
                />
                <input
                  type="password"
                  autoComplete="new-password"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder={summary?.hasKey ? '•••••••••••• (leave blank to retain)' : 'Enter provider secret key'}
                  className="min-h-10 w-full rounded-lg border border-border-strong bg-canvas pl-9 pr-3 text-sm text-ink"
                />
              </div>
              {summary?.hasKey && summary.keyHint ? (
                <p className="mt-1 text-[11px] text-ink-muted">
                  {p8.admin.aiConfigTab.apiKeyHintSaved} {summary.keyHint} ({summary.storageMode})
                </p>
              ) : null}
            </div>
          </div>

          {provider === 'openai_compatible' ? (
            <div>
              <label className="block text-xs font-semibold text-ink">
                {p8.admin.aiConfigTab.endpointLabel}
              </label>
              <input
                type="url"
                value={endpointUrl}
                onChange={(e) => setEndpointUrl(e.target.value)}
                placeholder="https://api.example.com/v1/chat/completions"
                className="mt-1.5 min-h-10 w-full rounded-lg border border-border-strong bg-canvas px-3 text-sm text-ink"
              />
            </div>
          ) : null}

          <label className="flex items-center gap-2.5 text-sm font-medium text-ink">
            <input
              type="checkbox"
              checked={isEnabled}
              onChange={(e) => setIsEnabled(e.target.checked)}
              className="h-4 w-4 accent-brand"
            />
            <span>{p8.admin.aiConfigTab.enableToggle}</span>
          </label>

          {summary?.lastTestStatus ? (
            <div className="rounded-lg border border-border bg-canvas px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center gap-2 font-medium text-ink">
                {summary.lastTestStatus === 'passed' ? (
                  <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-warning" aria-hidden="true" />
                )}
                <span>
                  {p8.admin.aiConfigTab.lastTestLabel}: {summary.lastTestStatus}
                </span>
                {summary.lastTestedAt ? (
                  <span className="text-ink-muted">
                    ({new Date(summary.lastTestedAt).toLocaleString()})
                  </span>
                ) : null}
              </div>
              {summary.lastError ? <p className="mt-1 text-emergency">{summary.lastError}</p> : null}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button type="submit" variant="primary" size="md" disabled={saving}>
              {p8.admin.aiConfigTab.saveBtn}
            </Button>
            <Button type="button" variant="outline" size="md" disabled={testing} onClick={() => void handleTest()}>
              <Zap className="h-4 w-4" aria-hidden="true" />
              <span>{p8.admin.aiConfigTab.testBtn}</span>
            </Button>
            {summary?.hasKey ? (
              <Button
                type="button"
                variant="emergency"
                size="md"
                disabled={saving}
                onClick={() => void handleDeleteKey()}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>{p8.admin.aiConfigTab.deleteBtn}</span>
              </Button>
            ) : null}
          </div>

          <p className="border-t border-border pt-3 text-xs text-ink-muted">
            {p8.admin.aiConfigTab.envFallbackNote}
          </p>
        </form>
      )}
    </div>
  );
}
