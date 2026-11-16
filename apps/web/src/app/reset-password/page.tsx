'use client';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { AuthMessage, AuthShell, AuthSubmit, PasswordField } from '@/components/auth/auth-shell';
import { submitAuth } from '@/lib/auth-forms';
export default function ResetPasswordPage() {
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState('');
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const value = new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '';
    setToken(value);
    if (value) window.history.replaceState(null, '', window.location.pathname);
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== confirmPassword) {
      setMessage('Passwords do not match');
      return;
    }
    setLoading(true);
    setMessage('');
    try {
      await submitAuth('/auth/reset-password', { token, password, confirmPassword });
      setDone(true);
      setMessage('Password updated. You can now sign in.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Reset failed');
    } finally {
      setLoading(false);
    }
  }
  return (
    <AuthShell
      title="Choose a new password"
      description="Create a strong password for your Delayance account."
    >
      {!token && !done ? (
        <AuthMessage tone="error">
          This reset link is missing or invalid.{' '}
          <Link href="/forgot-password">Request another link</Link>.
        </AuthMessage>
      ) : (
        <form className="au-form" onSubmit={submit}>
          {!done && (
            <>
              <PasswordField
                id="password"
                label="New password"
                value={password}
                onChange={setPassword}
                autoComplete="new-password"
              />
              <PasswordField
                id="confirmPassword"
                label="Confirm password"
                value={confirmPassword}
                onChange={setConfirmPassword}
                autoComplete="new-password"
              />
            </>
          )}
          {message && <AuthMessage tone={done ? 'info' : 'error'}>{message}</AuthMessage>}
          {!done && (
            <AuthSubmit busy={loading} busyLabel="Updating…">
              Update password
            </AuthSubmit>
          )}
          <p className="au-alt">
            <Link href="/login">Back to sign in</Link>
          </p>
        </form>
      )}
    </AuthShell>
  );
}
