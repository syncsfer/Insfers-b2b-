'use client';

import { IS_TESTNET, networkLabel, payoutFor, tokenAddressFor } from '@/lib/settlement';
import type { Chain, Currency, PayoutAddresses } from '@/types';

/** Which wallets these networks pay into, and whether each one is usable. */
export function payoutNeeds(currency: Currency, chains: Chain[], payout: PayoutAddresses) {
  // A coin with no token contract cannot settle, so it asks for neither.
  const settling = chains.filter(c => tokenAddressFor(currency, c));
  const needsEvm = settling.some(c => c !== 'solana');
  const needsSolana = settling.includes('solana');
  return {
    settling, needsEvm, needsSolana,
    evmOk: !needsEvm || !!payoutFor(payout, 'base'),
    solanaOk: !needsSolana || !!payoutFor(payout, 'solana'),
  };
}

export function PayoutFields({ needs, payout, setPayout, note }: {
  needs: ReturnType<typeof payoutNeeds>;
  payout: PayoutAddresses;
  setPayout: (changes: Partial<PayoutAddresses>) => void;
  note?: string;
}) {
  if (!needs.needsEvm && !needs.needsSolana) return null;
  return (
    <div className="space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
      <div>
        <p className="text-sm font-medium text-gray-700">Where you get paid</p>
        <p className="text-[11px] text-gray-500">
          Wallets you hold the keys to. Payments go straight there
          {IS_TESTNET && <> on test networks: {needs.settling.map(networkLabel).join(', ')}</>}. {note}
        </p>
      </div>
      {needs.needsEvm && (
        <PayoutField
          label="Ethereum-style wallet (0x…)"
          value={payout.evm}
          onChange={evm => setPayout({ evm })}
          valid={!!payoutFor(payout, 'base')}
          error="Enter a valid 0x wallet address"
        />
      )}
      {needs.needsSolana && (
        <PayoutField
          label="Solana wallet"
          value={payout.solana}
          onChange={solana => setPayout({ solana })}
          valid={!!payoutFor(payout, 'solana')}
          error="Enter a Solana wallet address, not a token account"
        />
      )}
    </div>
  );
}

function PayoutField({ label, value, onChange, valid, error }: {
  label: string; value: string; onChange: (v: string) => void; valid: boolean; error: string;
}) {
  return (
    <label className="block text-[12px] font-medium text-gray-600">
      {label}
      <input
        value={value}
        onChange={e => onChange(e.target.value.trim())}
        spellCheck={false}
        autoComplete="off"
        className={`w-full mt-1 px-3 py-2 text-xs font-mono border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 ${
          value && !valid ? 'border-red-300' : 'border-gray-200'
        }`}
      />
      {value && !valid && <span className="mt-1 block text-[11px] text-red-600">{error}</span>}
    </label>
  );
}
