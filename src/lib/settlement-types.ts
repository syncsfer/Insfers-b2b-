import type { SettlementBlocker } from './settlement';

/** Where a live payment has got to. Shared by the EVM and Solana paths. */
export type SettlementPhase =
  | 'blocked'
  | 'disconnected'
  | 'connecting'
  | 'wrong_network'
  | 'loading'       // reading token and balance
  | 'unreachable'   // the network's RPC did not answer; `retry` re-reads
  | 'insufficient'
  | 'no_gas'        // has the token, but no native coin to pay the fee
  | 'ready'
  | 'signing'       // waiting on the wallet
  | 'confirming'    // broadcast; txHash is set
  | 'settled'
  | 'failed';

export interface Settlement {
  phase: SettlementPhase;
  blocker: SettlementBlocker | null;
  /** Payer's token balance in the app's minor units, once known. */
  balanceMinor: number | null;
  txHash: string | null;
  error: string | null;
  /**
   * Failed, but a transaction was broadcast and its outcome is unknown. The
   * payer must check it before paying again, or they may pay twice.
   */
  uncertain: boolean;
  connectors: { id: string; name: string; icon?: string }[];
  connect: (connectorId: string) => void;
  disconnect: () => void;
  switchNetwork: () => void;
  pay: () => void;
  /** Re-read after `unreachable`, `insufficient` or `no_gas`. */
  retry: () => void;
  /** Look up the broadcast transaction again. Never sends anything. */
  checkAgain: () => void;
  address: string | undefined;
}
