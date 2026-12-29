'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

export interface NavGroup { name: string; pages: { slug: string; title: string }[] }

export function DocsNav({ groups }: { groups: NavGroup[] }) {
  const pathname = usePathname();
  const item = (href: string, title: string) => (
    <Link
      key={href} href={href} aria-current={pathname === href ? 'page' : undefined}
      className={cn('block rounded-md px-2.5 py-1.5 text-[13px]',
        pathname === href ? 'bg-blue-50 font-medium text-blue-700' : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900')}
    >
      {title}
    </Link>
  );
  const list = (
    <>
      {item('/developers', 'Overview')}
      {groups.map(g => (
        <div key={g.name} className="mt-5">
          <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500">{g.name}</p>
          <div className="space-y-0.5">{g.pages.map(p => item(`/developers/${p.slug}`, p.title))}</div>
        </div>
      ))}
    </>
  );
  return (
    <>
      <nav aria-label="Docs" className="hidden w-[232px] shrink-0 py-10 lg:block">
        <div className="sticky top-[72px] max-h-[calc(100vh-96px)] overflow-y-auto pb-6 pr-2">{list}</div>
      </nav>
      {/* Keyed, so it closes on arrival. */}
      <details key={pathname} className="mt-4 rounded-lg border border-gray-200 lg:hidden">
        <summary className="cursor-pointer px-4 py-2.5 text-sm font-medium text-gray-700">All pages</summary>
        <nav aria-label="Docs" className="px-2 pb-3">{list}</nav>
      </details>
    </>
  );
}
