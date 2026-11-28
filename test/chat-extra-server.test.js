const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

// Chat, parte 2, no servidor: forma dos pedidos, TIPO REAL do arquivo pela assinatura, download
// protegido e rotas só da equipe. O banco é simulado; quem pode o quê no banco fica em
// test/chat-extra.test.js.
const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(24, 1)]);
const WEBM = Buffer.concat([
  Buffer.from([26, 69, 223, 163]),
  Buffer.from('....B..webmB.', 'latin1'),
  Buffer.alloc(32),
]);
const XLSX = Buffer.concat([
  Buffer.from([80, 75, 3, 4]),
  Buffer.from('....[Content_Types].xml....xl/workbook.xml'),
]);
const SHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const b64 = (bytes) => bytes.toString('base64');

async function startApp(t, provider) {
  const { once } = require('node:events');
  const { createSupabaseApp } = require('../server/supabase-app');
  const app = createSupabaseApp({
    async login() {
      return { access_token: 'token' };
    },
    ...provider,
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise((r) => app.close(r)));
  const base = 'http://127.0.0.1:' + app.address().port;
  const login = await fetch(base + '/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login: 'test@example.com', senha: 'test' }),
  });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  return (url, data, headers = {}) =>
    fetch(base + url, {
      headers: { Cookie: cookie, 'Content-Type': 'application/json', ...headers },
      ...(data !== undefined && data !== null
        ? { method: 'POST', body: JSON.stringify(data) }
        : {}),
    });
}

test('servidor: anexo do chat confere tipo real e tamanho, grava na pasta da conversa e limpa se falhar', async (t) => {
  const user = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    thread = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const calls = [];
  let refuse = false;
  const call = await startApp(t, {
    async profile() {
      return { id: user, funcao: 'cliente', mestre: false, tabs: [] };
    },
    async ticketThread(token, chamadoId) {
      calls.push(['thread', chamadoId]);
      return { id: thread };
    },
    async uploadChatFile(token, filename, bytes, type) {
      calls.push(['upload', filename, bytes.length, type]);
    },
    async sendTicketFile(token, input) {
      calls.push(['post', input]);
      if (refuse)
        throw Object.assign(Error('Chamado fechado: reabra para escrever.'), { status: 403 });
    },
    async removeChatFiles(token, paths) {
      calls.push(['remove', paths]);
    },
  });
  const send = (arquivo, extra = {}) =>
    call('/api/chats/file', { chamadoId: '801', id: randomUUID(), arquivo, ...extra });
  const posts = () => calls.filter((c) => c[0] === 'post').map((c) => c[1]);
  // Foto válida: pasta <autor>/<conversa>/<uuid> e mensagem do tipo "imagem".
  assert.equal(
    (await send({ nome: 'foto.png', tipo: 'image/png', dados: b64(PNG) }, { texto: ' Olha ' }))
      .status,
    200,
  );
  const upload = calls.find((c) => c[0] === 'upload');
  assert.deepEqual(calls[0], ['thread', '801']);
  assert.match(upload[1], new RegExp(`^${user}/${thread}/[a-f0-9-]{36}$`));
  assert.deepEqual(upload.slice(2), [PNG.length, 'image/png']);
  const sent = posts()[0];
  assert.equal(sent.kind, 'imagem');
  assert.equal(sent.texto, 'Olha');
  assert.deepEqual(sent.file, {
    caminho: upload[1],
    nome: 'foto.png',
    tipo: 'image/png',
    tamanho: PNG.length,
  });
  // Áudio gravado no navegador (tipo com codecs) com duração arredondada; planilha XLSX e CSV.
  calls.length = 0;
  assert.equal(
    (
      await send({
        nome: 'audio.webm',
        tipo: 'audio/webm;codecs=opus',
        dados: b64(WEBM),
        duracao: 6.6,
      })
    ).status,
    200,
  );
  assert.deepEqual(
    [posts()[0].kind, posts()[0].file.tipo, posts()[0].file.duracao],
    ['audio', 'audio/webm', 7],
  );
  calls.length = 0;
  assert.equal((await send({ nome: 'materiais.xlsx', tipo: SHEET, dados: b64(XLSX) })).status, 200);
  assert.equal(
    (await send({ nome: 'lista.csv', tipo: 'text/csv', dados: b64(Buffer.from('a;b\n1;2\n')) }))
      .status,
    200,
  );
  assert.deepEqual(
    posts().map((p) => p.kind),
    ['planilha', 'planilha'],
  );
  // Recusados antes de enviar qualquer coisa: tipo trocado, tipo fora da lista, binário como
  // CSV, ZIP que não é planilha, nome vazio, base64 inválido, duração em foto e sem arquivo.
  calls.length = 0;
  for (const [arquivo, status] of [
    [{ nome: 'foto.png', tipo: 'image/png', dados: b64(Buffer.from('<html>oi</html>')) }, 400],
    [{ nome: 'pagina.html', tipo: 'text/html', dados: b64(Buffer.from('<html>')) }, 400],
    [{ nome: 'virus.exe', tipo: 'application/octet-stream', dados: b64(Buffer.from('MZ')) }, 400],
    [{ nome: 'x.csv', tipo: 'text/csv', dados: b64(Buffer.from([0x4d, 0x5a, 0, 1])) }, 400],
    [{ nome: 'falso.xlsx', tipo: SHEET, dados: b64(Buffer.from('PK\u0003\u0004qualquer')) }, 400],
    [{ nome: 'audio.webm', tipo: 'audio/webm', dados: b64(PNG) }, 400],
    [{ nome: '  ', tipo: 'image/png', dados: b64(PNG) }, 400],
    [{ nome: 'foto.png', tipo: 'image/png', dados: 'não é base64' }, 400],
    [{ nome: 'foto.png', tipo: 'image/png', dados: b64(PNG), duracao: 3 }, 400],
    [null, 400],
  ])
    assert.equal((await send(arquivo)).status, status, JSON.stringify(arquivo)?.slice(0, 60));
  assert.equal(
    (await call('/api/chats/file', { chamadoId: '8a', id: randomUUID(), arquivo: {} })).status,
    400,
  );
  assert.deepEqual(
    calls.filter((c) => c[0] === 'upload'),
    [],
  );
  // Acima de 25 MB: recusado pelo tamanho, sem enviar nada.
  const big = Buffer.alloc(25 * 1024 * 1024 + 1, 1);
  PNG.copy(big);
  assert.equal(
    (await send({ nome: 'grande.png', tipo: 'image/png', dados: b64(big) })).status,
    413,
  );
  assert.deepEqual(
    calls.filter((c) => c[0] === 'upload'),
    [],
  );
  // O banco recusou a mensagem: o arquivo enviado é apagado e o erro volta para a tela.
  refuse = true;
  const response = await send({ nome: 'foto.png', tipo: 'image/png', dados: b64(PNG) });
  assert.equal(response.status, 403);
  assert.match((await response.json()).message, /fechado/);
  const uploaded = calls.find((c) => c[0] === 'upload')[1];
  assert.deepEqual(calls.at(-1), ['remove', [uploaded]]);
});

test('servidor: download do chat só pelo caminho da pasta, com o tipo conferido e em pedaços', async (t) => {
  const user = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const asked = [];
  let stored = { type: 'image/png', bytes: PNG };
  const profile = async () => ({ id: user, funcao: 'cliente', mestre: false, tabs: [] });
  const call = await startApp(t, {
    profile,
    async chatFile(token, filename) {
      asked.push(filename);
      return new Response(stored.bytes, { headers: { 'content-type': stored.type } });
    },
  });
  const good = `${user}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/${randomUUID()}`;
  for (const bad of ['../segredo', `${user}/Unlimited/${randomUUID()}`, `${user}/equipe`, 'x'])
    assert.equal((await call('/api/chats/arquivo/' + encodeURIComponent(bad))).status, 400);
  assert.deepEqual(asked, []);
  let response = await call('/api/chats/arquivo/' + good);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.equal(response.headers.get('content-security-policy'), "default-src 'none'; sandbox");
  assert.equal(response.headers.get('content-disposition'), null);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG);
  response = await call('/api/chats/arquivo/' + good, null, { Range: 'bytes=0-3' });
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('content-range'), `bytes 0-3/${PNG.length}`);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG.subarray(0, 4));
  // Tipo gravado que não confere com os bytes vira download genérico, nunca página.
  stored = { type: 'image/png', bytes: Buffer.from('<script>alert(1)</script>') };
  response = await call('/api/chats/arquivo/' + good);
  assert.equal(response.headers.get('content-type'), 'application/octet-stream');
  assert.match(response.headers.get('content-disposition'), /^attachment/);
  // Planilha só baixa.
  stored = { type: 'text/csv', bytes: Buffer.from('a;b\n') };
  response = await call(`/api/chats/arquivo/${user}/equipe/${randomUUID()}`);
  assert.equal(response.headers.get('content-type'), 'text/csv');
  assert.match(response.headers.get('content-disposition'), /^attachment/);
  // Sem permissão no banco: 404, sem conteúdo.
  const denied = await startApp(t, {
    profile,
    async chatFile() {
      throw Object.assign(Error('Anexo indisponível ou sem permissão de acesso.'), { status: 404 });
    },
  });
  assert.equal((await denied('/api/chats/arquivo/' + good)).status, 404);
});

test('servidor: etiquetas, remover e equipe só para a equipe; favorito para todos', async (t) => {
  const user = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    ticket = randomUUID(),
    tag = randomUUID(),
    message = randomUUID();
  let profile = { id: user, funcao: 'cliente', mestre: false, tabs: [] };
  const calls = [];
  const record = (name) =>
    async function (token, input) {
      calls.push([name, input]);
      return { ok: name };
    };
  const call = await startApp(t, {
    async profile() {
      return profile;
    },
    favoriteChat: record('favorite'),
    chatTags: record('tags'),
    tagChat: record('tag'),
    removeTicketParticipant: record('remove'),
    teamChat: record('team'),
    sendTeamChat: record('teamSend'),
    editTeamChat: record('teamEdit'),
    deleteTeamChat: record('teamDelete'),
    readTeamChat: record('teamRead'),
  });
  // Cliente e governança (conta de cliente): favorito sim; etiqueta, remover e equipe não.
  assert.equal(
    (await call('/api/chats/favorite', { origem: 'suporte', id: message, favorita: true })).status,
    200,
  );
  for (const [url, body] of [
    ['/api/chats/tags', null],
    ['/api/chats/tags', { nome: 'Urgente', cor: 'o' }],
    ['/api/chats/tag', { chamadoId: '801', ticket, etiqueta: tag, marcada: true }],
    ['/api/chats/remove', { chamadoId: '801', ticket, usuario: user }],
    ['/api/chats/equipe', null],
    ['/api/chats/equipe/send', { id: message, texto: 'Oi' }],
  ])
    assert.equal((await call(url, body)).status, 403, url);
  // Equipe com Chat: etiquetas e remover; sem Avaliações, nada da conversa da equipe.
  profile = { id: user, funcao: 'adm', mestre: false, tabs: ['chat'] };
  assert.equal((await call('/api/chats/tags')).status, 200);
  assert.equal((await call('/api/chats/tags', { nome: ' Urgente ', cor: 'o' })).status, 200);
  for (const bad of [
    { nome: '', cor: 'o' },
    { nome: 'x'.repeat(41), cor: 'o' },
    { nome: 'A', cor: 'red' },
  ])
    assert.equal((await call('/api/chats/tags', bad)).status, 400);
  assert.equal(
    (await call('/api/chats/tag', { chamadoId: '801', ticket, etiqueta: tag, marcada: false }))
      .status,
    200,
  );
  assert.equal(
    (await call('/api/chats/tag', { chamadoId: '801', ticket, etiqueta: tag, marcada: 'sim' }))
      .status,
    400,
  );
  assert.equal(
    (await call('/api/chats/remove', { chamadoId: '801', ticket, setor: tag })).status,
    200,
  );
  assert.equal(
    (await call('/api/chats/remove', { chamadoId: '801', ticket, usuario: user, setor: tag }))
      .status,
    400,
  );
  assert.equal(
    (await call('/api/chats/favorite', { origem: 'outra', id: message, favorita: true })).status,
    400,
  );
  assert.equal(
    (await call('/api/chats/favorite', { origem: 'equipe', id: message, favorita: 1 })).status,
    400,
  );
  assert.equal((await call('/api/chats/equipe')).status, 403);
  profile = { id: user, funcao: 'adm', mestre: false, tabs: ['chat', 'avaliacoes'] };
  assert.equal((await call('/api/chats/equipe')).status, 200);
  assert.equal(
    (await call('/api/chats/equipe/send', { id: message, texto: ' Oi ', tipo: 'nota' })).status,
    200,
  );
  assert.equal((await call('/api/chats/equipe/send', { id: message, texto: '' })).status, 400);
  assert.equal((await call('/api/chats/equipe/edit', { id: message, texto: 'Novo' })).status, 200);
  assert.equal((await call('/api/chats/equipe/delete', { id: message })).status, 200);
  assert.equal((await call('/api/chats/equipe/read', { seen: 'ontem' })).status, 400);
  assert.equal(
    (await call('/api/chats/equipe/read', { seen: '2026-11-28T10:00:00.000Z' })).status,
    200,
  );
  assert.deepEqual(
    calls.map(([name]) => name),
    [
      'favorite',
      'tags',
      'tags',
      'tag',
      'remove',
      'team',
      'teamSend',
      'teamEdit',
      'teamDelete',
      'teamRead',
    ],
  );
  assert.deepEqual(calls[2][1], { nome: 'Urgente', cor: 'o' });
  assert.equal(calls[5][1], user);
  assert.deepEqual(calls[6][1], { id: message, texto: 'Oi', tipo: 'nota', respostaA: null });
});

test('servidor: sem a migração 40 a lista continua, com os anexos lidos direto', async () => {
  const { createSupabase } = require('../server/supabase');
  const ticket = randomUUID(),
    message = randomUUID();
  const paths = [];
  const client = createSupabase({
    url: 'https://example.supabase.co',
    key: 'sb_publishable_test',
    fetchImpl: async (url) => {
      paths.push(decodeURIComponent(url.pathname + url.search));
      if (url.pathname.endsWith('/book_chat_threads') || url.pathname.endsWith('/book_team_chat'))
        return Response.json({ code: 'PGRST202', message: 'not found' }, { status: 404 });
      if (url.pathname.endsWith('/book_ticket_chats'))
        return Response.json([
          { id: ticket, chamadoId: '801', mensagens: [{ id: message, tipo: 'pdf' }] },
        ]);
      if (url.pathname.endsWith('/book_support_messages'))
        return Response.json([{ id: message, attachment: { caminho: 'x', nome: 'a.pdf' } }]);
      if (url.pathname.endsWith('/book_team_messages'))
        return Response.json([
          {
            id: message,
            author_id: 'me',
            author_name: 'Eu',
            body: 'Oi',
            kind: 'texto',
            created_at: '2026-11-28T10:00:00Z',
          },
        ]);
      return Response.json([]);
    },
  });
  const list = await client.chatThreads('t');
  assert.deepEqual(list[0].mensagens[0].anexo, { caminho: 'x', nome: 'a.pdf' });
  assert.equal(list[0].etiquetas, undefined, 'sem a 40 a tela esconde etiquetas e favoritos');
  assert.ok(
    paths.some((p) => p.includes(`ticket_id=in.(${ticket})`) && p.includes('deleted_at=is.null')),
  );
  const team = await client.teamChat('t', 'me');
  assert.equal(team.extra, false);
  assert.equal(team.mensagens[0].minha, true);
  // Outros erros não são escondidos.
  const broken = createSupabase({
    url: 'https://example.supabase.co',
    key: 'sb_publishable_test',
    fetchImpl: async () => Response.json({ code: '42501' }, { status: 403 }),
  });
  await assert.rejects(broken.chatThreads('t'), (e) => e.status === 403);
});

test('servidor: as funções novas do banco são chamadas com os nomes e campos certos', async () => {
  const { createSupabase } = require('../server/supabase');
  const calls = [];
  const client = createSupabase({
    url: 'https://example.supabase.co',
    key: 'sb_publishable_test',
    fetchImpl: async (url, options) => {
      calls.push([url.pathname, options.method || 'GET', options.body]);
      return Response.json({});
    },
  });
  const id = randomUUID(),
    ticket = randomUUID();
  await client.removeTicketParticipant('t', { ticket, usuario: id, setor: null });
  await client.favoriteChat('t', { origem: 'equipe', id, favorita: false });
  await client.chatTags('t', { nome: 'Urgente', cor: 'o' });
  await client.tagChat('t', { ticket, etiqueta: id, marcada: true });
  await client.sendTicketFile('t', {
    id,
    chamadoId: '801',
    kind: 'pdf',
    texto: '',
    file: { caminho: 'c', nome: 'n', tipo: 'application/pdf', tamanho: 1 },
  });
  await client.sendTeamChat('t', { id, texto: 'Oi', tipo: 'nota' });
  await client.uploadChatFile('t', `${id}/equipe/${id}`, Buffer.from('x'), 'text/csv');
  await client.removeChatFiles('t', [`${id}/equipe/${id}`]);
  const json = (i) => JSON.parse(calls[i][2]);
  assert.deepEqual(
    calls.map((c) => c[0]),
    [
      '/rest/v1/rpc/book_support_remove',
      '/rest/v1/rpc/book_chat_favorite',
      '/rest/v1/rpc/book_chat_tag_catalog',
      '/rest/v1/rpc/book_chat_tag_set',
      '/rest/v1/rpc/book_ticket_post',
      '/rest/v1/rpc/book_team_post',
      `/storage/v1/object/book-chat/${id}/equipe/${id}`,
      '/storage/v1/object/book-chat',
    ],
  );
  assert.deepEqual(json(0), { ticket, target_user: id, target_sector: null });
  assert.deepEqual(json(1), { origin: 'equipe', message: id, favorite: false });
  assert.deepEqual(json(2), { new_name: 'Urgente', new_color: 'o' });
  assert.deepEqual(json(3), { ticket, tag: id, tagged: true });
  assert.equal(json(4).message_kind, 'pdf');
  assert.equal(json(4).file.caminho, 'c');
  assert.deepEqual(json(5), {
    message_id: id,
    message_kind: 'nota',
    message_body: 'Oi',
    reply: null,
    file: null,
  });
  assert.equal(calls[7][1], 'DELETE');
});
