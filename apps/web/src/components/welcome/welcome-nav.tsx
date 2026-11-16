'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { EARLY_ACCESS_ANCHOR, NAV_LINKS } from './content';
import { LogoLockup } from './primitives';

export function WelcomeNav() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header className={`wl-nav${scrolled ? ' is-scrolled' : ''}`}>
      <nav className="wl-nav-inner wl-container" aria-label="Main">
        <a className="wl-nav-home" href="#top" aria-label="Delayance home">
          <LogoLockup />
        </a>
        <ul className="wl-nav-links">
          {NAV_LINKS.map((link) => (
            <li key={link.href}>
              <a className="wl-nav-link" href={link.href}>
                {link.label}
              </a>
            </li>
          ))}
        </ul>
        <div className="wl-nav-actions">
          {/* Not in the design: returning users need a way in from the public page. */}
          <Link className="wl-nav-link" href="/login">
            Sign in
          </Link>
          <a className="wl-btn wl-btn--ink wl-btn--sm" href={EARLY_ACCESS_ANCHOR}>
            Request early access
          </a>
        </div>
      </nav>
    </header>
  );
}
