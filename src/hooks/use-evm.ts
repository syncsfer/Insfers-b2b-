'use client';

import { useCallback } from 'react';
import { useAccount, useConfig, useConnect, useDisconnect } from 'wagmi';
import { getAccount, getPublicClient, sendTransaction, switchChain, waitForTransactionReceipt } from 'wagmi/actions';
import { BaseError, UserRejectedRequestError, encodeFunctionData, erc20Abi, type Address, type Hex } from 'viem';
import { CHAIN_IDS, networkLabel, type EvmChain } from '@/lib/settlement';

type ConfiguredChain = ReturnType<typeof useConfig>['chains'][number]['id'];
export const chainId = (chain: EvmChain) => CHAIN_IDS[chain] as ConfiguredChain;

/** Broadcast, but not seen in a block yet. It may still go through. */
export class Unconfirmed extends Error {
  constructor(readonly hash: Hex) {
    super('Your wallet sent it, but the network has not confirmed it yet. Check again in a minute before retrying.');
  }
}

/** A sentence for the person at the wallet, from whatever it threw. */
function explain(error: unknown): Error {
  if (!(error instanceof BaseError)) return error instanceof Error ? error : new Error('The wallet did not respond');
  if (error.walk(e => e instanceof UserRejectedRequestError)) return new Error('You declined it in your wallet. Nothing was sent.');
  return new Error(error.shortMessage.split('following reason:').at(-1)!.trim());
}

/** Contract calls from the connected EVM wallet, each checked before it is sent. */
export function useEvm() {
  const config = useConfig();
  const { address } = useAccount();
  const { connectAsync, connectors } = useConnect();
  const { mutate: disconnect } = useDisconnect();

  /** Sends one transaction and waits for it to succeed. `onHash` runs as soon as it is broadcast. */
  const send = useCallback(async (chain: EvmChain, to: Address, data: Hex, onHash?: (hash: Hex) => void | Promise<void>) => {
    const id = chainId(chain);
    let hash: Hex;
    try {
      const account = getAccount(config);
      if (!account.address) throw new Error('Connect your wallet first');
      if (account.chainId !== id) await switchChain(config, { chainId: id });
      const client = getPublicClient(config, { chainId: id })!;
      // A dry run first, so a call that would fail costs nothing. Public nodes
      // can lag behind the approval just made, hence the retries.
      for (let tries = 0; ; tries++) {
        try {
          await client.call({ account: account.address, to, data });
          break;
        } catch (error) {
          if (tries === 3) throw error;
          await new Promise(r => setTimeout(r, 1_500));
        }
      }
      hash = await sendTransaction(config, { chainId: id, to, data });
    } catch (error) {
      throw explain(error);
    }
    await onHash?.(hash);
    let receipt;
    try {
      receipt = await waitForTransactionReceipt(config, { chainId: id, hash, timeout: 120_000 });
    } catch {
      throw new Unconfirmed(hash);
    }
    if (receipt.status !== 'success') throw new Error('The transaction failed on-chain. No tokens moved.');
    // The receipt's own hash, since a wallet can replace a transaction to speed it up.
    return receipt.transactionHash;
  }, [config]);

  /** Lets `spender` take exactly `amount`, unless it already may. Checks the balance on the way. */
  const approve = useCallback(async (chain: EvmChain, token: Address, spender: Address, amount: bigint) => {
    const owner = getAccount(config).address;
    if (!owner) throw new Error('Connect your wallet first');
    const client = getPublicClient(config, { chainId: chainId(chain) })!;
    const [balance, allowance] = await Promise.all([
      client.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [owner] }),
      client.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [owner, spender] }),
    ]).catch(() => { throw new Error(`${networkLabel(chain)} did not answer. Try again.`); });
    if (balance < amount) throw new Error(`This wallet does not hold enough on ${networkLabel(chain)}`);
    if (allowance >= amount) return;
    await send(chain, token, encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [spender, amount] }));
  }, [config, send]);

  const hasCode = useCallback(async (chain: EvmChain, at: Address) => {
    const code = await getPublicClient(config, { chainId: chainId(chain) })!.getCode({ address: at });
    return !!code && code !== '0x';
  }, [config]);

  return { address, connectors, connectAsync, disconnect, send, approve, hasCode };
}
