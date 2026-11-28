const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createSupabase } = require('../server/supabase');
const { createSupabaseApp } = require('../server/supabase-app');
const { validSector } = require('../server/routes/sectors');

// Pacote P7 (Equipe): rotas de Setores e de pausa, e a recusa da conta pausada no login.
const SECTOR = 'b0000000-0000-4000-8000-000000000001';
const PERSON = 'a0000000-0000-4000-8000-000000000001';
const TARGET = '55555555-5555-4555-8555-555555555555';

async function start(t, people) {
  const calls = [];
  let who = 'mestre';
  const provider = {
    async login(email) {
      who = email.split('@')[0];
      return { access_token: who };
    },
    async logout() {},
    async profile(token) {
      const p = people[token];
      if (p.paused) {
        const error = new Error('Sua conta está pausada.');
        error.status = 403;
        throw error;
      }
      return p;
    },
    async sectors(token) {
      calls.push(['sectors', token]);
      return { sectors: [], people: [], condominiums: [] };
    },
    async saveSector(token, input) {
      calls.push(['saveSector', input]);
      return { id: SECTOR, ...input };
    },
    async sectorMember(token, input) {
      calls.push(['sectorMember', input]);
      return { changed: true };
    },
    async pauseUser(token, input) {
      calls.push(['pauseUser', input]);
      return { id: input.id, changed: true };
    },
  };
  const server = createSupabaseApp(provider);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = async (name) => {
    const response = await fetch(base + '/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login: name + '@example.com', senha: 'senha' }),
    });
    return { status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  const call = (cookie, route, method = 'GET', body) =>
    fetch(base + route, {
      method,
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
  return { calls, login, call, base, who: () => who };
}

const people = {
  mestre: { id: '11111111-1111-4111-8111-111111111111', funcao: 'adm', mestre: true },
  equipe: { id: '22222222-2222-4222-8222-222222222222', funcao: 'adm', mestre: false },
  cliente: { id: '33333333-3333-4333-8333-333333333333', funcao: 'cliente', mestre: false },
  governanca: { id: '44444444-4444-4444-8444-444444444444', funcao: 'cliente', mestre: false },
  pausado: { id: TARGET, funcao: 'adm', mestre: false },
};

test('setores: mestre e equipe leem e organizam; cliente e governança recebem 403', async (t) => {
  const app = await start(t, people);
  for (const name of ['cliente', 'governanca']) {
    const { cookie } = await app.login(name);
    assert.equal((await app.call(cookie, '/api/sectors')).status, 403);
    assert.equal(
      (await app.call(cookie, '/api/sectors', 'POST', { nome: 'X', tipo: 'equipe' })).status,
      403,
    );
    assert.equal(
      (
        await app.call(cookie, '/api/sectors/member', 'POST', {
          sector: SECTOR,
          user: PERSON,
          member: true,
        })
      ).status,
      403,
    );
  }
  assert.equal(app.calls.length, 0);
  for (const name of ['mestre', 'equipe']) {
    const { cookie } = await app.login(name);
    assert.equal((await app.call(cookie, '/api/sectors')).status, 200);
    const created = await app.call(cookie, '/api/sectors', 'POST', {
      nome: '  Governança   Type ',
      tipo: 'terceiro',
      hotels: ['Type'],
    });
    assert.equal(created.status, 200);
    const member = await app.call(cookie, '/api/sectors/member', 'POST', {
      sector: SECTOR,
      user: PERSON,
      member: false,
    });
    assert.equal(member.status, 200);
    assert.equal((await app.call(cookie, '/api/sectors', 'PUT')).status, 405);
  }
  const saved = app.calls.filter((c) => c[0] === 'saveSector').map((c) => c[1]);
  assert.deepEqual(saved[0], {
    version: 0,
    nome: 'Governança Type',
    kind: 'governanca',
    hotels: ['Type'],
  });
  assert.deepEqual(app.calls.find((c) => c[0] === 'sectorMember')[1], {
    sector: SECTOR,
    user: PERSON,
    member: false,
  });
  const { cookie } = await app.login('equipe');
  for (const body of [
    { sector: 'x', user: PERSON, member: true },
    { sector: SECTOR, user: PERSON, member: 'sim' },
  ])
    assert.equal((await app.call(cookie, '/api/sectors/member', 'POST', body)).status, 400);
});

test('setores: validação do formulário (nome, tipo, condomínios e versão)', () => {
  assert.deepEqual(validSector({ nome: 'Limpeza', tipo: 'equipe' }), {
    version: 0,
    nome: 'Limpeza',
    kind: 'outro',
    hotels: [],
  });
  assert.deepEqual(validSector({ id: SECTOR, version: 3, nome: 'Limpeza', hotels: null }), {
    id: SECTOR,
    version: 3,
    nome: 'Limpeza',
    hotels: null,
  });
  for (const bad of [
    null,
    [],
    { nome: 'X', tipo: 'equipe' },
    { nome: 'Limpeza', tipo: 'administrativo' },
    { nome: 'Governança', tipo: 'terceiro', hotels: [] },
    { nome: 'Governança', tipo: 'terceiro', hotels: ['A', 'B'] },
    { nome: 'Limpeza', tipo: 'equipe', hotels: ['A', 'A'] },
    { nome: 'Limpeza', tipo: 'equipe', hotels: 'Todos' },
    { id: SECTOR, version: 0, nome: 'Limpeza' },
    { id: 'nao-e-uuid', version: 1, nome: 'Limpeza' },
  ])
    assert.throws(
      () => validSector(bad),
      (e) => e.status === 400,
      JSON.stringify(bad),
    );
});

test('pausa: só o mestre pausa; a sessão de quem foi pausado cai na hora', async (t) => {
  const app = await start(t, { ...people, pausado: { ...people.pausado } });
  const target = await app.login('pausado');
  assert.equal(target.status, 200);
  assert.equal((await app.call(target.cookie, '/api/session')).status, 200);
  const equipe = await app.login('equipe');
  const body = { id: TARGET, version: 1, paused: true };
  assert.equal(
    (await app.call(equipe.cookie, '/api/manage/users/pause', 'POST', body)).status,
    403,
  );
  const mestre = await app.login('mestre');
  for (const bad of [
    { ...body, paused: 'sim' },
    { ...body, version: 0 },
    { ...body, id: people.mestre.id },
  ])
    assert.equal(
      (await app.call(mestre.cookie, '/api/manage/users/pause', 'POST', bad)).status,
      400,
    );
  assert.equal(
    (await app.call(mestre.cookie, '/api/manage/users/pause', 'POST', body)).status,
    200,
  );
  assert.deepEqual(app.calls.find((c) => c[0] === 'pauseUser')[1], body);
  // A sessão aberta antes da pausa não vale mais.
  assert.equal((await app.call(target.cookie, '/api/session')).status, 401);
});

test('login recusa conta pausada; sem a migração 45 o perfil é lido sem a coluna', async () => {
  const requests = [];
  let missing = false,
    paused = null;
  const provider = createSupabase({
    url: 'https://example.supabase.co',
    key: 'sb_publishable_test',
    fetchImpl: async (url) => {
      requests.push(url.searchParams.get('select'));
      if (url.pathname === '/auth/v1/user') return Response.json({ id: TARGET, factors: [] });
      const select = url.searchParams.get('select') || '';
      if (missing && select.includes('paused_at'))
        return Response.json({ code: '42703', message: 'column does not exist' }, { status: 400 });
      return Response.json([
        {
          id: TARGET,
          nome: 'André',
          funcao: 'adm',
          mestre: false,
          tabs: [],
          ...(select.includes('paused_at') ? { paused_at: paused } : {}),
        },
      ]);
    },
  });
  const ok = await provider.profile('token');
  assert.equal(ok.nome, 'André');
  assert.ok(!('paused_at' in ok), 'a coluna não vai para o navegador');
  paused = '2026-11-28T12:00:00Z';
  await assert.rejects(
    provider.profile('token'),
    (e) => e.status === 403 && /pausada/.test(e.message),
  );
  // Banco ainda sem a 45: entra normalmente, sem derrubar o login de todos.
  missing = true;
  requests.length = 0;
  assert.equal((await provider.profile('token')).nome, 'André');
  assert.deepEqual(requests.filter(Boolean), [
    'id,nome,login,funcao,mestre,tabs,paused_at',
    'id,nome,login,funcao,mestre,tabs',
  ]);
  // No minuto seguinte não tenta de novo a coluna que falta.
  requests.length = 0;
  await provider.profile('token');
  assert.deepEqual(requests.filter(Boolean), ['id,nome,login,funcao,mestre,tabs']);
});

test('arquivos da tela de Setores entram na lista permitida (adm/setores.js e adm/equipe.css)', async (t) => {
  const app = await start(t, people);
  const { cookie } = await app.login('equipe');
  for (const file of ['/adm/setores.js', '/adm/equipe.css']) {
    const response = await fetch(app.base + file, { headers: { Cookie: cookie } });
    assert.equal(response.status, 200, file);
    assert.ok((await response.text()).length > 1000, file);
  }
  const client = await app.login('cliente');
  const blocked = await fetch(app.base + '/adm/setores.js', {
    headers: { Cookie: client.cookie },
    redirect: 'manual',
  });
  assert.equal(blocked.status, 302);
});
