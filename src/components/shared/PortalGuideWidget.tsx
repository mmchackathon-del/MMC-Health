import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Compass,
  Maximize2,
  Minimize2,
  PhoneCall,
  Send,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { SwasthyaSetuMark } from '../brand/SwasthyaSetuLogo';
import {
  getContextAwareGuideSuggestions,
  resolvePortalGuideQuery,
  type PortalGuideReply,
} from '../../utils/portalGuide';

interface GuideTurn {
  id: string;
  query: string;
  reply: PortalGuideReply;
}

export function PortalGuideWidget() {
  const { t, p8, language, currentPath, navigate } = useApp();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<GuideTurn[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  const contextSuggestions = useMemo(
    () => getContextAwareGuideSuggestions(currentPath, language),
    [currentPath, language]
  );

  useEffect(() => {
    const handleOpenEvent = () => setOpen(true);
    window.addEventListener('careconnect:open-portal-guide', handleOpenEvent);
    return () => window.removeEventListener('careconnect:open-portal-guide', handleOpenEvent);
  }, []);

  useEffect(() => {
    if (open && scrollRef.current) {
      if (turns.length > 0) {
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      } else {
        scrollRef.current.scrollTop = 0;
      }
    }
  }, [open, turns.length]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [open]);

  const submitQuery = (rawQuery: string) => {
    const cleaned = rawQuery.trim();
    if (!cleaned) return;
    const reply = resolvePortalGuideQuery({
      query: cleaned,
      language,
      faqItems: t.faqSection.items,
      currentPath,
    });
    setTurns((prev) => [...prev, { id: reply.id, query: cleaned, reply }]);
    setInput('');
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitQuery(input);
  };

  const handleNavigate = (route: Parameters<typeof navigate>[0]) => {
    navigate(route);
    setExpanded(false);
  };

  return (
    <>
      {!open ? (
        <div className="fixed bottom-4 right-4 z-40">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={p8.portalGuide.buttonLabel}
            className="inline-flex min-h-12 items-center gap-2 rounded-full border border-brand-strong/20 bg-brand px-4 py-2.5 text-sm font-semibold text-on-brand shadow-lg hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand cursor-pointer cc-transition"
          >
            <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{p8.portalGuide.buttonLabel}</span>
          </button>
        </div>
      ) : null}

      {open ? (
        <section
          role="dialog"
          aria-label={p8.portalGuide.title}
          aria-modal={expanded}
          className={
            expanded
              ? 'fixed inset-3 z-50 flex flex-col overflow-hidden rounded-2xl border border-border-strong bg-surface shadow-2xl sm:inset-6 md:inset-10'
              : 'fixed bottom-3 right-3 z-50 flex h-[min(560px,calc(100svh-5rem))] w-[min(390px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-border-strong bg-surface shadow-2xl sm:bottom-4 sm:right-4'
          }
        >
          {/* Header */}
          <header className="flex items-start justify-between gap-2 border-b border-border bg-surface-subtle px-4 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <SwasthyaSetuMark size={20} />
                <h2 className="truncate font-display text-base font-bold text-ink">
                  {p8.portalGuide.title}
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-ink-muted">{p8.portalGuide.subtitle}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                aria-label={expanded ? p8.portalGuide.collapseButton : p8.portalGuide.expandButton}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-secondary hover:bg-surface hover:text-ink cursor-pointer"
              >
                {expanded ? (
                  <Minimize2 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Maximize2 className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={p8.portalGuide.closeButton}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-secondary hover:bg-surface hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </header>

          {/* Non-medical boundary reminder */}
          <div className="flex items-center gap-2 border-b border-border bg-brand-soft/60 px-4 py-2 text-xs font-medium text-brand-strong">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{p8.portalGuide.notMedicalBadge}</span>
          </div>

          {/* Body */}
          <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
            {/* Welcome Card + Quick Prompts */}
            <div className="rounded-xl border border-border bg-canvas p-3.5">
              <p className="text-sm leading-relaxed text-ink-secondary">
                {p8.portalGuide.welcomeMessage}
              </p>
              <div className="mt-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  {p8.portalGuide.quickPromptsTitle}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {p8.portalGuide.quickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => submitQuery(prompt)}
                      className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-left text-xs font-medium text-ink-secondary hover:border-brand hover:text-brand cursor-pointer cc-transition"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
              {contextSuggestions.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border pt-2.5">
                  {contextSuggestions.map((link) => (
                    <button
                      key={`${link.route}-${link.label}`}
                      type="button"
                      onClick={() => handleNavigate(link.route)}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold cursor-pointer ${
                        link.tone === 'emergency'
                          ? 'bg-emergency-soft text-emergency hover:underline'
                          : 'text-brand hover:underline'
                      }`}
                    >
                      <span>{link.label}</span>
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Deterministic Conversation Turns */}
            {turns.map((turn) => (
              <div key={turn.id} className="space-y-2.5">
                <div className="ml-8 rounded-xl bg-brand px-3.5 py-2.5 text-sm text-on-brand">
                  {turn.query}
                </div>
                <div
                  className={`mr-4 rounded-xl border p-3.5 ${
                    turn.reply.matchedFrom === 'emergency_guard'
                      ? 'border-emergency/40 bg-emergency-soft/60'
                      : turn.reply.matchedFrom === 'medical_boundary'
                        ? 'border-warning/40 bg-warning-soft/70'
                        : 'border-border bg-surface-subtle'
                  }`}
                >
                  <p className="text-sm font-semibold text-ink">{turn.reply.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-secondary">{turn.reply.answer}</p>
                  {turn.reply.links.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {turn.reply.links.map((link) => (
                        <button
                          key={`${turn.id}-${link.route}-${link.label}`}
                          type="button"
                          onClick={() => handleNavigate(link.route)}
                          className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer cc-transition ${
                            link.tone === 'emergency'
                              ? 'border-emergency bg-emergency text-on-emergency hover:bg-emergency-hover'
                              : 'border-border-strong bg-surface text-brand hover:border-brand'
                          }`}
                        >
                          {link.route === '/ai-assistant' ? (
                            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : link.route === '/doctors' ? (
                            <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : link.tone === 'emergency' ? (
                            <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : null}
                          <span>{link.label}</span>
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          {/* Input & Escalation Footer */}
          <footer className="border-t border-border bg-surface p-3">
            <form onSubmit={handleFormSubmit} className="flex items-center gap-2">
              <label htmlFor="portal-guide-input" className="sr-only">
                {p8.portalGuide.inputPlaceholder}
              </label>
              <input
                id="portal-guide-input"
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={p8.portalGuide.inputPlaceholder}
                className="min-h-10 flex-1 rounded-lg border border-border-strong bg-canvas px-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25"
              />
              <button
                type="submit"
                aria-label={p8.portalGuide.sendButton}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand text-on-brand hover:bg-brand-strong cursor-pointer"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
              </button>
            </form>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium">
              <button
                type="button"
                onClick={() => handleNavigate('/contact')}
                className="text-ink-secondary hover:text-brand hover:underline cursor-pointer"
              >
                {p8.portalGuide.humanSupportLink}
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('/ai-assistant')}
                className="text-brand hover:underline cursor-pointer"
              >
                {p8.portalGuide.aiHealthShortcut}
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('/emergency')}
                className="font-semibold text-emergency hover:underline cursor-pointer"
              >
                {p8.portalGuide.emergencyLink}
              </button>
            </div>
          </footer>
        </section>
      ) : null}
    </>
  );
}
