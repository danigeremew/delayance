'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import { USE_CASES } from './content';
import { Icon } from './icons';
import { Eyebrow } from './primitives';

export function UseCasesSection() {
  const [active, setActive] = useState(0);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = USE_CASES[active]!;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys: Record<string, number> = {
      ArrowDown: 1,
      ArrowRight: 1,
      ArrowUp: -1,
      ArrowLeft: -1,
    };
    const delta = keys[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    const next = (active + delta + USE_CASES.length) % USE_CASES.length;
    setActive(next);
    tabRefs.current[next]?.focus();
  };

  return (
    <section className="wl-uses" id="use-cases" aria-labelledby="wl-uses-heading">
      <div className="wl-container">
        <div className="wl-uses-head">
          <div data-reveal>
            <Eyebrow>Use cases</Eyebrow>
          </div>
          <h2 className="wl-h2" id="wl-uses-heading" data-reveal>
            Built for documents that need more than a quick note.
          </h2>
        </div>

        <div className="wl-uses-grid" data-reveal>
          <div
            className="wl-uses-tabs"
            role="tablist"
            aria-label="Use cases"
            aria-orientation="vertical"
            onKeyDown={onKeyDown}
          >
            {USE_CASES.map((useCase, index) => {
              const isActive = index === active;
              return (
                <button
                  key={useCase.id}
                  ref={(el) => {
                    tabRefs.current[index] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`wl-use-tab-${useCase.id}`}
                  aria-selected={isActive}
                  aria-controls="wl-use-panel"
                  tabIndex={isActive ? 0 : -1}
                  className={`wl-uses-tab${isActive ? ' is-active' : ''}`}
                  onClick={() => setActive(index)}
                >
                  <Icon name={useCase.icon} size={18} />
                  {useCase.label}
                </button>
              );
            })}
          </div>

          <div
            className="wl-uses-panel"
            role="tabpanel"
            id="wl-use-panel"
            aria-labelledby={`wl-use-tab-${current.id}`}
          >
            <p className="wl-uses-eyebrow">{current.eyebrow}</p>
            <h3 className="wl-uses-title">{current.heading}</h3>
            <ul className="wl-uses-chips" aria-label="Typical documents">
              {current.chips.map((chip) => (
                <li key={chip}>{chip}</li>
              ))}
            </ul>
            <ol className="wl-uses-points">
              {current.points.map((point, index) => (
                <li key={point}>
                  <span className="wl-uses-point-num">{String(index + 1).padStart(2, '0')}</span>
                  <span>{point}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
