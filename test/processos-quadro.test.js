const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

// Migração 46: os cinco processos no mesmo quadro (chamados com 4 fases, vistoria como tarefa com
// prazo, categoria do feedback, leitura do quadro por fase e comentários no card). Mesma montagem
// do banco de test/finance-payer.test.js: todas as migrações, cada uma duas vezes.
const dir = path.join(__dirname, '..', 'supabase', 'migrations');
const db = new PGlite();
const ids = {
  master: '11111111-1111-4111-8111-111111111111',
  equipe: '22222222-2222-4222-8222-222222222222',
  outra: '33333333-3333-4333-8333-333333333333',
  cliente: '44444444-4444-4444-8444-444444444444',
  governanca: '55555555-5555-4555-8555-555555555555',
};
const TABS = ['chamados', 'vistorias', 'danos', 'feedbacks', 'os'];
const actor = async (id) => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  await db.exec('set role authenticated');
};
const asOwner = async () => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub','',false)");
};
const rejects = (promise, code, pattern) =>
  assert.rejects(promise, (e) => e.code === code && (!pattern || pattern.test(e.message)));
const page = async (fn, filters = {}, offset = 0) =>
  (await db.query(`select public.${fn}($1,$2::jsonb) v`, [offset, JSON.stringify(filters)])).rows[0]
    .v;
const ids_ = (result) => result.rows.map((r) => String(r.id)).sort();
const ticket = (id, extra = {}) => ({
  id,
  hotel: 'Embaré',
  apartamento: '904',
  assunto: 'Chamado ' + id,
  descricao: 'Descrição ' + id,
  categoria: 'Hidráulica',
  status: 'Aberto',
  ...extra,
});
const insertRecord = (collection, id, data, owner, hotel = 'Embaré') =>
  db.query(
    'insert into public.book_records(collection,id,data,owner_id,hotel) values($1,$2,$3::jsonb,$4,$5)',
    [collection, id, JSON.stringify(data), owner, hotel],
  );
const commit = (changes) =>
  db.query('select public.book_commit($1::jsonb)', [JSON.stringify(changes)]);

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
    -- Como no Supabase: tudo o que nasce no public vem com grant para anon e authenticated.
    alter default privileges in schema public grant all on tables to anon,authenticated;
    alter default privileges in schema public grant all on sequences to anon,authenticated;
    alter default privileges in schema public grant all on functions to anon,authenticated;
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
    [ids.master, 'Mestre', 'adm', true, TABS, []],
    [ids.equipe, 'Equipe Embaré', 'adm', false, TABS, ['Embaré']],
    [ids.outra, 'Equipe Unlimited', 'adm', false, TABS, ['Unlimited']],
    [ids.cliente, 'Cliente', 'cliente', false, [], ['Embaré']],
    [ids.governanca, 'Governança Embaré', 'cliente', false, [], ['Embaré']],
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
});
after(() => db.close());

test('a 46 não dá nada para anon e as funções novas têm search_path fixo', async () => {
  await asOwner();
  const fns = [
    'book_ticket_page(integer,jsonb)',
    'book_inspection_task_page(integer,jsonb)',
    'book_damage_page(integer,jsonb)',
    'book_feedback_page(integer,jsonb)',
    'book_inspection_task_save(uuid,bigint,jsonb)',
    'book_inspection_task_move(uuid,bigint,text,text)',
    'book_ticket_cards()',
    'book_flow_can(text,text,boolean)',
    'book_board_filters_check(integer,jsonb)',
    'book_board_urgency(jsonb)',
  ];
  for (const fn of fns) {
    const row = (
      await db.query(
        `select has_function_privilege('anon','public.${fn}','execute') anon,has_function_privilege('authenticated','public.${fn}','execute') auth,(select proconfig from pg_proc where oid='public.${fn}'::regprocedure) cfg`,
      )
    ).rows[0];
    assert.equal(row.anon, false, fn + ' para anon');
    assert.equal(row.auth, true, fn + ' para authenticated');
    assert.deepEqual(row.cfg, ['search_path=""'], fn);
  }
  // Leitura do quadro em security invoker (vale a regra de acesso de cada tabela).
  for (const fn of fns.slice(0, 4))
    assert.equal(
      (await db.query(`select prosecdef from pg_proc where oid='public.${fn}'::regprocedure`))
        .rows[0].prosecdef,
      false,
    );
  for (const fn of ['book_ticket_phase_rules()', 'book_feedback_category()'])
    assert.equal(
      (
        await db.query(
          `select has_function_privilege('anon','public.${fn}','execute') a,has_function_privilege('authenticated','public.${fn}','execute') b`,
        )
      ).rows.every((r) => !r.a && !r.b),
      true,
      fn,
    );
  const grants = (
    await db.query(
      "select grantee,string_agg(privilege_type,',' order by privilege_type) p from information_schema.role_table_grants where table_schema='public' and table_name='book_inspection_tasks' group by grantee order by grantee",
    )
  ).rows;
  assert.deepEqual(
    grants.filter((g) => g.grantee !== 'postgres'),
    [{ grantee: 'authenticated', p: 'SELECT' }],
  );
  assert.equal(
    (
      await db.query(
        "select relrowsecurity from pg_class where oid='public.book_inspection_tasks'::regclass",
      )
    ).rows[0].relrowsecurity,
    true,
  );
});

test('chamados: Aberto aparece como Novo, Em análise, Virou card pela ligação e Fechado', async () => {
  await asOwner();
  await insertRecord('chamados', '7001', ticket('7001'), ids.cliente);
  await insertRecord('chamados', '7002', ticket('7002', { fase: 'Em análise' }), ids.cliente);
  await insertRecord(
    'chamados',
    '7003',
    ticket('7003', { status: 'Fechado', fechadaEm: '2026-11-20T10:00:00Z' }),
    ids.cliente,
  );
  await insertRecord('chamados', '7004', ticket('7004'), ids.cliente);
  await insertRecord(
    'ordensServico',
    '7104',
    {
      id: '7104',
      hotel: 'Embaré',
      apartamento: '904',
      titulo: 'Card do chamado',
      status: 'Aberta',
      chamadoId: '7004',
    },
    ids.master,
  );
  await insertRecord(
    'chamados',
    '7005',
    { ...ticket('7005'), hotel: 'Unlimited', apartamento: '1111' },
    ids.cliente,
    'Unlimited',
  );
  const before = (
    await db.query(
      "select md5(string_agg(data::text,'' order by id)) h from public.book_records where collection='chamados'",
    )
  ).rows[0].h;
  await actor(ids.equipe);
  const all = await page('book_ticket_page');
  const phase = Object.fromEntries(all.rows.map((r) => [r.id, r.phase]));
  assert.deepEqual(phase, {
    7001: 'Novo',
    7002: 'Em análise',
    7003: 'Fechado',
    7004: 'Virou card',
  });
  assert.equal(all.rows.find((r) => r.id === '7004').cardId, '7104');
  assert.equal(all.total, 4);
  assert.deepEqual(ids_(await page('book_ticket_page', { phase: 'Novo' })), ['7001']);
  assert.deepEqual(ids_(await page('book_ticket_page', { search: '7002' })), ['7002']);
  // Chamado não tem prazo: "Só vencidos" não traz nenhum.
  assert.equal((await page('book_ticket_page', { late: true })).total, 0);
  // Outro condomínio não aparece; mestre vê todos.
  await actor(ids.outra);
  assert.deepEqual(ids_(await page('book_ticket_page')), ['7005']);
  await actor(ids.master);
  assert.equal((await page('book_ticket_page')).total, 5);
  // Cliente e governança (contas de cliente) não leem o quadro da equipe.
  for (const who of [ids.cliente, ids.governanca]) {
    await actor(who);
    await rejects(page('book_ticket_page'), '42501');
  }
  // Ler não muda nada.
  await asOwner();
  assert.equal(
    (
      await db.query(
        "select md5(string_agg(data::text,'' order by id)) h from public.book_records where collection='chamados'",
      )
    ).rows[0].h,
    before,
  );
});

test('chamados: só a equipe define fase e urgência; valores fora da lista são recusados', async () => {
  await actor(ids.equipe);
  const current = (
    await db.query(
      "select data,version from public.book_records where collection='chamados' and id='7001'",
    )
  ).rows[0];
  await commit([
    {
      collection: 'chamados',
      id: '7001',
      version: Number(current.version),
      data: { ...current.data, fase: 'Em análise', prioridade: 'Urgente' },
    },
  ]);
  assert.equal(
    (await page('book_ticket_page', { urgency: ['Urgente'] })).rows.map((r) => r.id).join(),
    '7001',
  );
  assert.equal((await page('book_ticket_page', { phase: 'Em análise' })).total, 2);
  for (const bad of [{ fase: 'Virou card' }, { fase: 'Qualquer' }, { prioridade: 'Média' }])
    await rejects(
      commit([
        {
          collection: 'chamados',
          id: '7001',
          version: Number(current.version) + 1,
          data: { ...current.data, ...bad },
        },
      ]),
      '22023',
    );
  // Fechar continua pelo status (Fechado) e reabrir volta para Novo.
  await commit([
    {
      collection: 'chamados',
      id: '7001',
      version: Number(current.version) + 1,
      data: { ...current.data, status: 'Fechado', fase: 'Em análise', prioridade: 'Urgente' },
    },
  ]);
  assert.equal(
    (await page('book_ticket_page', { phase: 'Fechado' })).rows.some((r) => r.id === '7001'),
    true,
  );
  // Cliente abre chamado pelo portal sem fase; com fase ou urgência é recusado.
  await actor(ids.cliente);
  await commit([{ collection: 'chamados', id: '7010', version: 0, data: ticket('7010') }]);
  await rejects(
    commit([
      { collection: 'chamados', id: '7011', version: 0, data: ticket('7011', { fase: 'Novo' }) },
    ]),
    '42501',
  );
  await actor(ids.equipe);
  assert.equal((await page('book_ticket_page')).rows.find((r) => r.id === '7010').phase, 'Novo');
});

test('comentário no card de chamado: equipe comenta e conta; cliente e outro condomínio não', async () => {
  await actor(ids.equipe);
  await db.query("select public.book_flow_comment('chamados','7002','Vou ver amanhã cedo')");
  const row = (await page('book_ticket_page', { search: '7002' })).rows[0];
  assert.equal(Number(row.comments), 1);
  const details = (await db.query("select public.book_flow_details('chamados','7002',null) v"))
    .rows[0].v;
  assert.equal(details.events[0].body, 'Vou ver amanhã cedo');
  await actor(ids.outra);
  await rejects(db.query("select public.book_flow_comment('chamados','7002','x')"), '42501');
  await actor(ids.cliente);
  await rejects(db.query("select public.book_flow_comment('chamados','7002','x')"), '42501');
  assert.equal(
    (await db.query("select count(*)::int n from public.book_flow_events where source='chamados'"))
      .rows[0].n,
    0,
  );
});

test('vistoria como tarefa: cria na Caixa de entrada, move e só conclui com o checklist', async () => {
  const task = randomUUID();
  const doc = {
    titulo: 'Vistoria trimestral',
    tipo: 'Completa',
    hotel: 'Embaré',
    apartamento: '904',
    prazo: '2026-12-05',
    responsavel: 'Manutenção',
  };
  const save = (id, version, document) =>
    db.query('select public.book_inspection_task_save($1,$2,$3::jsonb) v', [
      id,
      version,
      JSON.stringify(document),
    ]);
  const move = (id, version, phase, inspection = null) =>
    db.query('select public.book_inspection_task_move($1,$2,$3,$4) v', [
      id,
      version,
      phase,
      inspection,
    ]);
  await actor(ids.outra);
  await rejects(save(task, 0, doc), '42501');
  await actor(ids.cliente);
  await rejects(save(task, 0, doc), '42501');
  await actor(ids.equipe);
  await rejects(save(task, 0, { ...doc, responsavel: 'Rafael' }), '22023');
  await rejects(save(task, 0, { ...doc, prazo: '2026-02-30' }), '22023');
  await rejects(save(task, 0, { ...doc, apartamento: '9999' }), '22023');
  await rejects(save(task, 0, { ...doc, extra: 'x' }), '22023');
  const created = (await save(task, 0, doc)).rows[0].v;
  assert.equal(created.phase, 'Caixa de entrada');
  await rejects(save(task, 0, doc), 'PT409');
  await rejects(save(task, 1, { ...doc, apartamento: '1006' }), '22023');
  await move(task, 1, 'Fazendo');
  await rejects(move(task, 2, 'Concluído'), '22023', /checklist/);
  // Checklist registrado (vistoria do real) em outro apartamento não serve.
  await asOwner();
  const vistoria = (id, apartamento) => ({
    id,
    hotel: 'Embaré',
    apartamento,
    data: '2026-11-27',
    responsavel: 'Equipe Embaré',
    tipo: 'Completa',
    checklist: { 'Estrutura física': { 'Paredes e pintura': 'Em ordem' } },
    fotos: [],
  });
  await insertRecord('vistorias', '7201', vistoria('7201', '1006'), ids.equipe);
  await insertRecord('vistorias', '7202', vistoria('7202', '904'), ids.equipe);
  await insertRecord('vistorias', '7203', vistoria('7203', '904'), ids.equipe);
  await actor(ids.equipe);
  await rejects(move(task, 2, 'Concluído', '7201'), '22023');
  const done = (await move(task, 2, 'Concluído', '7202')).rows[0].v;
  assert.equal(done.phase, 'Concluído');
  assert.equal(done.inspection_id, '7202');
  await rejects(move(task, 3, 'Fazendo'), '22023', /não volta/);
  // O mesmo checklist não conclui outra tarefa.
  const other = randomUUID();
  await save(other, 0, { ...doc, tipo: 'Simplificada', titulo: 'Vistoria pós check-out' });
  await rejects(move(other, 1, 'Concluído', '7202'), '22023');
  // Quadro: tarefas por fase; registros sem tarefa ficam em Concluído.
  const board = await page('book_inspection_task_page');
  const byId = Object.fromEntries(board.rows.map((r) => [r.id, r]));
  assert.equal(byId[task].phase, 'Concluído');
  assert.equal(byId[task].data.registro.tipo, 'Completa');
  assert.equal(byId[other].phase, 'Caixa de entrada');
  assert.equal(byId['7201'].kind, 'registro');
  assert.equal(byId['7203'].phase, 'Concluído');
  assert.equal(byId['7202'], undefined, 'registro ligado aparece só pela tarefa');
  assert.deepEqual(ids_(await page('book_inspection_task_page', { phase: 'Caixa de entrada' })), [
    other,
  ]);
  // Comentário na tarefa.
  await db.query("select public.book_flow_comment('inspectionTasks',$1,'Levar escada')", [other]);
  assert.equal(
    Number(
      (await page('book_inspection_task_page', { phase: 'Caixa de entrada' })).rows[0].comments,
    ),
    1,
  );
  // Outro condomínio e cliente não veem as tarefas.
  await actor(ids.outra);
  assert.equal((await page('book_inspection_task_page')).total, 0);
  await rejects(move(other, 1, 'Fazendo'), '42501');
  await actor(ids.governanca);
  await rejects(page('book_inspection_task_page'), '42501');
  assert.equal(
    (await db.query('select count(*)::int n from public.book_inspection_tasks')).rows[0].n,
    0,
  );
});

test('vistoria: prazo vencido vira urgência Alta e entra em "Só vencidos"', async () => {
  await actor(ids.equipe);
  const late = randomUUID();
  await db.query('select public.book_inspection_task_save($1,0,$2::jsonb)', [
    late,
    JSON.stringify({
      titulo: 'Vistoria atrasada',
      tipo: 'Simplificada',
      hotel: 'Embaré',
      apartamento: '1006',
      prazo: '2026-01-10',
      responsavel: 'Administrativo',
    }),
  ]);
  const lateRows = await page('book_inspection_task_page', { late: true });
  assert.deepEqual(ids_(lateRows), [late]);
  assert.equal(lateRows.rows[0].urgency, 'Urgente');
  assert.deepEqual(ids_(await page('book_inspection_task_page', { urgency: ['Urgente'] })), [late]);
  await rejects(page('book_inspection_task_page', { urgency: ['Média'] }), '22023');
  await rejects(page('book_inspection_task_page', { outro: 1 }), '22023');
  await rejects(page('book_inspection_task_page', {}, -1), '22023');
});

test('feedback: Categoria e Origem por coluna nova; o Grau continua e vira a urgência', async () => {
  await actor(ids.equipe);
  const fb = randomUUID(),
    old = randomUUID();
  const doc = (extra = {}) => ({
    assunto: 'Ar fraco',
    hotel: 'Embaré',
    apartamento: '904',
    grau: 'Crítico',
    observacoes: '',
    anexos: [],
    ...extra,
  });
  const saveFb = (id, version, d) =>
    db.query('select public.book_save_feedback($1,$2,$3::jsonb)', [id, version, JSON.stringify(d)]);
  await saveFb(fb, 0, doc({ categoria: 'Reclamação', origem: 'Airbnb' }));
  await saveFb(old, 0, doc({ assunto: 'Antigo sem categoria', grau: 'Irrelevante' }));
  await rejects(saveFb(randomUUID(), 0, doc({ categoria: 'Crítico' })), '22023');
  await rejects(saveFb(randomUUID(), 0, doc({ origem: 'Telefone' })), '22023');
  await asOwner();
  assert.deepEqual(
    Object.fromEntries(
      (await db.query('select id::text id,category,channel from public.book_feedbacks')).rows.map(
        (r) => [r.id, [r.category, r.channel]],
      ),
    ),
    { [fb]: ['Reclamação', 'Airbnb'], [old]: [null, null] },
  );
  await actor(ids.equipe);
  const board = await page('book_feedback_page');
  const row = board.rows.find((r) => r.id === fb);
  assert.equal(row.phase, 'Feedback');
  assert.equal(row.category, 'Reclamação');
  assert.equal(row.urgency, 'Urgente');
  assert.deepEqual(ids_(await page('book_feedback_page', { urgency: ['Normal'] })), [old]);
  // Etapa pelo acompanhamento de sempre (book_flow_save): Em andamento.
  await db.query("select public.book_flow_save('feedbacks',$1,0,1,'Em andamento','{}'::jsonb)", [
    fb,
  ]);
  assert.deepEqual(ids_(await page('book_feedback_page', { phase: 'Em andamento' })), [fb]);
  // Concluído continua pedindo resposta e quem resolveu.
  await rejects(
    db.query("select public.book_flow_save('feedbacks',$1,1,1,'Concluído','{}'::jsonb)", [fb]),
    '22023',
  );
  await db.query("select public.book_flow_comment('feedbacks',$1,'Ligar para o hóspede')", [fb]);
  assert.equal(
    Number((await page('book_feedback_page', { search: 'Ar fraco' })).rows[0].comments),
    1,
  );
  await actor(ids.outra);
  assert.equal((await page('book_feedback_page')).total, 0);
  await actor(ids.cliente);
  await rejects(page('book_feedback_page'), '42501');
});

test('quebras: quadro por fase com urgência, vencidas e comentários', async () => {
  await actor(ids.equipe);
  const save = (id, phase, prioridade, prazo) =>
    db.query("select public.book_process_save($1,'danos',0,'Embaré','904',$2,$3::jsonb)", [
      id,
      phase,
      JSON.stringify({
        titulo: 'Copo de vidro · 6 un.',
        observacoes: '',
        prioridade,
        responsavel: null,
        prazo,
        anexos: [],
        checks: {},
        item: 'Copo de vidro',
        quantidade: '6',
        origem: 'Governança',
      }),
    ]);
  const a = randomUUID(),
    b = randomUUID(),
    c = randomUUID();
  await save(a, 'Comunicação', 'Urgente', '2026-01-02');
  await save(b, 'Reposição', 'Normal', '');
  await save(c, 'Arquivado', 'Alta', '2026-01-02');
  assert.deepEqual(ids_(await page('book_damage_page', { phase: 'Comunicação' })), [a]);
  assert.deepEqual(
    ids_(await page('book_damage_page', { urgency: ['Urgente', 'Alta'] })),
    [a, c].sort(),
  );
  // Arquivado não conta como vencido.
  assert.deepEqual(ids_(await page('book_damage_page', { late: true })), [a]);
  await db.query("select public.book_flow_comment('process',$1,'Cobrar do hóspede')", [b]);
  assert.equal(
    Number((await page('book_damage_page', { phase: 'Reposição' })).rows[0].comments),
    1,
  );
  await actor(ids.outra);
  assert.equal((await page('book_damage_page')).total, 0);
  await actor(ids.governanca);
  await rejects(page('book_damage_page'), '42501');
});
