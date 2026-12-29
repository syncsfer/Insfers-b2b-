import { formatAmount } from '@/lib/currencies';
import type { Currency } from '@/types';

/** One total per currency, since different coins are never added together. */
export function Paid({ paid }: { paid: Partial<Record<Currency, number>> }) {
  const entries = Object.entries(paid) as [Currency, number][];
  if (!entries.length) return <span className="text-gray-400">-</span>;
  return <>{entries.map(([c, minor]) => <div key={c} className="font-semibold text-gray-900">{formatAmount(minor, c)} {c}</div>)}</>;
}
