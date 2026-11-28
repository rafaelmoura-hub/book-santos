const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createSupabaseApp } = require('../server/supabase-app');

// Pacote P6 (Bases): rotas da tabela Condomínios e dos campos do apartamento (migração 44).
test('rotas de Bases exigem a aba certa, o condomínio da conta e campos válidos', async (t) => {
  let user = {
    id: '11111111-1111-4111-8111-111111111111',
    nome: 'Admin',
    login: 'admin@example.com',
    funcao: 'adm',
    mestre: false,
    tabs: ['condominios', 'onboarding'],
  };
  const calls = [];
  const provider = {
    login: async () => ({ access_token: 'token' }),
    profile: async () => user,
    access: async () => [{ hotel: 'Be Urban' }],
    condominiums: async () => [{ name: 'Be Urban' }, { name: 'Restrito' }],
    condominiumSummary: async () => ({
      cards: true,
      inspections: true,
      rows: [{ hotel: 'Be Urban', apartments: 6, openCards: 1, overdueInspections: 0 }],
    }),
    apartmentProfiles: async () => [{ hotel: 'Be Urban', apartment: '214', version: 0 }],
    registerApartment: async (token, input) => {
      calls.push(['register', input]);
      return { ...input, version: 0, createdAt: '2026-11-28T12:00:00Z' };
    },
    saveApartmentProfile: async (token, input) => {
      calls.push(['profile', input]);
      return { ...input, version: input.version + 1 };
    },
  };
  const server = createSupabaseApp(provider);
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
  assert.equal((await fetch(base + '/api/bases/condominiums')).status, 401);
  const login = await fetch(base + '/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login: user.login, senha: 'teste' }),
  });
  const headers = {
    Cookie: login.headers.get('set-cookie').split(';')[0],
    'Content-Type': 'application/json',
  };
  const get = (url) => fetch(base + url, { headers });
  const post = (url, body) =>
    fetch(base + url, { method: 'POST', headers, body: JSON.stringify(body) });

  const summary = await get('/api/bases/condominiums');
  assert.equal(summary.status, 200);
  assert.equal((await summary.json()).rows[0].hotel, 'Be Urban');
  assert.equal((await get('/api/bases/apartments')).status, 200);

  const ok = {
    hotel: 'Be Urban',
    apartment: ' 1410a ',
    block: ' b ',
    bedrooms: 2,
    guests: 4,
    pet: true,
    lock: false,
  };
  assert.equal((await post('/api/bases/apartments', ok)).status, 200);
  assert.deepEqual(calls.at(-1), [
    'register',
    {
      hotel: 'Be Urban',
      apartment: '1410A',
      block: 'B',
      bedrooms: 2,
      guests: 4,
      pet: true,
      lock: false,
    },
  ]);
  // Campos opcionais vazios viram null; nada além dos campos conhecidos segue para o banco.
  assert.equal(
    (
      await post('/api/bases/apartments', {
        hotel: 'Be Urban',
        apartment: '15',
        lockPassword: '0001',
        cpf: '000',
      })
    ).status,
    200,
  );
  assert.deepEqual(calls.at(-1)[1], {
    hotel: 'Be Urban',
    apartment: '15',
    block: null,
    bedrooms: null,
    guests: null,
    pet: null,
    lock: null,
  });
  for (const bad of [
    { ...ok, apartment: '14-10' },
    { ...ok, apartment: '' },
    { ...ok, bedrooms: 2.5 },
    { ...ok, bedrooms: 21 },
    { ...ok, guests: 0 },
    { ...ok, guests: '4' },
    { ...ok, pet: 'sim' },
    { ...ok, block: 'bloco muito longo' },
    { ...ok, block: 7 },
    { ...ok, hotel: '' },
  ])
    assert.equal((await post('/api/bases/apartments', bad)).status, 400, JSON.stringify(bad));
  assert.equal((await post('/api/bases/apartments', { ...ok, hotel: 'Restrito' })).status, 403);

  const profile = { hotel: 'Be Urban', apartment: '214', version: 3, bedrooms: 1, guests: 2 };
  assert.equal((await post('/api/bases/apartments/profile', profile)).status, 200);
  assert.deepEqual(calls.at(-1), [
    'profile',
    {
      hotel: 'Be Urban',
      apartment: '214',
      block: null,
      bedrooms: 1,
      guests: 2,
      pet: null,
      lock: null,
      version: 3,
    },
  ]);
  assert.equal(
    (await post('/api/bases/apartments/profile', { ...profile, version: -1 })).status,
    400,
  );
  assert.equal(
    (await post('/api/bases/apartments/profile', { ...profile, version: undefined })).status,
    400,
  );
  assert.equal(
    (await post('/api/bases/apartments/profile', { ...profile, hotel: 'Restrito' })).status,
    403,
  );
  assert.equal(
    (await fetch(base + '/api/bases/condominiums', { method: 'DELETE', headers })).status,
    405,
  );

  // Sem as abas: nada passa.
  user = { ...user, tabs: ['os'] };
  assert.equal((await get('/api/bases/condominiums')).status, 403);
  assert.equal((await get('/api/bases/apartments')).status, 403);
  assert.equal((await post('/api/bases/apartments', ok)).status, 403);
  assert.equal((await post('/api/bases/apartments/profile', profile)).status, 403);
  // Só Condomínios: lê e edita, mas não cadastra (cadastro é do Onboarding).
  user = { ...user, tabs: ['condominios'] };
  assert.equal((await get('/api/bases/apartments')).status, 200);
  assert.equal((await post('/api/bases/apartments/profile', profile)).status, 200);
  assert.equal((await post('/api/bases/apartments', ok)).status, 403);
  // Cliente: nenhuma rota de Bases.
  user = { ...user, funcao: 'cliente', tabs: undefined };
  assert.equal((await get('/api/bases/condominiums')).status, 403);
});
