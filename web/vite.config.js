import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { texts as core } from './src/core/strings.js';
import { texts as product } from './src/bay2rack/strings.js';
import { EXAMPLES, GALLERY } from './src/bay2rack/examples.js';

const dict = { en: { ...core.en, ...product.en }, es: { ...core.es, ...product.es } };

const web = dirname(fileURLToPath(import.meta.url));
const repo = join(web, '..');
const TYPES = { '.scad': 'text/plain', '.json': 'application/json', '.stl': 'model/stl', '.md': 'text/markdown', '.webp': 'image/webp', '.png': 'image/png', '.mp4': 'video/mp4', '.webm': 'video/webm' };

// In dev, serve the model and the STLs straight from the repo so edits show up on reload
// (the build copies them into public/ with scripts/copy-assets.mjs).
const liveRepoFiles = () => ({
  name: 'bay2rack-live-files',
  configureServer(server) {
    for (const [url, dir] of [['/scad/', 'src'], ['/stl/', 'stl'], ['/img/gallery/', 'docs/gallery'], ['/scroll/', 'docs/scroll']]) {
      server.middlewares.use(url, (req, res, next) => {
        const file = normalize(join(repo, dir, decodeURIComponent(req.url.split('?')[0])));
        if (!file.startsWith(join(repo, dir) + sep) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-store');
        createReadStream(file).pipe(res);
      });
    }
    // dev only: the page can save captures (gallery shots, GIF frames) into docs/
    server.middlewares.use('/__save', (req, res) => {
      const rel = new URL(req.url, 'http://x').searchParams.get('path') ?? '';
      const file = normalize(join(repo, 'docs', rel));
      if (req.method !== 'POST' || !file.startsWith(join(repo, 'docs') + sep)) { res.statusCode = 400; res.end(); return; }
      const parts = [];
      req.on('data', (c) => parts.push(c));
      req.on('end', () => {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, Buffer.concat(parts));
        res.end('ok');
      });
    });
  },
});

// The English texts written into index.html at build time (applyI18n puts them in at run time too): search engines
// and the first paint get the words, and the page does not jump when the script fills them in.
const attr = (x) => esc(x).replace(/"/g, '&quot;');
const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// ...and the film's list of frames (docs/scroll/film.json): in the page, so the film asks for no file before its first
// pictures, and its version on the first one (the still and the film's first frame: one address, one download). Read
// at every page (the dev server: a new encode shows on reload).
const film = () => { try { return JSON.parse(readFileSync(join(repo, 'docs', 'scroll', 'film.json'), 'utf8')); } catch { return null; } };
// The still's sizes: the film's wide sets, smallest first ([folder, width, height] - a phone or a big screen takes a
// larger one than the smallest: index.html).
const stillSet = (f) => (f?.sizes ?? []).filter((sz) => sz.role !== 'tall' && sz.w && sz.h)
  .sort((a, b) => a.w - b.w).map((sz) => [String(sz.dir), sz.w, sz.h]);
const withFilm = (html) => {
  const f = film();
  return html.replaceAll('__FILMV__', f?.v ?? '')
    .replace('__STILL_SET__', JSON.stringify(stillSet(f)).replace(/</g, '\\u003c'))
    .replace('__FILM_JSON__', f ? JSON.stringify(f).replace(/</g, '\\u003c') : '');
};
// The editor's own markup (src/core/*.html) and the cards of the ready-made builds, put in their place
const withParts = (html) => html
  .replace(/<!--include ([\w/.]+)-->/g, (m, file) => readFileSync(join(web, 'src', file), 'utf8').trim())
  .replace('<!--gallery-->', `<ul class="gallery">\n${GALLERY.map((k) => `        <li><a href="#${esc(new URLSearchParams(EXAMPLES[k]).toString())}" data-build="${k}">
          <img src="img/gallery/${k}.webp" srcset="img/gallery/${k}-640.webp 640w, img/gallery/${k}.webp 1200w" sizes="(max-width: 700px) 78vw, 300px" width="1200" height="900" loading="lazy" decoding="async" alt="">
          <h3 data-i18n="ex_${k}"></h3><p data-i18n="ex_${k}_tip"></p></a></li>`).join('\n')}\n      </ul>`);
const withHead = (html, l) => html
  .replace(/<title>[^<]*<\/title>/, `<title>${esc(dict[l].page_title)}</title>`)
  .replace(/(<meta (?:name="description"|property="og:description") content=")[^"]*/g, `$1${attr(dict[l].page_desc)}`)
  .replace(/(<meta property="og:title" content=")[^"]*/, `$1${attr(dict[l].page_title)}`);
const staticTexts = () => ({
  name: 'bay2rack-static-texts',
  // (the dev server has one page for / and /es/: its pictures from the root)
  transformIndexHtml: (html, { server }) => withHead(withFilm(withParts(html)), 'en').replaceAll('"img/gallery/', server ? '"/img/gallery/' : '"img/gallery/').replace(/(<([a-z0-9]+)\b[^>]*\bdata-i18n="([^"]+)"[^>]*>)(<\/\2>)/g,
    (m, open, tag, key, close) => (dict.en[key] != null ? open + esc(dict.en[key]).replace(/\{\w+\}/g, '') + close : m)),
});

// The display font of the film's first text (Archivo, Latin): asked for with the page, not once the
// stylesheet has been read (the hashed name is only known in the build)
const fontAhead = () => ({
  name: 'bay2rack-font-ahead',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html, ctx) {
      const f = Object.keys(ctx.bundle ?? {}).find((k) => /archivo-latin-wght-normal-[\w-]+\.woff2$/.test(k));
      return f ? html.replace('</head>', `  <link rel="preload" as="font" type="font/woff2" crossorigin href="./${f}">\n</head>`) : html;
    },
  },
});

// The site's Content-Security-Policy (into _headers, Cloudflare Pages): everything from the site itself - no other
// origin can be loaded, framed or sent to - OpenSCAD's WebAssembly, and the page's own inline scripts by their hash
// (the theme before the first paint and the film's still; the film's list of frames is data, not a script). The one
// other origin: Cloudflare's Web Analytics, which Pages writes into every page - its script, and where it reports to
// (developers.cloudflare.com/fundamentals/reference/policies-compliances/content-security-policies).
function csp(pages) {
  const hashes = new Set();
  for (const html of pages)
    for (const [, attrs, code] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g))
      if (!/\bsrc=|type="application\/(ld\+)?json"/.test(attrs) && code.trim())
        hashes.add(`'sha256-${createHash('sha256').update(code).digest('base64')}'`);
  return [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval' ${[...hashes].join(' ')} https://static.cloudflareinsights.com`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self' https://cloudflareinsights.com",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

// After the build: /es/ (the same page with the Spanish texts in it, for search engines and links) and /m/<build>/
// for each ready-made build (its name, text and picture for link previews, then straight into the configurator).
const SITE = 'https://bay2rack.pages.dev/';
function spanish(html) {
  const es = dict.es;
  return withHead(html, 'es')
    .replace('<html lang="en"', '<html lang="es"')
    .replace(/(<([a-z0-9]+)\b[^>]*\bdata-i18n="([^"]+)"[^>]*>)([^<]*)(<\/\2>)/g,
      (m, open, tag, key, old, close) => (es[key] != null ? open + esc(es[key]).replace(/\{\w+\}/g, '') + close : m))
    .replace(/(<meta property="og:url" content=")[^"]*/, `$1${SITE}es/`)
    .replace(/(<link rel="canonical" href=")[^"]*/, `$1${SITE}es/`)
    // the attributes the script would translate: names for screen readers, picture texts, the guide's link
    .replace(/<[a-z0-9]+\b[^>]*\bdata-i18n-(aria|alt)="([^"]+)"[^>]*>/g, (tag, kind, key) => {
      const name = kind === 'aria' ? 'aria-label' : 'alt';
      return es[key] == null ? tag : tag.replace(new RegExp(`(?<![\\w-])${name}="[^"]*"`), `${name}="${attr(es[key])}"`);
    })
    .replace(/(<a\b[^>]*?)\bhref="[^"]*"([^>]*\bdata-href-es="([^"]+)")/g, '$1href="$3"$2')
    .replace(/("description":\s*")[^"]*(")/, `$1${es.page_desc.replace(/"/g, '\\"')}$2`)
    // one folder down: the relative addresses go up one
    .replace(/\b(src|href)="(?!https?:|#|data:|mailto:|\/)([^"]*)"/g, '$1="../$2"')
    .replace(/\bsrcset="img[^"]*"/g, (m) => m.replaceAll('img/', '../img/'));
}
const extraPages = () => {
  let outDir = 'dist';
  return {
    name: 'bay2rack-pages',
    apply: 'build',
    configResolved: (c) => { outDir = c.build.outDir; },
    closeBundle() {
      const dir = join(web, outDir);
      mkdirSync(join(dir, 'es'), { recursive: true });
      const en = readFileSync(join(dir, 'index.html'), 'utf8'), es = spanish(en);
      writeFileSync(join(dir, 'es', 'index.html'), es);
      // any other address: a page that says so (without it the host answers with the home page, broken one folder down)
      writeFileSync(join(dir, '404.html'), notFound());
      // the policy, for every page of the site (scripts/copy-assets.mjs wrote the rest of _headers)
      const headers = join(dir, '_headers');
      if (existsSync(headers))
        writeFileSync(headers, readFileSync(headers, 'utf8').replace(/^\/\*\n/, `/*\n  Content-Security-Policy: ${csp([en, es])}\n`));
      // (the pages of the ready-made builds, m/<build>/ and es/m/<build>/, come from scripts/copy-assets.mjs)
    },
  };
};

// (the 404 page answers at any address, so its links start from the site's root: / on Cloudflare Pages, /bay2rack/ on
// the GitHub Pages mirror - SITE_ROOT, set by its workflow)
const ROOT = process.env.SITE_ROOT || '/';
function notFound() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>404 · Bay2Rack</title>
  <style>
    :root { color-scheme: light dark; --bg: #f4f4f3; --ink: #17191c; }
    @media (prefers-color-scheme: dark) { :root { --bg: #0c0d0f; --ink: #eceded; } }
    body { margin: 0; min-height: 100vh; display: grid; place-content: center; gap: 12px; padding: 24px; background: var(--bg); color: var(--ink);
      font: 17px/1.5 system-ui, sans-serif; }
    h1 { margin: 0; font-size: 28px; font-weight: 650; }
    p { margin: 0; }
    a { color: inherit; text-underline-offset: 3px; }
  </style>
</head>
<body>
  <h1>404</h1>
  <p>This page does not exist. <a href="${ROOT}">Bay2Rack</a></p>
  <p lang="es">Esta página no existe. <a href="${ROOT}es/">Bay2Rack en español</a></p>
</body>
</html>
`;
}

// Relative base so the build works on any path (GitHub Pages serves it under /bay2rack/).
export default defineConfig({
  base: './',
  plugins: [liveRepoFiles(), staticTexts(), fontAhead(), extraPages()],
  build: { target: 'es2022', chunkSizeWarningLimit: 1500, sourcemap: true },
  worker: { format: 'es' },
});
