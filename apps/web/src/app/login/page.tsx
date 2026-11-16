'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import {
  AuthField,
  AuthMessage,
  AuthShell,
  AuthSubmit,
  PasswordField,
  SsoButtons,
} from '@/components/auth/auth-shell';
import { submitAuth, type AuthResult } from '@/lib/auth-forms';
import { useAuth } from '@/lib/auth-context';

export default function LoginPage() {
  const router = useRouter();
  const { setAuthSession } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const result = await submitAuth<AuthResult>('/auth/login', { email, password });
      setAuthSession(result.accessToken, result.user);
      router.replace('/projects');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Sign in failed');
    } finally {
      setLoading(false);
    }
  }
  return (
    <AuthShell
      mode="login"
      title="Welcome Back"
      description="Log in to your Delayance AI research & document workspace."
    >
      <SsoButtons />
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
        <PasswordField
          id="password"
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          placeholder="Enter your password"
          labelAction={
            <Link className="au-label-link" href="/forgot-password">
              Forgot password?
            </Link>
          }
        />
        {error && <AuthMessage tone="error">{error}</AuthMessage>}
        <AuthSubmit busy={loading} busyLabel="Signing in…">
          Sign In to Workspace
        </AuthSubmit>
      </form>
    </AuthShell>
  );
}
