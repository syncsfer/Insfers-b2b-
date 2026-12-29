import type { CategoryAccent } from '@/types';

/** Shared by the forms and by the server, which checks what they send. */
export const CATEGORY_ACCENT_NAMES: CategoryAccent[] = ['blue', 'violet', 'emerald', 'amber', 'rose', 'slate'];

export const SUBSCRIPTION_INTERVALS = ['week', 'month', 'year'] as const;
export type SubscriptionInterval = (typeof SUBSCRIPTION_INTERVALS)[number];
