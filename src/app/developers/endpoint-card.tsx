import { codeSamples, exampleAnswer, getObject, type ApiEndpoint } from '@/lib/api-reference';
import { CodeBlock, Prose } from './code-block';

const METHOD = { GET: 'bg-blue-50 text-blue-700 border-blue-200', POST: 'bg-emerald-50 text-emerald-700 border-emerald-200' };

function Fields({ title, rows }: { title: string; rows: { name: string; type: string; description: string; required?: boolean }[] }) {
  return (
    <div>
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500">{title}</p>
      <dl className="divide-y divide-gray-100 rounded-lg border border-gray-200">
        {rows.map(r => (
          <div key={r.name} className="px-3 py-2.5">
            <dt className="flex flex-wrap items-baseline gap-2">
              <code className="font-mono text-[12.5px] font-medium text-gray-900">{r.name}</code>
              <span className="text-[11px] text-gray-500">{r.type}</span>
              {r.required && <span className="text-[11px] font-semibold text-red-600">Required</span>}
            </dt>
            <dd className="mt-0.5 text-[13px] leading-relaxed text-gray-600"><Prose>{r.description}</Prose></dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function EndpointCard({ endpoint: e }: { endpoint: ApiEndpoint }) {
  return (
    <div id={e.id} className="scroll-mt-20 overflow-hidden rounded-xl border border-gray-200">
      <div className="border-b border-gray-200 bg-gray-50 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className={`rounded border px-2 py-0.5 text-[11px] font-bold ${METHOD[e.method]}`}>{e.method}</span>
          <code className="font-mono text-[13px] font-medium text-gray-900">/api/v1{e.path}</code>
        </div>
        <p className="mt-1.5 text-[13px] text-gray-600"><Prose>{e.summary}</Prose></p>
      </div>
      <div className="space-y-4 p-4">
        {e.params && <Fields title={e.method === 'GET' ? 'Query' : 'Body'} rows={e.params.map(([name, type, required, description]) => ({ name, type, required, description }))} />}
        <CodeBlock samples={codeSamples(e)} />
        <details className="group">
          <summary className="cursor-pointer text-[13px] font-medium text-blue-600">Example answer</summary>
          <CodeBlock className="mt-3" samples={[{ label: e.method === 'POST' && !e.path.includes('{id}') ? '201 Created' : '200 OK', source: JSON.stringify(exampleAnswer(e), null, 2) }]} />
        </details>
      </div>
    </div>
  );
}

export function ObjectCard({ id }: { id: string }) {
  const o = getObject(id);
  return (
    <div id={`object-${id}`} className="scroll-mt-20 space-y-4">
      <p className="text-[15px] leading-relaxed text-gray-600"><Prose>{o.summary}</Prose></p>
      <Fields title="Fields" rows={o.fields.map(([name, type, description]) => ({ name, type, description }))} />
      <CodeBlock samples={[{ label: 'Example', source: JSON.stringify(o.example, null, 2) }]} />
    </div>
  );
}
