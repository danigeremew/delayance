'use client';
import { useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';
import {
  emptyCode,
  insertDigits,
  isCompleteCode,
  removeDigit,
  VERIFICATION_CODE_LENGTH,
} from '@/lib/verification-code';
import { AuthMessage, AuthShell, AuthSubmit } from './auth-shell';

/**
 * "Check your email" step from the Figma "Verify email" frame.
 *
 * UI only: the API has no email verification yet, so no route renders this.
 * When the backend exists, render it from the signup flow and pass the
 * handlers that call the new endpoints.
 */
export function VerifyEmailScreen({
  email,
  validForMinutes = 10,
  onVerify,
  onResend,
  onChangeEmail,
}: {
  email: string;
  validForMinutes?: number;
  onVerify: (code: string) => Promise<void>;
  onResend: () => Promise<void>;
  onChangeEmail: () => void;
}) {
  const [digits, setDigits] = useState(emptyCode);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);

  function update(next: { digits: string[]; focus: number }) {
    setDigits(next.digits);
    setError('');
    inputs.current[next.focus]?.focus();
  }

  function onKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace') {
      event.preventDefault();
      update(removeDigit(digits, index));
    } else if (event.key === 'ArrowLeft' && index > 0) {
      inputs.current[index - 1]?.focus();
    } else if (event.key === 'ArrowRight' && index < VERIFICATION_CODE_LENGTH - 1) {
      inputs.current[index + 1]?.focus();
    }
  }

  function onPaste(index: number, event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    update(insertDigits(digits, index, event.clipboardData.getData('text')));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isCompleteCode(digits)) {
      setError(`Enter all ${VERIFICATION_CODE_LENGTH} digits of the code.`);
      return;
    }
    setVerifying(true);
    setNotice('');
    try {
      await onVerify(digits.join(''));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Verification failed. Please try again.');
    } finally {
      setVerifying(false);
    }
  }

  async function resend() {
    setResending(true);
    setError('');
    try {
      await onResend();
      setDigits(emptyCode());
      setNotice('We sent you a new code.');
      inputs.current[0]?.focus();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not resend the code.');
    } finally {
      setResending(false);
    }
  }

  return (
    <AuthShell
      eyebrow="Verify your email"
      title="Check your email"
      description={
        <>
          <p>We sent a {VERIFICATION_CODE_LENGTH}-digit verification code to</p>
          <p className="au-email">{email}</p>
        </>
      }
    >
      <form className="au-form au-verify" onSubmit={submit} noValidate>
        <fieldset className="au-code">
          <legend>Verification code</legend>
          <div className="au-code-boxes">
            {digits.map((digit, index) => (
              <input
                key={index}
                ref={(node) => {
                  inputs.current[index] = node;
                }}
                className="au-code-box"
                inputMode="numeric"
                autoComplete={index === 0 ? 'one-time-code' : 'off'}
                pattern="[0-9]*"
                maxLength={VERIFICATION_CODE_LENGTH}
                placeholder="–"
                aria-label={`Digit ${index + 1} of ${VERIFICATION_CODE_LENGTH}`}
                value={digit}
                onChange={(event) => update(insertDigits(digits, index, event.target.value))}
                onKeyDown={(event) => onKeyDown(index, event)}
                onPaste={(event) => onPaste(index, event)}
                onFocus={(event) => event.target.select()}
              />
            ))}
          </div>
          <p className="au-hint-text">Your code is valid for {validForMinutes} minutes.</p>
        </fieldset>
        {error && <AuthMessage tone="error">{error}</AuthMessage>}
        {notice && <AuthMessage tone="info">{notice}</AuthMessage>}
        <div className="au-verify-actions">
          <AuthSubmit busy={verifying} busyLabel="Verifying…">
            Verify email
          </AuthSubmit>
          <p className="au-resend">
            Didn’t receive it?{' '}
            <button type="button" className="au-text-button" onClick={resend} disabled={resending}>
              {resending ? 'Sending…' : 'Resend code'}
            </button>
          </p>
        </div>
        <div className="au-verify-help">
          <p>Check your spam folder, or try another email address.</p>
          <button type="button" className="au-text-button" onClick={onChangeEmail}>
            Change email address
          </button>
        </div>
      </form>
    </AuthShell>
  );
}
