const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

// Migração 42: financeiro por quem paga (serviço, material e total por pagador). Mesma montagem do
// banco de test/anexo-acento.test.js: todas as migrações, cada uma duas vezes.
const dir = path.join(__dirname, '..', 'supabase', 'migrations');
const db = new PGlite();
const ids = {
  master: '11111111-1111-4111-8111-111111111111',
  embare: '22222222-2222-4222-8222-222222222222',
  semAba: '33333333-3333-4333-8333-333333333333',
  cliente: '44444444-4444-4444-8444-444444444444',
};
const actor = async (id) => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  await db.exec('set role authenticated');
};
const asOwner = () => db.exec('reset role');
const payers = async (start = null, end = null) =>
  (await db.query('select public.book_finance_payers($1,$2) v', [start, end])).rows[0].v;
const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code);
const card = (id, hotel, status, fechamento) => ({
  id,
  hotel,
  apartamento: hotel === 'Unlimited' ? '1111' : '904',
  titulo: 'Card ' + id,
  status,
  abertaEm: '2026-11-03T12:00:00Z',
  ...(fechamento ? { fechamento } : {}),
});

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
  for (const file of files) {
    const sql = readFileSync(path.join(dir, file), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
  }
  for (const [id, name, role, master, tabs, hotels] of [
    [ids.master, 'Mestre', 'adm', true, ['os', 'financeiro'], []],
    [ids.embare, 'Financeiro Embaré', 'adm', false, ['financeiro'], ['Embaré']],
    [ids.semAba, 'Equipe sem financeiro', 'adm', false, ['os'], ['Embaré']],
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
  const fechamento = (payer, service, material, total, data = '2026-11-10') => ({
    data,
    responsavelPagamento: payer,
    valorServico: service,
    valorMaterial: material,
    ...(total === undefined ? {} : { custoTotal: total }),
  });
  for (const [id, hotel, status, closing] of [
    ['8001', 'Embaré', 'Finalizada', fechamento('Proprietário', '100.00', '20.50', '120.50')],
    ['8002', 'Embaré', 'Em andamento', fechamento('Proprietário', '50.00', '0.00')],
    ['8003', 'Embaré', 'Finalizada', fechamento('Hóspede', '0.00', '35.10', '35.10')],
    ['8004', 'Unlimited', 'Finalizada', fechamento('Proprietário', '900.00', '100.00', '1000.00')],
    ['8005', 'Embaré', 'Aberta', null],
    // Fora de novembro: entra no histórico todo, não no mês.
    ['8006', 'Embaré', 'Finalizada', fechamento('Airbnb', '10.00', '5.00', '15.00', '2026-10-30')],
  ])
    await db.query(
      "insert into public.book_records(collection,id,data,owner_id,hotel) values('ordensServico',$1,$2::jsonb,$3,$4)",
      [id, JSON.stringify(card(id, hotel, status, closing)), ids.master, hotel],
    );
});
after(() => db.close());

test('a 42 cria só uma função de leitura, security definer, com search_path vazio', async () => {
  await asOwner();
  const fn = (
    await db.query(
      "select prosecdef,proconfig,provolatile from pg_proc where oid='public.book_finance_payers(date,date)'::regprocedure",
    )
  ).rows[0];
  assert.equal(fn.prosecdef, true);
  assert.deepEqual(fn.proconfig, ['search_path=""']);
  assert.equal(fn.provolatile, 's');
  const grants = (
    await db.query(
      "select has_function_privilege('anon','public.book_finance_payers(date,date)','execute') anon,has_function_privilege('authenticated','public.book_finance_payers(date,date)','execute') auth",
    )
  ).rows[0];
  assert.equal(grants.anon, false);
  assert.equal(grants.auth, true);
});

test('mestre vê serviço, material e total por pagador, com a linha Total', async () => {
  const before = (
    await db.query("select md5(string_agg(data::text,'' order by id)) h from public.book_records")
  ).rows[0].h;
  await actor(ids.master);
  const month = await payers('2026-11-01', '2026-12-01');
  const owner = month.payers.find((p) => p.payer === 'Proprietário');
  assert.deepEqual(owner, {
    payer: 'Proprietário',
    cards: 3,
    service: '1050.00',
    material: '120.50',
    total: '1170.50',
    finalized: '1120.50',
  });
  assert.equal(month.payers[0].payer, 'Proprietário');
  assert.equal(month.payers.find((p) => p.payer === 'Sem responsável').cards, 1);
  assert.equal(
    month.payers.some((p) => p.payer === 'Airbnb'),
    false,
  );
  assert.deepEqual(month.total, {
    cards: 5,
    service: '1050.00',
    material: '155.60',
    total: '1205.60',
    finalized: '1155.60',
  });
  const all = await payers();
  assert.equal(all.total.cards, 6);
  assert.equal(all.payers.find((p) => p.payer === 'Airbnb').total, '15.00');
  await asOwner();
  const after = (
    await db.query("select md5(string_agg(data::text,'' order by id)) h from public.book_records")
  ).rows[0].h;
  assert.equal(after, before, 'a consulta não muda nenhum dado');
});

test('administrador do Embaré só soma os cards do Embaré', async () => {
  await actor(ids.embare);
  const month = await payers('2026-11-01', '2026-12-01');
  assert.equal(month.payers.find((p) => p.payer === 'Proprietário').total, '170.50');
  assert.equal(month.total.cards, 4);
  assert.equal(month.total.total, '205.60');
});

test('sem a aba Financeiro, cliente e anônimo não consultam; período inválido é recusado', async () => {
  await actor(ids.semAba);
  await rejects(payers(), '42501');
  await actor(ids.cliente);
  await rejects(payers(), '42501');
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub','',false)");
  await db.exec('set role anon');
  await rejects(payers(), '42501');
  await actor(ids.master);
  await rejects(payers('2026-11-01', null), '22023');
  await rejects(payers('2026-12-01', '2026-11-01'), '22023');
  await asOwner();
});
