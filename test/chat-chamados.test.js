const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

// Chat dos chamados (cliente ou governança com a equipe) nas tabelas do chat da migração 31.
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
const record = async (collection, id) =>
  (
    await rows('select data,version from public.book_records where collection=$1 and id=$2', [
      collection,
      String(id),
    ])
  )[0];
const chamado = (id, extra = {}) => ({
  id,
  hotel: 'Unlimited',
  apartamento: '1111',
  assunto: `Chamado ${id}`,
  descricao: 'Torneira pingando',
  status: 'Aberto',
  ...extra,
});
const post = (chamadoId, kind, body, reply = null, file = null, id = randomUUID()) =>
  rpc('public.book_ticket_post($1,$2,$3,$4,$5,$6::jsonb)', [
    id,
    String(chamadoId),
    kind,
    body,
    reply,
    file && JSON.stringify(file),
  ]);
const chats = () => rpc('public.book_ticket_chats()');
const chatOf = async (chamadoId) => (await chats()).find((c) => c.chamadoId === String(chamadoId));
const sectorId = async (name) =>
  (await rows('select id from public.book_sectors where name=$1', [name]))[0].id;
const setStatus = async (id, status) => {
  const current = await record('chamados', id);
  await commit('chamados', id, { ...current.data, status }, Number(current.version));
};

// Mensagens no formato da lista antiga, como cliente.js e chat.js gravam hoje.
const legacyMessage = (id, autorTipo, autorNome, texto, criadaEm, lidos = {}) => ({
  id: String(id),
  autorTipo,
  autorNome,
  texto,
  criadaEm,
  lidoAdmin: autorTipo === 'admin',
  lidoCliente: autorTipo === 'cliente',
  ...lidos,
});
const legacyId = (owner, id) => `${owner}::${id}`;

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
  // Mesma ordem do teste principal: a 22 (MFA) entra depois da 24. Cada migração roda duas vezes.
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
  await actor(ids.master);
  await rpc('public.book_sector_member($1,$2,true)', [
    await sectorId('Manutenção'),
    ids.maintainer,
  ]);

  // Dados antigos gravados pelo caminho atual (lista JSON em book_records).
  await actor(ids.governance);
  await commit('chamados', 701, chamado(701));
  await commit('chamados', 703, chamado(703));
  const c1 = legacyMessage(
    1,
    'cliente',
    'Governança Unlimited',
    'A torneira voltou a pingar',
    '2026-11-20T10:00:00.000Z',
  );
  await commit('conversasSuporte', legacyId(ids.governance, 701), {
    chamadoId: '701',
    hotel: 'Unlimited',
    mensagens: [c1],
  });
  await actor(ids.assistant);
  let conv = await record('conversasSuporte', legacyId(ids.governance, 701));
  const a2 = legacyMessage(
    2,
    'admin',
    'Assistente',
    'Mandamos o encanador amanhã',
    '2026-11-20T11:00:00.000Z',
  );
  await commit(
    'conversasSuporte',
    legacyId(ids.governance, 701),
    { ...conv.data, mensagens: [{ ...c1, lidoAdmin: true }, a2] },
    Number(conv.version),
  );
  await actor(ids.governance);
  conv = await record('conversasSuporte', legacyId(ids.governance, 701));
  const c3 = legacyMessage(
    3,
    'cliente',
    'Governança Unlimited',
    'Obrigada, aguardo',
    '2026-11-20T12:00:00.000Z',
  );
  await commit(
    'conversasSuporte',
    legacyId(ids.governance, 701),
    { ...conv.data, mensagens: [conv.data.mensagens[0], { ...a2, lidoCliente: true }, c3] },
    Number(conv.version),
  );
  await actor(ids.client);
  await commit('chamados', 702, chamado(702));
  await commit('conversasSuporte', legacyId(ids.client, 702), {
    chamadoId: '702',
    hotel: 'Unlimited',
    mensagens: [
      legacyMessage(9, 'cliente', 'Hóspede', 'Sem água quente', '2026-11-21T09:00:00.000Z'),
    ],
  });
  // Conversa importada sem auditoria: um autor achado pelo nome, um sem autor e uma data inválida.
  await asOwner();
  await db.query(
    "insert into public.book_records(collection,id,data,owner_id,hotel) values('conversasSuporte',$1,$2::jsonb,$3,'Unlimited')",
    [
      legacyId(ids.governance, 703),
      JSON.stringify({
        chamadoId: '703',
        hotel: 'Unlimited',
        mensagens: [
          legacyMessage(5, 'admin', 'Mestre', 'Vou verificar', '2026-11-22T08:00:00.000Z'),
          legacyMessage(
            6,
            'admin',
            'Funcionária antiga',
            'Já foi resolvido',
            '2026-11-22T09:00:00.000Z',
          ),
          legacyMessage(7, 'cliente', 'Governança Unlimited', 'Sem data', 'ontem'),
        ],
      }),
      ids.governance,
    ],
  );
});
after(() => db.close());

test('migração dos dados antigos: copia, preserva autor e leitura, é idempotente e depois bloqueia a lista antiga', async () => {
  // Antes da cópia, a lista antiga continua aceitando mensagem e o aviso conta por ela.
  // Equipe: 3 mensagens de cliente sem lidoAdmin. Governança: 2 da equipe sem lidoCliente (703).
  await actor(ids.assistant);
  assert.equal((await rpc('public.book_notifications()')).chat.count, 3);
  await actor(ids.governance);
  assert.equal((await rpc('public.book_notifications()')).chat.count, 2);
  // Só o dono do banco roda a cópia.
  await rejects(db.query('select public.book_migrate_ticket_chats()'), '42501');
  await actor(ids.master);
  await rejects(db.query('select public.book_migrate_ticket_chats()'), '42501');

  await asOwner();
  const first = await rpc('public.book_migrate_ticket_chats()');
  assert.equal(first.conversas_criadas, 3);
  assert.equal(first.mensagens_copiadas, 5);
  assert.equal(first.mensagens_ja_copiadas, 0);
  assert.deepEqual(
    first.pendentes.map((p) => [p.conversa, p.mensagem, p.motivo]),
    [
      [legacyId(ids.governance, 703), '6', 'Autor não identificado'],
      [legacyId(ids.governance, 703), '7', 'Data inválida'],
    ],
  );
  const count = async () =>
    Number((await rows('select count(*) n from public.book_support_messages'))[0].n);
  const before = await count();
  const again = await rpc('public.book_migrate_ticket_chats()');
  assert.equal(again.conversas_criadas, 0);
  assert.equal(again.mensagens_copiadas, 0);
  assert.equal(again.mensagens_ja_copiadas, 5);
  assert.equal(await count(), before);
  assert.equal((await rows('select runs from public.book_chat_migration'))[0].runs, 2);

  // Autor vem da auditoria (equipe), do dono do chamado (cliente) ou do único nome da equipe.
  const copied = await rows(
    `select t.chamado_id,m.author_id,m.author_name,m.author_role,m.body,m.created_at
       from public.book_support_messages m join public.book_support_tickets t on t.id=m.ticket_id
      order by t.chamado_id,m.created_at`,
  );
  assert.deepEqual(
    copied.map((m) => [m.chamado_id, m.author_id, m.author_role, m.body]),
    [
      ['701', ids.governance, 'cliente', 'A torneira voltou a pingar'],
      ['701', ids.assistant, 'equipe', 'Mandamos o encanador amanhã'],
      ['701', ids.governance, 'cliente', 'Obrigada, aguardo'],
      ['702', ids.client, 'cliente', 'Sem água quente'],
      ['703', ids.master, 'equipe', 'Vou verificar'],
    ],
  );
  assert.equal(copied[0].created_at.toISOString(), '2026-11-20T10:00:00.000Z');

  // Cliente e governança veem só as conversas dos chamados que abriram; leituras preservadas.
  await actor(ids.governance);
  let list = await chats();
  assert.deepEqual(
    list.map((c) => c.chamadoId),
    ['703', '701'],
  );
  const c701 = list.find((c) => c.chamadoId === '701');
  assert.deepEqual(
    c701.mensagens.map((m) => [m.autorTipo, m.autorNome, m.texto, m.lidoAdmin, m.lidoCliente]),
    [
      ['cliente', 'Governança Unlimited', 'A torneira voltou a pingar', true, true],
      ['admin', 'Assistente', 'Mandamos o encanador amanhã', true, true],
      ['cliente', 'Governança Unlimited', 'Obrigada, aguardo', false, true],
    ],
  );
  assert.equal(c701.clienteLogin, `${ids.governance}@test.com`);
  // Governança: a mensagem do mestre em 703 não foi lida. Equipe: 701 (msg 3) e 702 sem leitura.
  assert.equal((await rpc('public.book_notifications()')).chat.count, 1);
  await actor(ids.assistant);
  assert.equal((await rpc('public.book_notifications()')).chat.count, 2);
  await actor(ids.client);
  assert.deepEqual(
    (await chats()).map((c) => c.chamadoId),
    ['702'],
  );

  // Depois da cópia, a lista antiga não aceita mensagem nova; o histórico continua legível.
  for (const [who, name, owner, id] of [
    [ids.governance, 'Governança Unlimited', ids.governance, 701],
    [ids.assistant, 'Assistente', ids.governance, 701],
    [ids.client, 'Hóspede', ids.client, 702],
  ]) {
    await actor(who);
    const conv = await record('conversasSuporte', legacyId(owner, id));
    assert.ok(conv.data.mensagens.length);
    await rejects(
      commit(
        'conversasSuporte',
        legacyId(owner, id),
        {
          ...conv.data,
          mensagens: [
            ...conv.data.mensagens,
            legacyMessage(
              99,
              who === ids.assistant ? 'admin' : 'cliente',
              name,
              'Nova',
              '2026-11-28T10:00:00.000Z',
            ),
          ],
        },
        Number(conv.version),
      ),
      '42501',
      /mudou de lugar/,
    );
  }
  await actor(ids.governance);
  await commit('chamados', 704, chamado(704));
  await rejects(
    commit('conversasSuporte', legacyId(ids.governance, 704), {
      chamadoId: '704',
      hotel: 'Unlimited',
      mensagens: [
        legacyMessage(1, 'cliente', 'Governança Unlimited', 'Oi', '2026-11-28T10:00:00.000Z'),
      ],
    }),
    '42501',
  );
});

test('chat do chamado: quem vê, nota interna, resposta e chamar pessoa ou setor só pela equipe', async () => {
  // Conversa nova nasce no primeiro envio, como na lista antiga.
  await actor(ids.governance);
  const first = await post(704, 'texto', 'O ar-condicionado não liga');
  assert.equal(first.author_role, 'cliente');
  const thread = first.ticket_id;
  assert.equal((await chatOf(704)).mensagens.length, 1);
  await rejects(post(704, 'nota', 'Nota de cliente'), '42501', /equipe/);
  await rejects(post(704, 'sistema', 'Falso aviso'), '22023');
  await rejects(post(704, 'texto', '   '), '22023');
  // Reenvio da mesma mensagem não duplica.
  const again = await post(704, 'texto', 'Reenvio', null, null, first.id);
  assert.equal(again.body, 'O ar-condicionado não liga');

  // Outra conta de cliente não vê nem escreve no chamado alheio.
  await actor(ids.client);
  await rejects(post(704, 'texto', 'Intromissão'), '42501');
  assert.equal(await chatOf(704), undefined);
  assert.equal(
    (await rows('select * from public.book_support_messages where ticket_id=$1', [thread])).length,
    0,
  );
  // Equipe sem a aba Chat ou sem o condomínio não entra.
  for (const id of [ids.maintainer, ids.outsider]) {
    await actor(id);
    await rejects(post(704, 'texto', 'Sem acesso'), '42501');
    assert.equal(await chatOf(704), undefined);
  }

  // Nota interna e aviso de sistema ficam só com a equipe.
  await actor(ids.assistant);
  const note = await post(704, 'nota', 'Ver se o disjuntor caiu');
  const answer = await post(704, 'texto', 'Vamos verificar hoje', note.id);
  assert.equal(answer.author_role, 'equipe');
  await rejects(
    db.query('select public.book_support_invite($1,$2)', [thread, ids.client]),
    '22023',
  );
  assert.equal(
    (await rpc('public.book_support_invite($1,null,$2)', [thread, await sectorId('Manutenção')]))
      .added,
    true,
  );
  await actor(ids.governance);
  await rejects(
    db.query('select public.book_support_invite($1,$2)', [thread, ids.assistant]),
    '42501',
  );
  const seen = await chatOf(704);
  assert.deepEqual(
    seen.mensagens.map((m) => [m.tipo, m.texto, m.respostaA]),
    [
      ['texto', 'O ar-condicionado não liga', null],
      ['texto', 'Vamos verificar hoje', null],
    ],
  );
  assert.equal(
    (await rows("select * from public.book_support_messages where kind in ('nota','sistema')"))
      .length,
    0,
  );
  assert.equal((await rows('select * from public.book_support_participants')).length, 0);
  await rejects(post(704, 'texto', 'Respondendo a nota', note.id), '22023');
  // Quem foi chamado (setor Manutenção) lê tudo, inclusive a nota, e escreve.
  await actor(ids.maintainer);
  const invited = await chatOf(704);
  assert.ok(invited.mensagens.some((m) => m.tipo === 'nota'));
  assert.ok(invited.mensagens.some((m) => m.tipo === 'sistema'));
  assert.equal(
    invited.mensagens.find((m) => m.texto === 'Vamos verificar hoje').respostaA,
    note.id,
  );
  await post(704, 'texto', 'Passo aí às 15h');

  // Ninguém grava direto nas tabelas, nem usa o envio antigo do suporte no chat do chamado.
  await actor(ids.assistant);
  await rejects(
    db.query(
      "insert into public.book_support_messages(ticket_id,author_id,author_name,master,body) values($1,$2,'x',false,'x')",
      [thread, ids.assistant],
    ),
    '42501',
  );
  await rejects(db.query("select public.book_support_send($1,'','Antigo',1)", [thread]), '42501');
  // O suporte do sistema (mestre) não mistura o chat dos chamados.
  await actor(ids.master);
  assert.equal((await rpc('public.book_support_summary()')).total, 0);
  assert.equal((await rpc('public.book_notifications()')).support.count, 0);
});

test('chat do chamado: editar em 1 minuto sem leitura, apagar com auditoria e avisos de leitura', async () => {
  await actor(ids.governance);
  const mine = await post(701, 'texto', 'Pode vir às 14h');
  const late = await post(701, 'texto', 'Mensagem antiga');
  assert.ok((await rpc("public.book_support_edit($1,'Pode vir às 15h')", [mine.id])).edited_at);
  await actor(ids.assistant);
  await rejects(db.query("select public.book_support_edit($1,'Dos outros')", [mine.id]), '42501');
  await rejects(db.query('select public.book_support_delete($1)', [mine.id]), '42501');
  // A leitura de alguém da equipe trava a edição e vale para a equipe toda (era o lidoAdmin).
  await actor(ids.master);
  const unread = (await rpc('public.book_notifications()')).chat.count;
  await actor(ids.assistant);
  await rpc('public.book_ticket_read($1,now())', ['701']);
  await actor(ids.master);
  assert.ok((await rpc('public.book_notifications()')).chat.count < unread);
  assert.ok((await chatOf(701)).mensagens.find((m) => m.id === mine.id).lidoAdmin);
  await actor(ids.governance);
  await rejects(
    db.query("select public.book_support_edit($1,'Depois de lida')", [mine.id]),
    '42501',
    /lida/,
  );
  await asOwner();
  await db.query(
    "update public.book_support_messages set created_at=now()-interval '2 minutes' where id=$1",
    [late.id],
  );
  await db.query('delete from public.book_support_reads');
  await db.query('update public.book_support_tickets set team_seen_at=null');
  await actor(ids.governance);
  await rejects(
    db.query("select public.book_support_edit($1,'Tarde')", [late.id]),
    '42501',
    /Prazo/,
  );

  // Mensagem da equipe: o cliente lê e a edição trava; o aviso do cliente zera.
  await actor(ids.assistant);
  const reply = await post(701, 'texto', 'Combinado');
  await actor(ids.governance);
  assert.ok((await rpc('public.book_notifications()')).chat.count >= 1);
  await rpc('public.book_ticket_read($1,now())', ['701']);
  const alerts = await rpc('public.book_notifications()');
  // Sobram só as de outros chamados: 703 (mestre) e 704 (assistente e manutenção).
  assert.equal(alerts.chat.count, 3);
  assert.notEqual(alerts.chat.latest.ticket, '701');
  await actor(ids.assistant);
  await rejects(db.query("select public.book_support_edit($1,'x')", [reply.id]), '42501', /lida/);

  // Apagar é lógico, só do autor, e guarda a versão anterior para o mestre.
  await actor(ids.governance);
  const removed = await rpc('public.book_support_delete($1)', [late.id]);
  assert.equal(removed.body, 'Mensagem apagada.');
  assert.ok(removed.deleted_at);
  const shown = (await chatOf(701)).mensagens.find((m) => m.id === late.id);
  assert.equal(shown.apagada, true);
  assert.equal(shown.texto, 'Mensagem apagada.');
  assert.equal((await rows('select * from public.book_message_audit')).length, 0);
  await actor(ids.master);
  const audit = await rows(
    "select action,previous from public.book_message_audit where source='suporte' order by id",
  );
  assert.deepEqual(
    audit.map((a) => [a.action, a.previous.body]),
    [
      ['editada', 'Pode vir às 14h'],
      ['apagada', 'Mensagem antiga'],
    ],
  );
});

test('chat do chamado: anexo na pasta do chamado e chamado fechado só para leitura', async () => {
  const thread = (
    await rows("select id from public.book_support_tickets where chamado_id='704'")
  )[0].id;
  await actor(ids.governance);
  const photo = `${ids.governance}/${thread}/${randomUUID()}`;
  await db.query("insert into storage.objects(bucket_id,name) values('book-chat',$1)", [photo]);
  const other = (await rows("select id from public.book_support_tickets where chamado_id='702'"))[0]
    ?.id;
  await rejects(
    db.query("insert into storage.objects(bucket_id,name) values('book-chat',$1)", [
      `${ids.governance}/${other}/${randomUUID()}`,
    ]),
    '42501',
  );
  const sent = await post(704, 'imagem', '', null, {
    caminho: photo,
    nome: 'ar.jpg',
    tipo: 'image/jpeg',
    tamanho: 2048,
  });
  assert.equal(sent.attachment.nome, 'ar.jpg');
  await actor(ids.assistant);
  assert.equal(await rpc('public.book_chat_can_read_file($1)', [photo]), true);
  for (const id of [ids.client, ids.outsider]) {
    await actor(id);
    assert.equal(await rpc('public.book_chat_can_read_file($1)', [photo]), false);
  }

  // Fechado: ninguém escreve, edita, apaga ou chama; quem abriu e quem foi chamado continuam lendo.
  await actor(ids.governance);
  const fresh = await post(704, 'texto', 'Última antes de fechar');
  await actor(ids.assistant);
  await setStatus(704, 'Fechado');
  for (const id of [ids.governance, ids.assistant, ids.maintainer, ids.master]) {
    await actor(id);
    await rejects(post(704, 'texto', 'Depois de fechar'), '42501', /fechado/);
    assert.ok((await chatOf(704)).fechado);
  }
  await actor(ids.governance);
  await rejects(db.query("select public.book_support_edit($1,'x')", [fresh.id]), '42501');
  await rejects(db.query('select public.book_support_delete($1)', [fresh.id]), '42501');
  await rejects(
    db.query("insert into storage.objects(bucket_id,name) values('book-chat',$1)", [
      `${ids.governance}/${thread}/${randomUUID()}`,
    ]),
    '42501',
  );
  assert.ok((await chatOf(704)).mensagens.length >= 4);
  await rpc('public.book_ticket_read($1,now())', ['704']);
  await actor(ids.assistant);
  await rejects(
    db.query('select public.book_support_invite($1,$2)', [thread, ids.maintainer]),
    '42501',
    /fechado/,
  );
  await actor(ids.maintainer);
  assert.ok((await chatOf(704)).mensagens.length >= 4);
  // Chamado fechado sem conversa não abre conversa nova.
  await actor(ids.governance);
  await commit('chamados', 705, chamado(705));
  await actor(ids.assistant);
  await setStatus(705, 'Fechado');
  await actor(ids.governance);
  await rejects(post(705, 'texto', 'Oi'), '42501', /fechado/);
  // Reaberto, volta a aceitar mensagens.
  await actor(ids.assistant);
  await setStatus(704, 'Aberto');
  await actor(ids.governance);
  await post(704, 'texto', 'Voltou a falhar');
});

test('chat do chamado: API do servidor confere a forma do pedido e repassa ao banco', async (t) => {
  const { once } = require('node:events');
  const { createSupabaseApp } = require('../server/supabase-app');
  const user = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  let profile = { id: user, funcao: 'cliente', mestre: false, tabs: [] };
  const calls = [];
  const provider = {
    async login() {
      return { access_token: 'token' };
    },
    async profile() {
      return profile;
    },
    async ticketChats(token) {
      calls.push(['list', token]);
      return [{ chamadoId: '701', mensagens: [] }];
    },
    async sendTicketChat(token, input) {
      calls.push(['send', input]);
    },
    async readTicketChat(token, input) {
      calls.push(['read', input]);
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
  const call = (url, data) =>
    fetch(base + url, {
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      ...(data ? { method: 'POST', body: JSON.stringify(data) } : {}),
    });
  const message = randomUUID();
  assert.deepEqual(await (await call('/api/chats')).json(), [{ chamadoId: '701', mensagens: [] }]);
  for (const bad of [
    { chamadoId: 701, id: message, texto: 'Oi' },
    { chamadoId: '7a', id: message, texto: 'Oi' },
    { chamadoId: '701', id: 'x', texto: 'Oi' },
    { chamadoId: '701', id: message, texto: '   ' },
    { chamadoId: '701', id: message, texto: 'x'.repeat(2001) },
  ])
    assert.equal((await call('/api/chats/send', bad)).status, 400);
  assert.equal(
    (
      await call('/api/chats/send', {
        chamadoId: '701',
        id: message,
        texto: ' Oi ',
        autorTipo: 'admin',
      })
    ).status,
    200,
  );
  assert.equal((await call('/api/chats/read', { chamadoId: '701', seen: 'ontem' })).status, 400);
  const seen = '2026-11-28T10:00:00.000Z';
  assert.equal((await call('/api/chats/read', { chamadoId: '701', seen })).status, 200);
  assert.equal((await call('/api/chats/send')).status, 405);
  assert.deepEqual(calls.slice(1), [
    ['send', { id: message, chamadoId: '701', texto: 'Oi' }],
    ['read', { chamadoId: '701', seen }],
  ]);
  // Equipe sem a aba Chat não usa a API; com a aba, usa.
  profile = { id: user, funcao: 'adm', mestre: false, tabs: ['os'] };
  assert.equal((await call('/api/chats')).status, 403);
  assert.equal(
    (await call('/api/chats/send', { chamadoId: '701', id: message, texto: 'Oi' })).status,
    403,
  );
  profile = { id: user, funcao: 'adm', mestre: false, tabs: ['chat'] };
  assert.equal((await call('/api/chats')).status, 200);
  assert.equal((await fetch(base + '/api/chats')).status, 401);
});

test('chat do chamado: a store carrega, envia e marca leitura pela API nova, sem gravar a lista antiga', async () => {
  const vm = require('node:vm');
  const { webcrypto } = require('node:crypto');
  class Element {
    constructor() {
      this.style = {};
      this.children = [];
    }
    appendChild(child) {
      this.children.push(child);
    }
    prepend() {}
    setAttribute() {}
    removeAttribute() {}
    remove() {}
  }
  const requests = [];
  let conversations = [
    {
      chamadoId: '701',
      mensagens: [
        { id: 'm1', autorTipo: 'admin', texto: 'Oi', criadaEm: '2026-11-28T10:00:00.123456+00:00' },
      ],
    },
  ];
  const api = {
    async request(url, options = {}) {
      requests.push([url, options.method || 'GET', options.body && JSON.parse(options.body)]);
      if (url === '/api/access') return ['Unlimited'];
      if (url === '/api/apartments') return [];
      if (url.startsWith('/api/snapshot')) return { chamados: { loaded: [], cursor: null } };
      if (url === '/api/chats') return JSON.parse(JSON.stringify(conversations));
      return { ok: true };
    },
  };
  const load = () => {
    const events = new EventTarget();
    const context = {
      document: {
        body: new Element(),
        createElement: () => new Element(),
        querySelector: () => null,
        querySelectorAll: () => [],
        activeElement: { tagName: 'DIV' },
        hidden: false,
      },
      localStorage: { getItem: () => null },
      BookAPI: api,
      BookCatalog: { hotels: [], apartments: {} },
      crypto: webcrypto,
      Event,
      Blob,
      URL,
      console,
      setInterval: () => {},
      setTimeout: () => {},
      alert: () => {},
      dispatchEvent: events.dispatchEvent.bind(events),
      addEventListener: events.addEventListener.bind(events),
    };
    context.window = context;
    vm.runInNewContext(readFileSync('assets/store.js', 'utf8'), context);
    return context.BookStore;
  };
  const store = load();
  await store.init({ id: ids.governance, funcao: 'cliente' });
  assert.equal(store.chats()[0].chamadoId, '701');
  // A lista antiga não é mais pedida nem gravada.
  assert.ok(requests.every(([url]) => !String(url).includes('conversasSuporte')));
  requests.length = 0;
  await store.sendChat(701, 'Obrigada');
  assert.equal(requests[0][0], '/api/chats/send');
  assert.equal(requests[0][2].chamadoId, '701');
  assert.equal(requests[0][2].texto, 'Obrigada');
  assert.match(requests[0][2].id, /^[0-9a-f-]{36}$/);
  assert.equal(requests[1][0], '/api/chats');
  requests.length = 0;
  await store.readChat('701');
  // Lido até a última mensagem carregada, com a hora do servidor.
  assert.deepEqual(requests[0], [
    '/api/chats/read',
    'POST',
    { chamadoId: '701', seen: '2026-11-28T10:00:00.123456+00:00' },
  ]);
  requests.length = 0;
  await store.readChat('999');
  assert.equal(requests.length, 0);
  // Equipe: carrega na aba Chat; sem a aba Chat não pede as conversas.
  const staff = load();
  await staff.init({ id: ids.assistant, funcao: 'adm', tabs: ['chat'] });
  assert.equal(staff.chats().length, 1);
  conversations = [];
  staff.activate('os');
  requests.length = 0;
  await staff.refresh();
  assert.ok(requests.every(([url]) => url !== '/api/chats'));
  staff.activate('chat');
  await staff.refresh();
  assert.equal(staff.chats().length, 0);
  const noChat = load();
  requests.length = 0;
  await noChat.init({ id: ids.maintainer, funcao: 'adm', tabs: ['os'] });
  assert.ok(requests.every(([url]) => url !== '/api/chats'));
});

test('chat do chamado: a ação do assistente de IA usa o chat novo e não grava a lista antiga', async () => {
  const { prepareAction } = require('../server/ai-agent');
  const user = {
    id: ids.assistant,
    nome: 'Assistente',
    funcao: 'adm',
    mestre: false,
    tabs: ['chat'],
  };
  const rowsById = {
    'chamados/701': { id: '701', version: 1, owner_id: ids.governance, data: chamado(701) },
    'chamados/702': {
      id: '702',
      version: 2,
      owner_id: ids.client,
      data: chamado(702, { status: 'Fechado' }),
    },
  };
  const ctx = {
    user,
    token: 'token',
    provider: {
      async record(token, collection, id) {
        return rowsById[`${collection}/${id}`] || null;
      },
    },
  };
  const call = (id, data) => ({
    operation: 'mensagem_chamado',
    id,
    data_json: JSON.stringify(data),
  });
  const action = await prepareAction(call('701', { texto: ' Chegamos às 15h ' }), ctx);
  assert.equal(action.changes, undefined);
  assert.equal(action.chat.chamadoId, '701');
  assert.equal(action.chat.texto, 'Chegamos às 15h');
  assert.match(action.chat.id, /^[0-9a-f-]{36}$/);
  await assert.rejects(prepareAction(call('702', { texto: 'Oi' }), ctx), (e) => e.status === 400);
  await assert.rejects(
    prepareAction(call('701', { texto: 'Oi' }), { ...ctx, user: { ...user, tabs: ['os'] } }),
    (e) => e.status === 403,
  );
});

test('chat do chamado: nota, resposta, editar, apagar e chamar alguém pela API (etapa 4)', async (t) => {
  const { once } = require('node:events');
  const { createSupabaseApp } = require('../server/supabase-app');
  const user = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const ticket = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  let profile = { id: user, funcao: 'adm', mestre: false, tabs: ['chat'] };
  const calls = [];
  const provider = {
    async login() {
      return { access_token: 'token' };
    },
    async profile() {
      return profile;
    },
    async ticketChats() {
      return [];
    },
    async sendTicketChat(token, input) {
      calls.push(['send', input]);
    },
    async editTicketChat(token, input) {
      calls.push(['edit', input]);
    },
    async deleteTicketChat(token, input) {
      calls.push(['delete', input]);
    },
    async ticketPeople(token, id) {
      calls.push(['people', id]);
      return { participants: [], people: [], sectors: [] };
    },
    async inviteTicketChat(token, input) {
      calls.push(['invite', input]);
      return { added: true };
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
  const call = (url, data) =>
    fetch(base + url, {
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      ...(data ? { method: 'POST', body: JSON.stringify(data) } : {}),
    });
  const id = randomUUID(),
    reply = randomUUID();
  // Nota interna e resposta seguem para o banco; tipo desconhecido e resposta inválida não.
  for (const bad of [
    { chamadoId: '701', id, texto: 'Oi', tipo: 'sistema' },
    { chamadoId: '701', id, texto: 'Oi', respostaA: 'x' },
  ])
    assert.equal((await call('/api/chats/send', bad)).status, 400);
  assert.equal(
    (await call('/api/chats/send', { chamadoId: '701', id, texto: ' Nota ', tipo: 'nota' })).status,
    200,
  );
  assert.equal(
    (await call('/api/chats/send', { chamadoId: '701', id, texto: 'Oi', respostaA: reply })).status,
    200,
  );
  // Editar e apagar: só a forma é conferida aqui (autor, prazo e leitura ficam no banco).
  assert.equal((await call('/api/chats/edit', { chamadoId: '701', id, texto: ' ' })).status, 400);
  assert.equal(
    (await call('/api/chats/edit', { chamadoId: '701', id: 'x', texto: 'a' })).status,
    400,
  );
  assert.equal(
    (await call('/api/chats/edit', { chamadoId: '701', id, texto: ' Corrigida ' })).status,
    200,
  );
  assert.equal((await call('/api/chats/delete', { chamadoId: '701', id: 'x' })).status, 400);
  assert.equal((await call('/api/chats/delete', { chamadoId: '701', id })).status, 200);
  // Chamar: uma pessoa ou um setor, nunca os dois nem nenhum.
  assert.equal((await call('/api/chats/people?ticket=x')).status, 400);
  assert.equal((await call('/api/chats/people?ticket=' + ticket)).status, 200);
  for (const bad of [
    { chamadoId: '701', ticket },
    { chamadoId: '701', ticket, usuario: user, setor: user },
    { chamadoId: '701', ticket: 'x', usuario: user },
    { chamadoId: '701', ticket, usuario: 'x' },
  ])
    assert.equal((await call('/api/chats/invite', bad)).status, 400);
  assert.equal(
    (await call('/api/chats/invite', { chamadoId: '701', ticket, setor: user })).status,
    200,
  );
  assert.deepEqual(calls, [
    ['send', { id, chamadoId: '701', texto: 'Nota', tipo: 'nota' }],
    ['send', { id, chamadoId: '701', texto: 'Oi', respostaA: reply }],
    ['edit', { id, texto: 'Corrigida' }],
    ['delete', { id }],
    ['people', ticket],
    ['invite', { ticket, usuario: null, setor: user }],
  ]);
  // Cliente e governança: sem nota interna, sem lista da equipe e sem chamar ninguém.
  profile = { id: user, funcao: 'cliente', mestre: false, tabs: [] };
  calls.length = 0;
  assert.equal(
    (await call('/api/chats/send', { chamadoId: '701', id, texto: 'Oi', tipo: 'nota' })).status,
    403,
  );
  assert.equal((await call('/api/chats/people?ticket=' + ticket)).status, 403);
  assert.equal(
    (await call('/api/chats/invite', { chamadoId: '701', ticket, setor: user })).status,
    403,
  );
  assert.deepEqual(calls, []);
});

test('chat do chamado: o servidor chama as funções do banco com os nomes certos (etapa 4)', async () => {
  const { createSupabase } = require('../server/supabase');
  const calls = [];
  const client = createSupabase({
    url: 'https://example.supabase.co',
    key: 'sb_publishable_test',
    fetchImpl: async (url, options) => {
      calls.push([url.pathname + url.search, options.body ? JSON.parse(options.body) : null]);
      return Response.json([]);
    },
  });
  const id = randomUUID(),
    ticket = randomUUID();
  await client.sendTicketChat('t', { id, chamadoId: '701', texto: 'Oi' });
  await client.sendTicketChat('t', {
    id,
    chamadoId: '701',
    texto: 'Nota',
    tipo: 'nota',
    respostaA: ticket,
  });
  await client.editTicketChat('t', { id, texto: 'Novo' });
  await client.deleteTicketChat('t', { id });
  await client.inviteTicketChat('t', { ticket, usuario: id, setor: null });
  await client.ticketPeople('t', ticket);
  assert.deepEqual(calls.slice(0, 5), [
    [
      '/rest/v1/rpc/book_ticket_post',
      { message_id: id, chamado: '701', message_kind: 'texto', message_body: 'Oi' },
    ],
    [
      '/rest/v1/rpc/book_ticket_post',
      { message_id: id, chamado: '701', message_kind: 'nota', message_body: 'Nota', reply: ticket },
    ],
    ['/rest/v1/rpc/book_support_edit', { target: id, new_body: 'Novo' }],
    ['/rest/v1/rpc/book_support_delete', { target: id }],
    ['/rest/v1/rpc/book_support_invite', { ticket, target_user: id, target_sector: null }],
  ]);
  const reads = calls.slice(5).map(([path]) => decodeURIComponent(path));
  assert.ok(
    reads.some(
      (p) =>
        p.startsWith('/rest/v1/book_support_participants?') && p.includes('ticket_id=eq.' + ticket),
    ),
  );
  assert.ok(
    reads.some((p) => p.startsWith('/rest/v1/book_profiles?') && p.includes('funcao=eq.adm')),
  );
  assert.ok(
    reads.some((p) => p.startsWith('/rest/v1/book_sectors?') && p.includes('kind=neq.governanca')),
  );
});

test('chat do chamado: participantes, equipe e setores que a tela lê para "Chamar" respeitam as permissões', async () => {
  // Mesmas leituras de ticketPeople (server/supabase.js), feitas direto no banco.
  await actor(ids.assistant);
  const thread = (await chatOf(704)).id;
  const people = await rows(
    "select id,nome from public.book_profiles where funcao='adm' order by nome",
  );
  assert.ok(people.some((p) => p.id === ids.maintainer));
  assert.ok(people.every((p) => p.id !== ids.client));
  const sectors = await rows(
    "select id,name from public.book_sectors where archived_at is null and kind<>'governanca' order by name",
  );
  assert.ok(sectors.some((s) => s.name === 'Manutenção'));
  const participants = await rows(
    'select user_id,sector_id,added_by,added_at from public.book_support_participants where ticket_id=$1 order by added_at',
    [thread],
  );
  assert.ok(participants.length >= 1);
  // Cliente e governança não veem a equipe nem os participantes.
  await actor(ids.governance);
  assert.equal(
    (
      await rows('select user_id from public.book_support_participants where ticket_id=$1', [
        thread,
      ])
    ).length,
    0,
  );
  assert.deepEqual(
    (await rows("select id from public.book_profiles where funcao='adm'")).map((p) => p.id),
    [],
  );
  await asOwner();
});
