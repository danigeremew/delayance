'use client';
import Link from 'next/link';
import { useId, useState, type ReactNode } from 'react';
import { Icon, type IconName } from '@/components/welcome/icons';
import { LogoMark } from '@/components/welcome/primitives';
import { passwordStrength } from '@/lib/password-strength';
import { AUTH_FONT_VARIABLES } from './auth-fonts';
import { BOTTOM_LINKS, STAGE_COPY, TRUST_COPY } from './auth-content';
import { GoogleMark, MicrosoftMark } from './brand-marks';
import { FeatureTiles } from './feature-tiles';

export type AuthMode = 'login' | 'register';

function ModeSwitch({ mode }: { mode: AuthMode }) {
  return (
    <nav className="au-switch" aria-label="Account">
      <Link
        href="/register"
        className={mode === 'register' ? 'is-active' : undefined}
        aria-current={mode === 'register' ? 'page' : undefined}
      >
        Create Account
      </Link>
      <Link
        href="/login"
        className={mode === 'login' ? 'is-active' : undefined}
        aria-current={mode === 'login' ? 'page' : undefined}
      >
        Sign In
      </Link>
    </nav>
  );
}

/**
 * Shared layout for the sign-in, signup and password pages: page chrome, the
 * feature playground on the left and the form panel on the right.
 * `mode` shows the Create Account / Sign In switcher.
 */
export function AuthShell({
  title,
  description,
  eyebrow,
  mode,
  children,
}: {
  title: string;
  description: ReactNode;
  eyebrow?: string;
  mode?: AuthMode;
  children: ReactNode;
}) {
  return (
    <div id="delayance-auth-page" className={AUTH_FONT_VARIABLES}>
      <header className="au-topbar">
        <nav className="au-pill au-back" aria-label="Site">
          <Link href="/welcome" className="au-back-link">
            <Icon name="arrowLeft" size={12} />
            Back
          </Link>
          <span className="au-pill-divider" aria-hidden="true" />
          <Link href="/welcome" className="au-wordmark">
            Delayance
          </Link>
        </nav>
        <p className="au-pill au-trust">
          <Icon name="lock" size={12} />
          {TRUST_COPY.topBadge}
        </p>
      </header>

      <main className="au-main">
        <div className="au-card">
          <section className="au-stage" aria-labelledby="au-stage-heading">
            <span className="au-glow au-glow--top" aria-hidden="true" />
            <span className="au-glow au-glow--bottom" aria-hidden="true" />
            <span className="au-grid" aria-hidden="true" />
            <div className="au-stage-copy">
              <p className="au-eyebrow">
                <span aria-hidden="true" className="au-eyebrow-dot" />
                {STAGE_COPY.eyebrow}
              </p>
              <h2 id="au-stage-heading">
                {STAGE_COPY.heading[0]}
                <br />
                {STAGE_COPY.heading[1]}
              </h2>
              <p>{STAGE_COPY.body}</p>
            </div>
            <FeatureTiles />
          </section>

          <section className="au-panel" data-mode={mode}>
            <div className="au-panel-head">
              <Link href="/welcome" className="au-logo" aria-label="Delayance home">
                <LogoMark size={28} />
                <span>Delayance</span>
              </Link>
              {mode && <ModeSwitch mode={mode} />}
            </div>

            <div className="au-panel-body">
              <div className="au-intro">
                {eyebrow && <p className="au-step">{eyebrow}</p>}
                <h1>{title}</h1>
                <div className="au-lede">{description}</div>
              </div>
              {children}
            </div>

            <footer className="au-panel-foot">
              <span className="au-panel-note">
                <Icon name="shieldCheck" size={13} />
                {TRUST_COPY.panelNote}
              </span>
              <span className="au-panel-mono">
                {TRUST_COPY.panelMono[0]}
                <span aria-hidden="true"> • </span>
                <span className="au-accent">{TRUST_COPY.panelMono[1]}</span>
              </span>
            </footer>
          </section>
        </div>
      </main>

      <footer className="au-bottombar">
        <p className="au-pill au-pill--soft">
          <span aria-hidden="true" className="au-eyebrow-dot" />
          {TRUST_COPY.bottomBadge}
        </p>
        <nav className="au-pill au-pill--soft au-bottom-links" aria-label="Help">
          {BOTTOM_LINKS.map((link, index) => (
            <span key={link.href}>
              {index > 0 && (
                <span aria-hidden="true" className="au-bottom-sep">
                  •
                </span>
              )}
              <Link href={link.href}>{link.label}</Link>
            </span>
          ))}
        </nav>
      </footer>
    </div>
  );
}

export function AuthField({
  label,
  id,
  type = 'text',
  value,
  onChange,
  autoComplete,
  placeholder,
  icon,
  labelAction,
  trailing,
  children,
}: {
  label: string;
  id: string;
  type?: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  placeholder?: string;
  icon?: IconName;
  labelAction?: ReactNode;
  trailing?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="au-field">
      <div className="au-field-label">
        <label htmlFor={id}>{label}</label>
        {labelAction}
      </div>
      <div className={`au-input${icon ? ' has-icon' : ''}${trailing ? ' has-trailing' : ''}`}>
        {icon && <Icon name={icon} size={15} className="au-input-icon" />}
        <input
          id={id}
          name={id}
          type={type}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          placeholder={placeholder}
          required
        />
        {trailing}
      </div>
      {children}
    </div>
  );
}

export function PasswordField({
  showStrength = false,
  ...props
}: Omit<Parameters<typeof AuthField>[0], 'type' | 'trailing' | 'icon'> & {
  showStrength?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const strength = passwordStrength(props.value);
  return (
    <AuthField
      {...props}
      type={visible ? 'text' : 'password'}
      icon="lock"
      trailing={
        <button
          type="button"
          className="au-reveal"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
        >
          <Icon name={visible ? 'eyeOff' : 'eye'} size={17} strokeWidth={1.8} />
        </button>
      }
    >
      {showStrength && props.value && (
        <div className="au-strength" data-level={strength.level}>
          {[1, 2, 3, 4].map((bar) => (
            <span key={bar} className="au-strength-bar" />
          ))}
          <span className="au-strength-label" aria-live="polite">
            {strength.label}
          </span>
        </div>
      )}
    </AuthField>
  );
}

/**
 * Google and Microsoft sign-in buttons. Single sign-on is not built yet
 * (docs/REMAINING_WORK.md), so they only explain that and point to email.
 */
export function SsoButtons() {
  const [notice, setNotice] = useState('');
  const noticeId = useId();
  const providers = [
    { name: 'Google', mark: <GoogleMark /> },
    { name: 'Microsoft', mark: <MicrosoftMark /> },
  ];
  return (
    <div className="au-sso">
      <div className="au-sso-buttons">
        {providers.map((provider) => (
          <button
            key={provider.name}
            type="button"
            className="au-sso-button"
            aria-describedby={notice ? noticeId : undefined}
            onClick={() =>
              setNotice(`${provider.name} sign-in isn’t available yet. Use your work email below.`)
            }
          >
            {provider.mark}
            {provider.name}
          </button>
        ))}
      </div>
      {notice && (
        <p id={noticeId} className="au-sso-notice" role="status">
          {notice}
        </p>
      )}
      <p className="au-divider">
        <span>Or work email</span>
      </p>
    </div>
  );
}

export function AuthSubmit({
  children,
  busy,
  busyLabel,
}: {
  children: string;
  busy: boolean;
  busyLabel: string;
}) {
  return (
    <button className="au-submit" type="submit" disabled={busy}>
      {busy ? busyLabel : children}
      {!busy && <Icon name="arrowRight" size={13} strokeWidth={2.4} />}
    </button>
  );
}

export function AuthMessage({ children, tone }: { children: ReactNode; tone: 'error' | 'info' }) {
  return (
    <p
      className={`auth-message auth-message--${tone}`}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      {children}
    </p>
  );
}
