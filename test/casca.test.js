const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const { createSupabaseApp } = require('../server/supabase-app');

test('endereço inexistente aberto no navegador mostra a página 404 do protótipo', async (t) => {
  const user = { id: 'u1', nome: 'Admin', login: 'a@example.com', funcao: 'adm', mestre: true };
  const server = createSupabaseApp({
    login: async () => ({ access_token: 'token' }),
    profile: async () => user,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(
    () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(r);
      }),
  );
  const base = `http://127.0.0.1:${server.address().port}`;
  const page = await fetch(base + '/pagina-que-nao-existe', { headers: { Accept: 'text/html' } });
  assert.equal(page.status, 404);
  assert.match(page.headers.get('content-type'), /text\/html/);
  const html = await page.text();
  assert.match(html, /Erro 404/);
  assert.match(html, /Página não encontrada/);
  assert.match(html, /href="\/">Voltar ao início/);
  // Sem script embutido: a CSP continua valendo.
  assert.doesNotMatch(html, /<script>/);
  // Quem pede arquivo (sem HTML) continua recebendo o erro em JSON.
  const file = await fetch(base + '/assets/nao-existe.js');
  assert.equal(file.status, 404);
  assert.match(file.headers.get('content-type'), /json/);
  // Arquivo protegido inexistente, com sessão, também vira a página.
  const login = await fetch(base + '/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login: 'a@example.com', senha: 'teste' }),
  });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const missing = await fetch(base + '/adm/nada.html', {
    headers: { Accept: 'text/html', Cookie: cookie },
  });
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /Página não encontrada/);
  // Arquivos novos da casca são servidos.
  for (const file of ['/adm/navigation.js', '/adm/hubs.js', '/adm/casca.css'])
    assert.equal((await fetch(base + file, { headers: { Cookie: cookie } })).status, 200, file);
});

test('casca carrega os arquivos novos e mantém as abas guardadas para as permissões', () => {
  const html = readFileSync('adm/admin.html', 'utf8');
  assert.match(html, /href="casca\.css\?v=/);
  assert.match(html, /src="hubs\.js\?v=/);
  for (const id of ['Inicio', 'Bases', 'Equipe', 'Ajustes', 'Mais', 'Erro'])
    assert.match(html, new RegExp(`<section id="visao${id}" class="casca-screen`));
  // O Painel do gestor é a antiga Visão geral, com a mesma aba e permissão "dashboard".
  assert.match(html, /id="abaDashboard"[^>]*>\s*Painel do gestor/);
});
