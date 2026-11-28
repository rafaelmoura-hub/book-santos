const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

// Chat, parte 2 (migração 40): remover participante, favoritos, etiquetas e as listas novas,
// com as permissões de cliente, governança, equipe e mestre.
const dir = path.join(__dirname, '..', 'supabase', 'migrations');
const db = new PGlite();
const ids = {
  master: '11111111-1111-4111-8111-111111111111',
  assistant: '22222222-2222-4222-8222-222222222222',
  maintainer: '33333333-3333-4333-8333-333333333333',
  outsider: '44444444-4444-4444-8444-444444444444',
  governance: '55555555-5555-4555-8555-555555555555',
  client: '66666666-6666-4666-8666-666666666666',
};
const actor = async (id) => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  await db.exec('set role authenticated');
};
const asOwner = async () => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub','',false)");
};
const rpc = async (sql, params = []) => (await db.query(`select ${sql} as v`, params)).rows[0].v;
const rows = async (sql, params = []) => (await db.query(sql, params)).rows;
const rejects = (promise, code, pattern) =>
  assert.rejects(promise, (e) => e.code === code && (!pattern || pattern.test(e.message)));
const commit = (collection, id, data, version = 0) =>
  db.query('select public.book_commit($1::jsonb)', [
    JSON.stringify([{ collection, id: String(id), data, version }]),
  ]);
const chamado = (id, extra = {}) => ({
  id,
  hotel: 'Unlimited',
  apartamento: '1111',
  assunto: `Chamado ${id}`,
  descricao: 'Torneira pingando',
  status: 'Aberto',
  ...extra,
});
const post = (chamadoId, kind, body, file = null, id = randomUUID()) =>
  rpc('public.book_ticket_post($1,$2,$3,$4,null,$5::jsonb)', [
    id,
    String(chamadoId),
    kind,
    body,
    file && JSON.stringify(file),
  ]);
const threads = () => rpc('public.book_chat_threads()');
const threadOf = async (chamadoId) =>
  (await threads()).find((c) => c.chamadoId === String(chamadoId));
const ticketOf = async (chamadoId) =>
  (
    await rows('select id from public.book_support_tickets where chamado_id=$1', [
      String(chamadoId),
    ])
  )[0].id;
const sectorId = async (name) =>
  (await rows('select id from public.book_sectors where name=$1', [name]))[0].id;
const setStatus = async (id, status) => {
  const current = (
    await rows(
      "select data,version from public.book_records where collection='chamados' and id=$1",
      [String(id)],
    )
  )[0];
  await commit('chamados', id, { ...current.data, status }, Number(current.version));
};
const remove = (ticket, user = null, sector = null) =>
  rpc('public.book_support_remove($1,$2,$3)', [ticket, user, sector]);
const favorite = (origin, id, on) => rpc('public.book_chat_favorite($1,$2,$3)', [origin, id, on]);
const tagSet = (ticket, tag, on) => rpc('public.book_chat_tag_set($1,$2,$3)', [ticket, tag, on]);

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
  // Mesma ordem dos outros testes de banco; cada migração roda duas vezes (reaplicável).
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
  const staff = ['chamados', 'chat', 'os', 'condominios', 'avaliacoes'];
  for (const [id, name, role, master, tabs, hotels] of [
    [ids.master, 'Mestre', 'adm', true, staff, []],
    [ids.assistant, 'Assistente', 'adm', false, staff, ['Unlimited']],
    [ids.maintainer, 'Manutencista', 'adm', false, ['os'], ['Unlimited']],
    [ids.outsider, 'Outra unidade', 'adm', false, staff, ['Unique Residence']],
    [ids.governance, 'Governança Unlimited', 'cliente', false, [], ['Unlimited']],
    [ids.client, 'Hóspede', 'cliente', false, [], ['Unlimited']],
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
  await actor(ids.governance);
  await commit('chamados', 801, chamado(801));
  await post(801, 'texto', 'A torneira voltou a pingar');
  await actor(ids.client);
  await commit('chamados', 802, chamado(802));
  await post(802, 'texto', 'Sem água quente');
  await asOwner();
});

test('migração 40: só acrescenta tabelas e funções, sem redefinir as da 41', async () => {
  const sql = readFileSync(path.join(dir, '202611280040_chat_extra.sql'), 'utf8');
  assert.doesNotMatch(sql, /\b(drop\s+table|truncate|alter\s+table\s+public\.book_(?!chat_))/i);
  assert.doesNotMatch(
    sql,
    /\b(update|delete\s+from)\s+public\.book_(?!support_tickets\s+set\s+version|support_participants\s+p\s+where|chat_)/i,
  );
  for (const name of [
    'book_catalog_file_valid',
    'book_validate_record',
    'book_can_read_file_v12',
    'book_save_feedback',
    'book_process_save',
    'book_owner_approval_mark',
    'book_registered_files',
    'book_upload_files',
    'book_read_files',
    'book_ticket_chats',
    'book_support_invite',
    'book_can_support',
  ])
    assert.doesNotMatch(
      sql,
      new RegExp(`(function|policy)\\s+(if exists\\s+)?(public\\.)?${name}\\b`),
    );
  // Regra da 43: sequência nova fechada para anon; nenhuma função de gatilho nova.
  assert.doesNotMatch(sql, /returns\s+trigger/i);
  assert.equal(
    (
      await rows("select has_sequence_privilege('anon','public.book_chat_audit_id_seq','usage') v")
    )[0].v,
    false,
  );
  // Toda função nova roda com search_path vazio e não fica aberta para anon.
  const created = [...sql.matchAll(/create or replace function public\.(\w+)/g)].map((m) => m[1]);
  assert.ok(created.length >= 7);
  for (const name of created) {
    const definition = (
      await rows(
        "select prosecdef,proconfig from pg_proc where proname=$1 and pronamespace='public'::regnamespace",
        [name],
      )
    )[0];
    assert.ok(definition.prosecdef, name);
    assert.deepEqual(definition.proconfig, ['search_path=""'], name);
    assert.equal(
      (
        await rows(
          "select has_function_privilege('anon',p.oid,'execute') v from pg_proc p where proname=$1",
          [name],
        )
      )[0].v,
      false,
      name,
    );
  }
});

test('remover participante: só a equipe que pode chamar remove, com auditoria e aviso na conversa', async () => {
  const ticket = await ticketOf(801);
  const sector = await sectorId('Manutenção');
  await actor(ids.assistant);
  await rpc('public.book_support_invite($1,$2)', [ticket, ids.maintainer]);
  await rpc('public.book_support_invite($1,null,$2)', [ticket, sector]);
  await actor(ids.maintainer);
  assert.ok(await threadOf(801), 'quem foi chamado lê a conversa');
  // Cliente, governança e equipe de outra unidade não removem ninguém.
  for (const id of [ids.governance, ids.client, ids.outsider]) {
    await actor(id);
    await rejects(remove(ticket, ids.maintainer), '42501');
  }
  await actor(ids.assistant);
  await rejects(remove(ticket, ids.maintainer, sector), '22023');
  await rejects(remove(ticket), '22023');
  assert.equal((await remove(ticket, ids.maintainer)).removed, true);
  assert.equal(
    (await remove(ticket, ids.maintainer)).removed,
    false,
    'remover de novo não faz nada',
  );
  const chat = await threadOf(801);
  assert.ok(
    chat.mensagens.some(
      (m) => m.tipo === 'sistema' && m.texto === 'Assistente removeu Manutencista da conversa.',
    ),
  );
  // Quem foi removido perde o acesso (não tem a aba Chat) e o aviso não chega ao cliente.
  await actor(ids.maintainer);
  assert.equal(await threadOf(801), undefined);
  await actor(ids.governance);
  assert.ok((await threadOf(801)).mensagens.every((m) => m.tipo !== 'sistema'));
  // Auditoria: a linha removida inteira, lida só pelo mestre.
  await actor(ids.assistant);
  assert.equal((await rows('select id from public.book_chat_audit')).length, 0);
  await actor(ids.master);
  const audit = await rows(
    "select actor_id,detail from public.book_chat_audit where ticket_id=$1 and action='participante_removido'",
    [ticket],
  );
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actor_id, ids.assistant);
  assert.equal(audit[0].detail.participante.user_id, ids.maintainer);
  assert.equal(audit[0].detail.participante.added_by, ids.assistant);
  // O mestre remove setor; chamar de novo volta a valer.
  assert.equal((await remove(ticket, null, sector)).removed, true);
  await actor(ids.assistant);
  await rpc('public.book_support_invite($1,$2)', [ticket, ids.maintainer]);
  await actor(ids.maintainer);
  assert.ok(await threadOf(801));
  // Chamado fechado: ninguém remove.
  await actor(ids.assistant);
  await setStatus(801, 'Fechado');
  await rejects(remove(ticket, ids.maintainer), '42501', /fechado/);
  await setStatus(801, 'Aberto');
  await asOwner();
});

test('favoritos: cada pessoa marca o que pode ler e só vê os próprios', async () => {
  await actor(ids.governance);
  const own = (await threadOf(801)).mensagens.find((m) => m.tipo === 'texto');
  assert.equal(own.favorita, false);
  assert.deepEqual(await favorite('suporte', own.id, true), {
    origem: 'suporte',
    id: own.id,
    favorita: true,
  });
  await favorite('suporte', own.id, true);
  assert.equal((await threadOf(801)).mensagens.find((m) => m.id === own.id).favorita, true);
  // Nota interna, aviso de sistema e conversa alheia não se favoritam.
  await actor(ids.assistant);
  const note = await post(801, 'nota', 'Só a equipe');
  await favorite('suporte', note.id, true);
  assert.equal((await threadOf(801)).mensagens.find((m) => m.id === own.id).favorita, false);
  await actor(ids.governance);
  await rejects(favorite('suporte', note.id, true), '42501');
  await actor(ids.client);
  await rejects(favorite('suporte', own.id, true), '42501');
  await rejects(favorite('outro', own.id, true), '22023');
  await rejects(favorite('suporte', own.id, null), '22023');
  // Cada um lê só a própria linha.
  await actor(ids.assistant);
  assert.deepEqual(
    (await rows('select user_id from public.book_chat_favorites')).map((r) => r.user_id),
    [ids.assistant],
  );
  await actor(ids.governance);
  assert.deepEqual(
    (await rows('select user_id from public.book_chat_favorites')).map((r) => r.user_id),
    [ids.governance],
  );
  await favorite('suporte', own.id, false);
  assert.equal((await threadOf(801)).mensagens.find((m) => m.id === own.id).favorita, false);
  // Mensagem apagada sai do alcance.
  await actor(ids.assistant);
  const gone = await post(801, 'texto', 'Vou apagar');
  await rpc('public.book_support_delete($1)', [gone.id]);
  await rejects(favorite('suporte', gone.id, true), '42501');
  // Conversa da equipe: só quem tem a aba Avaliações.
  const team = randomUUID();
  await rpc("public.book_team_post($1,'texto','Reunião às 9h')", [team]);
  await favorite('equipe', team, true);
  await actor(ids.master);
  await favorite('equipe', team, true);
  for (const id of [ids.governance, ids.client, ids.maintainer]) {
    await actor(id);
    await rejects(favorite('equipe', team, true), '42501');
  }
  await asOwner();
});

test('etiquetas: só a equipe da conversa cria, marca e vê; cliente e governança não veem', async () => {
  const ticket = await ticketOf(801);
  for (const id of [ids.governance, ids.client, ids.maintainer]) {
    await actor(id);
    await rejects(rpc('public.book_chat_tag_catalog()'), '42501');
  }
  await actor(ids.assistant);
  assert.deepEqual(await rpc('public.book_chat_tag_catalog()'), []);
  const list = await rpc("public.book_chat_tag_catalog('Hidráulica','n')");
  const hidraulica = list.find((t) => t.nome === 'Hidráulica');
  assert.equal(hidraulica.cor, 'n');
  await rejects(rpc("public.book_chat_tag_catalog(' hidráulica ','o')"), '22023', /Já existe/);
  await rejects(rpc("public.book_chat_tag_catalog('Azul','x')"), '22023');
  await rejects(rpc("public.book_chat_tag_catalog('','n')"), '22023');
  const urgente = (await rpc("public.book_chat_tag_catalog('Urgente','o')")).find(
    (t) => t.nome === 'Urgente',
  );
  assert.deepEqual(
    (await tagSet(ticket, hidraulica.id, true)).map((t) => t.nome),
    ['Hidráulica'],
  );
  await tagSet(ticket, hidraulica.id, true);
  assert.deepEqual(
    (await tagSet(ticket, urgente.id, true)).map((t) => t.nome),
    ['Hidráulica', 'Urgente'],
  );
  assert.deepEqual(
    (await threadOf(801)).etiquetas.map((t) => t.nome),
    ['Hidráulica', 'Urgente'],
  );
  await rejects(tagSet(ticket, randomUUID(), true), '22023');
  // Mestre também marca; equipe de outra unidade, cliente e governança não.
  await actor(ids.master);
  assert.equal((await tagSet(ticket, urgente.id, false)).length, 1);
  for (const id of [ids.outsider, ids.governance, ids.client]) {
    await actor(id);
    await rejects(tagSet(ticket, urgente.id, true), '42501');
  }
  // Cliente e governança não veem etiqueta pela lista nem pelas tabelas.
  await actor(ids.governance);
  assert.deepEqual((await threadOf(801)).etiquetas, []);
  assert.equal((await rows('select * from public.book_chat_tags')).length, 0);
  assert.equal((await rows('select * from public.book_chat_ticket_tags')).length, 0);
  await actor(ids.assistant);
  assert.equal((await rows('select * from public.book_chat_ticket_tags')).length, 1);
  // Até 10 por conversa.
  for (let i = 0; i < 10; i++)
    await rpc('public.book_chat_tag_catalog($1,$2)', [`Extra ${i}`, 'g']);
  const extras = (await rpc('public.book_chat_tag_catalog()')).filter((t) =>
    t.nome.startsWith('Extra'),
  );
  for (const tag of extras.slice(0, 9)) await tagSet(ticket, tag.id, true);
  await rejects(tagSet(ticket, extras[9].id, true), '22023', /10 etiquetas/);
  for (const tag of extras.slice(0, 9)) await tagSet(ticket, tag.id, false);
  // Fechado continua organizável, e cada mudança fica na auditoria.
  await setStatus(801, 'Fechado');
  await tagSet(ticket, urgente.id, true);
  await setStatus(801, 'Aberto');
  await actor(ids.master);
  const actions = (
    await rows('select action from public.book_chat_audit where ticket_id=$1 order by id', [ticket])
  ).map((r) => r.action);
  assert.ok(actions.includes('etiqueta_marcada') && actions.includes('etiqueta_retirada'));
  assert.ok(
    (await rows("select id from public.book_chat_audit where action='etiqueta_criada'")).length >=
      12,
  );
  await asOwner();
});

test('listas novas: mesmas conversas da lista antiga, com anexo; conversa da equipe com leitura', async () => {
  // book_chat_threads devolve exatamente as conversas que book_ticket_chats devolve a cada um.
  for (const id of Object.values(ids)) {
    await actor(id);
    const old = await rpc('public.book_ticket_chats()');
    const next = await threads();
    assert.deepEqual(
      next.map((c) => [c.id, c.mensagens.map((m) => m.id)]),
      old.map((c) => [c.id, c.mensagens.map((m) => m.id)]),
      id,
    );
  }
  const ticket = await ticketOf(802);
  await actor(ids.client);
  const file = `${ids.client}/${ticket}/${randomUUID()}`;
  await db.query("insert into storage.objects(bucket_id,name) values('book-chat',$1)", [file]);
  const sent = await post(802, 'audio', '', {
    caminho: file,
    nome: 'audio.webm',
    tipo: 'audio/webm',
    tamanho: 4096,
    duracao: 7,
  });
  const message = (await threadOf(802)).mensagens.find((m) => m.id === sent.id);
  assert.equal(message.tipo, 'audio');
  assert.deepEqual(message.anexo, {
    caminho: file,
    nome: 'audio.webm',
    tipo: 'audio/webm',
    tamanho: 4096,
    duracao: 7,
  });
  await actor(ids.assistant);
  assert.equal((await threadOf(802)).mensagens.find((m) => m.id === sent.id).anexo.caminho, file);
  await actor(ids.client);
  await rpc('public.book_support_delete($1)', [sent.id]);
  assert.equal((await threadOf(802)).mensagens.find((m) => m.id === sent.id).anexo, null);

  // Conversa da equipe: equipe com Avaliações; cliente, governança e quem não tem a aba, não.
  for (const id of [ids.client, ids.governance, ids.maintainer]) {
    await actor(id);
    await rejects(rpc('public.book_team_chat()'), '42501');
  }
  await actor(ids.assistant);
  await rejects(rpc('public.book_team_chat(0)'), '22023');
  const mine = randomUUID();
  await rpc("public.book_team_post($1,'texto','Material chegou')", [mine]);
  let team = await rpc('public.book_team_chat()');
  let item = team.mensagens.find((m) => m.id === mine);
  assert.equal(item.minha, true);
  assert.equal(item.lida, false);
  assert.equal(item.naoLida, false);
  await actor(ids.master);
  team = await rpc('public.book_team_chat()');
  item = team.mensagens.find((m) => m.id === mine);
  assert.equal(item.minha, false);
  assert.equal(item.naoLida, true);
  await rpc('public.book_team_read(now())');
  team = await rpc('public.book_team_chat()');
  assert.ok(team.vistoEm);
  assert.equal(team.mensagens.find((m) => m.id === mine).naoLida, false);
  await actor(ids.assistant);
  assert.equal(
    (await rpc('public.book_team_chat()')).mensagens.find((m) => m.id === mine).lida,
    true,
  );
  await asOwner();
});
