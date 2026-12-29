'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { authInput, Heading, Labelled, Problem, Submit, useLinkToken } from '../parts';

interface Invitation { business: string; email: string; name: string; role: string; hasAccount: boolean }

export default function InvitePage() {
  const token = useLinkToken();
  const { data, error, isPending } = useQuery({
    queryKey: ['invite', token], enabled: !!token, retry: false, staleTime: Infinity,
    queryFn: () => api<Invitation>('/api/auth/invite', 'POST', { token }),
  });
  if (token === '') return <Heading title="Invitation">This link is incomplete. Open it again from the message you were sent.</Heading>;
  if (error) return <Heading title="Invitation">{error.message}</Heading>;
  if (isPending || !token) return <p className="text-sm text-gray-400">Opening your invitation…</p>;
  return <Accept token={token} invitation={data} />;
}

function Accept({ token, invitation: { business, email, name: suggested, role, hasAccount } }: { token: string; invitation: Invitation }) {
  const [name, setName] = useState(suggested);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form
      className="space-y-4"
      onSubmit={async e => {
        e.preventDefault();
        setBusy(true); setError('');
        try {
          const reply = await api<{ twoFactor?: boolean }>('/api/auth/invite', 'POST', { token, accept: true, name, password, code: code || undefined });
          if (!reply.twoFactor) { window.location.href = '/dashboard'; return; }
          setNeedsCode(true);
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : 'Something went wrong. Try again.');
        }
        setBusy(false);
      }}
    >
      <Heading title={`Join ${business}`}>
        You are invited as <span className="font-medium capitalize text-gray-700">{role}</span>, with <span className="font-medium text-gray-700">{email}</span>.
        {hasAccount && ' You already have an account, so enter its password.'}
      </Heading>
      {!hasAccount && <Labelled label="Your name"><input className={authInput} value={name} onChange={e => setName(e.target.value)} /></Labelled>}
      <Labelled label={hasAccount ? 'Your password' : 'Choose a password (at least 8 characters)'}>
        <input className={authInput} type="password" autoComplete={hasAccount ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} />
      </Labelled>
      {needsCode && <Labelled label="Code from your authenticator app"><input className={authInput} autoComplete="one-time-code" autoFocus value={code} onChange={e => setCode(e.target.value)} /></Labelled>}
      {error && <Problem>{error}</Problem>}
      <Submit busy={busy} disabled={password.length < 8 || (needsCode && !code)}>Join {business}</Submit>
    </form>
  );
}
