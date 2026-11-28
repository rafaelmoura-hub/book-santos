const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { readFileSync, readdirSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { validateFlow } = require('../server/processes');
const { createSupabaseApp } = require('../server/supabase-app');

// Regras do card de serviço (migração 47): finalizar com anexo e comentário, apagar comentário,
// manutenção só anexa e comenta, e as marcações da etapa de conferência.
// Mesma montagem de test/permissoes-cards.test.js (todas as migrações, cada uma duas vezes).
const dir = path.join(__dirname, '..', 'supabase', 'migrations');
const db = new PGlite();
const ids = {
  master: '11111111-1111-4111-8111-111111111111',
  assistant: '22222222-2222-4222-8222-222222222222',
  maintainer: '33333333-3333-4333-8333-333333333333',
  colleague: '44444444-4444-4444-8444-444444444444',
};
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
const record = async (id) =>
  (
    await rows(
      "select data,version from public.book_records where collection='ordensServico' and id=$1",
      [String(id)],
    )
  )[0];
// Grava o card como a tela faz: o documento inteiro com a versão atual.
const save = async (id, patch) => {
  const current = await record(id);
  return commit('ordensServico', id, { ...current.data, ...patch }, Number(current.version));
};
const comment = (id, body) =>
  db.query("select public.book_flow_comment('ordensServico',$1,$2)", [String(id), body]);
const commentId = async (id, body) =>
  (
    await rows(
      "select id::text from public.book_flow_events where source='ordensServico' and record_id=$1 and body=$2",
      [String(id), body],
    )
  )[0].id;
const removeComment = (eventId) =>
  db.query('select public.book_flow_comment_delete($1)', [eventId]);
const details = (id) => rpc("public.book_flow_details('ordensServico',$1)", [String(id)]);
// Envia o arquivo como o Storage faz e devolve o anexo no formato do card.
const attachment = async (owner) => {
  const name = `${owner}/Unlimited/${randomUUID()}`;
  await asOwner();
  await db.query("insert into storage.objects(bucket_id,name) values('book-attachments',$1)", [
    name,
  ]);
  await actor(owner);
  return { nome: 'foto.png', dados: '/api/files/' + name };
};
const card = (id, extra = {}) => ({
  id,
  hotel: 'Unlimited',
  apartamento: '1111',
  titulo: 'Troca do chuveiro',
  status: 'Aberta',
  ...extra,
});
const closing = {
  status: 'Finalizada',
  fechamento: {
    data: '2026-11-28',
    executadoPorLogin: `${ids.assistant}@test.com`,
    responsavelPagamento: 'Proprietário',
    valorServico: '50.00',
    valorMaterial: '0.00',
  },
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
  // Mesma ordem do teste principal: a 22 (MFA) entra depois da 24.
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
  for (const [id, name, master, tabs, hotels] of [
    [ids.master, 'Mestre', true, ['os', 'dashboard'], []],
    [ids.assistant, 'Assistente', false, ['chamados', 'chat', 'os'], ['Unlimited']],
    [ids.maintainer, 'Manutencista', false, ['os'], ['Unlimited']],
    [ids.colleague, 'Colega', false, ['os'], ['Unlimited']],
  ]) {
    await db.query('insert into auth.users(id,email) values($1,$2)', [id, `${id}@test.com`]);
    await db.query(
      "insert into public.book_profiles(id,nome,login,funcao,mestre,tabs) values($1,$2,$3,'adm',$4,$5)",
      [id, name, `${id}@test.com`, master, tabs],
    );
    for (const hotel of hotels)
      await db.query('insert into public.book_hotel_access(user_id,hotel) values($1,$2)', [
        id,
        hotel,
      ]);
  }
  // Setores como a tela organiza: assistente no Administrativo, manutencista na Manutenção.
  await actor(ids.master);
  for (const [kind, user] of [
    ['administrativo', ids.assistant],
    ['manutencao', ids.maintainer],
  ]) {
    const [sector] = await rows('select id from public.book_sectors where kind=$1', [kind]);
    await rpc('public.book_sector_member($1,$2,true)', [sector.id, user]);
  }
});
after(() => db.close());

test('card novo só finaliza com anexo e comentário; administrativo continua finalizando', async () => {
  await actor(ids.assistant);
  await commit('ordensServico', 7001, card(7001));
  // Sem anexo e sem comentário: diz o que falta.
  await rejects(save(7001, closing), '22023', /anexo.*e pelo menos um comentário/);
  // Só com anexo.
  await save(7001, { anexos: [await attachment(ids.assistant)] });
  await rejects(
    save(7001, closing),
    '22023',
    /^Para finalizar o card, inclua pelo menos um comentário/,
  );
  assert.equal((await record(7001)).data.status, 'Aberta');
  // Com anexo e comentário, o administrativo finaliza.
  await comment(7001, 'Chuveiro trocado e testado');
  await save(7001, closing);
  assert.equal((await record(7001)).data.status, 'Finalizada');

  // Só com comentário também não finaliza; a foto do fechamento conta como anexo.
  await commit('ordensServico', 7002, card(7002));
  await comment(7002, 'Aguardando o prestador');
  await rejects(save(7002, closing), '22023', /^Para finalizar o card, inclua pelo menos um anexo/);
  const photo = await attachment(ids.assistant);
  await save(7002, { ...closing, fechamento: { ...closing.fechamento, fotos: [photo] } });
  assert.equal((await record(7002)).data.status, 'Finalizada');

  // Reabrir e finalizar de novo continua valendo com o anexo e o comentário que já existem.
  await db.query("select public.book_reopen_order('7002',$1,'Cliente pediu revisão')", [
    Number((await record(7002)).version),
  ]);
  await save(7002, { status: 'Finalizada' });
  assert.equal((await record(7002)).data.status, 'Finalizada');

  // Card criado já finalizado não passa (não há comentário antes de o card existir).
  await rejects(
    commit('ordensServico', 7003, card(7003, { ...closing, anexos: [photo] })),
    '22023',
    /comentário/,
  );
});

test('card importado finaliza sem a regra; usuário não cria nem muda data.importacao', async () => {
  // Carga feita pelo dono do banco, sem usuário logado (como scripts/history-import.sql).
  await asOwner();
  await db.query("select set_config('request.jwt.claim.sub','',false)");
  await db.query(
    "insert into public.book_records(collection,id,data,owner_id,hotel) values('ordensServico','7101',$1,$2,'Unlimited')",
    [JSON.stringify(card(7101, { importacao: { origem: 'Pipefy' } })), ids.master],
  );
  await actor(ids.assistant);
  await save(7101, closing);
  assert.equal((await record(7101)).data.status, 'Finalizada');

  // Escapar da regra gravando data.importacao num card novo não funciona.
  await rejects(
    commit('ordensServico', 7102, card(7102, { importacao: { origem: 'Pipefy' } })),
    '42501',
    /importação/,
  );
  await commit('ordensServico', 7102, card(7102));
  await rejects(save(7102, { importacao: { origem: 'Pipefy' } }), '42501', /importação/);
  await rejects(save(7102, closing), '22023', /Para finalizar/);
});

test('apagar comentário: autor e mestre apagam, outro usuário não; importado só o mestre', async () => {
  await actor(ids.assistant);
  await commit('ordensServico', 7201, card(7201, { anexos: [await attachment(ids.assistant)] }));
  await comment(7201, 'Comentário da assistente');
  await comment(7201, 'Segundo comentário da assistente');
  const first = await commentId(7201, 'Comentário da assistente');
  const second = await commentId(7201, 'Segundo comentário da assistente');

  // Outro usuário com acesso ao card não apaga.
  await actor(ids.colleague);
  await rejects(removeComment(first), '42501', /Só quem escreveu/);
  // A autora apaga o próprio; não apaga duas vezes.
  await actor(ids.assistant);
  await removeComment(first);
  await rejects(removeComment(first), '22023', /já foi apagado/);
  // O mestre apaga o de outra pessoa.
  await actor(ids.master);
  await removeComment(second);

  // No histórico do card o comentário apagado fica sem o texto.
  await actor(ids.assistant);
  const events = (await details(7201)).events.filter((e) => e.action === 'Comentário');
  assert.deepEqual(
    events.map((e) => [e.id, e.body, e.apagado, e.deleted_by]),
    [
      [second, '', true, ids.master],
      [first, '', true, ids.assistant],
    ],
  );
  assert.ok(events.every((e) => e.deleted_at));
  // A linha do evento também fica sem o texto para quem lê a tabela direto.
  assert.deepEqual(
    (
      await rows(
        "select body from public.book_flow_events where record_id='7201' and action='Comentário'",
      )
    ).map((r) => r.body),
    ['', ''],
  );
  // O texto original fica guardado para auditoria, que só o mestre lê.
  assert.deepEqual(await rows('select 1 from public.book_flow_deleted_comments'), []);
  await actor(ids.master);
  assert.deepEqual(
    (await rows('select body from public.book_flow_deleted_comments order by event_id')).map(
      (r) => r.body,
    ),
    ['Comentário da assistente', 'Segundo comentário da assistente'],
  );

  // Comentário apagado não conta para finalizar.
  await actor(ids.assistant);
  await rejects(save(7201, closing), '22023', /pelo menos um comentário/);
  await comment(7201, 'Serviço concluído');
  await save(7201, closing);

  // Comentário importado do Pipefy: só o mestre apaga, mesmo sendo da própria pessoa.
  await asOwner();
  const [imported] = await rows(
    "insert into public.book_flow_events(source,record_id,actor_id,actor_name,action,body,current) values('ordensServico','7201',$1,'Assistente','Comentário','Texto do Pipefy',$2) returning id::text",
    [ids.assistant, JSON.stringify({ importacao: { origem: 'Pipefy' } })],
  );
  await actor(ids.assistant);
  await rejects(removeComment(imported.id), '42501', /Pipefy/);
  await actor(ids.master);
  await removeComment(imported.id);

  // Só comentários: outro evento do card não é apagado por aqui.
  const [status] = await rows(
    "select id::text from public.book_flow_events where record_id='7201' and action<>'Comentário' limit 1",
  );
  await rejects(removeComment(status.id), '42501', /indisponível/);
});

test('manutenção acrescenta anexo e comenta, mas não muda status, título nem tira anexo', async () => {
  await actor(ids.assistant);
  const original = await attachment(ids.assistant);
  await commit('ordensServico', 7301, card(7301, { anexos: [original] }));
  await actor(ids.maintainer);
  assert.equal(await rpc('public.book_maintenance_only()'), true);
  // Comenta (aba de cards e acesso ao condomínio).
  await comment(7301, 'Vazamento no registro, troquei a vedação');
  // Acrescenta anexo.
  const added = await attachment(ids.maintainer);
  await save(7301, { anexos: [original, added] });
  assert.deepEqual((await record(7301)).data.anexos, [original, added]);
  // Não muda mais nada.
  for (const patch of [
    { status: 'Em andamento' },
    { titulo: 'Outro título' },
    { anexos: [added] },
    { anexos: [original, added], prioridade: 'Urgente' },
  ])
    await rejects(save(7301, patch), '42501', /manutenção só pode acrescentar anexos/i);
  // Finalizar já era só do administrativo e da supervisão (migração 33).
  await rejects(save(7301, closing), '42501', /finalizam/);
  // Nem por outros caminhos de gravação do card.
  await rejects(
    db.query("select public.book_order_edit('7301',$1,$2)", [
      Number((await record(7301)).version),
      JSON.stringify({ titulo: 'Outro título' }),
    ]),
    '42501',
  );
  await rejects(
    db.query("select public.book_card_schedule('7301',$1,'2026-12-20','')", [
      Number((await record(7301)).version),
    ]),
    '42501',
  );
  // E não cria card.
  await rejects(commit('ordensServico', 7302, card(7302)), '42501', /não cria/);
  assert.equal((await record(7301)).data.status, 'Aberta');
  assert.equal((await record(7301)).data.titulo, 'Troca do chuveiro');

  // O administrativo finaliza o card com o anexo e o comentário da manutenção.
  await actor(ids.assistant);
  assert.equal(await rpc('public.book_maintenance_only()'), false);
  await save(7301, closing);
  assert.equal((await record(7301)).data.status, 'Finalizada');

  // Quem está na manutenção e no administrativo segue as regras do administrativo.
  await actor(ids.master);
  const [admin] = await rows("select id from public.book_sectors where kind='administrativo'");
  await rpc('public.book_sector_member($1,$2,true)', [admin.id, ids.maintainer]);
  await actor(ids.maintainer);
  try {
    assert.equal(await rpc('public.book_maintenance_only()'), false);
    await commit('ordensServico', 7302, card(7302));
    await save(7302, { titulo: 'Troca do registro' });
  } finally {
    await actor(ids.master);
    await rpc('public.book_sector_member($1,$2,false)', [admin.id, ids.maintainer]);
  }
});

test('conferência: book_flow_save aceita e guarda as 4 marcações, sem exigir para finalizar', async () => {
  await actor(ids.assistant);
  await commit('ordensServico', 7401, card(7401, { status: 'Em andamento' }));
  const meta = async () =>
    (
      await rows(
        "select version,data from public.book_flow_meta where source='ordensServico' and record_id='7401'",
      )
    )[0];
  const flowSave = async (data) =>
    db.query("select public.book_flow_save('ordensServico','7401',$1,$2,'Em andamento',$3)", [
      Number((await meta()).version),
      Number((await record(7401)).version),
      JSON.stringify(data),
    ]);
  const checks = {
    servicoAprovado: true,
    fotosAnexadas: false,
    fotosAoProprietario: true,
    financeiroCiente: true,
  };
  await flowSave({ origem: 'Vistoria', ...checks });
  assert.deepEqual((await meta()).data, { origem: 'Vistoria', ...checks });
  await rejects(flowSave({ servicoAprovado: 'sim' }), '22023', /acompanhamento/);
  await rejects(flowSave({ conferido: true }), '22023', /acompanhamento/);
  // O servidor aceita as mesmas chaves (e só booleanas).
  const input = { source: 'ordensServico', id: '7401', version: 2, recordVersion: 1 };
  assert.deepEqual(validateFlow({ ...input, phase: 'Em andamento', data: checks }).data, checks);
  assert.throws(
    () => validateFlow({ ...input, phase: 'Em andamento', data: { financeiroCiente: 'sim' } }),
    /acompanhamento/,
  );
  // Sem as marcações, o card finaliza (com anexo e comentário).
  await save(7401, { anexos: [await attachment(ids.assistant)] });
  await comment(7401, 'Pronto');
  await save(7401, closing);
  assert.equal((await record(7401)).data.status, 'Finalizada');
});

test('auditoria: funções e tabela novas fechadas para anon', async () => {
  await asOwner();
  const anon = await rows(
    "select p.oid::regprocedure::text f from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('book_flow_comment_delete','book_maintenance_only','book_validate_card_rules') and has_function_privilege('anon',p.oid,'execute')",
  );
  assert.deepEqual(anon, []);
  assert.equal(
    (
      await rows(
        "select has_function_privilege('authenticated','public.book_validate_card_rules()','execute') v",
      )
    )[0].v,
    false,
  );
  assert.deepEqual(
    await rows(
      "select privilege_type from information_schema.role_table_grants where table_name='book_flow_deleted_comments' and grantee in ('anon','PUBLIC')",
    ),
    [],
  );
});

test('rota POST /api/processes/comment/delete: valida o id e chama a função do banco', async (t) => {
  const deleted = [];
  const provider = {
    async login() {
      return { access_token: 'token' };
    },
    async profile() {
      return { id: ids.assistant, funcao: 'adm', tabs: ['os'] };
    },
    async access() {
      return [{ hotel: 'Unlimited' }];
    },
    async flowCommentDelete(token, id) {
      deleted.push([token, id]);
    },
  };
  const app = createSupabaseApp(provider);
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
  const call = (data) =>
    fetch(base + '/api/processes/comment/delete', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  for (const id of [undefined, '', '0', 'abc', '12345678901234567', -1, 1.5])
    assert.equal((await call({ id })).status, 400, String(id));
  assert.equal((await call({ id: '42' })).status, 200);
  assert.equal((await call({ id: 43 })).status, 200);
  assert.deepEqual(deleted, [
    ['token', '42'],
    ['token', '43'],
  ]);
});
