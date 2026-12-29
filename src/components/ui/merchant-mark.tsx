'use client';

import { useState } from 'react';
import type { PublicBrand } from '@/lib/settings';

/** A merchant's logo, or their initials in their own color when it is missing or will not load. */
export function MerchantMark({ name, brand }: { name: string; brand?: PublicBrand | null }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (brand?.logo && failed !== brand.logo) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- the merchant's own image, from anywhere
      <img src={brand.logo} alt={name} referrerPolicy="no-referrer" onError={() => setFailed(brand.logo)} className="mx-auto h-14 w-14 rounded-full object-cover" />
    );
  }
  return (
    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full text-lg font-bold text-white" style={{ backgroundColor: brand?.color ?? '#2563eb' }}>
      {name.slice(0, 2).toUpperCase()}
    </div>
  );
}
