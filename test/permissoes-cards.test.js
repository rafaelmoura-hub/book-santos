const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

// Quem pode ler os cards de serviço (book_records collection='ordensServico') e os anexos deles,
// com todas as migrações. Mesma montagem de test/base-tecnica.test.js, mais os privilégios
// padrão que o Supabase dá a anon e authenticated em tudo o que nasce no schema public: assim a
// auditoria do fim pega tabela ou função que alguma migração esqueceu de revogar.
const dir = path.join(__dirname, '..', 'supabase', 'migrations');
const db = new PGlite();
const ids = {
  master: '11111111-1111-4111-8111-111111111111',
  assistant: '22222222-2222-4222-8222-222222222222',
  outsider: '44444444-4444-4444-8444-444444444444',
  governance: '55555555-5555-4555-8555-555555555555',
  central: '77777777-7777-4777-8777-777777777777',
};
const CARD = '8001';
let file;
const actor = async (id) => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  await db.exec('set role authenticated');
};
const asOwner = () => db.exec('reset role');
const rpc = async (sql, params = []) => (await db.query(`select ${sql} as v`, params)).rows[0].v;
const rows = async (sql, params = []) => (await db.query(sql, params)).rows;
const rejects = (promise, code, pattern) =>
  assert.rejects(promise, (e) => e.code === code && (!pattern || pattern.test(e.message)));
const commit = (collection, id, data, version = 0) =>
  db.query('select public.book_commit($1::jsonb)', [
    JSON.stringify([{ collection, id: String(id), data, version }]),
  ]);
// Lê o objeto pelas políticas de storage.objects, como o Storage faz para quem baixa.
const visible = async (name) =>
  (await rows('select name from storage.objects where name=$1', [name])).length === 1;
const cards = async () =>
  (await rows("select id from public.book_records where collection='ordensServico'")).map(
    (r) => r.id,
  );
const setTabs = async (id, tabs) => {
  await asOwner();
  await db.query('update public.book_profiles set tabs=$2 where id=$1', [id, tabs]);
};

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
    alter default privileges in schema public grant all on tables to anon,authenticated;
    alter default privileges in schema public grant all on sequences to anon,authenticated;
    alter default privileges in schema public grant all on functions to anon,authenticated;
  `);
  // Mesma ordem do teste principal: a 22 (MFA) entra depois da 24. Cada migração roda duas vezes.
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const mfa = files.splice(
    files.findIndex((f) => f.includes('_mfa')),
    1,
  )[0];
  files.splice(files.findIndex((f) => f.includes('_card_edit')) + 1, 0, mfa);
  for (const f of files) {
    const sql = readFileSync(path.join(dir, f), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
  }
  for (const [id, name, role, master, tabs, hotels] of [
    [ids.master, 'Mestre', 'adm', true, ['os', 'dashboard'], []],
    [
      ids.assistant,
      'Assistente',
      'adm',
      false,
      ['chamados', 'chat', 'os', 'condominios'],
      ['Unlimited'],
    ],
    [ids.outsider, 'Outra unidade', 'adm', false, ['os'], ['Unique Residence']],
    [ids.governance, 'Governança Unlimited', 'cliente', false, [], ['Unlimited']],
    // Central de reservas: conta da equipe que atende chamados e chat, sem a aba de cards.
    [ids.central, 'Central de reservas', 'adm', false, ['chamados', 'chat'], ['Unlimited']],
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
  // Setores como a tela organiza: governança do Unlimited e a central de reservas.
  await actor(ids.master);
  const governance = await rpc(
    "public.book_sector_save(null,0,'Governança Unlimited','governanca','Unlimited')",
  );
  await rpc('public.book_sector_member($1,$2,true)', [governance.id, ids.governance]);
  const [central] = await rows("select id from public.book_sectors where kind='central_reservas'");
  await rpc('public.book_sector_member($1,$2,true)', [central.id, ids.central]);

  // Card de serviço do Unlimited com anexo, comentário e etiqueta lida pela tela.
  file = `${ids.assistant}/Unlimited/${randomUUID()}`;
  await asOwner();
  await db.query("insert into storage.objects(bucket_id,name) values('book-attachments',$1)", [
    file,
  ]);
  await actor(ids.assistant);
  await commit('ordensServico', CARD, {
    id: Number(CARD),
    hotel: 'Unlimited',
    apartamento: '1111',
    titulo: 'Troca do chuveiro',
    status: 'Aberta',
    anexos: [{ nome: 'foto.png', dados: '/api/files/' + file }],
  });
  await db.query("select public.book_flow_comment('ordensServico',$1,'Prestador chamado')", [CARD]);
});
after(() => db.close());

// Todos os caminhos que a tela usa para ler um card de serviço e seus anexos.
const cannotSeeCard = async () => {
  assert.deepEqual(await cards(), []);
  await rejects(db.query("select public.book_flow_details('ordensServico',$1)", [CARD]), '42501');
  assert.deepEqual(
    await rows('select 1 from public.book_flow_meta where source=$1 and record_id=$2', [
      'ordensServico',
      CARD,
    ]),
    [],
  );
  assert.deepEqual(
    await rows('select 1 from public.book_flow_events where source=$1 and record_id=$2', [
      'ordensServico',
      CARD,
    ]),
    [],
  );
  assert.deepEqual(
    await rows("select 1 from public.book_audit where collection='ordensServico'"),
    [],
  );
  for (const table of ['book_owner_approvals', 'book_owner_advances', 'book_card_labels'])
    assert.deepEqual(await rows(`select 1 from public.${table}`), [], table);
  await rejects(db.query("select public.book_service_page(0,'{}')"), '42501');
  await rejects(db.query('select public.book_labels_read($1)', [[CARD]]), '42501');
  await rejects(
    db.query('select public.book_activity_snapshot($1)', [
      JSON.stringify({ start: '2026-01-01', end: '2026-12-31' }),
    ]),
    '42501',
  );
  await rejects(db.query('select public.book_decision_snapshot()'), '42501');
  await rejects(db.query('select public.book_finance_history()'), '42501');
  assert.equal((await rpc('public.book_counts()')).ordensServico, 0);
  // Anexo do card: nem pela função usada pelo servidor nem pelo Storage.
  assert.equal(await rpc('public.book_can_read_file($1)', [file]), false);
  assert.equal(await visible(file), false);
  // E também não mexe no card.
  await rejects(
    db.query("select public.book_card_schedule($1,1,'2026-12-01','')", [CARD]),
    '42501',
  );
  await rejects(
    commit('ordensServico', CARD, { hotel: 'Unlimited', apartamento: '1111', titulo: 'x' }, 1),
    '42501',
  );
};

test('controle: assistente com a aba de cards e acesso ao Unlimited lê o card e o anexo', async () => {
  await actor(ids.assistant);
  assert.deepEqual(await cards(), [CARD]);
  const details = await rpc("public.book_flow_details('ordensServico',$1)", [CARD]);
  assert.equal(details.record.id, CARD);
  assert.equal(details.events[0].body, 'Prestador chamado');
  const page = await rpc("public.book_service_page(0,'{}')");
  assert.deepEqual(
    page.rows.map((r) => r.id),
    [CARD],
  );
  assert.equal((await rpc('public.book_labels_read($1)', [[CARD]])).length, 1);
  assert.equal(Number((await rpc('public.book_counts()')).ordensServico), 1);
  assert.equal(await rpc('public.book_can_read_file($1)', [file]), true);
  assert.equal(await visible(file), true);
});

test('controle: com a aba de cards mas sem acesso ao Unlimited não lê o card nem o anexo', async () => {
  await actor(ids.outsider);
  assert.deepEqual(await cards(), []);
  await rejects(db.query("select public.book_flow_details('ordensServico',$1)", [CARD]), '42501');
  // A tela de cards abre, mas sem o card do outro condomínio.
  assert.deepEqual((await rpc("public.book_service_page(0,'{}')")).rows, []);
  assert.deepEqual(await rpc('public.book_labels_read($1)', [[CARD]]), []);
  assert.equal(await rpc('public.book_can_read_file($1)', [file]), false);
  assert.equal(await visible(file), false);
  await rejects(
    db.query("select public.book_card_schedule($1,1,'2026-12-01','')", [CARD]),
    '42501',
  );
});

test('governança (conta de cliente com acesso ao condomínio) não lê cards de serviço nem anexos', async () => {
  await actor(ids.governance);
  assert.equal(await rpc("public.book_in_sector(array['governanca'])"), true);
  await cannotSeeCard();
  // Continua vendo o que é dela: os setores em que está.
  assert.deepEqual(
    (await rows('select name from public.book_sectors')).map((r) => r.name),
    ['Governança Unlimited'],
  );
});

test('central de reservas (setor central_reservas, abas chamados e chat) não vê cards de serviço', async () => {
  await actor(ids.central);
  assert.equal(await rpc("public.book_in_sector(array['central_reservas'])"), true);
  await cannotSeeCard();
});

// Achado: o setor não entra na regra de leitura. Quem barra a central é só a lista de abas da
// conta (book_profiles.tabs). Com qualquer uma das abas que a migração 10 liga à leitura dos cards
// ('os','vistorias','condominios','financeiro','dashboard','estoque'), a central lê o card e o anexo.
test('central de reservas: a regra depende das abas da conta, não do setor (comportamento de hoje)', async () => {
  try {
    await setTabs(ids.central, ['chamados', 'chat', 'condominios']);
    await actor(ids.central);
    assert.equal(await rpc("public.book_in_sector(array['central_reservas'])"), true);
    assert.deepEqual(await cards(), [CARD]);
    assert.equal(
      (await rpc("public.book_flow_details('ordensServico',$1)", [CARD])).record.id,
      CARD,
    );
    assert.equal(await rpc('public.book_can_read_file($1)', [file]), true);
    assert.equal(await visible(file), true);
    // O quadro de cards continua fechado: ele exige a aba 'os'.
    await rejects(db.query("select public.book_service_page(0,'{}')"), '42501');

    await setTabs(ids.central, ['chamados', 'chat', 'dashboard']);
    await actor(ids.central);
    const snapshot = await rpc('public.book_decision_snapshot()');
    assert.deepEqual(
      snapshot.queue.map((c) => [c.id, c.title]),
      [[CARD, 'Troca do chuveiro']],
    );
  } finally {
    await setTabs(ids.central, ['chamados', 'chat']);
  }
});

test(
  'central de reservas não vê cards mesmo com aba que dá leitura (regra por setor)',
  {
    skip: 'Não existe hoje: book_can_collection (migração 10, linha 16) olha só as abas; book_in_sector (30) só é usado na finalização (33).',
  },
  () => {},
);

test('auditoria de permissões: anon sem dados e security definer com search_path fixo', async (t) => {
  await asOwner();
  const list = async (sql) => (await rows(sql)).map((r) => Object.values(r).join(' '));
  const report = (title, items) =>
    t.diagnostic(`${title} (${items.length}): ${items.join('; ') || 'nenhum'}`);

  // Perigoso: falha o teste.
  const noRls = await list(
    "select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') and not c.relrowsecurity order by 1",
  );
  const anonTables = await list(
    "select table_schema||'.'||table_name, grantee, string_agg(privilege_type,',' order by privilege_type) from information_schema.role_table_grants where grantee in ('anon','PUBLIC') and table_schema in ('public','storage') group by table_schema,table_name,grantee order by 1",
  );
  const anonPolicies = await list(
    "select schemaname||'.'||tablename, policyname, roles::text from pg_policies where schemaname in ('public','storage') and not roles <@ array['authenticated']::name[] order by 1,2",
  );
  const definerNoPath = await list(
    "select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and not exists(select 1 from unnest(coalesce(p.proconfig,'{}')) c where c like 'search_path=%') order by 1",
  );
  // Funções que o anon chama. Só as duas de prontidão são públicas de propósito (migrações 03 e 29).
  const anonFunctions = await list(
    "select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prorettype<>'trigger'::regtype and has_function_privilege('anon',p.oid,'execute') order by 1",
  );
  const publicBuckets = await list('select id from storage.buckets where public order by 1');
  assert.deepEqual(noRls, [], 'tabela do public sem RLS');
  assert.deepEqual(anonTables, [], 'tabela com grant para anon ou PUBLIC');
  assert.deepEqual(anonPolicies, [], 'política que vale para anon ou PUBLIC');
  assert.deepEqual(definerNoPath, [], 'security definer sem search_path');
  assert.deepEqual(anonFunctions, ['book_release_status()', 'book_schema_version()']);
  assert.deepEqual(publicBuckets, [], 'bucket público');

  // Na prática: anon não lê nenhuma tabela do public e as duas funções públicas não trazem dados.
  const tables = await list(
    "select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p','v','m') order by 1",
  );
  await db.query("select set_config('request.jwt.claim.sub','',false)");
  await db.exec('set role anon');
  try {
    for (const table of tables)
      await rejects(db.query(`select 1 from public.${table} limit 1`), '42501');
    await rejects(db.query('select 1 from storage.objects limit 1'), '42501');
    assert.equal(typeof (await rpc('public.book_schema_version()')), 'number');
    assert.deepEqual(Object.keys(await rpc('public.book_release_status()')).sort(), [
      'ready',
      'release',
    ]);
    await rejects(db.query("select public.book_service_page(0,'{}')"), '42501');
  } finally {
    await asOwner();
  }

  // Informativo: lista no relatório, sem falhar.
  report(
    'tabelas com RLS e sem política (ninguém lê direto)',
    await list(
      "select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') and c.relrowsecurity and not exists(select 1 from pg_policies p where p.schemaname='public' and p.tablename=c.relname) order by 1",
    ),
  );
  report(
    'insert/update/delete direto para authenticated',
    await list(
      "select table_schema||'.'||table_name, string_agg(privilege_type,',' order by privilege_type) from information_schema.role_table_grants where grantee='authenticated' and table_schema in ('public','storage') and privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE') group by table_schema,table_name order by 1",
    ),
  );
  report(
    'sequências com uso para anon',
    await list(
      "select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and case when c.relkind='S' then has_sequence_privilege('anon',c.oid,'usage') else false end order by 1",
    ),
  );
  report(
    'funções de gatilho com execute para anon/PUBLIC',
    await list(
      "select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prorettype='trigger'::regtype and has_function_privilege('anon',p.oid,'execute') order by 1",
    ),
  );
  report(
    'security definer com execute para authenticated',
    await list(
      "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and has_function_privilege('authenticated',p.oid,'execute')",
    ),
  );
  report(
    'políticas de storage.objects',
    await list(
      "select policyname, permissive, cmd from pg_policies where schemaname='storage' and tablename='objects' order by 1",
    ),
  );
});

test('migração 43: anon não usa sequência nem executa função de gatilho do schema public', async () => {
  await db.exec('reset role');
  const sequencias = await db.query(
    "select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and case when c.relkind='S' then has_sequence_privilege('anon',c.oid,'usage') else false end",
  );
  assert.deepEqual(sequencias.rows, []);
  const gatilhos = await db.query(
    "select p.oid::regprocedure::text f from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prorettype='trigger'::regtype and has_function_privilege('anon',p.oid,'execute')",
  );
  assert.deepEqual(gatilhos.rows, []);
});
