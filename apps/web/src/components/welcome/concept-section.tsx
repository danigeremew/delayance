'use client';

import { useState } from 'react';
import { CONCEPT_ROWS } from './content';
import { Eyebrow } from './primitives';

export function ConceptSection() {
  const [active, setActive] = useState(0);

  return (
    <section className="wl-concept" id="concept" aria-labelledby="wl-concept-heading">
      <div className="wl-container wl-concept-grid">
        <div className="wl-concept-copy">
          <div data-reveal>
            <Eyebrow>The concept</Eyebrow>
          </div>
          <h2 className="wl-h2" id="wl-concept-heading" data-reveal>
            Not another editor. Not another chatbot.
          </h2>
          <div className="wl-concept-body" data-reveal>
            <p>
              Office editors are excellent at formatting, but their AI sits off to the side. Chat
              tools write fluently, but they cannot see your workspace, so you copy and paste.
            </p>
            <p>
              Delayance treats a document the way an IDE treats code: one environment where the
              editor, the context and the intelligence work together.
            </p>
          </div>
          <div className="wl-concept-formats" data-reveal>
            <p className="wl-mono-label">Formats</p>
            <p className="wl-concept-formats-text">
              Import and export real office documents like DOCX
            </p>
          </div>
        </div>

        <div className="wl-compare" data-reveal>
          <div className="wl-compare-head" aria-hidden="true">
            <span>In a code IDE</span>
            <span />
            <span className="is-accent">In Delayance</span>
          </div>
          <ul className="wl-compare-list">
            {CONCEPT_ROWS.map((row, index) => {
              const isActive = index === active;
              return (
                <li key={row.ide}>
                  <button
                    type="button"
                    className={`wl-compare-row${isActive ? ' is-active' : ''}`}
                    aria-expanded={isActive}
                    onClick={() => setActive(index)}
                    onMouseEnter={() => setActive(index)}
                    onFocus={() => setActive(index)}
                  >
                    <span className="wl-compare-ide">{row.ide}</span>
                    <span className="wl-compare-rule" aria-hidden="true" />
                    <span className="wl-compare-ours">
                      <span className="wl-compare-name">{row.delayance}</span>
                      {isActive ? <span className="wl-compare-detail">{row.detail}</span> : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}
