'use client';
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
import { MIN_PASSWORD_LENGTH } from '@/lib/password-strength';

export default function RegisterPage() {
  const router = useRouter();
  const { setAuthSession } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('Enter your full name');
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters for your password`);
      return;
    }
    setLoading(true);
    try {
      const result = await submitAuth<AuthResult>('/auth/register', {
        name: name.trim(),
        email,
        password,
      });
      setAuthSession(result.accessToken, result.user);
      router.replace('/projects');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  }
  return (
    <AuthShell
      mode="register"
      title="Create your account"
      description="Start organizing documents, data, and notes in seconds."
    >
      <SsoButtons />
      <form className="au-form" onSubmit={submit}>
        <AuthField
          id="name"
          label="Full Name"
          icon="contact"
          value={name}
          onChange={setName}
          autoComplete="name"
          placeholder="Ava Writer"
        />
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
          label="Set Password"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
          showStrength
        />
        {error && <AuthMessage tone="error">{error}</AuthMessage>}
        <AuthSubmit busy={loading} busyLabel="Creating account…">
          Create Account
        </AuthSubmit>
      </form>
    </AuthShell>
  );
}
