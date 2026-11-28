// Páginas e arquivos estáticos da lista permitida, com redirecionamento por perfil.
const path = require('node:path');
const { asset, acceptsGzip } = require('../static-assets');
const { fail } = require('../app/http');
const { gzipSync } = require('node:zlib');
const { BUILD } = require('../version');

const ROOT = path.resolve(__dirname, '..', '..');
const ALLOWED_FILE =
  /^\/(login\.(html|css|js)|assets\/(api|session|store|money|periods|catalog|events|notifications|processes|accessibility|legal|theme|mobile|auth|dictation|icons)\.js|assets\/(ui|legal|brand|layout|mobile|chat)\.css|assets\/(book-task-logo|booksantos-icone)\.png|assets\/inter\.woff2|assets\/(login-skyline|chat-fundo|airbnb)\.svg|(adm|cliente|hotel)\/[a-z]+\.(html|css|js))$/;
const TEXT_TYPES = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
};

// Página 404 com o desenho do protótipo, para quem abre um endereço que não existe no navegador.
const NOT_FOUND_PAGE = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Página não encontrada · BOOK TASK</title><script src="/assets/theme.js"></script><link rel="icon" href="/assets/book-task-logo.png" type="image/png"><link rel="stylesheet" href="/assets/brand.css"><style>html,body{height:100%}body{margin:0;display:grid;place-items:center;padding:24px;box-sizing:border-box;background:var(--n200);color:var(--n1000);font:13px/1.45 var(--font);text-align:center}.mark{width:64px;height:64px;margin:0 auto 14px;display:grid;place-items:center;border-radius:12px;background:var(--n300);color:var(--n900)}.mark svg{width:30px;height:30px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}.code{color:var(--brand);font-size:13px;font-weight:600;letter-spacing:.04em}html[data-theme=dark] .code{color:var(--brand-h)}h1{margin:6px 0 18px;font-size:24px;font-weight:700;letter-spacing:-.01em;line-height:1.25}a{height:36px;padding:0 14px;display:inline-flex;align-items:center;border-radius:var(--r);background:var(--brand);color:#fff;font-weight:600;text-decoration:none}a:hover{background:var(--brand-h)}</style></head><body class="legal-page"><main><div class="mark"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.4 15.4 4.6 4.6"/></svg></div><div class="code">Erro 404</div><h1>Página não encontrada</h1><a href="/">Voltar ao início</a></main></body></html>`;
const wantsPage = (req) =>
  req.method === 'GET' &&
  (req.headers.accept || '').includes('text/html') &&
  !req.url.startsWith('/api/');

async function serveStatic({ req, res, route, user }) {
  if (!['GET', 'HEAD'].includes(req.method)) throw fail(405, 'Método não permitido.');
  if (/^\/hotel\/(hotel\.html)?$/.test(route)) {
    res.writeHead(302, { Location: '/adm/admin.html#condominios' });
    return res.end();
  }
  const file = route === '/' ? '/login.html' : route;
  if (!ALLOWED_FILE.test(file)) {
    if (!wantsPage(req)) throw fail(404, 'Arquivo não encontrado.');
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(NOT_FOUND_PAGE);
  }
  if (
    (/^\/(adm|hotel)\//.test(file) && user?.funcao !== 'adm') ||
    (/^\/cliente\//.test(file) && user?.funcao !== 'cliente')
  ) {
    res.writeHead(302, { Location: '/login.html' });
    return res.end();
  }
  // Only allowlisted application files reach this cache, after access checks.
  let content;
  try {
    content = await asset(path.join(ROOT, file));
  } catch (error) {
    if (error.code !== 'ENOENT' || !wantsPage(req)) throw error;
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(NOT_FOUND_PAGE);
  }
  res.setHeader('Vary', 'Accept-Encoding');
  if (/\.(css|js|png|svg|woff2)$/.test(file)) {
    const etag = content.etag;
    res.setHeader('ETag', etag);
    // Arquivo pedido com a versão desta publicação (?v=BUILD): o navegador guarda e não pergunta de
    // novo até a próxima publicação, que troca o ?v= das páginas. Sem a versão: confere sempre.
    const asked = new URL(req.url || route, 'http://book').searchParams.get('v');
    res.setHeader(
      'Cache-Control',
      asked === BUILD
        ? 'private, max-age=31536000, immutable'
        : 'private, max-age=0, must-revalidate',
    );
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304);
      return res.end();
    }
  }
  let zipped = content.gzip && acceptsGzip(req.headers['accept-encoding']);
  let bytes = zipped ? content.gzip : content.bytes;
  if (path.extname(file) === '.html') {
    // As páginas sempre saem com o ?v= desta publicação nos arquivos que carregam.
    const html = Buffer.from(
      content.bytes.toString('utf8').replace(/\?v=[0-9A-Za-z._-]+/g, '?v=' + BUILD),
    );
    zipped = acceptsGzip(req.headers['accept-encoding']) && html.length > 1024;
    bytes = zipped ? gzipSync(html) : html;
  }
  const contentType =
    path.extname(file) === '.png'
      ? 'image/png'
      : path.extname(file) === '.woff2'
        ? 'font/woff2'
        : `${TEXT_TYPES[path.extname(file)]}; charset=utf-8`;
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': bytes.length,
    ...(zipped ? { 'Content-Encoding': 'gzip' } : {}),
  });
  res.end(req.method === 'HEAD' ? undefined : bytes);
}

module.exports = { serveStatic };
