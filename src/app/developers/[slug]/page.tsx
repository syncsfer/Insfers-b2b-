import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { AlertTriangle, ArrowUpRight, Info } from 'lucide-react';
import { API_ENDPOINTS, API_OBJECTS } from '@/lib/api-reference';
import { DOCS, getDoc, MOVED, type DocSection } from '@/lib/docs';
import { CodeBlock, Prose } from '../code-block';
import { EndpointCard, ObjectCard } from '../endpoint-card';

type Props = { params: Promise<{ slug: string }> };

export const generateStaticParams = () => DOCS.map(d => ({ slug: d.slug }));

export async function generateMetadata({ params }: Props) {
  const doc = getDoc((await params).slug);
  return doc ? { title: `${doc.title} — Chain Payments docs`, description: doc.summary } : { title: 'Not found — Chain Payments docs' };
}

const anchor = (heading: string) => heading.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function Section({ section: s }: { section: DocSection }) {
  const Icon = s.note?.tone === 'warn' ? AlertTriangle : Info;
  return (
    <section id={s.heading && anchor(s.heading)} className="mt-10 scroll-mt-20 space-y-4 text-[15px] leading-relaxed text-gray-600">
      {s.heading && <h2 className="text-lg font-semibold text-gray-900">{s.heading}</h2>}
      {s.body?.map(p => <p key={p}><Prose>{p}</Prose></p>)}
      {s.steps && <ol className="list-decimal space-y-2 pl-5 marker:font-semibold marker:text-gray-400">{s.steps.map(x => <li key={x}><Prose>{x}</Prose></li>)}</ol>}
      {s.bullets && <ul className="list-disc space-y-2 pl-5 marker:text-gray-300">{s.bullets.map(x => <li key={x}><Prose>{x}</Prose></li>)}</ul>}
      {s.table && (
        <div className="overflow-x-auto rounded-xl border border-gray-200">
          <table className="w-full min-w-[420px] text-left text-[13px]">
            <thead className="border-b border-gray-200 bg-gray-50 text-[11px] uppercase tracking-wide text-gray-500">
              <tr>{s.table.headers.map(h => <th key={h} className="px-3.5 py-2.5 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {s.table.rows.map(([first, ...rest]) => (
                <tr key={first}>
                  <th scope="row" className="whitespace-nowrap px-3.5 py-2.5 align-top font-medium text-gray-900">{/^[a-z_.]+$/.test(first) ? <code className="font-mono">{first}</code> : first}</th>
                  {rest.map((cell, i) => <td key={i} className="px-3.5 py-2.5 align-top">{cell}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {s.code && <CodeBlock samples={s.code} />}
      {s.object && <ObjectCard id={s.object} />}
      {s.endpoints?.map(id => <EndpointCard key={id} endpoint={API_ENDPOINTS.find(e => e.id === id)!} />)}
      {s.note && (
        <div className={`flex gap-2.5 rounded-lg border p-3.5 text-[13px] text-gray-700 ${s.note.tone === 'warn' ? 'border-amber-200 bg-amber-50' : 'border-blue-200 bg-blue-50'}`}>
          <Icon size={15} className={`mt-0.5 shrink-0 ${s.note.tone === 'warn' ? 'text-amber-600' : 'text-blue-600'}`} />
          <p><Prose>{s.note.text}</Prose></p>
        </div>
      )}
    </section>
  );
}

export default async function DocPage({ params }: Props) {
  const { slug } = await params;
  const doc = getDoc(slug);
  if (!doc) return Object.hasOwn(MOVED, slug) ? redirect(`/developers/${MOVED[slug]}`) : notFound();
  const headings = doc.sections.flatMap(s => s.heading ?? []);
  return (
    <div className="flex gap-12">
      <article className="min-w-0 max-w-3xl flex-1">
        <p className="text-[13px] text-gray-500">{doc.group}</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-gray-900">{doc.title}</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-gray-600">{doc.summary}</p>
        {doc.dashboard && (
          <Link href={doc.dashboard} className="mt-3 inline-flex items-center gap-1 text-[13px] font-medium text-blue-600 hover:underline">
            Open in the dashboard <ArrowUpRight size={13} />
          </Link>
        )}
        {doc.sections.map((s, i) => <Section key={i} section={s} />)}
        {slug === 'api-reference' && <Reference />}
        {doc.next && (
          <nav aria-label="Read next" className="mt-14 border-t border-gray-200 pt-6">
            <h2 className="text-sm font-semibold text-gray-900">Read next</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {doc.next.map(n => {
                const page = getDoc(n)!;
                return (
                  <Link key={n} href={`/developers/${n}`} className="rounded-xl border border-gray-200 p-3.5 hover:bg-gray-50">
                    <span className="text-[13px] font-semibold text-gray-900">{page.title}</span>
                    <span className="mt-1 block text-[12px] leading-relaxed text-gray-500">{page.summary}</span>
                  </Link>
                );
              })}
            </div>
          </nav>
        )}
      </article>
      {headings.length > 1 && (
        <nav aria-label="On this page" className="hidden w-52 shrink-0 xl:block">
          <div className="sticky top-24 space-y-2 border-l border-gray-200 pl-4 text-[12.5px]">
            <p className="font-semibold text-gray-900">On this page</p>
            {headings.map(h => <a key={h} href={`#${anchor(h)}`} className="block text-gray-500 hover:text-gray-900">{h}</a>)}
          </div>
        </nav>
      )}
    </div>
  );
}

function Reference() {
  const groups = [...new Set(API_ENDPOINTS.map(e => e.path.split('/')[1]))];
  const name = (g: string) => (g === 'me' ? 'Your key' : g[0].toUpperCase() + g.slice(1).replace('_', ' '));
  return (
    <>
      <section className="mt-10">
        <h2 className="text-lg font-semibold text-gray-900">All endpoints</h2>
        <ul className="mt-4 divide-y divide-gray-100 rounded-xl border border-gray-200 text-[13px]">
          {API_ENDPOINTS.map(e => (
            <li key={e.id}>
              <a href={`#${e.id}`} className="flex flex-wrap gap-x-3 px-4 py-2 hover:bg-gray-50">
                <code className="w-10 font-mono text-gray-500">{e.method}</code>
                <code className="w-64 font-mono text-gray-900">{e.path}</code>
                <span className="text-gray-500"><Prose>{e.summary}</Prose></span>
              </a>
            </li>
          ))}
        </ul>
      </section>
      {groups.map(g => (
        <section key={g} id={g} className="mt-12 scroll-mt-20 space-y-4">
          <h2 className="text-lg font-semibold text-gray-900">{name(g)}</h2>
          {API_ENDPOINTS.filter(e => e.path.split('/')[1] === g).map(e => <EndpointCard key={e.id} endpoint={e} />)}
        </section>
      ))}
      <h2 className="mt-16 text-2xl font-bold text-gray-900">Objects</h2>
      {API_OBJECTS.map(o => (
        <section key={o.id} className="mt-8 space-y-3"><h3 className="text-lg font-semibold text-gray-900">{o.name}</h3><ObjectCard id={o.id} /></section>
      ))}
    </>
  );
}
