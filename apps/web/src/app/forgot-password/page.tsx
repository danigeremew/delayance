'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { AuthField, AuthMessage, AuthShell, AuthSubmit } from '@/components/auth/auth-shell';
import { submitAuth } from '@/lib/auth-forms';
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    try {
      await submitAuth('/auth/forgot-password', { email });
      setStatus('If an account exists, a reset link will be sent.');
    } catch {
      setStatus('If an account exists, a reset link will be sent.');
    } finally {
      setLoading(false);
    }
  }
  return (
    <AuthShell
      title="Reset your password"
      description="Enter your email and we’ll send you a reset link."
    >
      <form className="au-form" onSubmit={submit}>
        <AuthField
          id="email"
          label="Work Email"
          type="email"
          icon="mail"
          value={email}
          onChange={setEmail}
          autoComplete="email"
          placeholder="you@company.com"
        />
        {status && <AuthMessage tone="info">{status}</AuthMessage>}
        <AuthSubmit busy={loading} busyLabel="Sending…">
          Send reset link
        </AuthSubmit>
        <p className="au-alt">
          <Link href="/login">Back to sign in</Link>
        </p>
      </form>
    </AuthShell>
  );
}
