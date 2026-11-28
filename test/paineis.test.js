const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

// Migração 48 (pacote P4, Painéis): números reais do painel de cada processo e gráficos montados
// pelo mestre e pelos administradores. Mesma montagem de test/finance-payer.test.js: todas as
// migrações, cada uma duas vezes (a 48 pode ser reaplicada).
const dir = path.join(__dirname, '..', 'supabase', 'migrations');
const db = new PGlite();
const ids = {
  master: '11111111-1111-4111-8111-111111111111',
  embare: '22222222-2222-4222-8222-222222222222',
  cliente: '44444444-4444-4444-8444-444444444444',
};
const actor = async (id) => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  await db.exec('set role authenticated');
};
const asAnon = async () => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub','',false)");
  await db.exec('set role anon');
};
const asOwner = () => db.exec('reset role');
const rpc = async (sql, params = []) => (await db.query(`select ${sql} as v`, params)).rows[0].v;
const snapshot = (kind, days = 30, mine = false) =>
  rpc('public.book_panel_snapshot($1,$2,$3)', [kind, days, mine]);
const add = (kind, title, chart, measure, group, period = '30') =>
  rpc('public.book_dashboard_add($1,$2,$3,$4,$5,$6)', [kind, title, chart, measure, group, period]);
const list = (kind) => rpc('public.book_dashboard_list($1)', [kind]);
const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code);
// Datas relativas a hoje, para a série das 8 semanas e o tempo médio valerem em qualquer dia.
const day = (offset) => {
  const d = new Date(Date.now() + offset * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
};
const iso = (offset) => day(offset) + 'T15:00:00Z';
const hash = async () =>
  (
    await db.query(
      "select md5(coalesce((select string_agg(data::text,'' order by id) from public.book_records),'')||coalesce((select string_agg(data::text||phase,'' order by id) from public.book_processes),'')) h",
    )
  ).rows[0].h;

before(async () => {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key,email text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    create table auth.mfa_factors(id uuid default gen_random_uuid(),user_id uuid,status text,factor_type text);
    grant usage on schema public,auth,storage to authenticated,anon;
    grant execute on function auth.uid(),auth.jwt() to authenticated,anon;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id bigint generated always as identity, bucket_id text,name text);
    alter table storage.objects enable row level security;
    grant select,insert on storage.objects to authenticated;
    grant usage on sequence storage.objects_id_seq to authenticated;
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name,'/') $$;
  `);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const mfa = files.splice(
    files.findIndex((f) => f.includes('_mfa')),
    1,
  )[0];
  files.splice(files.findIndex((f) => f.includes('_card_edit')) + 1, 0, mfa);
  assert.ok(
    files.some((f) => f.startsWith('202611280048')),
    'migração 48 ausente',
  );
  for (const file of files) {
    const sql = readFileSync(path.join(dir, file), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
  }
  const all = ['os', 'chamados', 'vistorias', 'danos', 'feedbacks', 'financeiro'];
  for (const [id, name, role, master, tabs, hotels] of [
    [ids.master, 'Mestre', 'adm', true, all, []],
    [ids.embare, 'Equipe Embaré', 'adm', false, ['os'], ['Embaré']],
    [ids.cliente, 'Cliente', 'cliente', false, [], ['Embaré']],
  ]) {
    await db.query('insert into auth.users(id,email) values($1,$2)', [id, `${id}@test.com`]);
    await db.query(
      'insert into public.book_profiles(id,nome,login,funcao,mestre,tabs) values($1,$2,$3,$4,$5,$6)',
      [id, name, `${id}@test.com`, role, master, tabs],
    );
    for (const hotel of hotels)
      await db.query('insert into public.book_hotel_access(user_id,hotel) values($1,$2)', [
        id,
        hotel,
      ]);
  }
  const card = (id, hotel, status, extra = {}) => ({
    id,
    hotel,
    apartamento: hotel === 'Unlimited' ? '1111' : '904',
    titulo: 'Card ' + id,
    status,
    abertaEm: iso(-2),
    ...extra,
  });
  const closing = (finished, total, payer = 'Proprietário') => ({
    data: day(finished),
    finalizadaEm: iso(finished),
    responsavelPagamento: payer,
    valorServico: total,
    valorMaterial: '0.00',
    custoTotal: total,
  });
  for (const [id, hotel, status, extra] of [
    ['9001', 'Embaré', 'Aberta', { vencimento: day(-1), prioridade: 'Urgente' }],
    [
      '9002',
      'Embaré',
      'Em andamento',
      { vencimento: day(1), prioridade: 'Normal', responsavelLogin: `${ids.embare}@test.com` },
    ],
    ['9003', 'Embaré', 'Finalizada', { abertaEm: iso(-10), fechamento: closing(-4, '100.00') }],
    [
      '9004',
      'Unlimited',
      'Finalizada',
      { abertaEm: iso(-3), fechamento: closing(-1, '900.00', 'Airbnb') },
    ],
    ['9005', 'Embaré', 'Aberta', { vencimento: day(-5) }],
  ])
    await db.query(
      "insert into public.book_records(collection,id,data,owner_id,hotel) values('ordensServico',$1,$2::jsonb,$3,$4)",
      [id, JSON.stringify(card(id, hotel, status, extra)), ids.master, hotel],
    );
  // O 9005 foi recusado pelo proprietário: fase do acompanhamento, não conta como aberto nem finalizado.
  await db.query(
    "insert into public.book_flow_meta(source,record_id,phase) values('ordensServico','9005','Recusa proprietário') on conflict(source,record_id) do update set phase=excluded.phase",
  );
  for (const [id, phase, prazo] of [
    ['aaaaaaaa-0000-4000-8000-000000000001', 'Comunicação', day(-2)],
    ['aaaaaaaa-0000-4000-8000-000000000002', 'Arquivado', day(-9)],
  ])
    await db.query(
      "insert into public.book_processes(id,kind,owner_id,hotel,apartment,phase,data) values($1,'danos',$2,'Embaré','904',$3,$4::jsonb)",
      [id, ids.master, phase, JSON.stringify({ item: 'Copo', quantidade: 1, prazo })],
    );
});
after(() => db.close());

test('a 48 só acrescenta: tabela com RLS, funções security definer e nada para anon', async () => {
  await asOwner();
  const table = (
    await db.query(
      "select relrowsecurity from pg_class where oid='public.book_dashboards'::regclass",
    )
  ).rows[0];
  assert.equal(table.relrowsecurity, true);
  const anonTable = (
    await db.query(
      "select has_table_privilege('anon','public.book_dashboards','select') s,has_table_privilege('anon','public.book_dashboards','insert') i,has_table_privilege('authenticated','public.book_dashboards','insert') ai",
    )
  ).rows[0];
  assert.deepEqual(anonTable, { s: false, i: false, ai: false });
  for (const fn of [
    'public.book_panel_snapshot(text,integer,boolean)',
    'public.book_dashboard_list(text)',
    'public.book_dashboard_add(text,text,text,text,text,text)',
    'public.book_dashboard_remove(uuid)',
  ]) {
    const row = (
      await db.query(
        `select prosecdef,proconfig,has_function_privilege('anon',$1,'execute') anon,has_function_privilege('authenticated',$1,'execute') auth from pg_proc where oid=$1::regprocedure`,
        [fn],
      )
    ).rows[0];
    assert.equal(row.prosecdef, true, fn);
    assert.deepEqual(row.proconfig, ['search_path=""'], fn);
    assert.equal(row.anon, false, fn);
    assert.equal(row.auth, true, fn);
  }
});

test('painel dos cards do mestre: abertos, vencidos, finalizados por semana, tempo médio e custo', async () => {
  const before = await hash();
  await actor(ids.master);
  const p = await snapshot('os');
  assert.equal(p.total, 5);
  assert.equal(p.open, 2, 'recusado e finalizados não contam como abertos');
  assert.equal(p.overdue, 1, 'recusado com prazo vencido não conta');
  assert.equal(p.weeks.length, 8);
  assert.equal(
    p.weeks.reduce((s, w) => s + w.done, 0),
    2,
    'finalizados não somam o recusado',
  );
  assert.equal(Number(p.avgDays), 4, '(6 + 2) / 2 dias');
  const phases = Object.fromEntries(p.byPhase.map((r) => [r.label, r.count]));
  assert.deepEqual(phases, { Novo: 1, 'Em andamento': 1, Resolvido: 2, 'Recusa proprietário': 1 });
  assert.deepEqual(
    p.byUrgency.map((r) => [r.label, r.count]),
    [
      ['Alta', 1],
      ['Baixa', 1],
    ],
  );
  assert.equal(p.cost, true);
  const payers = Object.fromEntries(p.byPayer.map((r) => [r.label, Number(r.cost)]));
  assert.equal(payers['Proprietário'], 100);
  assert.equal(payers.Airbnb, 900);
  await asOwner();
  assert.equal(await hash(), before, 'a consulta não muda nenhum dado');
});

test('equipe do Embaré vê só o Embaré, sem custo, e o filtro Meu painel', async () => {
  await actor(ids.embare);
  const p = await snapshot('os');
  assert.equal(p.total, 4);
  assert.equal(p.cost, false);
  assert.equal(p.byPayer, null);
  assert.ok(p.byPhase.every((r) => r.cost === null));
  assert.deepEqual(
    p.byHotel.map((r) => r.label),
    ['Embaré'],
  );
  const mine = await snapshot('os', 30, true);
  assert.equal(mine.total, 1, 'só o card em que ele é o responsável');
  await rejects(snapshot('danos'), '42501');
  await rejects(snapshot('os', 45), '22023');
  await rejects(snapshot('outro'), '22023');
});

test('quebras: abertos e vencidos pelo prazo; cliente e anônimo não leem', async () => {
  await actor(ids.master);
  const p = await snapshot('danos');
  assert.equal(p.open, 1);
  assert.equal(p.overdue, 1);
  assert.equal(
    (await snapshot('chamados')).overdue,
    null,
    'chamado não tem prazo: vencidos não existe',
  );
  await actor(ids.cliente);
  await rejects(snapshot('os'), '42501');
  await asAnon();
  await rejects(snapshot('os'), '42501');
  await asOwner();
});

test('gráficos montados: mestre e administradores com a aba montam; os outros não', async () => {
  await actor(ids.master);
  const chart = await add('os', 'Custo por condomínio', 'hbar', 'custo', 'condominio', '90');
  assert.equal(chart.title, 'Custo por condomínio');
  await actor(ids.embare);
  const own = await add('os', 'Cards por urgência', 'col', 'cards', 'urgencia');
  assert.deepEqual(
    (await list('os')).map((c) => c.title),
    ['Custo por condomínio', 'Cards por urgência'],
  );
  assert.equal((await list('os'))[1].createdBy, 'Equipe Embaré');
  await rejects(add('danos', 'Quebras', 'col', 'cards', 'fase'), '42501');
  await rejects(list('danos'), '42501');
  await actor(ids.master);
  await rejects(add('danos', 'Custo', 'col', 'custo', 'fase'), '22023');
  await rejects(add('os', '', 'col', 'cards', 'fase'), '22023');
  await rejects(add('os', 'X', 'pizza', 'cards', 'fase'), '22023');
  await actor(ids.cliente);
  await rejects(add('os', 'Cliente', 'col', 'cards', 'fase'), '42501');
  await rejects(rpc('public.book_dashboard_remove($1)', [own.id]), '42501');
  await asAnon();
  await rejects(list('os'), '42501');
  await actor(ids.embare);
  await rpc('public.book_dashboard_remove($1)', [own.id]);
  assert.deepEqual(
    (await list('os')).map((c) => c.title),
    ['Custo por condomínio'],
  );
  await rejects(rpc('public.book_dashboard_remove($1)', [own.id]), '22023');
  // A leitura direta da tabela segue a mesma regra (RLS): quem não tem a aba não vê.
  assert.equal((await db.query('select id from public.book_dashboards')).rows.length, 1);
  await actor(ids.cliente);
  assert.equal((await db.query('select id from public.book_dashboards')).rows.length, 0);
  await asOwner();
  const kept = (
    await db.query('select removed_at,removed_by from public.book_dashboards where id=$1', [own.id])
  ).rows[0];
  assert.ok(kept.removed_at, 'remover só marca; a linha fica guardada');
  assert.equal(kept.removed_by, ids.embare);
});

test('limite de 12 gráficos por painel', async () => {
  await actor(ids.master);
  const current = (await list('os')).length;
  for (let i = current; i < 12; i++) await add('os', 'Gráfico ' + i, 'col', 'cards', 'fase');
  await rejects(add('os', 'Mais um', 'col', 'cards', 'fase'), '22023');
  await asOwner();
});

test('rota: valida o gráfico antes de chegar ao banco', () => {
  const { validChart } = require('../server/routes/paineis');
  const ok = validChart({
    process: 'os',
    title: '  Custo   por quem paga ',
    chart: 'hbar',
    measure: 'custo',
    group: 'pagador',
    period: 90,
  });
  assert.deepEqual(ok, {
    process: 'os',
    title: 'Custo por quem paga',
    chart: 'hbar',
    measure: 'custo',
    group: 'pagador',
    period: '90',
  });
  const bad = (input) =>
    assert.throws(
      () => validChart(input),
      (e) => e.status === 400,
    );
  bad(null);
  bad({ ...ok, process: 'outro' });
  bad({ ...ok, title: '' });
  bad({ ...ok, chart: 'pizza' });
  bad({ ...ok, period: '45' });
  bad({ ...ok, process: 'danos' });
});
