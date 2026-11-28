const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

// Migração 44 (pacote P6, Bases): campos novos do apartamento, nome de condomínio único sem
// acento e sem maiúscula, resumo da tabela Condomínios, cadastro e edição pelo Onboarding.
// Mesma montagem do banco de test/finance-payer.test.js: todas as migrações, cada uma duas vezes.
const dir = path.join(__dirname, '..', 'supabase', 'migrations');
const db = new PGlite();
const ids = {
  master: '11111111-1111-4111-8111-111111111111',
  bases: '22222222-2222-4222-8222-222222222222',
  semCards: '33333333-3333-4333-8333-333333333333',
  semAba: '44444444-4444-4444-8444-444444444444',
  cliente: '55555555-5555-4555-8555-555555555555',
  condo: '66666666-6666-4666-8666-666666666666',
};
const actor = async (id) => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  await db.exec('set role authenticated');
};
const asOwner = () => db.exec('reset role');
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code);
const summary = async () => (await one('select public.book_condominium_summary() v')).v;
const register = (
  site,
  unit,
  block = null,
  bedrooms = null,
  guests = null,
  pet = null,
  lock = null,
) =>
  db.query('select public.book_apartment_register($1,$2,$3,$4,$5,$6,$7) v', [
    site,
    unit,
    block,
    bedrooms,
    guests,
    pet,
    lock,
  ]);
const saveProfile = (site, unit, version, block, bedrooms, guests, pet, lock) =>
  db.query('select public.book_apartment_profile_save($1,$2,$3,$4,$5,$6,$7,$8) v', [
    site,
    unit,
    version,
    block,
    bedrooms,
    guests,
    pet,
    lock,
  ]);
const migration44 = () =>
  readFileSync(
    path.join(
      dir,
      readdirSync(dir).find((f) => f.includes('_apartment_fields')),
    ),
    'utf8',
  );
const hash = async (table, order) =>
  (await one(`select md5(string_agg(to_jsonb(t)::text,'' order by ${order})) h from ${table} t`)).h;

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
    [ids.master, 'Mestre', 'adm', true, [], []],
    [
      ids.bases,
      'Bases Embaré',
      'adm',
      false,
      ['condominios', 'onboarding', 'os', 'vistorias'],
      ['Embaré'],
    ],
    [ids.semCards, 'Condomínios sem cards', 'adm', false, ['condominios'], ['Embaré']],
    [ids.semAba, 'Equipe sem Bases', 'adm', false, ['os'], ['Embaré']],
    [ids.cliente, 'Cliente', 'cliente', false, [], ['Embaré']],
    [ids.condo, 'Só Condomínios', 'adm', false, ['condominios'], ['Embaré', 'Be Urban']],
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
  const card = (id, status) => ({
    id,
    hotel: 'Embaré',
    apartamento: '904',
    titulo: 'Card ' + id,
    status,
    ...(status === 'Recusada' ? { motivoRecusa: 'Proprietário recusou' } : {}),
  });
  for (const [id, status] of [
    ['9101', 'Aberta'],
    ['9102', 'Em andamento'],
    ['9103', 'Finalizada'],
    ['9104', 'Recusada'],
  ])
    await db.query(
      "insert into public.book_records(collection,id,data,owner_id,hotel) values('ordensServico',$1,$2::jsonb,$3,'Embaré')",
      [id, JSON.stringify(card(id, status)), ids.master],
    );
  // Vistoria do 904 vencida pela planilha; a do 1006 em dia.
  for (const [unit, last, next] of [
    ['904', '2025-01-10', '2025-04-10'],
    ['1006', '2026-11-01', '2099-02-01'],
  ])
    await db.query(
      "insert into public.book_inspection_controls(hotel,apartment,track,last_date,next_date,interval_days,source_hash,source_sheet,source_row) values('Embaré',$1,'general',$2,$3,90,$4,'Planilha',2)",
      [unit, last, next, 'a'.repeat(64)],
    );
});
after(() => db.close());

test('a 44 só acrescenta: colunas novas vazias nos apartamentos que já existiam', async () => {
  await asOwner();
  const cols = (
    await db.query(
      "select column_name,is_nullable,column_default from information_schema.columns where table_schema='public' and table_name='book_apartments' order by ordinal_position",
    )
  ).rows;
  const byName = Object.fromEntries(cols.map((c) => [c.column_name, c]));
  for (const c of [
    'block',
    'bedrooms',
    'guests',
    'accepts_pet',
    'electronic_lock',
    'created_at',
    'profile_version',
  ])
    assert.ok(byName[c], 'coluna ' + c);
  assert.equal(byName.created_at.column_default, 'now()');
  assert.equal(byName.profile_version.is_nullable, 'NO');
  // Nenhuma coluna de senha: a fechadura é só sim ou não (decisão 10B).
  assert.equal(
    cols.some((c) => /pass|senha|wifi|cpf/i.test(c.column_name)),
    false,
  );
  const old = await one(
    "select block,bedrooms,guests,accepts_pet,electronic_lock,created_at,profile_version from public.book_apartments where hotel='Embaré' and apartment='904'",
  );
  assert.deepEqual(old, {
    block: null,
    bedrooms: null,
    guests: null,
    accepts_pet: null,
    electronic_lock: null,
    created_at: null,
    profile_version: 0,
  });
});

test('reaplicar a 44 não muda nenhum dado do catálogo nem dos registros', async () => {
  await asOwner();
  const before = [
    await hash('public.book_apartments', 'hotel,apartment'),
    await hash('public.book_condominiums', 'name'),
    await hash('public.book_records', 'collection,id'),
  ];
  await db.exec(migration44());
  const afterRun = [
    await hash('public.book_apartments', 'hotel,apartment'),
    await hash('public.book_condominiums', 'name'),
    await hash('public.book_records', 'collection,id'),
  ];
  assert.deepEqual(afterRun, before);
});

test('data de cadastro dos antigos vem da auditoria do Onboarding, só onde estava vazia', async () => {
  await asOwner();
  await db.query(
    "insert into public.book_catalog_audit(actor_id,kind,hotel,apartments,created_at) values($1,'apartments','Xangô',array['103'],'2026-10-30T12:00:00Z')",
    [ids.master],
  );
  await db.exec(migration44());
  const row = await one(
    "select created_at from public.book_apartments where hotel='Xangô' and apartment='103'",
  );
  assert.equal(row.created_at.toISOString(), '2026-10-30T12:00:00.000Z');
  // Uma segunda auditoria mais nova não troca a data já preenchida.
  await db.query(
    "insert into public.book_catalog_audit(actor_id,kind,hotel,apartments,created_at) values($1,'apartments','Xangô',array['103'],'2026-11-20T12:00:00Z')",
    [ids.master],
  );
  await db.exec(migration44());
  assert.equal(
    (
      await one(
        "select created_at from public.book_apartments where hotel='Xangô' and apartment='103'",
      )
    ).created_at.toISOString(),
    '2026-10-30T12:00:00.000Z',
  );
});

test('funções novas: security definer com search_path vazio; anon não executa nada', async () => {
  await asOwner();
  for (const sig of [
    'public.book_condominium_summary()',
    'public.book_apartment_register(text,text,text,integer,integer,boolean,boolean)',
    'public.book_apartment_profile_save(text,text,bigint,text,integer,integer,boolean,boolean)',
  ]) {
    const fn = await one(
      `select prosecdef,proconfig,has_function_privilege('anon',$1::regprocedure,'execute') anon,has_function_privilege('public',$1::regprocedure,'execute') pub from pg_proc where oid=$1::regprocedure`,
      [sig],
    );
    assert.equal(fn.prosecdef, true, sig);
    assert.deepEqual(fn.proconfig, ['search_path=""'], sig);
    assert.equal(fn.anon, false, sig);
    assert.equal(fn.pub, false, sig);
  }
  const auth = (sig) =>
    one(`select has_function_privilege('authenticated',$1::regprocedure,'execute') v`, [sig]);
  assert.equal((await auth('public.book_condominium_summary()')).v, true);
  // Funções auxiliares: ninguém chama direto.
  assert.equal((await auth('public.book_apartment_profile_valid(text,integer,integer)')).v, false);
  assert.equal((await auth('public.book_apartment_json(public.book_apartments)')).v, false);
  const seq = (
    await db.query(
      "select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and case when c.relkind='S' then has_sequence_privilege('anon',c.oid,'usage') else false end",
    )
  ).rows;
  assert.deepEqual(seq, []);
  await db.query("select set_config('request.jwt.claim.sub','',false)");
  await db.exec('set role anon');
  try {
    await rejects(db.query('select public.book_condominium_summary()'), '42501');
    await rejects(register('Embaré', '777'), '42501');
    await rejects(db.query('select block from public.book_apartments limit 1'), '42501');
  } finally {
    await asOwner();
  }
});

test('nome de condomínio: não aceita outro igual sem contar acento nem maiúscula', async () => {
  await actor(ids.master);
  const add = (name) => db.query("select public.book_catalog_add('condominium',$1,'{}')", [name]);
  // Acento e maiúscula juntos: antes passava (a 16 só olhava maiúscula, a 41 só acento).
  for (const name of ['XANGO', 'EMBARE', 'embare']) await rejects(add(name), '23505');
  // Os casos que já eram barrados continuam com o mesmo código de antes.
  await rejects(add('xangô'), 'PT409');
  await rejects(add('Xango'), '23505');
  const ok = await one("select public.book_catalog_add('condominium','Mirante do Gonzaga','{}') v");
  assert.equal(ok.v.hotel, 'Mirante do Gonzaga');
  await rejects(add('MIRANTE DO GONZÁGA'), '23505');
  await asOwner();
  // Mesmo direto no banco (sem a função) o índice recusa.
  await rejects(
    db.query("insert into public.book_condominiums(name) values('mirante do gonzága')"),
    '23505',
  );
  const index = await one(
    "select indexdef from pg_indexes where schemaname='public' and indexname='book_condominiums_name_fold'",
  );
  assert.match(index.indexdef, /UNIQUE INDEX.*lower\(book_hotel_folder\(name\)\)/);
  // A 44 não cria gatilho.
  assert.equal(
    (
      await one(
        "select count(*)::int n from pg_trigger where tgrelid in ('public.book_condominiums'::regclass,'public.book_apartments'::regclass) and not tgisinternal",
      )
    ).n,
    0,
  );
});

test('resumo de Condomínios: só os condomínios da conta, com cards abertos e vistorias vencidas', async () => {
  await actor(ids.bases);
  const s = await summary();
  assert.equal(s.cards, true);
  assert.equal(s.inspections, true);
  assert.deepEqual(
    s.rows.map((r) => r.hotel),
    ['Embaré'],
  );
  const embare = s.rows[0];
  assert.equal(embare.apartments, 2);
  // Aberta e Em andamento contam; Finalizada e Recusada não.
  assert.equal(embare.openCards, 2);
  // 904 vencida pela planilha; 1006 no prazo.
  assert.equal(embare.overdueInspections, 1);
});

test('resumo sem a aba de cards ou de vistorias mostra vazio, não zero', async () => {
  await actor(ids.semCards);
  const s = await summary();
  assert.equal(s.cards, false);
  assert.equal(s.inspections, false);
  assert.equal(s.rows[0].openCards, null);
  assert.equal(s.rows[0].overdueInspections, null);
  assert.equal(s.rows[0].apartments, 2);
  await actor(ids.condo);
  assert.deepEqual(
    (await summary()).rows.map((r) => r.hotel),
    ['Be Urban', 'Embaré'],
  );
});

test('resumo exige a aba Condomínios; cliente e equipe sem a aba não leem', async () => {
  await actor(ids.semAba);
  await rejects(summary(), '42501');
  await actor(ids.cliente);
  await rejects(summary(), '42501');
  await actor(ids.master);
  const s = await summary();
  assert.ok(s.rows.length >= 17);
  assert.equal(
    s.rows.some((r) => r.hotel === 'Unique'),
    false,
  );
  await asOwner();
});

test('Onboarding cadastra um apartamento com bloco, quartos, hóspedes, pet e fechadura', async () => {
  await actor(ids.bases);
  const r = (await register('Embaré', ' 1410a ', ' b ', 2, 4, true, false)).rows[0].v;
  assert.equal(r.hotel, 'Embaré');
  assert.equal(r.apartment, '1410A');
  assert.equal(r.block, 'B');
  assert.equal(r.bedrooms, 2);
  assert.equal(r.guests, 4);
  assert.equal(r.pet, true);
  assert.equal(r.lock, false);
  assert.equal(r.version, 0);
  assert.ok(Math.abs(new Date(r.createdAt) - Date.now()) < 60000);
  // Lê pela tabela, como a tela (RLS do condomínio).
  const row = await one(
    "select block,bedrooms,guests,accepts_pet,electronic_lock from public.book_apartments where hotel='Embaré' and apartment='1410A'",
  );
  assert.deepEqual(row, {
    block: 'B',
    bedrooms: 2,
    guests: 4,
    accepts_pet: true,
    electronic_lock: false,
  });
  assert.equal((await summary()).rows[0].apartments, 3);
  await rejects(register('Embaré', '1410A'), 'PT409');
  await rejects(register('Embaré', '1410a'), 'PT409');
  for (const bad of [
    ['Embaré', '14-10'],
    ['Embaré', ''],
    ['Embaré', '1411', 'bloco muito longo'],
    ['Embaré', '1412', null, 21],
    ['Embaré', '1413', null, 2, 0],
  ])
    await rejects(register(...bad), '22023');
  // Sem acesso ao condomínio, sem a aba Onboarding ou cliente: recusa.
  await rejects(register('Be Urban', '1414'), '42501');
  await actor(ids.semCards);
  await rejects(register('Embaré', '1415'), '42501');
  await actor(ids.cliente);
  await rejects(register('Embaré', '1416'), '42501');
  await asOwner();
  const audit = await one(
    "select kind,apartments from public.book_catalog_audit where hotel='Embaré' and '1410A'=any(apartments) order by id desc limit 1",
  );
  assert.deepEqual(audit, { kind: 'apartments', apartments: ['1410A'] });
});

test('editar o apartamento confere a versão e a aba; o número não muda', async () => {
  await actor(ids.condo);
  const first = (await saveProfile('Embaré', '904', 0, 'a', 3, 6, false, true)).rows[0].v;
  assert.equal(first.block, 'A');
  assert.equal(first.version, 1);
  assert.equal(first.apartment, '904');
  // Versão velha: outra pessoa salvou antes.
  await rejects(saveProfile('Embaré', '904', 0, null, 1, 2, null, null), 'PT409');
  const cleared = (await saveProfile('Embaré', '904', 1, '', null, null, null, null)).rows[0].v;
  assert.deepEqual(
    [cleared.block, cleared.bedrooms, cleared.guests, cleared.pet, cleared.lock, cleared.version],
    [null, null, null, null, null, 2],
  );
  await rejects(saveProfile('Embaré', '999', 0, null, 1, 1, null, null), '22023');
  await rejects(saveProfile('Embaré', '904', 2, null, 99, 1, null, null), '22023');
  await rejects(saveProfile('Xangô', '103', 0, null, 1, 1, null, null), '42501');
  await actor(ids.semAba);
  await rejects(saveProfile('Embaré', '904', 2, null, 1, 1, null, null), '42501');
  // Ninguém grava direto na tabela.
  await actor(ids.bases);
  await rejects(
    db.query(
      "update public.book_apartments set bedrooms=1 where hotel='Embaré' and apartment='904'",
    ),
    '42501',
  );
  await asOwner();
});

test('apartamento removido da operação não é editado nem entra no resumo', async () => {
  await actor(ids.bases);
  await db.query("select public.book_catalog_remove('Embaré','1410A')");
  await rejects(saveProfile('Embaré', '1410A', 0, null, 1, 1, null, null), '22023');
  assert.equal((await summary()).rows[0].apartments, 2);
  // E não volta pelo cadastro: o número fica reservado como antes (book_catalog_add).
  await rejects(register('Embaré', '1410A'), 'PT409');
  await asOwner();
});
