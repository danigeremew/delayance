'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { apiDownload, apiFetch } from '@/lib/api';
import { useWorkspaceStore } from '@/lib/workspace-store';
import { BrandLogo } from '@/components/brand-logo';
import { ProjectName } from '@/components/project-name';
import { SourcesPanel } from '@/components/sources-panel';
import { HealthPanel } from '@/components/health-panel';
import { AiPanel } from '@/components/ai-panel';
import { SidebarExpandTab } from '@/components/sidebar-expand-tab';
import { SidebarResizeHandle } from '@/components/sidebar-resize-handle';
import { DocumentsList, LeftSidebarShell } from '@/components/left-sidebar';
import { WordcraftEditor } from '@/components/wordcraft-editor';
import { EDITOR_CHROME_INSETS } from '@/components/editor-loading-shell';
import { OfficeOutlinePanel } from '@/components/office-outline-panel';
import { fitWorkspacePanels, type WordcraftLayout } from '@/editor/workspace-layout';
import type { EditorAdapter, EditorCommand, EditorSaveState } from '@/editor/adapter';

/** Room the editor leaves at the start of its menu row for the logo. */
const TAB_ROW_LEAD = 46;
const TAB_ROW_HEIGHT = 64;
const RIBBON_COOKIE = 'delayance-ribbon';

function TopbarIcon({ d }: { d: string }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d={d}
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function DocumentWorkspace() {
  const { projectId, documentId } = useParams<{ projectId: string; documentId: string }>();
  const leftOpen = useWorkspaceStore((state) => state.leftOpen);
  const rightOpen = useWorkspaceStore((state) => state.rightOpen);
  const leftWidth = useWorkspaceStore((state) => state.leftWidth);
  const rightWidth = useWorkspaceStore((state) => state.rightWidth);
  const leftTab = useWorkspaceStore((state) => state.leftTab);
  const setLeftOpen = useWorkspaceStore((state) => state.setLeftOpen);
  const setRightOpen = useWorkspaceStore((state) => state.setRightOpen);
  const setLeftWidth = useWorkspaceStore((state) => state.setLeftWidth);
  const setRightWidth = useWorkspaceStore((state) => state.setRightWidth);
  const setLeftTab = useWorkspaceStore((state) => state.setLeftTab);
  const workspace = useRef<HTMLDivElement>(null);
  const [workspaceWidth, setWorkspaceWidth] = useState(0);
  const router = useRouter();
  const currentDocument = useRef(documentId);
  currentDocument.current = documentId;
  const [layoutState, setLayoutState] = useState<{
    documentId: string;
    value: WordcraftLayout | null;
  } | null>(null);
  const layout = layoutState?.documentId === documentId ? layoutState.value : null;
  const [chromeInsets, setChromeInsets] = useState(EDITOR_CHROME_INSETS);
  const setLayout = useCallback(
    (value: WordcraftLayout | null) => {
      setLayoutState({ documentId, value });
      if (value) setChromeInsets({ top: value.top, bottom: value.bottom });
    },
    [documentId],
  );
  const [ribbonCollapsed, setRibbonCollapsed] = useState(false);
  const rememberRibbon = useCallback((collapsed: boolean) => {
    setRibbonCollapsed(collapsed);
    // A cookie without an expiry lasts until the browser is closed.
    document.cookie = `${RIBBON_COOKIE}=${collapsed ? '1' : '0'}; path=/; SameSite=Lax`;
  }, []);
  useEffect(() => {
    setRibbonCollapsed(document.cookie.split('; ').includes(`${RIBBON_COOKIE}=1`));
  }, []);
  // The editor can also collapse its own toolbar (double-clicking a tab), so follow its changes.
  const reportedCollapse = useRef<boolean | undefined>(undefined);
  useEffect(() => {
    const reported = layout?.collapsed;
    const before = reportedCollapse.current;
    reportedCollapse.current = reported;
    if (reported !== undefined && before !== undefined && reported !== before)
      rememberRibbon(reported);
  }, [layout?.collapsed, rememberRibbon]);
  const panels = fitWorkspacePanels(
    workspaceWidth,
    leftOpen ? leftWidth : 0,
    rightOpen ? rightWidth : 0,
  );
  const showLeft = () => setLeftOpen(true);
  const showRight = () => {
    setRightOpen(true);
    // A window too narrow for both sidebars shows the one just asked for.
    const both = fitWorkspacePanels(workspaceWidth, leftOpen ? leftWidth : 0, rightWidth);
    if (!both.right) setLeftOpen(false);
  };
  const [docs, setDocs] = useState<{ id: string; title: string }[]>([]);
  const [editorState, setEditorState] = useState<{
    documentId: string;
    value: EditorAdapter;
  } | null>(null);
  const editor = editorState?.documentId === documentId ? editorState.value : null;
  const [commandPending, setCommandPending] = useState(false);
  const [saveStateEntry, setSaveStateEntry] = useState<{
    documentId: string;
    value: EditorSaveState;
  } | null>(null);
  const saveState = saveStateEntry?.documentId === documentId ? saveStateEntry.value : 'loading';
  const setSaveState = useCallback(
    (value: EditorSaveState) => setSaveStateEntry({ documentId, value }),
    [documentId],
  );
  const [error, setError] = useState<string | null>(null);
  const [lockConflictEntry, setLockConflictEntry] = useState<{
    documentId: string;
    value: boolean;
  } | null>(null);
  const lockConflict = lockConflictEntry?.documentId === documentId && lockConflictEntry.value;
  const setLockConflict = useCallback(
    (value: boolean) => setLockConflictEntry({ documentId, value }),
    [documentId],
  );
  const [editorGeneration, setEditorGeneration] = useState(0);
  const [editorErrorEntry, setEditorErrorEntry] = useState<{
    documentId: string;
    value: string | null;
  } | null>(null);
  const editorError = editorErrorEntry?.documentId === documentId ? editorErrorEntry.value : null;
  const setEditorError = useCallback(
    (value: string | null) => setEditorErrorEntry({ documentId, value }),
    [documentId],
  );
  useEffect(() => {
    setError(null);
    setCommandPending(false);
  }, [documentId]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWorkspaceWidth(entry.contentRect.width);
    });
    if (workspace.current) observer.observe(workspace.current);
    return () => observer.disconnect();
  }, []);
  const runCommand = (command: EditorCommand) => {
    if (!editor || commandPending) return;
    setCommandPending(true);
    void editor
      .executeCommand(command)
      .catch((cause) => {
        if (currentDocument.current === documentId)
          setError(cause instanceof Error ? cause.message : 'Editor command failed.');
      })
      .finally(() => {
        if (currentDocument.current === documentId) setCommandPending(false);
      });
  };
  const loadDocs = useCallback(async () => {
    const rows = await apiFetch<{ id: string; title: string }[]>(
      `/projects/${projectId}/documents`,
    );
    setDocs(rows);
    return rows;
  }, [projectId]);

  useEffect(() => {
    void loadDocs().catch((cause) =>
      setError(cause instanceof Error ? cause.message : 'Failed to load documents'),
    );
  }, [loadDocs]);

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // A link, history entry or sidebar row can name a document that has since been deleted. Check
  // a fresh list whenever opening one fails; the project route then picks a current document (or
  // shows the empty project), so it cannot send us back to this one.
  const leaveIfDeleted = () => {
    void loadDocs()
      .then((rows) => {
        if (
          mounted.current &&
          currentDocument.current === documentId &&
          !rows.some((row) => row.id === documentId)
        )
          router.replace(`/projects/${projectId}`);
      })
      // The editor already shows why it could not open.
      .catch(() => undefined);
  };

  const setAdapter = useCallback(
    (value: EditorAdapter | null) => setEditorState(value ? { documentId, value } : null),
    [documentId],
  );
  const beforeNavigate = async () => {
    if (layout?.blocking)
      throw new Error('Accept or discard the document preview before switching documents.');
    if (!editor || !layout?.writable) return;
    const state = editor.getSaveState();
    if (state === 'saving')
      throw new Error('Wait for the current save to finish before switching documents.');
    if (state === 'dirty' || state === 'error') await editor.save();
  };
  const download = useCallback(async () => {
    try {
      const { blob, filename } = await apiDownload(
        `/projects/${projectId}/documents/${documentId}/office/download`,
      );
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch (cause) {
      if (currentDocument.current === documentId)
        setError(cause instanceof Error ? cause.message : 'Failed to download DOCX');
    }
  }, [projectId, documentId]);

  return (
    <div className="flex h-screen flex-col bg-[var(--dl-bg)] text-[var(--dl-fg)]">
      {error || editorError ? (
        <div
          role="alert"
          className="border-b border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800"
        >
          {error ?? editorError}
        </div>
      ) : null}
      {lockConflict ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 border-b border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
        >
          <span>
            Another editor holds this document’s editing lock. Showing the last saved copy
            read-only. Close that editor, then retry editing.
          </span>
          <button
            type="button"
            className="dl-topbar-btn shrink-0"
            onClick={() => setEditorGeneration((value) => value + 1)}
          >
            Retry editing
          </button>
        </div>
      ) : null}
      <div
        ref={workspace}
        className="relative min-h-0 flex-1 overflow-hidden"
        data-testid="editor-workspace"
      >
        {layout?.blocking ? null : (
          <header
            className="dl-tabrow-bar"
            style={{ height: layout?.tabsBottom || TAB_ROW_HEIGHT }}
          >
            <BrandLogo href="/projects" className="dl-app-brand" showName={false} />
            <div className="dl-tabrow-heading">
              <div className="dl-tabrow-title">
                <ProjectName key={projectId} projectId={projectId} />
                {lockConflict || saveState !== 'dirty' ? (
                  <span className="dl-app-topbar-status">
                    {lockConflict ? 'read-only' : saveState}
                  </span>
                ) : null}
              </div>
              <div className="dl-tabrow-actions" aria-busy={commandPending}>
                <button
                  type="button"
                  className="dl-topbar-btn"
                  aria-label="Save"
                  title="Save"
                  disabled={
                    !layout?.writable ||
                    commandPending ||
                    saveState === 'saving' ||
                    saveState === 'loading'
                  }
                  onClick={() =>
                    void editor
                      ?.save()
                      .catch((cause) =>
                        setEditorError(
                          cause instanceof Error ? cause.message : 'Could not save document.',
                        ),
                      )
                  }
                >
                  <TopbarIcon d="M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6" />
                </button>
                <button
                  type="button"
                  className="dl-topbar-btn"
                  aria-label="Undo"
                  title="Undo"
                  disabled={!layout?.writable || !layout.canUndo || commandPending}
                  onClick={() => runCommand({ type: 'undo' })}
                >
                  <TopbarIcon d="M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6" />
                </button>
                <button
                  type="button"
                  className="dl-topbar-btn"
                  aria-label="Redo"
                  title="Redo"
                  disabled={!layout?.writable || !layout.canRedo || commandPending}
                  onClick={() => runCommand({ type: 'redo' })}
                >
                  <TopbarIcon d="m15 7 5 5-5 5M20 12H10a6 6 0 0 0-6 6" />
                </button>
                <button
                  type="button"
                  className="dl-topbar-btn"
                  aria-label="Search commands"
                  title="Search commands"
                  disabled={!layout || commandPending || saveState === 'loading'}
                  onClick={() => runCommand({ type: 'search-commands' })}
                >
                  <TopbarIcon d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM16 16l4 4" />
                </button>
              </div>
            </div>
          </header>
        )}
        <main aria-label="Document workspace">
          <WordcraftEditor
            key={`${projectId}:${documentId}:${editorGeneration}`}
            projectId={projectId}
            documentId={documentId}
            onRetry={() => setEditorGeneration((value) => value + 1)}
            onAdapter={setAdapter}
            onSaveState={setSaveState}
            leftWidth={panels.left}
            rightWidth={panels.right}
            onLayout={setLayout}
            leadWidth={TAB_ROW_LEAD}
            ribbonCollapsed={ribbonCollapsed}
            loadingInsets={{ ...chromeInsets, left: panels.left, right: panels.right }}
            onError={setEditorError}
            onLockConflict={setLockConflict}
            onSessionError={leaveIfDeleted}
          />
        </main>
        {panels.left > 0 ? (
          <aside
            aria-label="Document tools"
            inert={layout?.blocking}
            className="absolute left-0 flex flex-col border-r border-[var(--dl-border)] bg-[var(--dl-panel)]"
            style={{ width: panels.left, top: chromeInsets.top, bottom: chromeInsets.bottom }}
          >
            <LeftSidebarShell
              leftTab={leftTab}
              onTabChange={setLeftTab}
              onCollapse={() => setLeftOpen(false)}
            >
              {leftTab === 'documents' ? (
                <DocumentsList
                  projectId={projectId}
                  documentId={documentId}
                  docs={docs}
                  onDocumentsChange={setDocs}
                  beforeNavigate={beforeNavigate}
                />
              ) : null}
              {leftTab === 'outline' ? (
                <OfficeOutlinePanel
                  key={documentId}
                  projectId={projectId}
                  documentId={documentId}
                  editor={editor}
                />
              ) : null}
              {leftTab === 'sources' ? <SourcesPanel projectId={projectId} /> : null}
              {leftTab === 'memory' ? (
                <p className="dl-tools-empty">
                  Edit project memory from the{' '}
                  <Link href={`/projects/${projectId}`}>project hub</Link>.
                </p>
              ) : null}
              {leftTab === 'health' ? (
                <HealthPanel key={documentId} projectId={projectId} documentId={documentId} />
              ) : null}
              {leftTab === 'comments' ? (
                <div className="flex flex-col gap-3 p-3 text-sm">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--dl-muted)]">
                    Document Comments
                  </h3>
                  <p className="text-xs text-[var(--dl-muted)]">
                    Add and review inline comments inside the document.
                  </p>
                  <button
                    type="button"
                    className="rounded border border-[var(--dl-border)] bg-[var(--dl-bg)] px-3 py-1.5 text-xs hover:bg-[color-mix(in_srgb,var(--dl-fg)_6%,transparent)]"
                    onClick={() =>
                      void editor
                        ?.executeCommand({ type: 'uno', command: '.uno:InsertAnnotation' })
                        .catch((cause) =>
                          setError(
                            cause instanceof Error ? cause.message : 'Could not insert comment.',
                          ),
                        )
                    }
                  >
                    + Insert Comment at Selection
                  </button>
                </div>
              ) : null}
              {leftTab === 'layout' ? (
                <p className="dl-tools-empty">
                  Use the Layout tab above for page and paragraph settings.
                </p>
              ) : null}
              {leftTab === 'io' ? (
                <button
                  type="button"
                  className="border border-[var(--dl-border)] px-2 py-1 text-left text-sm"
                  onClick={() => void download()}
                >
                  Download DOCX
                </button>
              ) : null}
            </LeftSidebarShell>
            <SidebarResizeHandle side="left" onResize={setLeftWidth} />
          </aside>
        ) : null}
        {layout && !layout.blocking ? (
          <button
            type="button"
            className="dl-ribbon-toggle"
            aria-expanded={!ribbonCollapsed}
            aria-label={ribbonCollapsed ? 'Show toolbar' : 'Hide toolbar'}
            title={ribbonCollapsed ? 'Show toolbar' : 'Hide toolbar'}
            style={{
              top: chromeInsets.top,
              left: panels.left + (workspaceWidth - panels.left - panels.right) / 2,
            }}
            onClick={() => rememberRibbon(!ribbonCollapsed)}
          >
            <TopbarIcon d={ribbonCollapsed ? 'm6 9 6 6 6-6' : 'm6 15 6-6 6 6'} />
          </button>
        ) : null}
        {panels.left === 0 ? (
          <SidebarExpandTab
            side="left"
            label="Show tools panel"
            top={chromeInsets.top}
            disabled={layout?.blocking}
            onClick={showLeft}
          />
        ) : null}
        {panels.right === 0 ? (
          <SidebarExpandTab
            side="right"
            label="Show AI panel"
            top={chromeInsets.top}
            disabled={layout?.blocking}
            onClick={showRight}
          />
        ) : null}
        <aside
          aria-label="AI assistant"
          inert={layout?.blocking}
          className="dl-ai-sidebar absolute right-0 flex flex-col border-l border-[var(--dl-border)] bg-[var(--dl-panel)]"
          style={{
            display: panels.right > 0 ? undefined : 'none',
            width: panels.right,
            top: chromeInsets.top,
            bottom: chromeInsets.bottom,
          }}
        >
          <SidebarResizeHandle side="right" onResize={setRightWidth} />
          <AiPanel
            key={documentId}
            projectId={projectId}
            documentId={documentId}
            editor={editor}
            onCollapse={() => setRightOpen(false)}
            onAccepted={() => setError(null)}
          />
        </aside>
      </div>
    </div>
  );
}
