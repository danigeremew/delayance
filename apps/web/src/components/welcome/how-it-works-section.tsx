'use client';

import { useEffect, useRef, useState } from 'react';
import { STEPS } from './content';
import { Eyebrow } from './primitives';

const pad = (n: number) => String(n).padStart(2, '0');

export function HowItWorksSection() {
  // The design shows step 04 highlighted; scrolling moves the highlight.
  const [active, setActive] = useState(3);
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);

  useEffect(() => {
    const items = itemRefs.current.filter((el): el is HTMLLIElement => el !== null);
    if (items.length === 0 || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting);
        if (visible.length === 0) return;
        const topmost = visible.reduce((a, b) =>
          a.boundingClientRect.top < b.boundingClientRect.top ? a : b,
        );
        const index = Number((topmost.target as HTMLElement).dataset.index);
        if (!Number.isNaN(index)) setActive(index);
      },
      { rootMargin: '-45% 0px -45% 0px' },
    );
    items.forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, []);

  return (
    <section className="wl-how" id="how-it-works" aria-labelledby="wl-how-heading">
      <div className="wl-container wl-how-grid">
        <div className="wl-how-aside">
          <div data-reveal>
            <Eyebrow tone="dark">How it works</Eyebrow>
          </div>
          <h2 className="wl-h2 wl-h2--on-dark" id="wl-how-heading" data-reveal>
            From blank project to finished document.
          </h2>
          <p className="wl-how-lead" data-reveal>
            One continuous loop: context goes in, AI proposes, you decide, and the document gets
            better with every pass.
          </p>
          <p className="wl-how-counter" aria-live="polite">
            <span className="wl-how-count">{pad(active + 1)}</span>
            <span className="wl-how-total">/ {pad(STEPS.length)}</span>
          </p>
          <div className="wl-how-progress" aria-hidden="true">
            <span style={{ width: `${((active + 1) / STEPS.length) * 100}%` }} />
          </div>
        </div>

        <ol className="wl-steps">
          {STEPS.map((step, index) => {
            const state =
              index === active ? 'is-active' : index < active ? 'is-done' : 'is-upcoming';
            return (
              <li
                key={step.title}
                ref={(el) => {
                  itemRefs.current[index] = el;
                }}
                data-index={index}
                className={`wl-step ${state}`}
              >
                <button
                  type="button"
                  className="wl-step-button"
                  aria-current={index === active ? 'step' : undefined}
                  onClick={() => setActive(index)}
                >
                  <span className="wl-step-num">{pad(index + 1)}</span>
                  <span className="wl-step-copy">
                    <span className="wl-step-title">{step.title}</span>
                    <span className="wl-step-body">{step.body}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
