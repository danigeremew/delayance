'use client';

import { useState, type FormEvent } from 'react';
import { validateEarlyAccessEmail } from '@/lib/early-access';
import { Icon } from './icons';
import { LogoMark } from './primitives';

export function FinalCtaSection() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState<string | null>(null);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = validateEarlyAccessEmail(email);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    // Front-end only for now: nothing is sent or stored.
    setError('');
    setSubmitted(result.email);
  };

  return (
    <section className="wl-cta" id="early-access" aria-labelledby="wl-cta-heading">
      <div className="wl-cta-panel">
        <LogoMark size={560} className="wl-cta-watermark" />
        <div className="wl-cta-inner">
          <h2 className="wl-cta-title" id="wl-cta-heading" data-reveal>
            Give your next document a workspace that understands it.
          </h2>
          <p className="wl-cta-lead" data-reveal>
            Request early access to Delayance and be among the first to write, edit and review with
            full project context.
          </p>
          <div data-reveal>
            {submitted ? (
              <p className="wl-cta-thanks" role="status">
                Thanks — we&apos;ll let you know at <strong>{submitted}</strong> when your invite is
                ready.
              </p>
            ) : (
              <form className="wl-cta-form" onSubmit={submit} noValidate>
                <label className="wl-sr-only" htmlFor="wl-early-access-email">
                  Email address
                </label>
                <input
                  id="wl-early-access-email"
                  className="wl-cta-input"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder="you@company.com"
                  value={email}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? 'wl-early-access-error' : undefined}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (error) setError('');
                  }}
                />
                <button className="wl-cta-submit" type="submit">
                  Request access
                  <Icon name="arrowRight" size={16} />
                </button>
              </form>
            )}
            {error ? (
              <p className="wl-cta-error" id="wl-early-access-error" role="alert">
                {error}
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
