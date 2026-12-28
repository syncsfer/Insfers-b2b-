import { useSyncExternalStore } from 'react';

const noop = () => () => {};

/** False on the server and during hydration, true once running in the browser. */
export function useMounted(): boolean {
  return useSyncExternalStore(noop, () => true, () => false);
}
