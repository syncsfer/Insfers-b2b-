'use client';

import { useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { authInput, Heading, Labelled, Problem, Submit, useLinkToken } from '../parts';

export default function ResetPasswordPage() {
  const token = useLinkToken();
  const [password, setPassword] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState('');

  if (state === 'done') {
    return <><Heading title="Password changed">You have been signed out everywhere. Sign in with your new password.</Heading><Link href="/login" className="font-medium text-blue-600">Sign in</Link></>;
  }
  return (
    <form
      className="space-y-4"
      onSubmit={async e => {
        e.preventDefault();
        setState('busy'); setError('');
        try {
          await api('/api/auth/reset', 'POST', { token, password });
          setState('done');
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : 'Something went wrong. Try again.');
          setState('idle');
        }
      }}
    >
      <Heading title="Choose a new password">At least 8 characters.</Heading>
      <Labelled label="New password">
        <input className={authInput} type="password" autoComplete="new-password" autoFocus value={password} onChange={e => setPassword(e.target.value)} />
      </Labelled>
      {token === '' && <Problem>This link is incomplete. Open it again from the email.</Problem>}
      {error && <Problem>{error} <Link href="/forgot-password" className="font-medium underline">Get a new link</Link></Problem>}
      <Submit busy={state === 'busy'} disabled={password.length < 8 || !token}>Set new password</Submit>
    </form>
  );
}
