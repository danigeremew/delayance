'use client';

import { useEffect, useRef, useState } from 'react';
import { AI_MODES, DEMO_DOCUMENT, type AiMode } from './content';
import { Icon, type IconName } from './icons';
import { LogoMark } from './primitives';

/**
 * Scripted, non-persistent replica of the Delayance editor used on the landing
 * page. It never calls the API; every state lives in this component.
 *
 * Layout and copy follow the Figma "Workspace" frames. The small toolbar
 * glyphs are text stand-ins: the design's toolbar icons could not be exported
 * in this pass.
 */

type Phase = 'idle' | 'played' | 'previewing' | 'accepted' | 'discarded';

const RIBBON_TABS = [
  'File',
  'Home',
  'Insert',
  'Draw',
  'Design',
  'Layout',
  'References',
  'Mailings',
  'Review',
  'View',
  'Developer',
  'Help',
];
const RAIL_ITEMS: readonly { label: string; icon: IconName }[] = [
  { label: 'Document', icon: 'fileText' },
  { label: 'Outline', icon: 'listTree' },
  { label: 'Sources', icon: 'bookOpen' },
  { label: 'Memory', icon: 'brain' },
  { label: 'Comments', icon: 'messageSquare' },
  { label: 'Health', icon: 'activity' },
  { label: 'Properties', icon: 'sliders' },
  { label: 'Export', icon: 'download' },
];
const STYLE_GALLERY = [
  { sample: 'AaBbCc', name: 'Normal', className: '' },
  { sample: 'AaBbCc', name: 'No Spacing', className: '' },
  { sample: 'AaBbCc', name: 'Heading 1', className: 'is-h1' },
  { sample: 'AaBbCc', name: 'Title', className: 'is-title' },
  { sample: 'AaBbCc', name: 'Heading 2', className: 'is-h2' },
];

export interface WorkspaceMockupProps {
  variant: 'hero' | 'modes';
  mode: AiMode;
  onModeChange?: (mode: AiMode) => void;
}

export function WorkspaceMockup({ variant, mode, onModeChange }: WorkspaceMockupProps) {
  const initialPhase: Phase = variant === 'hero' ? 'played' : 'idle';
  const [phase, setPhase] = useState<Phase>(initialPhase);
  const deskRef = useRef<HTMLDivElement>(null);
  const demo = AI_MODES.find((m) => m.id === mode) ?? AI_MODES[1]!;

  // Switching modes resets the scripted exchange.
  useEffect(() => {
    setPhase(initialPhase);
  }, [mode, initialPhase]);

  const isHero = variant === 'hero';
  const showSelection = mode === 'edit' && (phase === 'idle' || phase === 'played');
  const editPreview = mode === 'edit' && phase === 'previewing';
  const editAccepted = mode === 'edit' && phase === 'accepted';
  const writePreview = mode === 'write' && phase === 'previewing';
  const writeAccepted = mode === 'write' && phase === 'accepted';

  // Keep the drafted section in view: it is inserted below the visible part of the page.
  useEffect(() => {
    const desk = deskRef.current;
    if (!desk) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior: ScrollBehavior = reduceMotion ? 'auto' : 'smooth';
    desk.scrollTo({ top: writePreview || writeAccepted ? desk.scrollHeight : 0, behavior });
  }, [writePreview, writeAccepted]);

  return (
    <div
      className={`wl-ws wl-ws--${variant}`}
      role="region"
      aria-label="Scripted demo of the Delayance workspace"
    >
      {/* Title bar */}
      <div className="wl-ws-titlebar" aria-hidden="true">
        <LogoMark size={20} />
        <span className="wl-ws-doc-name">Retention Study</span>
        <span className="wl-ws-saved">{editAccepted || writeAccepted ? 'saving…' : 'saved'}</span>
        <span className="wl-ws-demo-pill">Scripted demo</span>
        <span className="wl-ws-titlebar-actions">
          <span className="wl-ws-btn">Save</span>
          <span className="wl-ws-glyphs">
            <span>↶</span>
            <span>↷</span>
          </span>
          <span className="wl-ws-btn">Search commands</span>
          <span className="wl-ws-btn">Tools</span>
          <span className="wl-ws-btn">AI</span>
        </span>
      </div>

      {/* Ribbon tabs */}
      <div className="wl-ws-tabs" aria-hidden="true">
        <span className="wl-ws-tab-list">
          {RIBBON_TABS.map((tab) => (
            <span key={tab} className={`wl-ws-tab${tab === 'Home' ? ' is-active' : ''}`}>
              {tab}
            </span>
          ))}
        </span>
        <span className="wl-ws-tabs-actions">
          <span className="wl-ws-btn">Comments</span>
          <span className="wl-ws-btn">Editing ▾</span>
          <span className="wl-ws-share">Share</span>
        </span>
      </div>

      {/* Ribbon (hero only, as in the design) */}
      {isHero ? (
        <div className="wl-ws-ribbon" aria-hidden="true">
          <RibbonGroup label="Clipboard">
            <div className="wl-rb-paste">
              <span className="wl-rb-glyph-lg">⎘</span>
              <span>Paste</span>
            </div>
            <div className="wl-rb-stack">
              <span>✂︎ Cut</span>
              <span>⧉ Copy</span>
              <span>⌁ Format</span>
            </div>
          </RibbonGroup>
          <RibbonGroup label="Font">
            <div className="wl-rb-font">
              <div className="wl-rb-selects">
                <span className="wl-rb-select is-wide">Aptos ▾</span>
                <span className="wl-rb-select">12 ▾</span>
              </div>
              <div className="wl-rb-row">
                <b>B</b>
                <i>I</i>
                <u>U</u>
                <s>S</s>
                <span>x₂</span>
                <span>x²</span>
                <span className="wl-rb-a">A</span>
                <span className="wl-rb-hl">ab</span>
              </div>
            </div>
          </RibbonGroup>
          <RibbonGroup label="Paragraph">
            <div className="wl-rb-font">
              <div className="wl-rb-row">
                <span>•≡</span>
                <span>1≡</span>
                <span>⇤</span>
                <span>⇥</span>
                <span>¶</span>
              </div>
              <div className="wl-rb-row">
                <span>≡</span>
                <span>≣</span>
                <span>☰</span>
                <span>▤</span>
              </div>
            </div>
          </RibbonGroup>
          <RibbonGroup label="Styles">
            <div className="wl-rb-styles">
              {STYLE_GALLERY.map((style) => (
                <span key={style.name} className={`wl-rb-style ${style.className}`.trim()}>
                  <span className="wl-rb-style-sample">{style.sample}</span>
                  <span className="wl-rb-style-name">{style.name}</span>
                </span>
              ))}
            </div>
          </RibbonGroup>
          <RibbonGroup label="Editing">
            <div className="wl-rb-stack">
              <span>⌕ Find</span>
              <span>⇄ Replace</span>
              <span>⬚ Select</span>
            </div>
          </RibbonGroup>
          <RibbonGroup label="Voice">
            <div className="wl-rb-paste">
              <span className="wl-rb-glyph-lg">◍</span>
              <span>Dictate</span>
            </div>
          </RibbonGroup>
          <RibbonGroup label="Editor">
            <div className="wl-rb-paste">
              <span className="wl-rb-glyph-lg">✎︎</span>
              <span>Editor</span>
            </div>
          </RibbonGroup>
        </div>
      ) : null}

      <div className="wl-ws-body">
        {isHero ? (
          <>
            <div className="wl-ws-rail" aria-hidden="true">
              {RAIL_ITEMS.map((item) => (
                <span
                  key={item.label}
                  className={`wl-ws-rail-item${item.label === 'Outline' ? ' is-active' : ''}`}
                >
                  <Icon name={item.icon} size={14} />
                  {item.label}
                </span>
              ))}
              <span className="wl-ws-avatar">D</span>
            </div>
            <div className="wl-ws-side" aria-hidden="true">
              <div className="wl-ws-side-head">
                <span>Outline</span>
                <span>×</span>
              </div>
              <ul className="wl-ws-outline">
                <li className="is-title">{DEMO_DOCUMENT.title}</li>
                <li>{DEMO_DOCUMENT.summaryHeading}</li>
                <li>{DEMO_DOCUMENT.findingsHeading}</li>
                {writeAccepted ? <li>{DEMO_DOCUMENT.recommendationsHeading}</li> : null}
              </ul>
            </div>
          </>
        ) : null}

        {/* Document */}
        <div className="wl-ws-doc">
          <div className="wl-ws-ruler" aria-hidden="true">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <span key={n}>{n}</span>
            ))}
          </div>
          <div className="wl-ws-desk" ref={deskRef}>
            <article className="wl-ws-page" aria-label="Demo document">
              <h3 className="wl-doc-title">{DEMO_DOCUMENT.title}</h3>
              <h4 className="wl-doc-h">{DEMO_DOCUMENT.summaryHeading}</h4>
              <p className="wl-doc-p">{DEMO_DOCUMENT.summary}</p>
              {editPreview ? (
                <p className="wl-doc-p">
                  <del className="wl-doc-del">{DEMO_DOCUMENT.selected}</del>{' '}
                  <ins className="wl-doc-ins">{DEMO_DOCUMENT.revised}</ins>
                </p>
              ) : (
                <p className="wl-doc-p">
                  <span className={showSelection ? 'wl-doc-selected' : undefined}>
                    {editAccepted ? DEMO_DOCUMENT.revised : DEMO_DOCUMENT.selected}
                  </span>
                </p>
              )}
              <h4 className="wl-doc-h">{DEMO_DOCUMENT.findingsHeading}</h4>
              <p className="wl-doc-p">{DEMO_DOCUMENT.findings}</p>
              <p className="wl-doc-p">{DEMO_DOCUMENT.pricing}</p>
              {writePreview || writeAccepted ? (
                <div className={writePreview ? 'wl-doc-insert' : undefined}>
                  <h4 className="wl-doc-h">{DEMO_DOCUMENT.recommendationsHeading}</h4>
                  <p className="wl-doc-p">{DEMO_DOCUMENT.recommendations}</p>
                </div>
              ) : null}
            </article>
          </div>
        </div>

        {/* Assistant */}
        <div className="wl-ws-assistant">
          <div className="wl-as-head">
            <span className="wl-as-dot" aria-hidden="true" />
            <span className="wl-as-titles">
              <span className="wl-as-title">Assistant</span>
              <span className="wl-as-sub">Pick Ask / Edit / Write / Review from your prompt</span>
            </span>
            <button type="button" className="wl-as-icon-btn" onClick={() => setPhase(initialPhase)}>
              <span aria-hidden="true">↺</span>
              <span className="wl-sr-only">Reset demo</span>
            </button>
          </div>
          <div className="wl-as-newchat" aria-hidden="true">
            <span>New chat ▾</span>
          </div>

          <div className="wl-as-thread" aria-live="polite">
            {phase === 'idle' ? (
              <div className="wl-as-hint">
                <p className="wl-as-hint-mode">
                  {demo.label} · {demo.tag}
                </p>
                <p className="wl-as-hint-body">{demo.description}</p>
                <p className="wl-as-hint-run">Press run below to play the example.</p>
              </div>
            ) : (
              <>
                <div className="wl-as-user">
                  <p className="wl-as-user-label">{demo.promptLabel}</p>
                  <p>{demo.prompt}</p>
                </div>
                <div className="wl-as-reply">
                  <div className="wl-as-reply-head">
                    <span className="wl-as-reply-name">Assistant</span>
                    <span className="wl-as-status">{statusFor(phase, demo.status)}</span>
                  </div>
                  <p className="wl-as-reply-body">{replyFor(phase, demo.response)}</p>
                  {demo.proposes && phase === 'played' ? (
                    <div className="wl-as-actions">
                      <button
                        type="button"
                        className="wl-as-primary"
                        onClick={() => setPhase('previewing')}
                      >
                        <span aria-hidden="true">◉</span> Preview in document
                      </button>
                      <button
                        type="button"
                        className="wl-as-secondary"
                        onClick={() => setPhase('discarded')}
                      >
                        Discard
                      </button>
                    </div>
                  ) : null}
                  {demo.proposes && phase === 'previewing' ? (
                    <div className="wl-as-actions">
                      <button
                        type="button"
                        className="wl-as-primary"
                        onClick={() => setPhase('accepted')}
                      >
                        ✓ Accept
                      </button>
                      <button
                        type="button"
                        className="wl-as-secondary"
                        onClick={() => setPhase('discarded')}
                      >
                        Reject
                      </button>
                    </div>
                  ) : null}
                </div>
              </>
            )}
          </div>

          <div className="wl-as-composer">
            <p className={`wl-as-input${phase === 'idle' ? '' : ' is-placeholder'}`}>
              {phase === 'idle' ? demo.prompt : 'Ask, edit, or write…'}
            </p>
            <div className="wl-as-composer-row">
              <div className="wl-as-modes" role="tablist" aria-label="AI mode">
                {AI_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={m.id === mode}
                    className={`wl-as-mode${m.id === mode ? ' is-active' : ''}`}
                    disabled={!onModeChange}
                    onClick={() => onModeChange?.(m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="wl-as-run"
                onClick={() => setPhase(phase === 'idle' ? 'played' : initialPhase)}
              >
                <span aria-hidden="true">{phase === 'idle' ? '▶' : '↻'}</span>
                <span className="wl-sr-only">
                  {phase === 'idle' ? 'Run example' : 'Replay example'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Status bar */}
      <div className="wl-ws-status" aria-hidden="true">
        <span>Page 1 of 1</span>
        <span>{writeAccepted ? '149 words' : '121 words'}</span>
        <span>English (United States)</span>
        <span className="wl-ws-status-spacer" />
        <span>◎ Focus</span>
        <span className="wl-ws-status-views">▤ ▦ ▥</span>
        <span className="wl-ws-zoom">
          <span className="wl-ws-zoom-track">
            <span className="wl-ws-zoom-fill" />
          </span>
          100%
        </span>
      </div>
    </div>
  );
}

function RibbonGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="wl-rb-group">
      <div className="wl-rb-content">{children}</div>
      <span className="wl-rb-label">{label}</span>
    </div>
  );
}

function statusFor(phase: Phase, status: string) {
  if (phase === 'previewing') return 'Previewing · 1 op(s)';
  if (phase === 'accepted') return 'Accepted · new version';
  if (phase === 'discarded') return 'Discarded';
  return status;
}

function replyFor(phase: Phase, response: string) {
  if (phase === 'previewing')
    return 'The change is shown inline in the document. Accept it to apply, or reject to leave the draft as it was.';
  if (phase === 'accepted')
    return 'Applied to the document and saved as a new version. You can roll back from Version History.';
  if (phase === 'discarded') return 'Proposal discarded. The draft is unchanged.';
  return response;
}
