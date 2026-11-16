'use client';

import Image from 'next/image';
import { EARLY_ACCESS_ANCHOR } from './content';
import { Icon } from './icons';
import { WorkspaceMockup } from './workspace-mockup';

/** Hero background from the design (rolling hills), 1377×791. */
const HERO_IMAGE = '/hero_bg.png';

export function HeroSection() {
  return (
    <section className="wl-hero" id="top" aria-labelledby="wl-hero-heading">
      <div className="wl-hero-media" aria-hidden="true">
        <Image className="wl-hero-image" src={HERO_IMAGE} alt="" fill priority sizes="100vw" />
        <div className="wl-hero-fade" />
      </div>

      <div className="wl-container wl-hero-inner">
        <div className="wl-hero-copy" data-reveal>
          <h1 className="wl-hero-title" id="wl-hero-heading">
            <span>Serious documents,</span>
            <span className="wl-hero-title-accent">written with context.</span>
          </h1>
          <p className="wl-hero-lead">
            Delayance pairs a professional office-grade editor with AI that understands your
            document, your sources and your project. Ask, write, edit and review without leaving the
            page.
          </p>
          <div className="wl-hero-actions">
            <a className="wl-btn wl-btn--ink wl-btn--lg wl-btn--raised" href={EARLY_ACCESS_ANCHOR}>
              Request early access
              <Icon name="arrowRight" size={16} />
            </a>
            <a className="wl-btn wl-btn--ghost wl-btn--lg" href="#ai-workspace">
              Explore the AI modes
            </a>
          </div>
          <p className="wl-hero-note">Works with DOCX · You approve every AI change</p>
        </div>

        <div className="wl-hero-stage" data-reveal>
          <WorkspaceMockup variant="hero" mode="edit" />
          {/* Approximate styling: these two cards were not exported at full detail. */}
          <div className="wl-float wl-float--memory" aria-hidden="true">
            <span className="wl-float-icon">
              <Icon name="brain" size={14} />
            </span>
            <span className="wl-float-text">
              <span className="wl-float-label">Project memory</span>
              <span className="wl-float-value">38 interviews confirmed</span>
            </span>
          </div>
          <div className="wl-float wl-float--review" aria-hidden="true">
            <span className="wl-float-icon">
              <Icon name="activity" size={14} />
            </span>
            <span className="wl-float-text">
              <span className="wl-float-label">Review</span>
              <span className="wl-float-value">3 issues awaiting approval</span>
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
