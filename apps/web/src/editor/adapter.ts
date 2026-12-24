export type EditorSaveState = 'loading' | 'saved' | 'saving' | 'dirty' | 'error';

export interface EditorSelection {
  text: string;
  isCollapsed: boolean;
  /** Opaque editor-owned reference; callers must never interpret it. */
  handle: string;
}

export interface DocumentLocation {
  kind: 'bookmark' | 'heading' | 'paragraph' | 'table' | 'figure';
  value: string;
  occurrence?: number;
  excerpt?: string;
}

export type EditorCommand =
  | { type: 'save' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'find' }
  | { type: 'search-commands' }
  | { type: 'uno'; command: string; args?: Record<string, unknown> };

/** One Wordcraft command and where it applies, as checked by the API. */
export interface EditorAction {
  command: string;
  params: Record<string, unknown>;
  where: Record<string, unknown>;
  at?: 'before' | 'after';
}

export interface EditorAdapter {
  openDocument(): Promise<void>;
  focus(): Promise<void>;
  save(): Promise<void>;
  getSaveState(): EditorSaveState;
  getSessionToken(): string;
  getSelection(): Promise<EditorSelection>;
  getSelectedText(): Promise<string>;
  /** Selects whole paragraphs by their text and returns the captured selection. */
  selectPassage(passage: { paragraphs: string[]; occurrence: number }): Promise<EditorSelection>;
  replaceSelection(handle: string, text: string): Promise<void>;
  insertText(handle: string, text: string): Promise<void>;
  previewProposal(proposal: {
    id: string;
    handle: string;
    action: 'insert' | 'replace';
    text: string;
  }): Promise<void>;
  /** Previews commands. Says which of them changed anything, or why they could not run. */
  previewActions(proposal: {
    id: string;
    handle: string;
    actions: EditorAction[];
  }): Promise<{ changed: boolean[]; errors: string[] }>;
  commitPreview(id: string): Promise<void>;
  discardPreview(id: string): Promise<void>;
  subscribePreview(
    listener: (event: { id: string; decision: 'accept' | 'reject' }) => void,
  ): () => void;
  navigateTo(location: DocumentLocation): Promise<void>;
  executeCommand(command: EditorCommand): Promise<void>;
  subscribe(listener: (state: EditorSaveState) => void): () => void;
  dispose(): void;
}
