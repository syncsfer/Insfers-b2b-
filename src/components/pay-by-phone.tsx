'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Copy, Download, ExternalLink, Smartphone } from 'lucide-react';
import { Button, useCopy } from '@/components/ui/form';
import { Modal } from '@/components/ui/modal';
import { useMounted } from '@/hooks/use-mounted';
import { usePublicItem } from '@/lib/records';
import { cn } from '@/lib/utils';
import type { Chain } from '@/types';

/** A QR code of a web address, sharp enough to print. */
function useQr(url: string | null) {
  return useQuery({
    queryKey: ['qr', url],
    enabled: !!url,
    staleTime: Infinity,
    queryFn: async () => (await import('qrcode')).toDataURL(url!, { width: 880, margin: 2 }),
  }).data;
}

export function Qr({ url, size }: { url: string | null; size: number }) {
  const src = useQr(url);
  return src
    // eslint-disable-next-line @next/next/no-img-element -- generated here, nothing to optimise
    ? <img src={src} alt="QR code that opens this payment" width={size} height={size} className="rounded-lg border border-gray-200" />
    : <div style={{ width: size, height: size }} className="rounded-lg bg-gray-50" />;
}

/** This page's address, with the network the payer has picked. Null until the browser is running. */
function usePageUrl(chain?: Chain): string | null {
  // From the router: during a page change, window.location still has the page before.
  const path = usePathname();
  const query = new URLSearchParams(useSearchParams());
  if (!useMounted()) return null;
  if (chain) query.set('chain', chain);
  return `${window.location.origin}${path}${query.size ? `?${query}` : ''}`;
}

/**
 * Lets someone at a computer carry on with this page on their phone.
 * `invoiceId` is watched while the code is showing, so the page that shows it
 * notices when the phone has paid.
 */
export function PhoneQr({ chain, invoiceId = null, print, className }: {
  chain?: Chain; invoiceId?: string | null; print?: boolean; className?: string;
}) {
  const url = usePageUrl(chain);
  usePublicItem(invoiceId, 5_000);
  return (
    <div className={cn(
      'items-center gap-4 rounded-xl border border-gray-200 p-4 text-left',
      print ? 'hidden break-inside-avoid print:flex' : 'flex pointer-coarse:hidden print:hidden', className,
    )}>
      <Qr url={url} size={print ? 150 : 116} />
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-gray-900"><Smartphone size={14} /> {print ? 'Scan to pay' : 'Pay with your phone'}</p>
        <p className="mt-1 text-xs leading-relaxed text-gray-500">
          {print ? <span className="break-all">{url}</span> : 'Scan this with your phone’s camera, then open the payment in your wallet app.'}
        </p>
      </div>
    </div>
  );
}

/** Links that reopen an address inside a wallet app's own browser, in the form each wallet documents. */
function walletLinks(url: string, chain: Chain) {
  const encoded = encodeURIComponent(url);
  if (chain === 'solana') {
    return [{ name: 'Phantom', href: `https://phantom.app/ul/browse/${encoded}?ref=${encodeURIComponent(new URL(url).origin)}` }];
  }
  return [
    { name: 'MetaMask', href: `https://link.metamask.io/dapp/${url.replace(/^https?:\/\//, '')}` },
    { name: 'Coinbase Wallet', href: `https://go.cb-w.com/dapp?cb_url=${encoded}` },
    { name: 'Trust Wallet', href: `https://link.trustwallet.com/open_url?coin_id=60&url=${encoded}` },
  ];
}

/** For phones, where an ordinary browser cannot reach the wallet app. */
export function OpenInWallet({ chain }: { chain: Chain }) {
  const url = usePageUrl(chain);
  return (
    <div className="hidden space-y-2 pointer-coarse:block">
      <p className="text-center text-sm text-gray-500">Open this page in your wallet app to continue.</p>
      {url && walletLinks(url, chain).map(w => (
        <a key={w.name} href={w.href} className="flex h-12 items-center justify-between rounded-xl border border-gray-200 bg-white px-4 text-sm font-medium text-gray-900 active:bg-gray-50">
          Open in {w.name} <ExternalLink size={14} className="text-gray-400" />
        </a>
      ))}
      <p className="text-center text-xs text-gray-400">Another wallet? Copy this page’s address into the browser inside it.</p>
    </div>
  );
}

/** For the merchant: a code to show on a screen or print at the till. */
export function QrModal({ url, title, onClose }: { url: string; title: string; onClose: () => void }) {
  const src = useQr(url);
  const copy = useCopy();
  return (
    <Modal open onClose={onClose} title={title}>
      <div className="flex flex-col items-center text-center">
        <Qr url={url} size={240} />
        <p className="mt-4 text-sm text-gray-600">Customers scan this with their phone to pay.</p>
        <p className="mt-1 break-all font-mono text-xs text-gray-400">{url}</p>
        <div className="mt-4 flex gap-2">
          <a href={src} download={`${url.split('/').pop()?.split('?')[0]}-qr.png`} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700">
            <Download size={12} /> Download
          </a>
          <Button small tone="plain" icon={Copy} onClick={() => copy(url)}>Copy link</Button>
        </div>
      </div>
    </Modal>
  );
}
