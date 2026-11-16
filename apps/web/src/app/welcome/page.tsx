'use client';

import { useEffect, useRef } from 'react';
import { AiModesSection } from '@/components/welcome/ai-modes-section';
import { ConceptSection } from '@/components/welcome/concept-section';
import { ConnectedSection } from '@/components/welcome/connected-section';
import { FinalCtaSection } from '@/components/welcome/final-cta-section';
import { HeroSection } from '@/components/welcome/hero-section';
import { HowItWorksSection } from '@/components/welcome/how-it-works-section';
import { UseCasesSection } from '@/components/welcome/use-cases-section';
import { WelcomeFooter } from '@/components/welcome/welcome-footer';
import { WelcomeNav } from '@/components/welcome/welcome-nav';
import { useAuthGuard } from '@/lib/use-auth-guard';

/**
 * Public landing page, shown when there is no valid session (`/` sends
 * guests here). Signed-in visitors are forwarded to their projects.
 */
export default function WelcomePage() {
  useAuthGuard({ requireGuest: true });
  const rootRef = useReveal();

  return (
    <div id="delayance-welcome-page" ref={rootRef}>
      <WelcomeNav />
      <main>
        <HeroSection />
        <ConceptSection />
        <AiModesSection />
        <ConnectedSection />
        <HowItWorksSection />
        <UseCasesSection />
        <FinalCtaSection />
      </main>
      <WelcomeFooter />
    </div>
  );
}

/** Fades `[data-reveal]` elements in as they scroll into view. Content stays visible without JS. */
function useReveal() {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion || typeof IntersectionObserver === 'undefined') return;

    const targets = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal]'));
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add('is-revealed');
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.05 },
    );
    // Elements already on screen are shown at once; only those below the fold animate.
    const fold = window.innerHeight;
    for (const target of targets) {
      if (target.getBoundingClientRect().top < fold) target.classList.add('is-revealed');
      else observer.observe(target);
    }
    root.classList.add('wl-reveal-ready');
    return () => observer.disconnect();
  }, []);

  return rootRef;
}
