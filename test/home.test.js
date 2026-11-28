const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createSupabaseApp } = require('../server/supabase-app');
const { createSupabase } = require('../server/supabase');
const { stockAlerts } = require('../server/routes/home');

function fakeProvider(state) {
  const calls = [];
  const track =
    (name, fn) =>
    async (...args) => {
      calls.push(name);
      return fn(...args);
    };
  const provider = {
    login: async () => ({ access_token: 'token' }),
    profile: async () => state.user,
    access: track('access', async () => [{ hotel: 'Be Urban' }]),
    condominiums: track('condominiums', async () => [
      { name: 'Be Urban' },
      { name: 'Unlimited' },
      { name: 'Unique Residence' },
    ]),
    apartments: track('apartments', async () => [
      { hotel: 'Be Urban', apartment: '101' },
      { hotel: 'Be Urban', apartment: '102' },
      { hotel: 'Unlimited', apartment: '1' },
      { hotel: 'Unique', apartment: '1309' },
    ]),
    servicePage: track('servicePage', async (token, offset, filters) =>
      filters.period === 'late'
        ? { rows: [], total: 2, counts: { Novo: 2 } }
        : {
            rows: [],
            total: 25,
            counts: { Novo: 5, 'Em andamento': 13, 'Recusa proprietário': 2, Resolvido: 5 },
          },
    ),
    counts: track('counts', async () => ({ chamados: 20, abertos: 15, fechados: 5 })),
    inspectionCoverage: track('inspectionCoverage', async () => ({
      counts: { total: 126, current: 100, overdue: 20, missing: 6 },
      rows: [],
    })),
    processes: track('processes', async (token, kind, offset, filters) => {
      assert.equal(kind, 'danos');
      return filters.period === 'late'
        ? { rows: [], total: 1, counts: {} }
        : { rows: [], total: 586, counts: { Comunicação: 10, Reposição: 1, Arquivado: 575 } };
    }),
    feedbackSummary: track('feedbackSummary', async () => ({ total: 1519, done: 1445 })),
    record: track('record', async (token, collection, id) => {
      assert.deepEqual([collection, id], ['estoqueBookSantos', 'singleton']);
      return {
        data: {
          itens: [
            { quantidade: 3, minimo: 10 },
            { quantidade: 4, minimo: 4 },
            { quantidade: 9, minimo: 4 },
            { quantidade: 0 },
            { quantidade: 1, minimo: null },
          ],
        },
      };
    }),
    managedUsers: track('managedUsers', async () => [{}, {}, {}, {}, {}]),
    supportSummary: track('supportSummary', async () => ({ total: 3, open: 1, closed: 2 })),
  };
  return { provider, calls };
}

async function start(t, provider) {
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
  const login = await fetch(base + '/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login: 'admin@example.com', senha: 'teste' }),
  });
  return { base, headers: { Cookie: login.headers.get('set-cookie').split(';')[0] } };
}

test('Início: mestre recebe todos os números dos cartões numa chamada só', async (t) => {
  const state = {
    user: { id: 'u1', nome: 'Mestre', login: 'admin@example.com', funcao: 'adm', mestre: true },
  };
  const { provider } = fakeProvider(state);
  const { base, headers } = await start(t, provider);
  const response = await fetch(base + '/api/home', { headers });
  assert.equal(response.status, 200);
  const home = await response.json();
  assert.deepEqual(home.services, { open: 18, overdue: 2 });
  assert.deepEqual(home.tickets, { open: 15 });
  assert.deepEqual(home.inspections, { total: 126, current: 100, overdue: 20, missing: 6 });
  assert.deepEqual(home.damages, { open: 11, overdue: 1 });
  assert.deepEqual(home.feedbacks, { open: 74 });
  // O nome antigo "Unique" conta como o condomínio "Unique Residence".
  assert.deepEqual(home.properties, { hotels: 3, apartments: 4 });
  assert.deepEqual(home.stock, { alerts: 3 });
  assert.deepEqual(home.users, { count: 5 });
  assert.deepEqual(home.support, { open: 1 });
  assert.deepEqual(home.unavailable, []);
});

test('Início: sem a aba, o número não vem e o banco nem é consultado', async (t) => {
  const state = {
    user: {
      id: 'u2',
      nome: 'Vistoria',
      login: 'admin@example.com',
      funcao: 'adm',
      mestre: false,
      tabs: ['vistorias', 'condominios'],
    },
  };
  const { provider, calls } = fakeProvider(state);
  const { base, headers } = await start(t, provider);
  const home = await (await fetch(base + '/api/home', { headers })).json();
  assert.deepEqual(Object.keys(home).sort(), [
    'inspections',
    'properties',
    'referenceDate',
    'unavailable',
  ]);
  // Só vê o condomínio liberado para ele.
  assert.deepEqual(home.properties, { hotels: 1, apartments: 2 });
  for (const name of [
    'servicePage',
    'counts',
    'processes',
    'feedbackSummary',
    'record',
    'managedUsers',
    'supportSummary',
  ])
    assert.ok(!calls.includes(name), name + ' consultado sem permissão');
  state.user = { ...state.user, tabs: [] };
  const empty = await (await fetch(base + '/api/home', { headers })).json();
  assert.deepEqual(Object.keys(empty).sort(), ['referenceDate', 'unavailable']);
});

test('Início: falha de uma consulta não derruba os outros números; cliente não acessa', async (t) => {
  const state = {
    user: {
      id: 'u3',
      nome: 'Admin',
      login: 'admin@example.com',
      funcao: 'adm',
      mestre: false,
      tabs: ['chamados', 'feedbacks'],
    },
  };
  const { provider } = fakeProvider(state);
  provider.feedbackSummary = async () => {
    throw Object.assign(Error('fora do ar'), { status: 503 });
  };
  const { base, headers } = await start(t, provider);
  const home = await (await fetch(base + '/api/home', { headers })).json();
  assert.deepEqual(home.tickets, { open: 15 });
  assert.equal(home.feedbacks, undefined);
  assert.deepEqual(home.unavailable, ['feedbacks']);
  assert.equal(
    (
      await fetch(base + '/api/home', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: '{}',
      })
    ).status,
    405,
  );
  assert.equal((await fetch(base + '/api/home')).status, 401);
  state.user = { ...state.user, funcao: 'cliente' };
  assert.equal((await fetch(base + '/api/home', { headers })).status, 403);
});

test('Início: estoque para repor segue a regra menor ou igual ao mínimo', () => {
  assert.equal(stockAlerts(null), 0);
  assert.equal(
    stockAlerts({
      data: {
        itens: [
          { quantidade: 2, minimo: 2 },
          { quantidade: 3, minimo: 2 },
          { quantidade: '1', minimo: 5 },
          { quantidade: 0 },
        ],
      },
    }),
    2,
  );
});

test('Início: contagem de feedbacks usa o total do PostgREST, sem trazer as linhas', async () => {
  const seen = [];
  const supabase = createSupabase({
    url: 'https://example.supabase.co',
    key: 'sb_publishable_test',
    fetchImpl: async (url, options) => {
      seen.push({ url: String(url), headers: options.headers });
      const total = String(url).includes('book_flow_meta') ? 1445 : 1519;
      return new Response('[]', {
        status: 206,
        headers: { 'Content-Range': '0-0/' + total },
      });
    },
  });
  assert.deepEqual(await supabase.feedbackSummary('jwt'), { total: 1519, done: 1445 });
  assert.equal(seen.length, 2);
  for (const call of seen) {
    assert.equal(call.headers.Prefer, 'count=exact');
    assert.equal(call.headers.Authorization, 'Bearer jwt');
  }
  assert.match(seen[1].url, /source=eq\.feedbacks/);
  assert.match(decodeURIComponent(seen[1].url), /phase=eq\.Concluído/);
  const empty = createSupabase({
    url: 'https://example.supabase.co',
    key: 'sb_publishable_test',
    fetchImpl: async () => new Response(null, { status: 200, headers: { 'Content-Range': '*/0' } }),
  });
  assert.deepEqual(await empty.feedbackSummary('jwt'), { total: 0, done: 0 });
  const denied = createSupabase({
    url: 'https://example.supabase.co',
    key: 'sb_publishable_test',
    fetchImpl: async () => new Response('{}', { status: 403 }),
  });
  await assert.rejects(denied.feedbackSummary('jwt'), (error) => error.status === 403);
});
