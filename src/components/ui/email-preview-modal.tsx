'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Eye, Code2, Mail, Send } from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import { Button, inputClass, useAction } from '@/components/ui/form';
import { useAccountInfo, useMail } from '@/lib/account';
import type { RenderedEmail } from '@/lib/email';
import { useSendEmail } from '@/lib/records';

/**
 * Shows exactly what a customer will receive.
 *
 * Merchants never see their own transactional email — it goes to someone else.
 * Putting the real rendered message one click from the action that sends it is
 * the difference between copy that has been read and copy that has not.
 */
export function EmailPreviewModal({
  open,
  onClose,
  email,
  title = 'Email preview',
  send,
}: {
  open: boolean;
  onClose: () => void;
  email: RenderedEmail | null;
  title?: string;
  /** Set when the email can be sent from here. */
  send?: { kind: 'invoice' | 'refund' | 'link'; id: string; to?: string };
}) {
  const [view, setView] = useState<'html' | 'text'>('html');

  return (
    <Modal open={open} onClose={onClose} title={title} size="lg" footer={send && email ? <SendNow key={send.id} send={send} onSent={onClose} /> : undefined}>
      {!email ? (
        <p className="py-8 text-center text-sm text-gray-400">Nothing to preview.</p>
      ) : (
        <div className="space-y-3">
          {/* What it looks like in an inbox list */}
          <div className="rounded-lg border border-gray-200 p-3">
            <div className="flex items-start gap-2.5">
              <Mail size={14} className="mt-0.5 shrink-0 text-gray-300" />
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-gray-900">{email.subject}</p>
                <p className="text-[12px] text-gray-400">{email.preheader}</p>
                <p className="mt-0.5 text-[11px] text-gray-400">To {email.to || '—'}</p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-0.5 p-0.5 bg-gray-100 rounded-md w-fit">
            <button
              onClick={() => setView('html')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[12px] font-medium ${
                view === 'html' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500'
              }`}
            >
              <Eye size={12} /> Rendered
            </button>
            <button
              onClick={() => setView('text')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[12px] font-medium ${
                view === 'text' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500'
              }`}
            >
              <Code2 size={12} /> Plain text
            </button>
          </div>

          {view === 'html' ? (
            <iframe
              title="Email preview"
              srcDoc={email.html}
              sandbox=""
              className="w-full rounded-lg border border-gray-200 bg-white"
              style={{ height: 460 }}
            />
          ) : (
            <pre className="rounded-lg border border-gray-200 bg-gray-50 p-3.5 overflow-auto" style={{ maxHeight: 460 }}>
              <code className="text-[12px] leading-relaxed font-mono text-gray-700 whitespace-pre-wrap">
                {email.text}
              </code>
            </pre>
          )}
        </div>
      )}
    </Modal>
  );
}

function SendNow({ send, onSent }: { send: { kind: 'invoice' | 'refund' | 'link'; id: string; to?: string }; onSent: () => void }) {
  const { account } = useAccountInfo();
  const mail = useMail();
  const sendEmail = useSendEmail();
  const { run, busy } = useAction();
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  if (!account) return <p className="text-xs text-gray-500">This is sample data, so nothing is sent.</p>;
  if (!mail.on) {
    return <p className="text-xs text-gray-500">{mail.reason}. <Link href="/dashboard/settings?tab=emails" className="text-blue-600 hover:underline">See email settings</Link></p>;
  }
  const address = send.to ?? to;
  return (
    <form
      className="flex w-full flex-wrap items-center gap-2"
      onSubmit={async e => {
        e.preventDefault();
        if (await run(() => sendEmail(send.kind, send.id, address, note), `Sent to ${address}`)) onSent();
      }}
    >
      {!send.to && (
        <>
          <input aria-label="Send to" type="email" required className={`${inputClass} !w-56`} placeholder="customer@example.com" value={to} onChange={e => setTo(e.target.value)} />
          <input aria-label="Note" className={`${inputClass} !w-56`} placeholder="Add a note (optional)" value={note} onChange={e => setNote(e.target.value)} />
        </>
      )}
      <Button type="submit" icon={Send} busy={busy}>{send.to ? `Send to ${send.to}` : 'Send'}</Button>
    </form>
  );
}
