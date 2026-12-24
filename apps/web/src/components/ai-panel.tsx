'use client';

import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { apiFetch, apiFetchStream } from '@/lib/api';
import type { EditorAction, EditorAdapter } from '@/editor/adapter';

type Mode = 'auto' | 'ask' | 'edit' | 'write' | 'review';

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: 'auto', label: 'Auto', hint: 'Pick Ask / Edit / Write / Review from your prompt' },
  { id: 'ask', label: 'Ask', hint: 'Chat only — document unchanged' },
  { id: 'edit', label: 'Edit', hint: 'Change existing document content' },
  { id: 'write', label: 'Write', hint: 'Insert new content into the document' },
  { id: 'review', label: 'Review', hint: 'Review document text and suggest improvements' },
];

/** How each provider is referred to in labels, and what its keys look like. */
const PROVIDER_NAMES: Record<string, { name: string; keyHint: string }> = {
  gemini: { name: 'Gemini', keyHint: 'AIzaSy...' },
  openai: { name: 'OpenAI', keyHint: 'sk-...' },
  anthropic: { name: 'Claude', keyHint: 'sk-ant-...' },
  'openai-compatible': { name: 'Server', keyHint: 'Leave blank if the server needs none' },
};

const EFFORTS = [
  { id: 'low', label: 'Low', hint: 'Fastest replies' },
  { id: 'medium', label: 'Medium', hint: 'Thinks more before replying' },
  { id: 'high', label: 'High', hint: 'Best for hard requests, slowest' },
] as const;
type Effort = (typeof EFFORTS)[number]['id'];
/** A personal preference, so it stays in this browser rather than in the project. */
const EFFORT_KEY = 'delayance.ai.effort';

/** Offered before the provider's own list has loaded. */
const GEMINI_MODELS = [
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-pro-preview',
  'gemini-3.1-flash-lite',
  'gemini-flash-latest',
  'gemini-2.5-flash',
  'gemini-2.5-pro',
];

interface OfficeRevision {
  type: 'office-text';
  action: 'insert' | 'replace';
  originalText: string;
  text: string;
  passage?: { paragraphs: string[]; occurrence: number };
}
function isPassage(value: unknown): value is NonNullable<OfficeRevision['passage']> {
  const row = value as { paragraphs?: unknown; occurrence?: unknown } | null | undefined;
  return (
    Array.isArray(row?.paragraphs) &&
    row.paragraphs.every((item) => typeof item === 'string') &&
    typeof row.occurrence === 'number'
  );
}

function officeRevision(value: unknown): OfficeRevision | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  return row.type === 'office-text' &&
    (row.action === 'insert' || row.action === 'replace') &&
    typeof row.originalText === 'string' &&
    typeof row.text === 'string'
    ? {
        type: 'office-text',
        action: row.action,
        originalText: row.originalText,
        text: row.text,
        ...(isPassage(row.passage) ? { passage: row.passage } : {}),
      }
    : null;
}

type ActionItem = EditorAction & { label: string };

/** The commands of an office proposal; the API validated them when it stored them. */
function officeActions(value: unknown): ActionItem[] | null {
  const row = value as { type?: unknown; items?: unknown } | null | undefined;
  return row?.type === 'office-actions' && Array.isArray(row.items)
    ? (row.items as ActionItem[])
    : null;
}

/** Whether the editor can preview and apply this proposal. */
const canApply = (proposal: Proposal) =>
  Boolean(officeRevision(proposal.ops[0]) ?? officeActions(proposal.ops[0]));

interface Chat {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

interface Proposal {
  id: string;
  chatId?: string | null;
  mode: string;
  status: string;
  answer: string | null;
  ops: unknown[];
  findings: unknown[];
  citedSourceIds?: string[];
  promptSummary: string;
  provider: string;
  model: string;
  createdAt?: string;
}

interface SourceRow {
  id: string;
  title: string;
}

function formatChatTime(iso: string) {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function IconChevron() {
  return (
    <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M3 4.5 L6 7.5 L9 4.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function IconClip() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M21 12.5V8.8a5.3 5.3 0 0 0-10.6 0v8.4a3.5 3.5 0 1 0 7 0V9.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function IconSend() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 19V5M5 12l7-7 7 7"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconHistory() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M12 7v5l3 2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function IconPlus() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function IconClose() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6 6l12 12M18 6L6 18"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function IconStop() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" />
    </svg>
  );
}

function IconSettings() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ComposerPill({
  label,
  title,
  prefix,
  open,
  onOpenChange,
  children,
}: {
  label: string;
  title?: string;
  prefix?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: Event) => {
      if (!rootRef.current?.contains(e.target as Node)) onOpenChange(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onOpenChange]);

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        className="dl-ai-pill"
        title={title}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => onOpenChange(!open)}
      >
        {prefix}
        <span className="dl-ai-pill-label">{label}</span>
        <IconChevron />
      </button>
      {open ? (
        <div className="dl-ai-menu" role="listbox">
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function AiPanel({
  projectId,
  documentId,
  initialShowSettings = false,
  editor,
  onAccepted,
  onCollapse,
}: {
  projectId: string;
  documentId: string;
  initialShowSettings?: boolean;
  editor?: EditorAdapter | null;
  onAccepted: () => void;
  onCollapse?: () => void;
}) {
  const [mode, setMode] = useState<Mode>('auto');
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  /** The request being answered, with as much of the reply as has arrived. */
  const [live, setLive] = useState<{ prompt: string; answer: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [showSettings, setShowSettings] = useState(initialShowSettings);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [settings, setSettings] = useState<{
    provider: string;
    model: string;
    policy: string;
    baseUrl?: string | null;
    supportsEffort?: boolean;
    hasApiKey?: boolean;
    hasCustomApiKey?: boolean;
    hasAccountApiKey?: boolean;
    keySource?: 'account' | 'project' | 'server' | null;
    providers?: { id: string; label: string }[];
  } | null>(null);
  const [providerModels, setProviderModels] = useState<string[]>([]);
  const [serverUrl, setServerUrl] = useState('');
  const [sources, setSources] = useState<SourceRow[]>([]);
  const [menuOpen, setMenuOpen] = useState<'mode' | 'model' | 'effort' | null>(null);
  const [effort, setEffort] = useState<Effort>('low');
  useEffect(() => {
    const saved = window.localStorage.getItem(EFFORT_KEY);
    const known = EFFORTS.find((item) => item.id === saved);
    if (known) setEffort(known.id);
  }, []);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [selectedPolicy, setSelectedPolicy] = useState<'any' | 'local_only'>('any');
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsSuccess, setSettingsSuccess] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const bootstrapped = useRef(false);
  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );
  const [inlineId, setInlineId] = useState<string | null>(null);
  /** Changes in the current preview that made no difference, by proposal. */
  const [idleActions, setIdleActions] = useState<Record<string, string[]>>({});
  const appliedIds = useRef(new Set<string>());
  const stagedProposals = useRef(new Map<string, Proposal>());
  const accepting = useRef(false);
  const decisionHandler = useRef<(event: { id: string; decision: 'accept' | 'reject' }) => void>(
    () => {},
  );
  useEffect(() => {
    setInlineId(null);
    return editor?.subscribePreview((event) => decisionHandler.current(event));
  }, [editor]);

  const loadChats = useCallback(async () => {
    const list = await apiFetch<Chat[]>(`/projects/${projectId}/documents/${documentId}/ai/chats`);
    setChats(list);
    return list;
  }, [projectId, documentId]);

  const loadProposals = useCallback(
    async (chatId: string | null) => {
      if (!chatId) {
        setProposals([]);
        return;
      }
      const list = await apiFetch<Proposal[]>(
        `/projects/${projectId}/documents/${documentId}/ai/proposals?chatId=${encodeURIComponent(chatId)}`,
      );
      setProposals(list);
    },
    [projectId, documentId],
  );

  const openChat = useCallback(
    async (chatId: string) => {
      setActiveChatId(chatId);
      setOpenTabIds((prev) => (prev.includes(chatId) ? prev : [...prev, chatId]));
      setShowHistory(false);
      setShowSettings(false);
      setError(null);
      await loadProposals(chatId);
    },
    [loadProposals],
  );

  const startNewChat = useCallback(async () => {
    const chat = await apiFetch<Chat>(`/projects/${projectId}/documents/${documentId}/ai/chats`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    await loadChats();
    setActiveChatId(chat.id);
    setOpenTabIds((prev) => [...prev.filter((id) => id !== chat.id), chat.id]);
    setProposals([]);
    setShowHistory(false);
    setShowSettings(false);
    setError(null);
  }, [projectId, documentId, loadChats]);

  const closeTab = (chatId: string, e: MouseEvent) => {
    e.stopPropagation();
    setOpenTabIds((prev) => {
      const next = prev.filter((id) => id !== chatId);
      if (activeChatId === chatId) {
        const fallback = next[next.length - 1] ?? null;
        setActiveChatId(fallback);
        void loadProposals(fallback);
      }
      return next;
    });
  };

  useEffect(() => {
    void (async () => {
      try {
        const [s, src, list] = await Promise.all([
          apiFetch<{
            provider: string;
            model: string;
            policy: string;
            baseUrl: string | null;
            hasApiKey: boolean;
            hasCustomApiKey?: boolean;
            hasAccountApiKey?: boolean;
            keySource?: 'account' | 'project' | 'server' | null;
          }>(`/projects/${projectId}/ai-settings`),
          apiFetch<SourceRow[]>(`/projects/${projectId}/sources`),
          loadChats(),
        ]);
        setSettings(s);
        setSelectedModel(s.model);
        setSelectedPolicy((s.policy as 'any' | 'local_only') || 'any');
        setSources(src);
        if (!bootstrapped.current) {
          bootstrapped.current = true;
          if (list.length) {
            const first = list[0]!;
            setActiveChatId(first.id);
            setOpenTabIds([first.id]);
            await loadProposals(first.id);
          } else {
            await startNewChat();
          }
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load AI');
      }
    })();
  }, [projectId, documentId, loadChats, loadProposals, startNewChat]);

  useEffect(() => {
    if (settings) {
      setSelectedModel(settings.model);
      setServerUrl(settings.baseUrl ?? '');
      setSelectedPolicy((settings.policy as 'any' | 'local_only') || 'any');
    }
  }, [settings]);

  const providerId = settings?.provider ?? 'gemini';
  const providerName = PROVIDER_NAMES[providerId]?.name ?? providerId;
  const ownServer = providerId === 'openai-compatible';
  const canListModels = Boolean(settings?.hasApiKey);

  useEffect(() => {
    setProviderModels([]);
    if (!canListModels) return;
    let current = true;
    void apiFetch<{ id: string }[]>(`/projects/${projectId}/ai-settings/models`)
      .then((models) => {
        if (current && Array.isArray(models)) setProviderModels(models.map((model) => model.id));
      })
      // Viewers cannot list models, and a failure leaves the model field usable.
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [projectId, providerId, canListModels, settings?.baseUrl, settings?.keySource]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [proposals, busy, live, showHistory, showSettings]);

  const stop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
  };

  const changeModel = async (model: string) => {
    if (!settings) return;

    try {
      const updated = await apiFetch<NonNullable<typeof settings>>(
        `/projects/${projectId}/ai-settings`,
        { method: 'PUT', body: JSON.stringify({ model }) },
      );
      // Whether effort applies depends on the model, so take the server's answer.
      setSettings((current) => (current ? { ...current, ...updated, model } : current));
      setSelectedModel(model);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update model');
    }
  };

  const changeProvider = async (provider: string) => {
    setSettingsSaving(true);
    setSettingsSuccess(null);
    setSettingsError(null);
    try {
      const updated = await apiFetch<NonNullable<typeof settings>>(
        `/projects/${projectId}/ai-settings`,
        { method: 'PUT', body: JSON.stringify({ provider }) },
      );
      setSettings(updated);
      setApiKeyInput('');
      setError(null);
    } catch (e) {
      setSettingsError(e instanceof Error ? e.message : 'Could not change provider');
    } finally {
      setSettingsSaving(false);
    }
  };

  const saveSettings = async (opts?: { clearApiKey?: boolean; scope?: 'account' | 'project' }) => {
    setSettingsSaving(true);
    setSettingsSuccess(null);
    setSettingsError(null);
    try {
      const payload: {
        model?: string;
        policy?: 'any' | 'local_only';
        apiKey?: string | null;
        apiKeyScope?: 'account' | 'project';
        baseUrl?: string | null;
      } = {
        model: selectedModel.trim() || undefined,
        policy: selectedPolicy,
      };
      if (ownServer && serverUrl.trim() !== (settings?.baseUrl ?? ''))
        payload.baseUrl = serverUrl.trim() || null;

      if (opts?.clearApiKey) {
        payload.apiKey = null;
        payload.apiKeyScope = opts.scope ?? 'account';
      } else if (apiKeyInput.trim()) {
        payload.apiKey = apiKeyInput.trim();
        // A custom server's key belongs to the project that names the server.
        payload.apiKeyScope = ownServer ? 'project' : 'account';
      }

      const updated = await apiFetch<NonNullable<typeof settings>>(
        `/projects/${projectId}/ai-settings`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        },
      );

      setSettings(updated);
      setSelectedModel(updated.model);
      setSelectedPolicy((updated.policy as 'any' | 'local_only') || 'any');
      setApiKeyInput('');
      setShowApiKey(false);
      setSettingsSuccess(
        opts?.clearApiKey
          ? 'Saved API key removed.'
          : payload.apiKey
            ? payload.apiKeyScope === 'account'
              ? `${providerName} API key saved for all your projects.`
              : 'Server key saved for this project.'
            : 'Settings saved successfully.',
      );
      setError(null);
    } catch (e) {
      setSettingsError(e instanceof Error ? e.message : 'Could not save AI settings');
    } finally {
      setSettingsSaving(false);
    }
  };

  const attachFile = async (file: File) => {
    const text = await file.text().catch(() => '');
    const snippet = text.slice(0, 4000);
    setInstruction((prev) => {
      const block = snippet
        ? `\n\n[Attached ${file.name}]\n${snippet}`
        : `\n\n[Attached ${file.name}]`;
      return (prev.trim() ? prev.trim() + block : block.trim()).trim();
    });
  };

  const dropProposal = (id: string) =>
    apiFetch(`/projects/${projectId}/ai/proposals/${id}/reject`, { method: 'POST', body: '{}' });

  /** Shows the changes in the document. Returns why the editor refused them, if it did. */
  const stageActions = async (
    proposal: Proposal,
    items: ActionItem[],
    handle: string,
  ): Promise<string[]> => {
    if (!editor) throw new Error('Wait for the document editor to load.');
    const { changed, errors } = await editor.previewActions({
      id: proposal.id,
      handle,
      actions: items.map(({ command, params, where, at }) => ({
        command,
        params,
        where,
        ...(at ? { at } : {}),
      })),
    });
    if (errors.length) return errors;
    if (!changed.includes(true)) {
      await dropProposal(proposal.id);
      await loadProposals(proposal.chatId ?? activeChatId);
      throw new Error(
        'Nothing changed: the document already looks that way, or the change does not apply there.',
      );
    }
    setIdleActions((current) => ({
      ...current,
      [proposal.id]: items.filter((_, index) => !changed[index]).map((item) => item.label),
    }));
    stagedProposals.current.set(proposal.id, proposal);
    setInlineId(proposal.id);
    return [];
  };

  const run = async () => {
    const prompt = instruction.trim();
    if (!prompt || busy || inlineId) return;
    setBusy(true);
    setError(null);
    const ac = new AbortController();
    abortRef.current = ac;

    let answered = false;
    try {
      let chatId = activeChatId;
      if (!chatId) {
        const chat = await apiFetch<Chat>(
          `/projects/${projectId}/documents/${documentId}/ai/chats`,
          { method: 'POST', body: JSON.stringify({}), signal: ac.signal },
        );
        chatId = chat.id;
        setActiveChatId(chat.id);
        setOpenTabIds((prev) => [...prev.filter((id) => id !== chat.id), chat.id]);
      }

      if (!editor) throw new Error('Wait for the document editor to load.');
      setLive({ prompt, answer: '' });
      setInstruction('');
      await editor.save();
      // Capture before generation, including a collapsed caret for Write.
      const selection = mode === 'ask' || mode === 'review' ? null : await editor.getSelection();
      if (mode === 'write' && selection && !selection.isCollapsed) {
        throw new Error(
          'Place the cursor without selecting text for Write, or choose Edit to replace the selection.',
        );
      }
      const ask = (correction?: { proposalId: string; errors: string[] }) =>
        apiFetchStream<{
          chatId: string;
          proposal: Proposal;
          externalProviderWarning: string | null;
          contextNotice?: string | null;
        }>(
          `/projects/${projectId}/documents/${documentId}/office/ai`,
          {
            method: 'POST',
            signal: ac.signal,
            body: JSON.stringify({
              instruction: prompt,
              mode,
              chatId,
              selectedText: selection?.text ?? '',
              ...(settings?.supportsEffort ? { effort } : {}),
              ...(correction ? { correction } : {}),
            }),
          },
          (event) =>
            setLive((current) =>
              current
                ? {
                    prompt,
                    answer: event.type === 'reset' ? '' : current.answer + (event.text ?? ''),
                  }
                : current,
            ),
        );
      let result = await ask();
      const actions = officeActions(result.proposal?.ops[0]);
      if (actions && selection) {
        const errors = await stageActions(result.proposal, actions, selection.handle);
        if (errors.length) {
          // Wordcraft knows its settings best, so the AI gets its complaint and one more try.
          setLive({ prompt, answer: '' });
          result = await ask({
            proposalId: result.proposal.id,
            errors: errors.slice(0, 50).map((error) => error.slice(0, 500)),
          });
          const corrected = officeActions(result.proposal?.ops[0]);
          const left = corrected
            ? await stageActions(result.proposal, corrected, selection.handle)
            : [];
          if (left.length) {
            await dropProposal(result.proposal.id);
            await loadProposals(result.chatId);
            throw new Error(`The editor could not make that change. ${left[0]}`);
          }
        }
      }
      answered = true;
      setWarning(result.contextNotice ?? result.externalProviderWarning);
      setActiveChatId(result.chatId);
      await Promise.all([loadChats(), loadProposals(result.chatId)]);
      setLive(null);
      const revision = officeRevision(result.proposal?.ops[0]);
      if (
        revision &&
        selection &&
        result.proposal.status === 'pending' &&
        (result.proposal.mode === 'write' || result.proposal.mode === 'edit')
      ) {
        const target = revision.passage ? await editor.selectPassage(revision.passage) : selection;
        await editor.previewProposal({
          id: result.proposal.id,
          handle: target.handle,
          action: revision.action,
          text: revision.text,
        });
        stagedProposals.current.set(result.proposal.id, result.proposal);
        setInlineId(result.proposal.id);
      }
    } catch (e) {
      if (e instanceof Error && (e.name === 'AbortError' || e.message.includes('abort'))) {
        setError('Stopped');
      } else {
        setError(e instanceof Error ? e.message : 'AI request failed');
      }
      // An unanswered prompt goes back in the box, unless something new was typed meanwhile.
      if (!answered) setInstruction((current) => current || prompt);
    } finally {
      abortRef.current = null;
      setLive(null);
      setBusy(false);
    }
  };

  const accept = async (id: string) => {
    if (busy || accepting.current) return;
    accepting.current = true;
    setBusy(true);
    setError(null);
    try {
      const proposal = stagedProposals.current.get(id) ?? proposals.find((item) => item.id === id);
      if (!proposal || !canApply(proposal))
        throw new Error(
          'This proposal cannot modify the office document. Generate a new Edit or Write proposal.',
        );
      if (!editor) throw new Error('Wait for the document editor to load.');
      const body = JSON.stringify({ accessToken: editor.getSessionToken() });
      if (!appliedIds.current.has(id)) {
        if (inlineId !== id)
          throw new Error('Preview this proposal in the document before accepting.');
        await apiFetch(`/projects/${projectId}/ai/proposals/${id}/office-accept`, {
          method: 'POST',
          body,
        });
        await editor.commitPreview(id);
        appliedIds.current.add(id);
        setInlineId(null);
      }
      await editor.save();
      // Retry completion while the saved DOCX snapshot becomes available.
      // Retry verification, never the paste, while the immutable file version arrives.
      for (let attempt = 0; ; attempt++) {
        try {
          await apiFetch(`/projects/${projectId}/ai/proposals/${id}/office-complete`, {
            method: 'POST',
            body,
          });
          break;
        } catch (cause) {
          const pendingSave =
            cause instanceof Error &&
            (cause.message === 'The editor has not saved the change yet.' ||
              cause.message === 'The saved document does not contain the proposed text yet.');
          if (!pendingSave || attempt >= 20) throw cause;
          await new Promise<void>((resolve) => window.setTimeout(resolve, 1000));
        }
      }
      stagedProposals.current.delete(id);
      await loadProposals(activeChatId);
      onAccepted();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not apply proposal';
      setError(
        appliedIds.current.has(id)
          ? `The text is in your document, but the change is not confirmed as saved. ${message} Choose Retry saving; the text will not be inserted again.`
          : message,
      );
    } finally {
      accepting.current = false;
      setBusy(false);
    }
  };

  const reject = async (id: string) => {
    if (busy || accepting.current) return;
    if (appliedIds.current.has(id)) {
      setError('This text was already inserted. Retry saving to finish.');
      return;
    }
    accepting.current = true;
    setBusy(true);
    setError(null);
    try {
      if (inlineId === id && editor) {
        await editor.discardPreview(id);
        setInlineId(null);
      }
      await apiFetch(`/projects/${projectId}/ai/proposals/${id}/reject`, {
        method: 'POST',
        body: '{}',
      });
      stagedProposals.current.delete(id);
      await loadProposals(activeChatId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not discard proposal');
    } finally {
      accepting.current = false;
      setBusy(false);
    }
  };

  const previewProposal = async (proposal: Proposal) => {
    if (!editor || busy || inlineId) return;
    try {
      setError(null);
      const actions = officeActions(proposal.ops[0]);
      if (actions) {
        const errors = await stageActions(proposal, actions, (await editor.getSelection()).handle);
        if (errors.length) throw new Error(`The editor could not make that change. ${errors[0]}`);
        return;
      }
      const revision = officeRevision(proposal.ops[0]);
      if (!revision) return;
      const selection = revision.passage
        ? await editor.selectPassage(revision.passage)
        : await editor.getSelection();
      if (
        revision.action === 'replace' &&
        !revision.passage &&
        selection.text !== revision.originalText
      )
        throw new Error('Select the original text before previewing this edit.');
      await editor.previewProposal({
        id: proposal.id,
        handle: selection.handle,
        action: revision.action,
        text: revision.text,
      });
      stagedProposals.current.set(proposal.id, proposal);
      setInlineId(proposal.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not preview proposal');
    }
  };
  decisionHandler.current = (event) => {
    if (event.id !== inlineId) return;
    void (event.decision === 'accept' ? accept(event.id) : reject(event.id)).catch(
      (cause: unknown) =>
        setError(cause instanceof Error ? cause.message : 'Could not resolve preview'),
    );
  };

  const archiveChat = async (chatId: string, e: MouseEvent) => {
    e.stopPropagation();
    await apiFetch(`/projects/${projectId}/ai/chats/${chatId}`, {
      method: 'PATCH',
      body: JSON.stringify({ archive: true }),
    });
    const list = await loadChats();
    setOpenTabIds((prev) => prev.filter((id) => id !== chatId));
    if (activeChatId === chatId) {
      const next = list[0]?.id ?? null;
      setActiveChatId(next);
      if (next) {
        setOpenTabIds((prev) => (prev.includes(next) ? prev : [...prev, next]));
        await loadProposals(next);
      } else {
        setProposals([]);
        await startNewChat();
      }
    }
  };

  const testConnection = async () => {
    setSettingsSaving(true);
    setSettingsError(null);
    setSettingsSuccess(null);
    try {
      const result = await apiFetch<{ model: string }>(`/projects/${projectId}/ai-settings/test`, {
        method: 'POST',
        body: '{}',
      });
      setSettingsSuccess(`${providerName} connection works with ${result.model}.`);
    } catch (cause) {
      setSettingsError(cause instanceof Error ? cause.message : 'AI connection failed');
    } finally {
      setSettingsSaving(false);
    }
  };

  const activeMode = MODES.find((m) => m.id === mode) ?? MODES[0]!;
  const activeChat = chats.find((c) => c.id === activeChatId);
  const openTabs = openTabIds
    .map((id) => chats.find((c) => c.id === id))
    .filter((c): c is Chat => Boolean(c));
  const knownModels = providerModels.length
    ? providerModels
    : providerId === 'gemini'
      ? GEMINI_MODELS
      : [];
  const modelOptions = Array.from(
    new Set([...(settings?.model ? [settings.model] : []), ...knownModels]),
  );

  return (
    <div className="dl-ai-panel">
      <header className="dl-ai-header">
        <div className="dl-ai-header-title">
          <span className="dl-ai-header-mark" aria-hidden="true" />
          <div>
            <h2>{showSettings ? 'AI Settings' : 'Assistant'}</h2>
            <p>{showSettings ? 'Choose the AI provider, key and model' : activeMode.hint}</p>
          </div>
        </div>
        <div className="dl-ai-header-actions">
          <button
            type="button"
            className={`dl-ai-icon-btn ${showHistory ? 'is-active' : ''}`}
            onClick={() => {
              setShowHistory((v) => !v);
              setShowSettings(false);
            }}
            title="Chat history"
            aria-label="Chat history"
            aria-pressed={showHistory}
          >
            <IconHistory />
          </button>
          <button
            type="button"
            className="dl-ai-icon-btn"
            onClick={() => void startNewChat()}
            title="New chat"
            aria-label="New chat"
          >
            <IconPlus />
          </button>
          <button
            type="button"
            className={`dl-ai-icon-btn ${showSettings ? 'is-active' : ''}`}
            onClick={() => {
              setShowSettings((v) => !v);
              setShowHistory(false);
              setSettingsSuccess(null);
              setSettingsError(null);
            }}
            title="AI settings"
            aria-label="AI settings"
            aria-pressed={showSettings}
          >
            <IconSettings />
          </button>
          {onCollapse ? (
            <button
              type="button"
              className="dl-ai-icon-btn"
              onClick={onCollapse}
              title="Hide AI panel"
              aria-label="Hide AI panel"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect
                  x="3.5"
                  y="4.5"
                  width="17"
                  height="15"
                  rx="1.5"
                  stroke="currentColor"
                  strokeWidth="1.6"
                />
                <path d="M15 4.5v15" stroke="currentColor" strokeWidth="1.6" />
                <path
                  d="M17.8 9.5l1.7 2.5-1.7 2.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          ) : null}
        </div>
      </header>

      {!showSettings && !showHistory && openTabs.length > 0 ? (
        <div className="dl-ai-tabs" role="tablist" aria-label="Open chats">
          {openTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeChatId === tab.id}
              onClick={() => void openChat(tab.id)}
              className={`dl-ai-tab ${activeChatId === tab.id ? 'is-active' : ''}`}
            >
              <span className="dl-ai-tab-label">{tab.title}</span>
              <span
                role="button"
                tabIndex={0}
                className="dl-ai-tab-close"
                onClick={(e) => closeTab(tab.id, e)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') closeTab(tab.id, e as never);
                }}
                title="Close tab"
              >
                <IconClose />
              </span>
            </button>
          ))}
        </div>
      ) : null}

      {warning ? <div className="dl-ai-banner dl-ai-banner-warn">{warning}</div> : null}

      {!showSettings && !showHistory && settings && !settings.hasApiKey ? (
        <div className="dl-ai-banner dl-ai-banner-warn flex items-center justify-between">
          <span>
            {ownServer ? 'The AI server is not set up.' : `${providerName} API key is required.`}
          </span>
          <button
            type="button"
            className="dl-ai-banner-action"
            onClick={() => {
              setShowSettings(true);
              setShowHistory(false);
            }}
          >
            Configure Key
          </button>
        </div>
      ) : null}

      {showSettings ? (
        <div className="dl-ai-settings">
          <p className="dl-ai-settings-description">
            AI context: your prompt, earlier messages in this chat, saved document text, selection,
            and relevant project context are sent to the configured AI provider. Chats are visible
            only to you. Write and Edit appear as a preview in the document; accepting a preview
            saves it. Ask and Review stay in this sidebar.
          </p>
          <div className="dl-ai-settings-card">
            <div className="flex items-center justify-between">
              <span className="dl-ai-section-label" style={{ margin: 0 }}>
                Status
              </span>
              {settings?.hasApiKey ? (
                <span className="dl-ai-status-badge is-active">
                  <span className="dl-ai-status-dot" />
                  {ownServer ? 'Server Configured' : 'API Key Configured'}
                </span>
              ) : (
                <span className="dl-ai-status-badge is-warning">
                  <span className="dl-ai-status-dot" />
                  {ownServer ? 'No Server' : 'No API Key'}
                </span>
              )}
            </div>
            <p className="dl-ai-settings-description">
              {ownServer
                ? 'The project owner sets the server address and, if needed, its key.'
                : settings?.hasApiKey
                  ? settings.hasAccountApiKey
                    ? 'Your account key is active across your projects (stored encrypted).'
                    : settings.hasCustomApiKey
                      ? 'Existing project key active (stored encrypted).'
                      : 'Server default Gemini key active.'
                  : `A ${providerName} API key is required to use AI features.`}
            </p>
          </div>

          {settingsSuccess ? (
            <div className="dl-ai-banner dl-ai-banner-success" role="status">
              {settingsSuccess}
            </div>
          ) : null}
          {settingsError ? (
            <div className="dl-ai-banner dl-ai-banner-warn" role="alert">
              {settingsError}
            </div>
          ) : null}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void saveSettings();
            }}
            autoComplete="off"
            className="dl-ai-settings-form"
          >
            <div className="dl-ai-settings-field">
              <label htmlFor="ai-provider-select">Provider</label>
              <select
                id="ai-provider-select"
                value={providerId}
                disabled={settingsSaving}
                onChange={(e) => void changeProvider(e.target.value)}
                className="dl-ai-select"
              >
                {(settings?.providers ?? [{ id: 'gemini', label: 'Google Gemini' }]).map(
                  (provider) => (
                    <option key={provider.id} value={provider.id}>
                      {provider.label}
                    </option>
                  ),
                )}
              </select>
              <span className="dl-field-hint">Applies to everyone on this project.</span>
            </div>

            {ownServer ? (
              <div className="dl-ai-settings-field">
                <label htmlFor="ai-server-url">Server URL</label>
                <input
                  id="ai-server-url"
                  type="url"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="https://openrouter.ai/api/v1"
                />
                <span className="dl-field-hint">
                  Only the project owner can change this. Changing it removes the saved server key.
                </span>
              </div>
            ) : null}

            <div className="dl-ai-settings-field">
              <label htmlFor="gemini-api-key">{providerName} API Key</label>
              <span className="dl-field-hint">
                {ownServer
                  ? 'Saved to this project only. Leave blank to keep the saved key.'
                  : 'Saved to your account for all your projects, including after browser restarts. Leave blank to keep the saved key.'}
              </span>
              <div className="dl-ai-settings-input-row">
                <input
                  id="gemini-api-key"
                  type="text"
                  className={showApiKey ? undefined : 'dl-ai-key-masked'}
                  name="gemini-api-token"
                  data-1p-ignore="true"
                  data-lpignore="true"
                  data-bwignore="true"
                  value={apiKeyInput}
                  onChange={(e) => {
                    setApiKeyInput(e.target.value);
                  }}
                  placeholder={
                    settings?.hasAccountApiKey || settings?.hasCustomApiKey
                      ? 'Key saved — leave blank to keep it'
                      : PROVIDER_NAMES[providerId]?.keyHint
                  }
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                />
                <button
                  type="button"
                  className="dl-ai-btn"
                  onClick={() => setShowApiKey((v) => !v)}
                  aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                  aria-pressed={showApiKey}
                  aria-controls="gemini-api-key"
                  title={showApiKey ? 'Hide key' : 'Show key'}
                >
                  {showApiKey ? 'Hide' : 'Show'}
                </button>
              </div>
              {settings?.hasAccountApiKey ? (
                <button
                  type="button"
                  className="text-xs text-[var(--dl-muted)] underline hover:text-[var(--dl-fg)]"
                  onClick={() => void saveSettings({ clearApiKey: true, scope: 'account' })}
                  disabled={settingsSaving}
                >
                  Remove my account key
                </button>
              ) : null}
              {settings?.hasCustomApiKey ? (
                <div>
                  <button
                    type="button"
                    className="text-xs text-[var(--dl-muted)] underline hover:text-[var(--dl-fg)]"
                    onClick={() => void saveSettings({ clearApiKey: true, scope: 'project' })}
                    disabled={settingsSaving}
                  >
                    Remove existing project key
                  </button>
                </div>
              ) : null}
            </div>

            <div className="dl-ai-settings-field">
              <label htmlFor="gemini-model-select">Model</label>
              <select
                id="gemini-model-select"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="dl-ai-select"
              >
                {knownModels.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
                {!knownModels.includes(selectedModel) ? (
                  <option value={selectedModel}>{selectedModel || 'Choose a model'}</option>
                ) : null}
              </select>
            </div>

            <div className="dl-ai-settings-field">
              <label htmlFor="gemini-custom-model">Custom model ID</label>
              <input
                id="gemini-custom-model"
                value={selectedModel}
                onChange={(event) => setSelectedModel(event.target.value)}
                placeholder={providerId === 'gemini' ? 'gemini-3.8-flash' : 'Model ID'}
              />
              <span className="dl-field-hint">
                Use the exact text model ID from the provider. Save settings before testing.
              </span>
            </div>

            <div className="dl-ai-settings-field">
              <label htmlFor="gemini-policy-select">Policy</label>
              <select
                id="gemini-policy-select"
                value={selectedPolicy}
                onChange={(e) => setSelectedPolicy(e.target.value as 'any' | 'local_only')}
                className="dl-ai-select"
              >
                <option value="any">Allow external AI</option>
                <option value="local_only">Local only (block external calls)</option>
              </select>
              <span className="dl-field-hint">
                If local-only, only a server on a private network address can be used.
              </span>
            </div>

            <div className="dl-ai-settings-actions">
              <button
                type="button"
                className="dl-ai-btn"
                disabled={settingsSaving}
                onClick={() => void testConnection()}
              >
                Test saved connection
              </button>
              <button
                type="button"
                className="dl-ai-btn"
                onClick={() => {
                  setShowSettings(false);
                  setSettingsSuccess(null);
                  setSettingsError(null);
                }}
              >
                Back to Chat
              </button>
              <button
                type="submit"
                className="dl-ai-btn dl-ai-btn-primary"
                disabled={settingsSaving}
              >
                {settingsSaving ? 'Saving…' : 'Save Settings'}
              </button>
            </div>
          </form>
        </div>
      ) : showHistory ? (
        <div className="dl-ai-history">
          <p className="dl-ai-section-label">All chats</p>
          {chats.length === 0 ? (
            <p className="dl-ai-empty-copy">No chats yet.</p>
          ) : (
            <ul className="dl-ai-history-list">
              {chats.map((chat) => (
                <li key={chat.id}>
                  <button
                    type="button"
                    onClick={() => void openChat(chat.id)}
                    className={`dl-ai-history-item ${activeChatId === chat.id ? 'is-active' : ''}`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="dl-ai-history-title">{chat.title}</p>
                      <p className="dl-ai-history-meta">{formatChatTime(chat.updatedAt)}</p>
                    </div>
                    <span
                      role="button"
                      tabIndex={0}
                      className="dl-ai-history-archive"
                      onClick={(e) => void archiveChat(chat.id, e)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void archiveChat(chat.id, e as never);
                      }}
                    >
                      Archive
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div ref={listRef} className="dl-ai-thread">
          {!activeChatId || (proposals.length === 0 && !busy && !live) ? (
            <div className="dl-ai-empty">
              <p className="dl-ai-empty-title">
                {activeChat ? activeChat.title : 'Start writing with AI'}
              </p>
              <p className="dl-ai-empty-copy">
                Ask a question, edit existing text, or draft new sections. Auto chooses the right
                mode from your prompt.
              </p>
            </div>
          ) : null}

          {proposals.map((p) => (
            <div key={p.id} className="dl-ai-turn">
              <div className="dl-ai-bubble dl-ai-bubble-user">
                <span className="dl-ai-mode-tag">{p.mode}</span>
                <p>{p.promptSummary}</p>
              </div>

              <div className="dl-ai-bubble dl-ai-bubble-assistant">
                <div className="dl-ai-bubble-meta">
                  Assistant
                  {/* An answer has nothing to accept, so it is never "pending". */}
                  {p.status !== 'pending' || p.ops.length ? (
                    <span className="dl-ai-status-tag" data-status={p.status}>
                      {p.status}
                      {p.mode !== 'ask' && p.ops.length
                        ? ` · ${officeActions(p.ops[0])?.length ?? p.ops.length} op(s)`
                        : ''}
                    </span>
                  ) : null}
                </div>
                {p.answer && !officeRevision(p.ops[0]) ? (
                  <p className="dl-ai-bubble-body">{p.answer}</p>
                ) : null}
                {!p.answer && (p.mode === 'ask' || p.mode === 'auto') ? (
                  <p className="dl-ai-empty-copy">(empty reply)</p>
                ) : null}

                {officeActions(p.ops[0]) ? (
                  <ul className="dl-ai-changes" aria-label="Changes">
                    {officeActions(p.ops[0])!.map((item, index) => (
                      <li key={index}>
                        {item.label}
                        {idleActions[p.id]?.includes(item.label) ? ' — no difference' : ''}
                      </li>
                    ))}
                  </ul>
                ) : null}

                {canApply(p) && p.status === 'pending' ? (
                  <p className="dl-ai-bubble-body">
                    {inlineId === p.id
                      ? 'Preview highlighted in the document. Choose ✓ to keep it or ✕ to discard it.'
                      : appliedIds.current.has(p.id)
                        ? 'Text inserted. Retry saving to finish verification.'
                        : officeActions(p.ops[0])
                          ? 'Preview in the document to see the result before accepting.'
                          : 'Place the cursor (Write) or select the original text (Edit), then preview in the document.'}
                  </p>
                ) : null}

                {p.citedSourceIds?.length ? (
                  <div className="dl-ai-citations">
                    {p.citedSourceIds.map((id) => {
                      const title = sources.find((s) => s.id === id)?.title ?? id.slice(0, 8);
                      return (
                        <span key={id} className="dl-ai-citation">
                          {title}
                        </span>
                      );
                    })}
                  </div>
                ) : null}

                {p.status === 'pending' &&
                p.mode !== 'ask' &&
                p.mode !== 'auto' &&
                p.mode !== 'review' &&
                canApply(p) ? (
                  <div className="dl-ai-actions">
                    <button
                      type="button"
                      className="dl-ai-btn dl-ai-btn-primary"
                      disabled={busy}
                      onClick={() =>
                        void (inlineId !== p.id && !appliedIds.current.has(p.id)
                          ? previewProposal(p)
                          : accept(p.id))
                      }
                    >
                      {appliedIds.current.has(p.id)
                        ? 'Retry saving'
                        : inlineId === p.id
                          ? 'Accept preview'
                          : 'Preview in document'}
                    </button>
                    <button type="button" className="dl-ai-btn" onClick={() => void reject(p.id)}>
                      Discard
                    </button>
                  </div>
                ) : null}

                {p.status === 'accepted' && p.mode !== 'ask' && p.mode !== 'auto' ? (
                  <p className="dl-ai-applied">Applied to document</p>
                ) : null}
              </div>
            </div>
          ))}

          {live ? (
            <div className="dl-ai-turn">
              <div className="dl-ai-bubble dl-ai-bubble-user">
                <p>{live.prompt}</p>
              </div>
              {live.answer ? (
                <div className="dl-ai-bubble dl-ai-bubble-assistant">
                  <div className="dl-ai-bubble-meta">Assistant</div>
                  <p className="dl-ai-bubble-body">{live.answer}</p>
                </div>
              ) : null}
            </div>
          ) : null}

          {busy ? (
            <div className="dl-ai-typing">
              <span className="dl-ai-spinner" />
              <span>
                {accepting.current
                  ? 'Updating document…'
                  : mode === 'write' || mode === 'auto'
                    ? 'Preparing proposal…'
                    : 'Thinking…'}
              </span>
            </div>
          ) : null}
        </div>
      )}

      {!showHistory && !showSettings ? (
        <div className="dl-ai-composer-wrap">
          {inlineId ? (
            <p className="dl-ai-empty-copy">
              Accept or discard the highlighted preview before sending another prompt.
            </p>
          ) : null}
          {error ? (
            <div className="dl-ai-error-wrap">
              <p className="dl-ai-error">{error}</p>
              {error.toLowerCase().includes('gemini') || error.toLowerCase().includes('key') ? (
                <button
                  type="button"
                  className="dl-ai-error-action"
                  onClick={() => {
                    setShowSettings(true);
                    setShowHistory(false);
                  }}
                >
                  Configure Key
                </button>
              ) : null}
            </div>
          ) : null}
          <div className="dl-ai-composer">
            <textarea
              className="dl-ai-composer-input"
              rows={3}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void run();
                }
              }}
              placeholder="Ask, edit, or write… Auto picks the mode"
            />
            <div className="dl-ai-composer-bar">
              <div className="dl-ai-composer-pills">
                <ComposerPill
                  label={activeMode.label}
                  title={activeMode.hint}
                  prefix={<span className="dl-ai-pill-prefix">∞</span>}
                  open={menuOpen === 'mode'}
                  onOpenChange={(open) => setMenuOpen(open ? 'mode' : null)}
                >
                  {MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      role="option"
                      data-active={mode === m.id}
                      aria-selected={mode === m.id}
                      onClick={() => {
                        setMode(m.id);
                        setMenuOpen(null);
                      }}
                    >
                      <span className="dl-ai-menu-label">{m.label}</span>
                      <span className="dl-ai-menu-hint">{m.hint}</span>
                    </button>
                  ))}
                </ComposerPill>
                <ComposerPill
                  label={settings ? `${settings.provider}/${settings.model}` : 'Model'}
                  title="Model"
                  open={menuOpen === 'model'}
                  onOpenChange={(open) => settings && setMenuOpen(open ? 'model' : null)}
                >
                  {modelOptions.map((m) => (
                    <button
                      key={m}
                      type="button"
                      role="option"
                      data-active={settings?.model === m}
                      aria-selected={settings?.model === m}
                      onClick={() => {
                        void changeModel(m);
                        setMenuOpen(null);
                      }}
                    >
                      {settings?.provider ? `${settings.provider}/${m}` : m}
                    </button>
                  ))}
                </ComposerPill>
                {settings?.supportsEffort ? (
                  <ComposerPill
                    label={EFFORTS.find((item) => item.id === effort)!.label}
                    title="Effort"
                    open={menuOpen === 'effort'}
                    onOpenChange={(open) => setMenuOpen(open ? 'effort' : null)}
                  >
                    {EFFORTS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        data-active={effort === item.id}
                        aria-selected={effort === item.id}
                        onClick={() => {
                          setEffort(item.id);
                          window.localStorage.setItem(EFFORT_KEY, item.id);
                          setMenuOpen(null);
                        }}
                      >
                        <span className="dl-ai-menu-label">{item.label}</span>
                        <span className="dl-ai-menu-hint">{item.hint}</span>
                      </button>
                    ))}
                  </ComposerPill>
                ) : null}
              </div>
              <div className="dl-ai-composer-tools">
                <input
                  ref={fileRef}
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void attachFile(file);
                  }}
                />
                <button
                  type="button"
                  className="dl-ai-icon-btn"
                  title="Attach file"
                  onClick={() => fileRef.current?.click()}
                >
                  <IconClip />
                </button>
                {busy && accepting.current ? (
                  <span role="status" aria-label="Updating document" className="dl-ai-spinner" />
                ) : busy ? (
                  <button
                    type="button"
                    className="dl-ai-send is-stop"
                    title="Stop"
                    onClick={stop}
                    aria-label="Stop"
                  >
                    <IconStop />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="dl-ai-send"
                    title={
                      mode === 'ask'
                        ? 'Send'
                        : mode === 'auto'
                          ? 'Send (auto)'
                          : 'Generate proposal'
                    }
                    disabled={!instruction.trim() || !!inlineId}
                    onClick={() => void run()}
                    aria-label="Send"
                  >
                    <IconSend />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
