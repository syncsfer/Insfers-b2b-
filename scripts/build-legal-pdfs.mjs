#!/usr/bin/env node
/**
 * Renders the legal documents to print-ready PDFs, one file per document.
 *
 *   npm run legal:pdf                  → out/legal/*.pdf
 *   npm run legal:pdf -- --out docs    → write somewhere else
 *   npm run legal:pdf -- --html        → also emit the intermediate HTML
 *
 * The content comes from `src/lib/legal-content.ts` — the same module the
 * /legal pages render — so the PDFs cannot drift from what the app shows.
 * Fill in the bracketed values there and re-run; do not hand-edit the PDFs.
 *
 * Needs a Chromium binary. Set CHROME_PATH if it is somewhere unusual.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { chromium } from 'playwright-core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'src/lib/legal-content.ts');

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

const argv = process.argv.slice(2);
const flag = name => argv.includes(`--${name}`);
const option = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback;
};

const OUT_DIR = resolve(ROOT, option('out', 'out/legal'));
const EMIT_HTML = flag('html');

// ---------------------------------------------------------------------------
// Load the documents
// ---------------------------------------------------------------------------

/**
 * Transpiles the content module and evaluates it.
 *
 * It is a pure data module with no imports, so this is safe and avoids adding
 * a TypeScript runtime loader just to read four exported constants. Using the
 * compiler rather than stripping types by hand means the script keeps working
 * if the module's type annotations change shape.
 */
function loadDocuments() {
  if (!existsSync(SOURCE)) {
    throw new Error(`Content module not found at ${SOURCE}`);
  }

  const { outputText } = ts.transpileModule(readFileSync(SOURCE, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });

  // Named `sandbox` rather than `module`, which Next's lint rules reserve.
  const sandbox = { exports: {} };
  new Function('module', 'exports', 'require', outputText)(sandbox, sandbox.exports, () => {
    throw new Error('legal-content.ts must stay import-free so it can be read standalone');
  });

  const { PRIVACY_POLICY, TERMS_OF_SERVICE, LEGAL_REVIEW_NOTES } = sandbox.exports;
  const docs = [TERMS_OF_SERVICE, PRIVACY_POLICY];

  // Fail loudly rather than producing a handsome, empty PDF.
  for (const doc of docs) {
    if (!doc?.sections?.length) {
      throw new Error(`Document "${doc?.title ?? 'unknown'}" has no sections — extraction failed`);
    }
  }

  return { docs, reviewNotes: LEGAL_REVIEW_NOTES ?? [] };
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

const escapeHtml = value =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

/** Highlights [BRACKETED] values — each one is a decision still owed to counsel. */
const withPlaceholders = value =>
  escapeHtml(value).replace(/\[([A-Z0-9 \/.,&'’-]+)\]/g, '<span class="ph">[$1]</span>');

const fileNameFor = doc => `Chain-Payments-${doc.title.replace(/\s+/g, '-')}.pdf`;

const STYLES = `
  @page { size: Letter; margin: 22mm 20mm 20mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: Georgia, "Times New Roman", serif;
    font-size: 10.5pt; line-height: 1.58; color: #1a1a1a;
    -webkit-font-smoothing: antialiased;
  }

  /* Cover */
  .cover { height: 232mm; display: flex; flex-direction: column; page-break-after: always; }
  .brand { font-size: 9pt; letter-spacing: .14em; text-transform: uppercase; color: #6b7280;
           font-weight: 600; border-bottom: 1.5px solid #111; padding-bottom: 7mm; }
  .cover-mid { margin-top: 42mm; flex: 1; }
  .cover h1 { font-size: 30pt; line-height: 1.12; margin: 0 0 7mm; font-weight: 700; letter-spacing: -.01em; }
  .cover .sub { font-size: 12pt; color: #374151; margin: 0 0 16mm; max-width: 125mm; line-height: 1.5; }
  .meta { display: flex; gap: 18mm; font-size: 9.5pt; }
  .meta dt { font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; font-size: 7.5pt;
             letter-spacing: .1em; text-transform: uppercase; color: #6b7280; font-weight: 700; margin-bottom: 1.5mm; }
  .meta dd { margin: 0; font-weight: 600; }
  .notice { border: 1.2px solid #b45309; background: #fffbeb; border-radius: 3mm; padding: 6mm 7mm; margin-top: auto; }
  .notice h4 { font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; margin: 0 0 2.5mm;
               font-size: 9.5pt; color: #92400e; letter-spacing: .02em; }
  .notice p { margin: 0; font-size: 9pt; line-height: 1.55; color: #3f2d0b; }

  /* Contents */
  .toc { page-break-after: always; }
  .toc h2 { font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; font-size: 13pt;
            margin: 0 0 7mm; padding-bottom: 3mm; border-bottom: 1px solid #d1d5db; }
  .toc ol { list-style: none; margin: 0; padding: 0; }
  .toc li { display: flex; gap: 6mm; padding: 2.4mm 0; border-bottom: 1px dotted #e5e7eb; font-size: 10pt; }
  .toc .n { width: 10mm; color: #6b7280; font-weight: 600; flex-shrink: 0; }

  /* Body */
  .preamble { margin-bottom: 9mm; padding-bottom: 7mm; border-bottom: 1px solid #e5e7eb; }
  .preamble p:last-child { margin-bottom: 0; }
  .sec { margin-bottom: 8mm; }
  h2 { font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; font-size: 12.5pt;
       margin: 9mm 0 4mm; padding-bottom: 2.5mm; border-bottom: 1.5px solid #111;
       page-break-after: avoid; letter-spacing: -.005em; }
  .secnum { display: inline-block; min-width: 9mm; color: #6b7280; }
  h3 { font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; font-size: 10pt;
       margin: 5mm 0 2mm; page-break-after: avoid; }
  .cnum { display: inline-block; min-width: 11mm; color: #6b7280; font-weight: 600; }
  /* Keep a clause whole across a page break where it fits on one. */
  .clause { page-break-inside: avoid; margin-bottom: 1mm; }
  p { margin: 0 0 3mm; orphans: 3; widows: 3; }
  ul { margin: 2mm 0 3mm; padding-left: 7mm; }
  li { margin-bottom: 1.6mm; }
  .callout { border-left: 2.5px solid #9ca3af; background: #f9fafb; padding: 3.5mm 5mm;
             margin: 3mm 0 3mm 2mm; font-size: 9.5pt; page-break-inside: avoid; }
  .callout.warn { border-left-color: #b45309; background: #fffbeb; }
  .callout.info { border-left-color: #2563eb; background: #eff6ff; }
  .ph { background: #fef3c7; border-bottom: 1px solid #d97706; padding: 0 .4mm;
        font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; font-size: .92em; font-weight: 600; }
`;

function renderDocument(doc) {
  const contents = doc.sections
    .map(s => `<li><span class="n">${escapeHtml(s.number)}</span><span>${escapeHtml(s.heading)}</span></li>`)
    .join('');

  const body = doc.sections
    .map(
      section => `
    <section class="sec">
      <h2><span class="secnum">${escapeHtml(section.number)}</span>${escapeHtml(section.heading)}</h2>
      ${section.clauses
        .map(
          clause => `
        <div class="clause">
          <h3><span class="cnum">${escapeHtml(clause.number)}</span>${escapeHtml(clause.heading)}</h3>
          ${(clause.body ?? []).map(p => `<p>${withPlaceholders(p)}</p>`).join('')}
          ${clause.bullets?.length
            ? `<ul>${clause.bullets.map(b => `<li>${withPlaceholders(b)}</li>`).join('')}</ul>`
            : ''}
          ${clause.callout
            ? `<div class="callout ${escapeHtml(clause.callout.tone)}">${withPlaceholders(clause.callout.text)}</div>`
            : ''}
        </div>`,
        )
        .join('')}
    </section>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(doc.title)}</title>
  <style>${STYLES}</style>
</head>
<body>
  <div class="cover">
    <div class="brand">Chain Payments</div>
    <div class="cover-mid">
      <h1>${escapeHtml(doc.title)}</h1>
      <p class="sub">${escapeHtml(doc.subtitle)}</p>
      <div class="meta">
        <div><dt>Effective date</dt><dd>${withPlaceholders(doc.effectiveDate)}</dd></div>
        <div><dt>Last updated</dt><dd>${withPlaceholders(doc.lastUpdated)}</dd></div>
        <div><dt>Sections</dt><dd>${doc.sections.length}</dd></div>
      </div>
    </div>
    <div class="notice">
      <h4>Draft for legal review — not yet in force</h4>
      <p>Every highlighted <span class="ph">[BRACKETED]</span> value is a decision that requires
      qualified counsel and has deliberately not been guessed: the operating entity, its
      jurisdiction, licensing posture, dispute forum, and which privacy regimes apply. Do not
      publish or rely on this document until a qualified lawyer has completed those values and
      reviewed the whole.</p>
    </div>
  </div>

  <div class="toc">
    <h2>Contents</h2>
    <ol>${contents}</ol>
  </div>

  <div class="preamble">${doc.preamble.map(p => `<p>${withPlaceholders(p)}</p>`).join('')}</div>
  ${body}
</body>
</html>`;
}

/** Nothing in the source may silently fail to reach the page. */
function assertComplete(doc, html) {
  const missing = [];
  for (const section of doc.sections) {
    if (!html.includes(escapeHtml(section.heading))) missing.push(`section ${section.number}`);
    for (const clause of section.clauses) {
      if (!html.includes(escapeHtml(clause.heading))) missing.push(`clause ${clause.number}`);
    }
  }
  if (missing.length) {
    throw new Error(`${doc.title}: ${missing.length} item(s) missing from output — ${missing.slice(0, 5).join(', ')}`);
  }
}

// ---------------------------------------------------------------------------
// Chromium
// ---------------------------------------------------------------------------

/**
 * playwright-core ships no browsers of its own, so the binary has to be found.
 * Checked in order of how deliberate the choice is.
 */
function resolveChromium() {
  if (process.env.CHROME_PATH) {
    // An explicit choice is honoured, but a wrong one should say which setting
    // is at fault rather than surfacing a launcher error.
    if (!existsSync(process.env.CHROME_PATH)) {
      throw new Error(`CHROME_PATH is set to "${process.env.CHROME_PATH}", which does not exist.`);
    }
    return process.env.CHROME_PATH;
  }

  try {
    const bundled = chromium.executablePath();
    if (bundled && existsSync(bundled)) return bundled;
  } catch {
    // playwright-core has no bundled browser; fall through to the candidates.
  }

  const candidates = [
    '/opt/pw-browsers/chromium',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ];
  const found = candidates.find(existsSync);
  if (found) return found;

  throw new Error(
    'No Chromium binary found. Install Chrome or Chromium, or set CHROME_PATH to its location.',
  );
}

const footerTemplate = title => `
  <div style="width:100%;font-size:7.5pt;color:#6b7280;padding:0 20mm;
              font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;
              display:flex;justify-content:space-between;">
    <span>Chain Payments — ${escapeHtml(title)}</span>
    <span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
  </div>`;

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const { docs, reviewNotes } = loadDocuments();
  mkdirSync(OUT_DIR, { recursive: true });

  const browser = await chromium.launch({
    executablePath: resolveChromium(),
    args: ['--no-sandbox'],
  });

  try {
    const page = await browser.newPage();

    for (const doc of docs) {
      const html = renderDocument(doc);
      assertComplete(doc, html);

      if (EMIT_HTML) writeFileSync(join(OUT_DIR, `${doc.slug}.html`), html);

      const target = join(OUT_DIR, fileNameFor(doc));
      await page.setContent(html, { waitUntil: 'load' });
      await page.emulateMedia({ media: 'print' });
      await page.pdf({
        path: target,
        format: 'Letter',
        printBackground: true,
        displayHeaderFooter: true,
        headerTemplate: '<div></div>',
        footerTemplate: footerTemplate(doc.title),
        margin: { top: '22mm', bottom: '20mm', left: '20mm', right: '20mm' },
      });

      const clauses = doc.sections.reduce((n, s) => n + s.clauses.length, 0);
      console.log(`${target}  (${doc.sections.length} sections, ${clauses} clauses)`);
    }
  } finally {
    await browser.close();
  }

  if (reviewNotes.length) {
    console.log(`\n${reviewNotes.length} area(s) still need counsel before publishing:`);
    for (const note of reviewNotes) console.log(`  - ${note.area}`);
  }
}

main().catch(error => {
  console.error(`\nlegal:pdf failed — ${error.message}`);
  process.exit(1);
});
