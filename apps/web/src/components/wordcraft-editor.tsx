'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  officeBrowserSessionSchema,
  wordcraftFileSchema,
  wordcraftWopiInfoSchema,
  wordcraftSaveSchema,
  wordcraftStatusSchema,
  wordcraftHostLayoutSchema,
  wordcraftLayoutSchema,
} from '@delayance/validation';
import { apiFetch } from '@/lib/api';
import { EditorLoadingShell } from '@/components/editor-loading-shell';
import { EditorLockConflictError, releaseEditorLock } from '@/editor/editor-lock';
import { WordcraftEditorAdapter } from '@/editor/wordcraft-adapter';
import { editorRegions, type WordcraftLayout } from '@/editor/workspace-layout';
import type { EditorAdapter, EditorSaveState } from '@/editor/adapter';

async function sha256(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

interface Session {
  actionUrl: string;
  wopiSource: string;
  accessToken: string;
  permission: 'read' | 'write';
}

export function WordcraftEditor({
  projectId,
  documentId,
  onAdapter,
  onRetry,
  onSaveState,
  leftWidth,
  rightWidth,
  leadWidth,
  ribbonCollapsed,
  onLayout,
  onError,
  onLockConflict,
  onSessionError,
  loadingInsets,
}: {
  /** The session was refused, for example because the document no longer exists. */
  onSessionError: () => void;
  loadingInsets?: { top: number; bottom: number; left: number; right: number };
  leftWidth: number;
  rightWidth: number;
  leadWidth: number;
  ribbonCollapsed: boolean;
  onLayout: (layout: WordcraftLayout | null) => void;
  onError: (error: string | null) => void;
  onLockConflict: (conflicted: boolean) => void;
  projectId: string;
  documentId: string;
  onRetry: () => void;
  onAdapter: (adapter: EditorAdapter | null) => void;
  onSaveState: (state: EditorSaveState) => void;
}) {
  const [session, setSession] = useState<Session | null>(null);
  const retryRef = useRef(onRetry);
  retryRef.current = onRetry;
  const sessionErrorRef = useRef(onSessionError);
  sessionErrorRef.current = onSessionError;
  const frame = useRef<HTMLIFrameElement>(null);
  const documentLoaded = useRef(false);
  const container = useRef<HTMLDivElement>(null);
  const clipId = useId().replace(/:/g, '');
  const [layout, setLayout] = useState<WordcraftLayout | null>(null);
  const sendLayout = useCallback(() => {
    if (!session || !frame.current) return;
    const css = getComputedStyle(document.documentElement);
    const color = (name: string) => {
      const value = css.getPropertyValue(name).trim();
      // Production CSS minifiers shorten colors such as #ffffff to #fff.
      return value.replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, '#$1$1$2$2$3$3');
    };
    const parsed = wordcraftHostLayoutSchema.safeParse({
      left: leftWidth,
      right: rightWidth,
      lead: leadWidth,
      collapsed: ribbonCollapsed,
      theme: {
        background: color('--dl-bg'),
        panel: color('--dl-panel'),
        text: color('--dl-fg'),
        muted: color('--dl-muted'),
        border: color('--dl-border'),
        accent: color('--dl-accent'),
      },
    });
    if (parsed.success)
      frame.current.contentWindow?.postMessage(
        JSON.stringify({ MessageId: 'Delayance_HostLayout', Values: parsed.data }),
        new URL(session.actionUrl).origin,
      );
  }, [session, leftWidth, rightWidth, leadWidth, ribbonCollapsed]);
  const sendLayoutRef = useRef(sendLayout);
  sendLayoutRef.current = sendLayout;
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [stage, setStage] = useState('Connecting to the document');

  useEffect(() => {
    sendLayout();
    const observer = new ResizeObserver(sendLayout);
    if (container.current) observer.observe(container.current);
    const themeObserver = new MutationObserver(sendLayout);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style'],
    });
    return () => {
      observer.disconnect();
      themeObserver.disconnect();
    };
  }, [sendLayout]);

  useEffect(() => {
    let active = true;
    const abort = new AbortController();
    setError(null);
    setLoaded(false);
    documentLoaded.current = false;
    onError(null);
    onLockConflict(false);
    setLayout(null);
    onLayout(null);
    onSaveState('loading');
    void apiFetch<unknown>(`/projects/${projectId}/documents/${documentId}/office/session`, {
      method: 'POST',
      signal: abort.signal,
      body: JSON.stringify({ editor: 'wordcraft' }),
    })
      .then((value) => {
        if (active) setSession(officeBrowserSessionSchema.parse(value));
      })
      .catch((cause) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Could not start Wordcraft.');
          onSaveState('error');
          sessionErrorRef.current();
        }
      });
    return () => {
      active = false;
      abort.abort();
    };
  }, [projectId, documentId, onSaveState, onLayout, onError, onLockConflict]);

  useEffect(() => {
    if (!session || !frame.current) return;
    const iframe = frame.current;
    let startupFailed = false;
    let geometryReceived = false;
    let active = true;
    let loading = false;
    let saving = false;
    let version = '';
    let hasLock = false;
    let suspended = false;
    let writable = session.permission === 'write';
    const abort = new AbortController();
    const lock = crypto.randomUUID();
    const origin = new URL(session.actionUrl).origin;
    const wopiUrl = new URL(session.wopiSource);
    wopiUrl.searchParams.set('access_token', session.accessToken);
    const contentsUrl = new URL(wopiUrl);
    contentsUrl.pathname += '/contents';
    const report = (cause: unknown) => {
      if (!active || suspended || startupFailed) return;
      if (!documentLoaded.current || !geometryReceived) {
        startupFailed = true;
        abort.abort();
        releaseLock();
      }
      const message = cause instanceof Error ? cause.message : 'Wordcraft failed.';
      setError(message);
      if (!startupFailed) onError(message);
      onSaveState('error');
    };
    const fetchWopi = async (url: URL, init: RequestInit = {}) => {
      const response = await fetch(url, { ...init, signal: init.signal ?? abort.signal });
      if (response.status === 409) {
        if (new Headers(init.headers).has('X-WOPI-Override'))
          throw new EditorLockConflictError(
            'Another editor currently holds this document’s editing lock. Close that editor and reopen this document.',
          );
        throw new Error('The saved document changed. Reopen this document before saving.');
      }
      if (!response.ok)
        throw new Error(
          `Wordcraft could not access the document (${response.status}). Reopen it to refresh the session.`,
        );
      return response;
    };
    const releaseLock = () => {
      if (!hasLock) return;
      hasLock = false;
      releaseEditorLock(wopiUrl, lock);
    };
    // Absent on older servers; an unexpected value is ignored in favour of the metadata request.
    const versionHeader = (response: Response) => {
      const parsed = wordcraftWopiInfoSchema.shape.Version.safeParse(
        response.headers.get('x-delayance-file-version'),
      );
      return parsed.success ? parsed.data : null;
    };
    const readVersion = async () =>
      wordcraftWopiInfoSchema.parse(await (await fetchWopi(wopiUrl)).json()).Version;
    /** Returns the saved version reported with the lock, when the server provides it. */
    const lockFile = async (operation: 'LOCK' | 'REFRESH_LOCK') => {
      const response = await fetchWopi(wopiUrl, {
        method: 'POST',
        signal: AbortSignal.timeout(10000),
        headers: { 'X-WOPI-Override': operation, 'X-WOPI-Lock': lock },
      });
      hasLock = true;
      if (!active || suspended || startupFailed) {
        releaseLock();
        throw new Error('Editor closed.');
      }
      return versionHeader(response);
    };
    const acquireLock = async () => {
      try {
        return await lockFile('LOCK');
      } catch (cause) {
        if (!(cause instanceof EditorLockConflictError)) throw cause;
        // A fast reload can reach LOCK before the previous iframe's release beacon is handled.
        await new Promise((resolve) => window.setTimeout(resolve, 250));
        if (!active || suspended || startupFailed) throw new Error('Editor closed.');
        return await lockFile('LOCK');
      }
    };
    const adapter = new WordcraftEditorAdapter(iframe, origin, session.accessToken, () => {
      if (active) {
        if (geometryReceived) window.clearTimeout(startup);
        documentLoaded.current = true;
        setLoaded(true);
      }
    });
    const unsubscribe = adapter.subscribe(onSaveState);
    onAdapter(adapter);
    const post = (MessageId: string, Values: Record<string, unknown>) =>
      iframe.contentWindow?.postMessage(JSON.stringify({ MessageId, Values }), origin);
    const readContents = async () => {
      const file = await fetchWopi(contentsUrl);
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!bytes.length || bytes.length > 100 * 1024 * 1024) throw new Error('Invalid DOCX size.');
      return { bytes, version: versionHeader(file) };
    };
    const prepareDocument = async () => {
      const first = await readContents();
      if (first.version) return { bytes: first.bytes, version: first.version };
      // Older servers: the version ends with the SHA-256 of its file, which shows whether the
      // bytes already read belong to it. Download again only when they do not.
      const current = await readVersion();
      if (current.endsWith(`:${await sha256(first.bytes)}`))
        return { bytes: first.bytes, version: current };
      return { bytes: (await readContents()).bytes, version: current };
    };
    // Read ahead while WASM starts, but wait for the validated editor handshake before locking.
    let preparedDocument: ReturnType<typeof prepareDocument> | undefined;
    const prepare = () => (preparedDocument ??= prepareDocument());
    const load = async () => {
      if (loading) return;
      loading = true;
      const prepared = await prepare();
      if (!active || suspended) return;
      let bytes = prepared.bytes;
      version = prepared.version;
      if (writable) {
        let locked: string | null = null;
        try {
          locked = await acquireLock();
        } catch (cause) {
          if (!(cause instanceof EditorLockConflictError)) throw cause;
          writable = false;
          if (active) onLockConflict(true);
        }
        // A save during startup must not leave the editor working from a stale prefetched file.
        const current = locked ?? (await readVersion());
        if (current !== version) {
          const latest = await readContents();
          bytes = latest.bytes;
          version = latest.version ?? current;
        }
      }
      if (active && !suspended)
        iframe.contentWindow?.postMessage(
          { MessageId: 'Delayance_LoadDocument', bytes, writable },
          origin,
        );
    };
    const save = async (id: number, bytes: Uint8Array) => {
      if (saving || !writable || suspended) {
        post('Delayance_SaveResult', { id, success: false });
        return;
      }
      saving = true;
      onSaveState('saving');
      try {
        await lockFile('REFRESH_LOCK');
        const response = await fetchWopi(contentsUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-WOPI-Lock': lock,
            'X-Delayance-File-Version': version,
          },
          body: new Uint8Array(bytes).buffer,
        });
        const result = wordcraftSaveSchema.parse(await response.json());
        version = `${result.version}:${await sha256(bytes)}`;
        if (active) {
          setError(null);
          onError(null);
          post('Delayance_SaveResult', { id, success: true });
        }
      } catch (cause) {
        post('Delayance_SaveResult', { id, success: false });
        report(cause);
      } finally {
        saving = false;
      }
    };
    const handler = (event: MessageEvent) => {
      if (
        startupFailed ||
        suspended ||
        event.origin !== origin ||
        event.source !== iframe.contentWindow
      )
        return;
      if (
        !documentLoaded.current &&
        event.data &&
        typeof event.data === 'object' &&
        event.data.MessageId === 'Delayance_StartupError'
      ) {
        report(new Error('Wordcraft could not start. Retry or rebuild the editor assets.'));
        return;
      }
      adapter.handleMessage(event);
      const file = wordcraftFileSchema.safeParse(event.data);
      if (file.success) {
        void save(file.data.Values.id, file.data.Values.bytes);
        return;
      }
      let data: unknown = event.data;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      if (
        !data ||
        typeof data !== 'object' ||
        !('MessageId' in data) ||
        !('Values' in data) ||
        !data.Values ||
        typeof data.Values !== 'object'
      )
        return;
      const geometry = wordcraftLayoutSchema.safeParse(data);
      if (geometry.success) {
        geometryReceived = true;
        if (documentLoaded.current) window.clearTimeout(startup);
        setLayout(geometry.data.Values);
        onLayout(geometry.data.Values);
      }
      const status = wordcraftStatusSchema.safeParse(data);
      if (status.success && status.data.Values.Status === 'Frame_Ready') {
        if (status.data.Values.embeddedLayout !== 1) {
          report(
            new Error(
              'Wordcraft needs rebuilding for the integrated workspace. Run pnpm wordcraft:build, then reopen the document.',
            ),
          );
          return;
        }
        setStage('Opening the document');
        sendLayoutRef.current();
        void load().catch(report);
      }
      if (data.MessageId === 'Delayance_Error')
        report(
          new Error(
            'Wordcraft could not open this document. Reopen it or download the saved DOCX.',
          ),
        );
    };
    const dismissPopups = (event: PointerEvent) => {
      if (event.target !== frame.current) post('Delayance_DismissPopups', {});
    };
    const hide = () => {
      suspended = true;
      releaseLock();
    };
    const show = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      if (startupFailed) {
        // The failed startup aborted this session's requests and released its lock. A restored
        // page cannot reuse that state, so replace it with a fresh editor and session.
        retryRef.current();
        return;
      }
      suspended = false;
      if (!documentLoaded.current) {
        loading = false;
        preparedDocument = undefined;
        setError(null);
        post('Host_PostmessageReady', {});
      } else if (writable) {
        void (async () => {
          const current = (await lockFile('LOCK')) ?? (await readVersion());
          if (current !== version) {
            releaseLock();
            throw new Error(
              'The saved document changed while you were away. Reopen this document before saving.',
            );
          }
        })().catch(report);
      }
    };
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', show);
    window.addEventListener('pointerdown', dismissPopups, true);
    window.addEventListener('message', handler);
    const refresh = window.setInterval(
      () => {
        if (hasLock && !suspended) void lockFile('REFRESH_LOCK').catch(report);
      },
      5 * 60 * 1000,
    );
    const startup = window.setTimeout(() => {
      if (!documentLoaded.current || !geometryReceived)
        report(
          new Error(
            'Wordcraft has not loaded. Run pnpm wordcraft:build, then reopen the document.',
          ),
        );
    }, 90000);
    const checkLauncher = () => {
      // Same-origin error pages are inspectable. Cross-origin launchers report through the
      // validated handshake or startup error message, with the timeout as a fallback.
      const page = iframe.contentDocument;
      if (!page || page.URL === 'about:blank') return;
      const navigation = page.defaultView?.performance.getEntriesByType('navigation')[0] as
        PerformanceNavigationTiming | undefined;
      const status = navigation?.responseStatus;
      if (
        (status !== undefined && status >= 400) ||
        (status === undefined && !page.getElementById('wordcraft_canvas'))
      ) {
        report(new Error('Wordcraft is not built. Run pnpm wordcraft:build, then retry.'));
      }
    };
    iframe.addEventListener('load', checkLauncher);
    // Register handlers before navigation: the WASM app announces readiness after it starts.
    const url = new URL(session.actionUrl);
    url.searchParams.set('delayance', '1');
    url.searchParams.set('webgl', '1');
    setStage('Starting the editor');
    void prepare().catch(report);
    iframe.src = url.toString();
    return () => {
      active = false;
      abort.abort();
      window.clearInterval(refresh);
      window.clearTimeout(startup);
      iframe.removeEventListener('load', checkLauncher);
      window.removeEventListener('message', handler);
      window.removeEventListener('pointerdown', dismissPopups, true);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', show);
      releaseLock();
      unsubscribe();
      adapter.dispose();
      onAdapter(null);
    };
  }, [session, onAdapter, onSaveState, onLayout, onError, onLockConflict]);

  return (
    <div ref={container} className="pointer-events-none absolute inset-0 z-20">
      <svg width="0" height="0" aria-hidden="true" className="absolute">
        <defs>
          <clipPath id={clipId} clipPathUnits="objectBoundingBox">
            {layout ? (
              editorRegions(layout).map((rect, index) => (
                <rect
                  key={index}
                  x={rect.x / layout.width}
                  y={rect.y / layout.height}
                  width={rect.width / layout.width}
                  height={rect.height / layout.height}
                />
              ))
            ) : (
              <rect width="1" height="1" />
            )}
          </clipPath>
        </defs>
      </svg>
      {error && (!loaded || !layout) ? (
        <div
          role="alert"
          style={loadingInsets}
          className="pointer-events-auto absolute inset-0 z-30 border-b border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800"
        >
          <p>{error}</p>
          <button type="button" className="dl-topbar-btn mt-2" onClick={onRetry}>
            Retry opening
          </button>
        </div>
      ) : null}
      {(!loaded || !layout) && !error ? (
        <EditorLoadingShell insets={loadingInsets} stage={stage} />
      ) : null}
      <iframe
        ref={frame}
        title="Wordcraft"
        inert={!loaded || !layout}
        className="pointer-events-auto absolute inset-0 h-full w-full border-0"
        style={{
          colorScheme: 'light',
          clipPath: `url(#${clipId})`,
          visibility: !loaded || !layout ? 'hidden' : undefined,
        }}
        allow="clipboard-read; clipboard-write"
      />
    </div>
  );
}
