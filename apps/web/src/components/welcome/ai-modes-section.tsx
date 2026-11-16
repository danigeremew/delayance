'use client';

import { useState } from 'react';
import { AI_FEATURES, AI_MODES, type AiMode } from './content';
import { Icon } from './icons';
import { Eyebrow } from './primitives';
import { WorkspaceMockup } from './workspace-mockup';

export function AiModesSection() {
  const [mode, setMode] = useState<AiMode>('ask');

  return (
    <section className="wl-modes" id="ai-workspace" aria-labelledby="wl-modes-heading">
      <div className="wl-modes-glow" aria-hidden="true" />
      <div className="wl-container">
        <div className="wl-modes-head">
          <div>
            <div data-reveal>
              <Eyebrow tone="dark">Interactive AI workspace</Eyebrow>
            </div>
            <h2 className="wl-h2 wl-h2--on-dark" id="wl-modes-heading" data-reveal>
              AI that works inside the document, not beside it.
            </h2>
          </div>
          <p className="wl-modes-lead" data-reveal>
            Four modes, one workspace. Pick a mode and run its example to see how each one treats
            your draft.
          </p>
        </div>

        <div className="wl-modes-stage">
          <div className="wl-mode-tabs" role="tablist" aria-label="AI modes" data-reveal>
            {AI_MODES.map((m) => {
              const isActive = m.id === mode;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  id={`wl-mode-tab-${m.id}`}
                  aria-selected={isActive}
                  aria-controls="wl-mode-panel"
                  className={`wl-mode-tab${isActive ? ' is-active' : ''}`}
                  onClick={() => setMode(m.id)}
                >
                  <span className="wl-mode-tab-row">
                    <span className="wl-mode-num">{m.number}</span>
                    <span className="wl-mode-name">{m.label}</span>
                    <span className="wl-mode-tag">{m.tag}</span>
                  </span>
                  {isActive ? <span className="wl-mode-desc">{m.description}</span> : null}
                  {isActive ? <span className="wl-mode-bar" aria-hidden="true" /> : null}
                </button>
              );
            })}
          </div>
          <div
            id="wl-mode-panel"
            role="tabpanel"
            aria-labelledby={`wl-mode-tab-${mode}`}
            className="wl-modes-demo"
            data-reveal
          >
            <WorkspaceMockup variant="modes" mode={mode} onModeChange={setMode} />
          </div>
        </div>

        <ul className="wl-features">
          {AI_FEATURES.map((feature) => (
            <li key={feature.title} className="wl-feature" data-reveal>
              <span className="wl-feature-icon">
                <Icon name={feature.icon} size={16} />
              </span>
              <h3 className="wl-feature-title">{feature.title}</h3>
              <p className="wl-feature-body">{feature.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
