'use client';

import { useState, type ReactNode } from 'react';
import {
  HEALTH_RESULTS,
  MEMORY_FILTERS,
  MEMORY_ITEMS,
  OUTLINE_ENTRIES,
  SOURCE_CITATIONS,
  VERSIONS,
  type MemoryKind,
  type SourceCitation,
} from './content';
import { Icon, type IconName } from './icons';
import { Eyebrow } from './primitives';

export function ConnectedSection() {
  return (
    <section className="wl-connected" id="workflow" aria-labelledby="wl-connected-heading">
      <div className="wl-container">
        <div className="wl-connected-head">
          <div data-reveal>
            <Eyebrow>Connected workflow</Eyebrow>
          </div>
          <h2 className="wl-h2" id="wl-connected-heading" data-reveal>
            Context that stays with the work.
          </h2>
          <p className="wl-section-lead" data-reveal>
            Memory, sources, structure and history are part of the workspace, so the AI knows what
            you know and every revision has a trail. Try each card.
          </p>
        </div>

        <div className="wl-cards">
          <MemoryCard />
          <SourcesCard />
          <IntelligenceCard />
          <VersionsCard />
        </div>

        <div className="wl-mini-grid">
          <article className="wl-mini" data-reveal>
            <span className="wl-mini-icon">
              <Icon name="fileInput" size={16} />
            </span>
            <div className="wl-mini-body">
              <div className="wl-mini-head">
                <h3 className="wl-mini-title">Import and export</h3>
                <span className="wl-mini-format">
                  <span className="wl-mini-chip">.docx</span>
                  <Icon name="fileOutput" size={14} />
                </span>
              </div>
              <p className="wl-mini-text">
                Bring in real office documents such as DOCX and export finished work in practical
                document formats.
              </p>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}

function FeatureCard({
  className,
  icon,
  eyebrow,
  title,
  body,
  children,
}: {
  className: string;
  icon: IconName;
  eyebrow: string;
  title: string;
  body: string;
  children: ReactNode;
}) {
  return (
    <article className={`wl-card ${className}`} data-reveal>
      <header className="wl-card-head">
        <p className="wl-card-eyebrow">
          <span className="wl-card-icon">
            <Icon name={icon} size={16} />
          </span>
          {eyebrow}
        </p>
        <h3 className="wl-card-title">{title}</h3>
        <p className="wl-card-body">{body}</p>
      </header>
      <div className="wl-card-demo">{children}</div>
    </article>
  );
}

function MemoryCard() {
  const [filter, setFilter] = useState<'All' | MemoryKind>('All');
  const items =
    filter === 'All' ? MEMORY_ITEMS : MEMORY_ITEMS.filter((item) => item.kind === filter);

  return (
    <FeatureCard
      className="wl-card--memory"
      icon="brain"
      eyebrow="Project memory"
      title="Persistent context the AI respects"
      body="Keep instructions, confirmed facts, decisions and open questions in one place, available to every request in the project."
    >
      <div className="wl-panel">
        <div className="wl-chips" role="group" aria-label="Filter memory">
          {MEMORY_FILTERS.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={filter === option}
              className={`wl-chip${filter === option ? ' is-active' : ''}`}
              onClick={() => setFilter(option)}
            >
              {option}
            </button>
          ))}
        </div>
        <ul className="wl-memory-list">
          {items.map((item) => (
            <li key={item.text} className="wl-memory-item">
              <span className="wl-memory-kind">{item.kind}</span>
              <span className="wl-memory-text">{item.text}</span>
            </li>
          ))}
        </ul>
      </div>
    </FeatureCard>
  );
}

function SourcesCard() {
  const [activeId, setActiveId] = useState<SourceCitation['id']>(2);
  const source = SOURCE_CITATIONS.find((s) => s.id === activeId) ?? SOURCE_CITATIONS[1]!;

  const cite = (id: SourceCitation['id']) => (
    <button
      type="button"
      className={`wl-cite${id === activeId ? ' is-active' : ''}`}
      aria-pressed={id === activeId}
      aria-label={`Show source ${id}`}
      onClick={() => setActiveId(id)}
    >
      {id}
    </button>
  );

  return (
    <FeatureCard
      className="wl-card--sources"
      icon="bookOpen"
      eyebrow="Sources & citations"
      title="Evidence, one click away"
      body="Work from attached source material so responses and document claims can point back to it. Select a citation."
    >
      <div className="wl-panel">
        <p className="wl-sources-text">
          Participants described unclear setup steps {cite(1)}, matching a cancellation spike after
          day 14 {cite(2)} and prior research on time-to-value {cite(3)}.
        </p>
        <div className="wl-source" aria-live="polite">
          <div className="wl-source-head">
            <span className="wl-source-num">{source.id}</span>
            <span className="wl-source-title">{source.title}</span>
            <span className="wl-source-type">{source.type}</span>
          </div>
          <blockquote className="wl-source-quote">{source.excerpt}</blockquote>
          <p className="wl-source-locator">{source.locator}</p>
        </div>
      </div>
    </FeatureCard>
  );
}

function IntelligenceCard() {
  const [state, setState] = useState<'idle' | 'running' | 'done'>('idle');

  const run = () => {
    if (state === 'running') return;
    setState('running');
    window.setTimeout(() => setState('done'), 700);
  };

  return (
    <FeatureCard
      className="wl-card--intelligence"
      icon="activity"
      eyebrow="Document intelligence"
      title="Understands structure, not just sentences"
      body="Analyze headings, sections, references and citations, and surface document-health issues."
    >
      <div className="wl-panel">
        <div className="wl-outline-head">
          <span className="wl-mono-label">Outline</span>
          <button
            type="button"
            className="wl-health-btn"
            onClick={run}
            disabled={state === 'running'}
          >
            <Icon name="activity" size={14} />
            {state === 'running'
              ? 'Checking…'
              : state === 'done'
                ? 'Run again'
                : 'Run health check'}
          </button>
        </div>
        <ul className="wl-outline">
          {OUTLINE_ENTRIES.map((entry) => (
            <li
              key={entry.label}
              className={`wl-outline-item${entry.strong ? ' is-strong' : ''}${
                state === 'done' && entry.issue ? ' has-issue' : ''
              }`}
              style={{ paddingLeft: entry.indent }}
            >
              <Icon name="heading" size={12} />
              <span>{entry.label}</span>
              {state === 'done' && entry.issue ? (
                <span className="wl-outline-flag">Skipped level</span>
              ) : null}
            </li>
          ))}
        </ul>
        <dl className="wl-health" aria-live="polite">
          {HEALTH_RESULTS.map((result) => (
            <div key={result.label} className="wl-health-cell">
              <dt>{result.label}</dt>
              <dd className={state === 'done' ? `is-${result.tone}` : 'is-empty'}>
                {state === 'done' ? result.value : '—'}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </FeatureCard>
  );
}

function VersionsCard() {
  const [index, setIndex] = useState(VERSIONS.length - 1);
  const version = VERSIONS[index]!;
  const last = VERSIONS.length - 1;
  const progress = last === 0 ? 100 : (index / last) * 100;

  return (
    <FeatureCard
      className="wl-card--versions"
      icon="history"
      eyebrow="Version history"
      title="Every state of the document, preserved"
      body="Track versions as the work evolves, including the moments AI changes were accepted. Drag through the timeline."
    >
      <div className="wl-panel wl-panel--roomy">
        <div className="wl-timeline">
          <div className="wl-timeline-labels" aria-hidden="true">
            {VERSIONS.map((v, i) => (
              <span key={v.id} className={i === index ? 'is-active' : undefined}>
                {v.id}
              </span>
            ))}
          </div>
          <div className="wl-timeline-track" aria-hidden="true">
            <span className="wl-timeline-fill" style={{ width: `${progress}%` }} />
            {VERSIONS.map((v, i) => (
              <span
                key={v.id}
                className={`wl-timeline-node${i < index ? ' is-past' : ''}${i === index ? ' is-current' : ''}`}
                style={{ left: `${(i / last) * 100}%` }}
              >
                {i < index ? <Icon name="check" size={10} strokeWidth={3} /> : null}
              </span>
            ))}
          </div>
          <input
            className="wl-timeline-range"
            type="range"
            min={0}
            max={last}
            step={1}
            value={index}
            aria-label="Version"
            aria-valuetext={`${version.id}: ${version.label}`}
            onChange={(event) => setIndex(Number(event.target.value))}
          />
        </div>
        <div className="wl-version" aria-live="polite">
          <div className="wl-version-head">
            <span className="wl-version-id">{version.id}</span>
            <span className="wl-version-label">{version.label}</span>
            <span className="wl-version-time">{version.time}</span>
          </div>
          <p className="wl-version-text">{version.text}</p>
        </div>
      </div>
    </FeatureCard>
  );
}
