'use client';

import { useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { Heading, Problem, Submit, useLinkToken } from '../parts';

/** A button rather than on opening, because mail scanners open links and would use it up. */
export default function VerifyEmailPage() {
  const token = useLinkToken();
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState('');

  if (state === 'done') {
    return <><Heading title="Email confirmed">Your account can now send emails to your customers.</Heading><Link href="/dashboard" className="font-medium text-blue-600">Go to your dashboard</Link></>;
  }
  return (
    <form
      className="space-y-4"
      onSubmit={async e => {
        e.preventDefault();
        setState('busy'); setError('');
        try {
          await api('/api/auth/verify', 'POST', { token });
          setState('done');
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : 'Something went wrong. Try again.');
          setState('idle');
        }
      }}
    >
      <Heading title="Confirm your email">Press the button to confirm this address is yours.</Heading>
      {error && <Problem>{error}. You can send a new link from Settings, Emails.</Problem>}
      <Submit busy={state === 'busy'} disabled={!token}>Confirm email</Submit>
    </form>
  );
}
