'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import { ShieldCheck } from 'lucide-react';
import { Button, Field, inputClass, useAction, useCopy } from '@/components/ui/form';
import { useAccountInfo } from '@/lib/account';
import { api } from '@/lib/api';
import { Card } from './parts';

export function SecuritySection() {
  const { account } = useAccountInfo();
  if (!account) {
    return <Card title="Security"><p className="text-sm text-gray-500">Passwords and two-factor belong to a real account. Sign up on a site with a database to use them.</p></Card>;
  }
  return (
    <div className="space-y-4">
      <TwoFactor on={account.person.twoFactor} />
      <Password />
    </div>
  );
}

function TwoFactor({ on }: { on: boolean }) {
  const router = useRouter();
  const copy = useCopy();
  const { run, busy } = useAction();
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [turningOff, setTurningOff] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const send = <T,>(body: object) => api<T>('/api/account/two-factor', 'POST', body);

  const codeInput = (
    <input className={`${inputClass} !w-40 font-mono`} value={code} onChange={e => setCode(e.target.value)} autoComplete="one-time-code" placeholder="000000" />
  );

  if (codes) {
    return (
      <Card title="Save your recovery codes" description="If you lose your phone, each of these signs you in once. They are not shown again.">
        <div className="grid grid-cols-2 gap-2 rounded-lg bg-gray-50 p-4 font-mono text-sm text-gray-900">{codes.map(c => <span key={c}>{c}</span>)}</div>
        <div className="mt-4 flex gap-2">
          <Button tone="plain" onClick={() => copy(codes.join('\n'), 'Codes')}>Copy codes</Button>
          <Button onClick={() => { setCodes(null); router.refresh(); }}>I have saved them</Button>
        </div>
      </Card>
    );
  }

  return (
    <Card title="Two-factor authentication" description="Ask for a code from your phone as well as your password when you sign in.">
      {on ? (
        <div className="space-y-4">
          <p className="flex items-center gap-2 text-sm font-medium text-green-700"><ShieldCheck size={16} /> Two-factor is on</p>
          {turningOff ? (
            <>
              <Field label="Your password"><input className={inputClass} type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
              <Field label="Code from your app, or a recovery code">{codeInput}</Field>
              <Button tone="danger" busy={busy} disabled={!password || !code} onClick={() => run(async () => {
                await send({ action: 'disable', password, code });
                setTurningOff(false); setCode(''); setPassword('');
                router.refresh();
              }, 'Two-factor is off')}>Turn off two-factor</Button>
            </>
          ) : <Button tone="danger" onClick={() => setTurningOff(true)}>Turn off…</Button>}
        </div>
      ) : setup ? (
        <div className="space-y-4">
          <p className="text-sm text-gray-600">Scan this with an authenticator app such as Google Authenticator, 1Password or Authy.</p>
          <Qr value={setup.uri} />
          <p className="text-xs text-gray-500">Can’t scan it? Type this key into the app: <span className="break-all font-mono text-gray-900">{setup.secret}</span></p>
          <Field label="The 6-digit code it shows">{codeInput}</Field>
          <Button busy={busy} disabled={code.trim().length !== 6} onClick={() => run(async () => {
            const made = await send<{ codes: string[] }>({ action: 'confirm', code });
            setCodes(made.codes); setSetup(null); setCode('');
          })}>Turn on two-factor</Button>
        </div>
      ) : (
        <Button busy={busy} onClick={() => run(async () => setSetup(await send({ action: 'start' })))}>Set up two-factor</Button>
      )}
    </Card>
  );
}

function Qr({ value }: { value: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    QRCode.toDataURL(value, { margin: 1, width: 360 }).then(url => { if (current) setSrc(url); });
    return () => { current = false; };
  }, [value]);
  // eslint-disable-next-line @next/next/no-img-element -- made in the browser
  return src ? <img src={src} alt="Two-factor setup code" className="h-44 w-44 rounded-lg border border-gray-200" /> : <div className="h-44 w-44 rounded-lg bg-gray-100" />;
}

function Password() {
  const { run, busy } = useAction();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  return (
    <Card title="Password" description="Changing it signs you out on every other device.">
      <form
        className="space-y-4"
        onSubmit={async e => {
          e.preventDefault();
          if (await run(() => api('/api/account/password', 'POST', { current, next }), 'Password changed')) { setCurrent(''); setNext(''); }
        }}
      >
        <Field label="Current password"><input className={inputClass} type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} /></Field>
        <Field label="New password" hint="At least 8 characters."><input className={inputClass} type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} /></Field>
        <Button type="submit" busy={busy} disabled={!current || next.length < 8}>Change password</Button>
      </form>
    </Card>
  );
}
