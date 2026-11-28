const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const {
  SERVICE_TYPES,
  PIPEFY_SERVICE_TYPES,
  serviceTypeFromPipefy,
} = require('C:/Users/Dell/orca/book-santos/.claude/worktrees/agent-a5318606bd3929427/scripts/service-types');

// Base técnica de 28/11/2026: setores, chat (suporte e equipe), tipos de serviço e aprovação do proprietário.
const dir =
  'C:/Users/Dell/orca/book-santos/.claude/worktrees/agent-a5318606bd3929427/supabase/migrations';
const db = new PGlite();
const ids = {
  master: '11111111-1111-4111-8111-111111111111',
  assistant: '22222222-2222-4222-8222-222222222222',
  maintainer: '33333333-3333-4333-8333-333333333333',
  outsider: '44444444-4444-4444-8444-444444444444',
  governance: '55555555-5555-4555-8555-555555555555',
  secondLogin: '66666666-6666-4666-8666-666666666666',
};
const legacy = { ticket: randomUUID(), team: randomUUID() };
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
const record = async (collection, id) =>
  (
    await rows('select data,version from public.book_records where collection=$1 and id=$2', [
      collection,
      String(id),
    ])
  )[0];
const upload = async (bucket, owner, hotel) => {
  const name = `${owner}/${hotel}/${randomUUID()}`;
  await asOwner();
  await db.query('insert into storage.objects(bucket_id,name) values($1,$2)', [bucket, name]);
  return name;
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
  // Cada migração roda duas vezes. As do chat (31 em diante) entram depois de gravar
  // conversas no formato antigo, como acontece no banco real que já tem dados.
  const apply = async (list) => {
    for (const file of list) {
      const sql = readFileSync(path.join(dir, file), 'utf8');
      await db.exec(sql);
      await db.exec(sql);
    }
  };
  const split = files.findIndex((f) => f >= '202611280031');
  await apply(files.slice(0, split));
  const staff = ['chamados', 'chat', 'os', 'condominios', 'avaliacoes'];
  for (const [id, name, role, master, tabs, hotels] of [
    [ids.master, 'Mestre', 'adm', true, staff, []],
    [ids.assistant, 'Assistente', 'adm', false, staff, ['Unlimited']],
    [ids.maintainer, 'Manutencista', 'adm', false, ['os', 'avaliacoes'], ['Unlimited']],
    [ids.outsider, 'Outra unidade', 'adm', false, ['os'], ['Unique Residence']],
    [ids.governance, 'Governança Unlimited', 'cliente', false, [], ['Unlimited']],
    [ids.secondLogin, 'Outra conta', 'cliente', false, [], ['Unlimited']],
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
  // Conversas gravadas pelo servidor de hoje, antes da migração 31.
  await actor(ids.assistant);
  await db.query(
    "select public.book_support_send($1,'Erro no painel','Não consigo abrir o painel',0)",
    [legacy.ticket],
  );
  await db.query('select public.book_team_send($1,$2)', [legacy.team, 'Boa vistoria ontem']);
  await actor(ids.master);
  await db.query("select public.book_support_send($1,'','Vou verificar',1)", [legacy.ticket]);
  await db.query('select public.book_support_read($1,now())', [legacy.ticket]);
  await asOwner();
  await apply(files.slice(split));
});
after(() => db.close());

const ticket = (id) => ({
  id,
  hotel: 'Unlimited',
  apartamento: '1111',
  assunto: 'Vazamento',
  descricao: 'Torneira pingando',
  status: 'Aberto',
});
const sectorId = async (name) =>
  (await rows('select id from public.book_sectors where name=$1', [name]))[0].id;

test('setores: só mestre e administradores organizam; governança tem um login por condomínio e vê só o que abriu', async () => {
  await actor(ids.governance);
  await rejects(db.query("select public.book_sector_save(null,0,'Hackers','outro')"), '42501');
  await rejects(
    db.query("insert into public.book_sectors(name,kind) values('X','outro')"),
    '42501',
  );
  await actor(ids.assistant);
  const fixed = await rows('select name from public.book_sectors order by name');
  assert.deepEqual(
    fixed.map((r) => r.name),
    ['Administrativo', 'Central de reservas', 'Manutenção', 'Supervisão'],
  );
  await rejects(
    db.query("select public.book_sector_save(null,0,'Governança sem prédio','governanca')"),
    '22023',
  );
  await rejects(
    db.query(
      "select public.book_sector_save(null,0,'Governança Unique','governanca','Unique Residence')",
    ),
    '42501',
  );
  const governance = await rpc(
    "public.book_sector_save(null,0,'Governança Unlimited','governanca','Unlimited')",
  );
  assert.equal(governance.hotel, 'Unlimited');
  await rejects(
    db.query("select public.book_sector_save(null,0,'Outra governança','governanca','Unlimited')"),
    'PT409',
  );
  await rejects(
    db.query("select public.book_sector_save($1,0,'Novo nome')", [governance.id]),
    'PT409',
  );
  await rejects(
    db.query("select public.book_sector_save($1,1,'Governança','manutencao')", [governance.id]),
    '22023',
  );
  // Governança: só conta de cliente do condomínio e um único login.
  await rejects(
    db.query('select public.book_sector_member($1,$2,true)', [governance.id, ids.maintainer]),
    '22023',
  );
  await rpc('public.book_sector_member($1,$2,true)', [governance.id, ids.governance]);
  await rejects(
    db.query('select public.book_sector_member($1,$2,true)', [governance.id, ids.secondLogin]),
    'PT409',
  );
  // Setores internos aceitam só contas da equipe.
  await rejects(
    db.query('select public.book_sector_member($1,$2,true)', [
      await sectorId('Manutenção'),
      ids.governance,
    ]),
    '22023',
  );
  await rpc('public.book_sector_member($1,$2,true)', [
    await sectorId('Administrativo'),
    ids.assistant,
  ]);
  await rpc('public.book_sector_member($1,$2,true)', [
    await sectorId('Manutenção'),
    ids.maintainer,
  ]);
  await actor(ids.governance);
  assert.deepEqual(
    (await rows('select name from public.book_sectors')).map((r) => r.name),
    ['Governança Unlimited'],
  );
  assert.equal((await rows('select * from public.book_sector_members')).length, 1);
  await rejects(
    db.query('select public.book_sector_member($1,$2,false)', [governance.id, ids.governance]),
    '42501',
  );
  // Cada conta de governança ou cliente vê só os chamados que ela abriu.
  await commit('chamados', 501, ticket(501));
  await actor(ids.secondLogin);
  await commit('chamados', 502, ticket(502));
  assert.deepEqual(
    (await rows("select id from public.book_records where collection='chamados'")).map((r) => r.id),
    ['502'],
  );
  await actor(ids.governance);
  assert.deepEqual(
    (await rows("select id from public.book_records where collection='chamados'")).map((r) => r.id),
    ['501'],
  );
  await actor(ids.master);
  assert.equal((await rows('select * from public.book_sector_audit')).length >= 4, true);
});

test('chat: mensagens e chamados antigos continuam legíveis e o caminho atual do servidor segue igual', async () => {
  await actor(ids.assistant);
  const old = await rows(
    'select body,kind,reply_to,attachment,edited_at,deleted_at from public.book_support_messages where ticket_id=$1 order by created_at,id',
    [legacy.ticket],
  );
  assert.deepEqual(
    old.map((m) => [m.body, m.kind, m.reply_to, m.attachment, m.edited_at, m.deleted_at]),
    [
      ['Não consigo abrir o painel', 'texto', null, null, null, null],
      ['Vou verificar', 'texto', null, null, null, null],
    ],
  );
  // Mesma consulta do servidor (chamado com as mensagens) e mesmo envio antigo.
  const [ticketRow] = await rows('select * from public.book_support_tickets where id=$1', [
    legacy.ticket,
  ]);
  assert.equal(ticketRow.status, 'Aberto');
  await db.query("select public.book_support_send($1,'','Obrigado',$2)", [
    legacy.ticket,
    Number(ticketRow.version),
  ]);
  assert.equal(
    (await rows("select kind from public.book_support_messages where body='Obrigado'", []))[0].kind,
    'texto',
  );
  await rpc('public.book_support_read($1,now())', [legacy.ticket]);
  const team = await rows('select body,kind from public.book_team_messages where id=$1', [
    legacy.team,
  ]);
  assert.deepEqual(team, [{ body: 'Boa vistoria ontem', kind: 'texto' }]);
  await db.query('select public.book_team_send($1,$2)', [
    randomUUID(),
    'Comentário pelo caminho antigo',
  ]);
  await actor(ids.master);
  const alerts = await rpc('public.book_notifications()');
  assert.equal(alerts.support.count, 1);
  assert.equal(alerts.support.latest.body, 'Erro no painel: Obrigado');
  assert.equal((await rpc('public.book_support_summary()')).open, 1);
});

test('chat do suporte: nota, edição em 1 minuto sem leitura, exclusão lógica, anexos, chamar alguém e chamado fechado', async () => {
  const T = legacy.ticket;
  const send = (id, kind, body, reply = null, file = null, ticket = T) =>
    rpc('public.book_support_post($1,$2,$3,$4,$5,$6::jsonb)', [
      id,
      ticket,
      kind,
      body,
      reply,
      file && JSON.stringify(file),
    ]);
  const version = async () =>
    Number(
      (await rows('select version from public.book_support_tickets where id=$1', [T]))[0].version,
    );
  const [m1, m2, m3, m4] = [1, 2, 3, 4].map(() => randomUUID());
  await actor(ids.assistant);
  await send(m1, 'texto', 'Painel trava ao abrir');
  await send(m3, 'texto', 'Mensagem antiga');
  assert.equal((await send(m1, 'texto', 'Reenvio')).body, 'Painel trava ao abrir');
  await rejects(send(randomUUID(), 'sistema', 'Falso aviso'), '22023');
  await rejects(send(randomUUID(), 'texto', '   '), '22023');
  await actor(ids.master);
  await send(m2, 'nota', 'Ver log do servidor antes de responder');
  // Outro chamado do mestre: a resposta tem que ser do mesmo chamado.
  const other = randomUUID();
  await db.query("select public.book_support_send($1,'Outro assunto','Teste',0)", [other]);
  await rejects(send(randomUUID(), 'texto', 'Resposta cruzada', m1, null, other), '22023');
  assert.equal((await send(randomUUID(), 'texto', 'Respondendo', m1)).reply_to, m1);

  // Nota interna e suporte nunca chegam a conta de cliente, nem por setor chamado.
  await actor(ids.assistant);
  await rpc('public.book_sector_member($1,$2,true)', [
    await sectorId('Central de reservas'),
    ids.secondLogin,
  ]);
  await rpc('public.book_support_invite($1,null,$2)', [T, await sectorId('Central de reservas')]);
  for (const id of [ids.governance, ids.secondLogin]) {
    await actor(id);
    assert.equal((await rows('select * from public.book_support_messages')).length, 0);
    assert.equal((await rows('select * from public.book_support_tickets')).length, 0);
    await rejects(send(randomUUID(), 'texto', 'Tentativa'), '42501');
    await rejects(send(randomUUID(), 'nota', 'Tentativa de nota'), '42501');
  }
  await actor(ids.assistant);
  assert.ok((await rows("select * from public.book_support_messages where kind='nota'")).length);

  // Editar: só o autor, até 1 minuto e antes de outra pessoa ler.
  await asOwner();
  await db.query(
    "update public.book_support_messages set created_at=now()-interval '2 minutes' where id=$1",
    [m3],
  );
  await actor(ids.assistant);
  await rejects(
    db.query("select public.book_support_edit($1,'Corrigida')", [m3]),
    '42501',
    /Prazo/,
  );
  assert.ok(
    (await rpc("public.book_support_edit($1,'Painel trava ao abrir o relatório')", [m1])).edited_at,
  );
  await actor(ids.master);
  await rejects(db.query("select public.book_support_edit($1,'Dos outros')", [m1]), '42501');
  await rpc('public.book_support_read($1,now())', [T]);
  await actor(ids.assistant);
  await rejects(
    db.query("select public.book_support_edit($1,'Depois de lida')", [m1]),
    '42501',
    /lida/,
  );
  // A leitura do próprio autor não trava a edição.
  await send(m4, 'texto', 'Uso o Chrome');
  await rpc('public.book_support_read($1,now())', [T]);
  assert.ok((await rpc("public.book_support_edit($1,'Uso o Chrome atualizado')", [m4])).edited_at);

  // Apagar é lógico e guarda a versão anterior; só o mestre vê a auditoria.
  await actor(ids.master);
  await rejects(db.query('select public.book_support_delete($1)', [m3]), '42501');
  await actor(ids.assistant);
  const removed = await rpc('public.book_support_delete($1)', [m3]);
  assert.ok(removed.deleted_at);
  assert.equal(removed.body, 'Mensagem apagada.');
  assert.equal(
    (await rows('select * from public.book_support_messages where id=$1', [m3])).length,
    1,
  );
  assert.equal((await rows('select * from public.book_message_audit')).length, 0);
  await actor(ids.master);
  const audit = await rows(
    "select action,previous from public.book_message_audit where source='suporte' order by id",
  );
  assert.deepEqual(
    audit.map((a) => a.action),
    ['editada', 'editada', 'apagada'],
  );
  assert.equal(audit[0].previous.body, 'Painel trava ao abrir');
  assert.equal(audit[2].previous.body, 'Mensagem antiga');

  // Anexos: pasta book-chat, arquivo do próprio autor, na pasta do chamado, com tipo coerente.
  await actor(ids.governance);
  await rejects(
    db.query("insert into storage.objects(bucket_id,name) values('book-chat',$1)", [
      `${ids.governance}/${T}/${randomUUID()}`,
    ]),
    '42501',
  );
  await actor(ids.assistant);
  const audio = `${ids.assistant}/${T}/${randomUUID()}`;
  await db.query("insert into storage.objects(bucket_id,name) values('book-chat',$1)", [audio]);
  const file = { caminho: audio, nome: 'audio.ogg', tipo: 'audio/ogg', tamanho: 2048, duracao: 12 };
  await rejects(send(randomUUID(), 'planilha', '', null, file), '22023');
  await rejects(send(randomUUID(), 'texto', 'Com arquivo', null, file), '22023');
  await rejects(
    send(randomUUID(), 'audio', '', null, {
      ...file,
      caminho: `${ids.assistant}/${T}/${randomUUID()}`,
    }),
    '22023',
  );
  const foreign = await upload('book-chat', ids.master, T);
  const teamFolder = await upload('book-chat', ids.assistant, 'equipe');
  await actor(ids.assistant);
  await rejects(send(randomUUID(), 'audio', '', null, { ...file, caminho: foreign }), '22023');
  await rejects(send(randomUUID(), 'audio', '', null, { ...file, caminho: teamFolder }), '22023');
  const sent = await send(randomUUID(), 'audio', '', null, file);
  assert.equal(sent.attachment.tipo, 'audio/ogg');
  assert.equal(sent.body, 'audio.ogg');
  await rejects(send(randomUUID(), 'audio', '', null, file), '22023');
  await actor(ids.master);
  assert.equal(await rpc('public.book_chat_can_read_file($1)', [audio]), true);
  for (const id of [ids.governance, ids.outsider]) {
    await actor(id);
    assert.equal(await rpc('public.book_chat_can_read_file($1)', [audio]), false);
  }

  // Chamar alguém: pessoa da equipe ou setor. Cliente e governança não são chamados.
  await actor(ids.outsider);
  assert.equal((await rows('select * from public.book_support_messages')).length, 0);
  await rejects(db.query('select public.book_support_invite($1,$2)', [T, ids.outsider]), '42501');
  await actor(ids.assistant);
  await rejects(
    db.query('select public.book_support_invite($1,$2)', [T, ids.secondLogin]),
    '22023',
  );
  await rejects(
    db.query('select public.book_support_invite($1,null,$2)', [
      T,
      await sectorId('Governança Unlimited'),
    ]),
    '22023',
  );
  await rejects(
    db.query('select public.book_support_invite($1,$2,$2)', [T, ids.outsider]),
    '22023',
  );
  assert.equal((await rpc('public.book_support_invite($1,$2)', [T, ids.outsider])).added, true);
  assert.equal((await rpc('public.book_support_invite($1,$2)', [T, ids.outsider])).added, false);
  await rpc('public.book_support_invite($1,null,$2)', [T, await sectorId('Manutenção')]);
  await actor(ids.outsider);
  const visible = await rows('select kind from public.book_support_messages');
  assert.ok(visible.some((m) => m.kind === 'nota'));
  assert.equal(visible.filter((m) => m.kind === 'sistema').length, 3);
  assert.equal(await rpc('public.book_chat_can_read_file($1)', [audio]), true);
  assert.equal(
    (await rows('select * from public.book_support_tickets where id=$1', [T])).length,
    1,
  );
  await actor(ids.maintainer);
  assert.ok((await rows('select * from public.book_support_messages')).length > 0);
  await send(randomUUID(), 'texto', 'Posso olhar amanhã');
  // Quem foi chamado também usa o envio antigo.
  await db.query("select public.book_support_send($1,'','Pelo caminho antigo',$2)", [
    T,
    await version(),
  ]);
  await rejects(
    db.query(
      "insert into public.book_support_messages(ticket_id,author_id,author_name,master,body) values($1,$2,'x',false,'x')",
      [T, ids.maintainer],
    ),
    '42501',
  );

  // Fechado: ninguém escreve pelos caminhos novos; quem foi chamado continua lendo (decisão 7A).
  await actor(ids.master);
  await db.query("select public.book_support_send($1,'','',$2,'Fechado')", [T, await version()]);
  for (const id of [ids.assistant, ids.outsider, ids.maintainer, ids.master]) {
    await actor(id);
    await rejects(send(randomUUID(), 'texto', 'Depois de fechar'), '42501', /fechado/);
  }
  await actor(ids.assistant);
  await rejects(db.query("select public.book_support_edit($1,'x')", [m4]), '42501');
  await rejects(db.query('select public.book_support_delete($1)', [m4]), '42501');
  await rejects(
    db.query('select public.book_support_invite($1,null,$2)', [T, await sectorId('Supervisão')]),
    '42501',
  );
  await rejects(
    db.query("select public.book_support_send($1,'','Caminho antigo',$2)", [T, await version()]),
    '22023',
  );
  await rejects(
    db.query("insert into storage.objects(bucket_id,name) values('book-chat',$1)", [
      `${ids.assistant}/${T}/${randomUUID()}`,
    ]),
    '42501',
  );
  for (const id of [ids.assistant, ids.outsider, ids.maintainer]) {
    await actor(id);
    assert.ok((await rows('select * from public.book_support_messages')).length > 0);
    assert.equal(
      (await rows('select status from public.book_support_tickets where id=$1', [T]))[0].status,
      'Fechado',
    );
  }
  await actor(ids.outsider);
  await rpc('public.book_support_read($1,now())', [T]);
  // Exceção documentada: a tela atual do mestre escreve em chamado fechado pelo caminho antigo.
  await actor(ids.master);
  await db.query("select public.book_support_send($1,'','Nota do mestre no fechado',$2)", [
    T,
    await version(),
  ]);
  // Reaberto, volta a aceitar mensagens.
  await db.query("select public.book_support_send($1,'','',$2,'Aberto')", [T, await version()]);
  await actor(ids.assistant);
  await send(randomUUID(), 'texto', 'Obrigado, voltou a funcionar');
});

test('chat da equipe: tipos, edição em 1 minuto sem leitura, exclusão lógica e anexo', async () => {
  const send = (id, kind, body, reply = null, file = null) =>
    rpc('public.book_team_post($1,$2,$3,$4,$5::jsonb)', [
      id,
      kind,
      body,
      reply,
      file && JSON.stringify(file),
    ]);
  const [t1, t2] = [1, 2].map(() => randomUUID());
  await actor(ids.governance);
  await rejects(send(randomUUID(), 'texto', 'Cliente na equipe'), '42501');
  await rejects(db.query('select public.book_team_read(now())'), '42501');
  await actor(ids.assistant);
  await send(t1, 'texto', 'Reunião às 9h');
  assert.equal((await send(t2, 'texto', 'Respondendo', legacy.team)).reply_to, legacy.team);
  await rejects(send(randomUUID(), 'sistema', 'Falso'), '22023');
  assert.ok((await rpc("public.book_team_edit($1,'Reunião às 10h')", [t1])).edited_at);
  await actor(ids.maintainer);
  await rejects(db.query("select public.book_team_edit($1,'Dos outros')", [t1]), '42501');
  await rpc('public.book_team_read(now())');
  await actor(ids.assistant);
  await rejects(db.query("select public.book_team_edit($1,'Lida')", [t1]), '42501', /lida/);
  await asOwner();
  await db.query('delete from public.book_team_reads');
  await db.query(
    "update public.book_team_messages set created_at=now()-interval '2 minutes' where id=$1",
    [t2],
  );
  await actor(ids.assistant);
  await rejects(db.query("select public.book_team_edit($1,'Tarde')", [t2]), '42501', /Prazo/);
  const removed = await rpc('public.book_team_delete($1)', [t2]);
  assert.equal(removed.body, 'Mensagem apagada.');
  const sheet = `${ids.assistant}/equipe/${randomUUID()}`;
  await db.query("insert into storage.objects(bucket_id,name) values('book-chat',$1)", [sheet]);
  const sent = await send(randomUUID(), 'planilha', 'Escala de dezembro', null, {
    caminho: sheet,
    nome: 'escala.xlsx',
    tipo: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    tamanho: 4096,
  });
  assert.equal(sent.body, 'Escala de dezembro');
  await actor(ids.maintainer);
  assert.equal(await rpc('public.book_chat_can_read_file($1)', [sheet]), true);
  await rpc('public.book_team_read(now())');
  await actor(ids.governance);
  assert.equal(await rpc('public.book_chat_can_read_file($1)', [sheet]), false);
  await actor(ids.master);
  assert.deepEqual(
    (
      await rows("select action from public.book_message_audit where source='equipe' order by id")
    ).map((a) => a.action),
    ['editada', 'apagada'],
  );
});

test('tipos de serviço: 8 tipos e Outros, mapeamento do Pipefy igual no SQL e no JS', async () => {
  const expected = {
    'Manutencista Interno': 'manutencao_interna',
    Patrimônio: 'patrimonio',
    'Ar Condicionado': 'ar_condicionado',
    'Técnico de refrigeração': 'ar_condicionado',
    Aquecedores: 'outros',
    Elétrica: 'eletrica',
    Eletricista: 'eletrica',
    Resistência: 'eletrica',
    Hidraulica: 'hidraulica',
    Encanador: 'hidraulica',
    Sifão: 'hidraulica',
    Desentupidora: 'hidraulica',
    Marceneiro: 'marcenaria',
    'Persianas e Cortinas': 'persianas_cortinas',
    'Técnico tv a cabo e internet': 'tv_internet',
    Outros: 'outros',
    'Vidraçaria/ Espelhos': 'outros',
    Estofados: 'outros',
    Pintura: 'outros',
    Dedetizadora: 'outros',
    Chaveiro: 'outros',
    Alvenaria: 'outros',
    Rejunte: 'outros',
    Tapeceiro: 'outros',
    Costureira: 'outros',
    Gesso: 'outros',
    Sanitização: 'outros',
    Serralheria: 'outros',
    ' HIDRÁULICA ': 'hidraulica',
    'ar-condicionado': 'ar_condicionado',
    'Tipo novo qualquer': 'outros',
  };
  await actor(ids.governance);
  const types = await rows('select code,name from public.book_service_types order by position');
  assert.deepEqual(
    types,
    SERVICE_TYPES.map(({ code, name }) => ({ code, name })),
  );
  assert.equal(types.length, 9);
  for (const [original, code] of Object.entries(expected)) {
    assert.equal(serviceTypeFromPipefy(original).tipoServico, code, original);
    assert.equal(serviceTypeFromPipefy(original).tipoServicoOriginal, original.trim());
    assert.equal(await rpc('public.book_service_type_from_pipefy($1)', [original]), code, original);
  }
  for (const name of Object.keys(PIPEFY_SERVICE_TYPES))
    assert.equal(
      await rpc('public.book_service_type_from_pipefy($1)', [name]),
      PIPEFY_SERVICE_TYPES[name],
    );
  for (const empty of ['', '   ', null]) {
    assert.equal(await rpc('public.book_service_type_from_pipefy($1)', [empty]), null);
    assert.deepEqual(serviceTypeFromPipefy(empty), {
      tipoServico: null,
      tipoServicoOriginal: null,
    });
  }
  // O card só aceita tipo da lista e guarda o original do Pipefy sem alteração.
  await actor(ids.assistant);
  const card = {
    id: 801,
    hotel: 'Unlimited',
    apartamento: '1111',
    titulo: 'Sifão',
    status: 'Aberta',
  };
  await rejects(commit('ordensServico', 801, { ...card, tipoServico: 'encanador' }), '22023');
  await commit('ordensServico', 801, { ...card, ...serviceTypeFromPipefy('Sifão') });
  const saved = await record('ordensServico', 801);
  assert.equal(saved.data.tipoServico, 'hidraulica');
  assert.equal(saved.data.tipoServicoOriginal, 'Sifão');
  await rejects(
    commit(
      'ordensServico',
      801,
      { ...saved.data, tipoServicoOriginal: 'Outro' },
      Number(saved.version),
    ),
    '42501',
  );
  await commit(
    'ordensServico',
    801,
    { ...saved.data, tipoServico: 'outros' },
    Number(saved.version),
  );
});

test('aprovação do proprietário: acima do limite só avança com marcação e print; finalizar só assistentes e supervisão', async () => {
  const closing = (value, status = 'Em andamento') => ({
    status,
    fechamento: {
      data: '2026-11-28',
      executadoPorLogin: `${ids.assistant}@test.com`,
      responsavelPagamento: 'Proprietário',
      valorServico: value,
      valorMaterial: '0.00',
    },
  });
  const card = (id, unit = '1111') => ({
    id,
    hotel: 'Unlimited',
    apartamento: unit,
    titulo: 'Troca de resistência',
    status: 'Aberta',
  });
  const save = async (id, patch) => {
    const current = await record('ordensServico', id);
    return commit('ordensServico', id, { ...current.data, ...patch }, Number(current.version));
  };
  await actor(ids.governance);
  await rejects(
    db.query("select public.book_owner_limit_set('Unlimited','1111','ate_100',0)"),
    '42501',
  );
  await actor(ids.assistant);
  await rejects(
    db.query("select public.book_owner_limit_set('Unlimited','1111','ate_80',0)"),
    '22023',
  );
  await rejects(
    db.query("select public.book_owner_limit_set('Unique Residence','1111','ate_100',0)"),
    '42501',
  );
  assert.equal(
    (await rpc("public.book_owner_limit_set('Unlimited','1111','ate_100',0)")).limit_mode,
    'ate_100',
  );
  await rejects(
    db.query("select public.book_owner_limit_set('Unlimited','1111','ate_50',0)"),
    'PT409',
  );

  // Abaixo do limite segue direto, inclusive para finalizar.
  await commit('ordensServico', 901, card(901));
  await save(901, closing('80.00'));
  await db.query("select public.book_flow_comment('ordensServico','901','Serviço feito')");
  const foto901 = await upload('book-attachments', ids.assistant, 'Unlimited');
  await actor(ids.assistant);
  await save(901, { anexos: [{ nome: 'foto.png', dados: '/api/files/' + foto901 }] });
  await save(901, closing('80.00', 'Finalizada'));
  assert.equal((await record('ordensServico', 901)).data.status, 'Finalizada');

  // Acima do limite: não avança nem finaliza sem a aprovação.
  await commit('ordensServico', 902, card(902));
  await rejects(save(902, closing('150.00')), '22023', /Aprovado pelo proprietário/);
  await save(902, closing('100.00'));
  await rejects(save(902, closing('150.00')), '22023', /limite/);
  await rejects(save(902, closing('150.00', 'Finalizada')), '22023', /limite/);

  // Marcação: print enviado por quem marca, no condomínio do card; quem e quando vêm do banco.
  const print = await upload('book-attachments', ids.assistant, 'Unlimited');
  const wrongHotel = await upload('book-attachments', ids.assistant, 'Unique Residence');
  const otherUser = await upload('book-attachments', ids.maintainer, 'Unlimited');
  const mark = (ref, amount = '150.00', version = 0) =>
    rpc("public.book_owner_approval_mark('902',$1,$2,$3,'print-whatsapp.png')", [
      version,
      amount,
      '/api/files/' + ref,
    ]);
  await actor(ids.governance);
  await rejects(mark(print), '42501');
  await actor(ids.assistant);
  await rejects(mark(wrongHotel), '22023');
  await rejects(mark(otherUser), '22023');
  await rejects(mark(`${ids.assistant}/Unlimited/${randomUUID()}`), '22023');
  await rejects(mark(print, '0'), '22023');
  const approval = await mark(print, '120.00');
  assert.equal(approval.approved_by, ids.assistant);
  assert.equal(approval.approved_by_name, 'Assistente');
  assert.ok(approval.approved_at);
  // Valor aprovado menor que o custo continua barrando.
  await rejects(save(902, closing('150.00')), '22023');
  await rejects(mark(print, '150.00', 0), 'PT409');
  await mark(print, '150.00', 1);
  await save(902, closing('150.00'));

  await db.query("select public.book_flow_comment('ordensServico','902','Serviço feito')");
  const foto902 = await upload('book-attachments', ids.assistant, 'Unlimited');
  await actor(ids.assistant);
  await save(902, { anexos: [{ nome: 'foto.png', dados: '/api/files/' + foto902 }] });
  // Decisão 2A: quem não é assistente administrativo nem supervisão não finaliza.
  await actor(ids.maintainer);
  await rejects(save(902, closing('150.00', 'Finalizada')), '42501', /finalizam/);
  await actor(ids.assistant);
  await save(902, closing('150.00', 'Finalizada'));
  assert.equal((await record('ordensServico', 902)).data.status, 'Finalizada');
  const events = await rows(
    "select action from public.book_flow_events where record_id='902' and action='Aprovado pelo proprietário'",
  );
  assert.equal(events.length, 2);

  // Reabrir não exige nova aprovação; finalizar de novo usa a aprovação já marcada.
  const finished = await record('ordensServico', 902);
  await db.query("select public.book_reopen_order('902',$1,'Cliente pediu revisão')", [
    Number(finished.version),
  ]);
  await save(902, closing('150.00', 'Finalizada'));

  // Resposta 1B: apartamento sem limite cadastrado segue direto até alguém cadastrar o limite.
  await commit('ordensServico', 903, card(903, '1112'));
  await save(903, closing('10.00'));
  await save(903, closing('5000.00'));
  assert.equal((await record('ordensServico', 903)).data.status, 'Em andamento');
  // Depois de cadastrado, o limite passa a valer para o mesmo apartamento.
  await rpc("public.book_owner_limit_set('Unlimited','1112','sempre',0)");
  await commit('ordensServico', 904, card(904, '1112'));
  await rejects(save(904, closing('10.00')), '22023', /limite/);
  await save(904, closing('0.00'));

  // Resposta 2B: acima do limite pede aprovação qualquer que seja quem paga.
  for (const [n, payer] of [
    [905, 'Book Santos'],
    [906, 'Hóspede'],
    [907, 'Airbnb'],
    [908, 'Governança'],
  ]) {
    await commit('ordensServico', n, card(n));
    const above = closing('100.01');
    above.fechamento.responsavelPagamento = payer;
    await rejects(save(n, above), '22023', /limite/);
    // Resposta 3A: exatamente no limite segue direto.
    const exact = closing('100.00');
    exact.fechamento.responsavelPagamento = payer;
    await save(n, exact);
  }

  // O print abre para quem vê o card e fica protegido contra limpeza.
  assert.equal(await rpc('public.book_can_read_file($1)', [print]), true);
  assert.equal(await rpc('public.book_file_in_use($1)', [print]), true);
  await actor(ids.maintainer);
  assert.equal(await rpc('public.book_can_read_file($1)', [print]), true);
  await actor(ids.outsider);
  assert.equal(await rpc('public.book_can_read_file($1)', [print]), false);
  assert.equal((await rows('select * from public.book_owner_approvals')).length, 0);
  await actor(ids.master);
  assert.equal(await rpc('public.book_can_read_file($1)', [print]), true);
  assert.equal(
    (await rows("select * from public.book_owner_approval_audit where kind='aprovacao'")).length,
    2,
  );
  await rejects(
    db.query(
      "insert into public.book_owner_approvals(record_id,hotel,approved_amount,attachment,approved_by,approved_by_name) values('903','Unlimited',999,'{}',$1,'x')",
      [ids.master],
    ),
    '42501',
  );

  // Backup do mestre inclui as tabelas novas; o chat sai em "colaboracao", com as colunas novas.
  const backup = await rpc(
    "public.book_backup(array['cadastros','colaboracao','ordensServico','auditoria'])",
  );
  for (const key of [
    'sectors',
    'sector_members',
    'service_types',
    'owner_spending_limits',
    'support',
    'support_messages',
    'support_participants',
    'support_reads',
    'evaluations',
    'team_reads',
    'owner_approvals',
    'message_audit',
    'owner_approval_audit',
  ])
    assert.ok(Array.isArray(backup[key]) && backup[key].length > 0, key);
  assert.ok(backup.support_messages.some((m) => m.kind === 'nota' && 'deleted_at' in m));
  assert.ok(backup.evaluations.every((m) => typeof m.kind === 'string'));
  await actor(ids.assistant);
  await rejects(db.query("select public.book_backup(array['cadastros'])"), '42501');
});

test('pagamento adiantado pela Book: a cobrar, cobrado e recebido, com quem e quando vindos do banco', async () => {
  const fechamento = (value, payer = 'Proprietário') => ({
    data: '2026-11-28',
    executadoPorLogin: `${ids.assistant}@test.com`,
    responsavelPagamento: payer,
    valorServico: value,
    valorMaterial: '0.00',
  });
  const save = async (id, patch) => {
    const current = await record('ordensServico', id);
    return commit('ordensServico', id, { ...current.data, ...patch }, Number(current.version));
  };
  const advance = (id, version, amount, status) =>
    rpc('public.book_owner_advance_save($1,$2,$3,$4)', [String(id), version, amount, status]);
  const card = (id) => ({
    id,
    hotel: 'Unlimited',
    apartamento: '1111',
    titulo: 'Troca do chuveiro',
    status: 'Aberta',
  });
  await actor(ids.assistant);
  await commit('ordensServico', 910, card(910));
  await save(910, { status: 'Em andamento', fechamento: fechamento('80.00') });
  await commit('ordensServico', 911, card(911));
  await save(911, { status: 'Em andamento', fechamento: fechamento('80.00', 'Book Santos') });

  // Acesso: governança e quem não vê o condomínio não registram.
  for (const id of [ids.governance, ids.outsider]) {
    await actor(id);
    await rejects(advance(910, 0, '80.00', 'a_cobrar'), '42501');
  }
  await actor(ids.assistant);
  await rejects(advance(911, 0, '80.00', 'a_cobrar'), '22023', /proprietário/);
  await rejects(advance(910, 0, '80.00', 'cobrado'), '22023', /primeiro/);
  await rejects(advance(910, 0, '0', 'a_cobrar'), '22023');
  await rejects(advance(910, 0, '80.01', 'a_cobrar'), '22023', /custo/);
  await rejects(advance(910, 0, '80.00', 'pago'), '22023');
  const created = await advance(910, 0, '80.00', 'a_cobrar');
  assert.equal(created.status, 'a_cobrar');
  assert.equal(Number(created.amount), 80);
  assert.equal(created.advanced_by, ids.assistant);
  assert.equal(created.advanced_by_name, 'Assistente');
  assert.ok(created.advanced_at);
  assert.equal(created.charged_at, null);
  await rejects(advance(910, 0, '80.00', 'a_cobrar'), 'PT409');
  await rejects(advance(910, 1, null, 'recebido'), '22023', /ordem/);
  // O valor muda enquanto está a cobrar.
  assert.equal(Number((await advance(910, 1, '70.00', 'a_cobrar')).amount), 70);

  // Com adiantamento, o card não troca o pagador nem baixa o custo abaixo do valor a cobrar.
  await rejects(
    save(910, { fechamento: fechamento('80.00', 'Book Santos') }),
    '22023',
    /proprietário/,
  );
  await rejects(save(910, { fechamento: fechamento('69.99') }), '22023', /custo/);
  await save(910, { fechamento: fechamento('75.00') });
  // Finalizar não impede a cobrança, que costuma vir na prestação de contas seguinte.
  await db.query("select public.book_flow_comment('ordensServico','910','Serviço feito')");
  const foto910 = await upload('book-attachments', ids.assistant, 'Unlimited');
  await actor(ids.assistant);
  await save(910, { anexos: [{ nome: 'foto.png', dados: '/api/files/' + foto910 }] });
  await save(910, { status: 'Finalizada', fechamento: fechamento('75.00') });

  await actor(ids.maintainer);
  const charged = await advance(910, 2, null, 'cobrado');
  assert.equal(charged.charged_by, ids.maintainer);
  assert.equal(charged.charged_by_name, 'Manutencista');
  assert.ok(charged.charged_at);
  await rejects(advance(910, 3, '60.00', 'cobrado'), '22023', /antes da cobrança/);
  await rejects(advance(910, 3, null, 'a_cobrar'), '22023', /ordem/);
  await actor(ids.assistant);
  const received = await advance(910, 3, null, 'recebido');
  assert.equal(received.status, 'recebido');
  assert.equal(received.received_by, ids.assistant);
  assert.ok(received.received_at);
  await rejects(advance(910, 4, null, 'recebido'), '42501', /recebido/);
  await rejects(advance(910, 4, '10.00', 'a_cobrar'), '42501');

  // Ninguém grava direto na tabela; o histórico do card mostra cada passo.
  await rejects(
    db.query(
      "insert into public.book_owner_advances(record_id,hotel,amount,advanced_by,advanced_by_name) values('911','Unlimited',1,$1,'x')",
      [ids.assistant],
    ),
    '42501',
  );
  assert.deepEqual(
    (
      await rows(
        "select action from public.book_flow_events where record_id='910' and action ~ '(Adiantado|cobrar|Cobrado|Recebido)' order by id",
      )
    ).map((r) => r.action),
    [
      'Adiantado pela Book Santos',
      'Valor a cobrar alterado',
      'Cobrado do proprietário',
      'Recebido do proprietário',
    ],
  );
  await actor(ids.outsider);
  assert.equal((await rows('select * from public.book_owner_advances')).length, 0);
  await actor(ids.governance);
  assert.equal((await rows('select * from public.book_owner_advances')).length, 0);
  await actor(ids.master);
  assert.equal(
    (await rows("select * from public.book_owner_approval_audit where kind='adiantamento'")).length,
    4,
  );
  const backup = await rpc("public.book_backup(array['ordensServico'])");
  assert.equal(backup.owner_advances.length, 1);
  assert.equal(backup.owner_advances[0].status, 'recebido');
  assert.ok(Array.isArray(backup.owner_approvals));
});

test('pagamento adiantado cancelado: motivo obrigatório, recebido não cancela, cancelado é final e destrava o card', async () => {
  const fechamento = (value, payer = 'Proprietário') => ({
    data: '2026-11-28',
    executadoPorLogin: `${ids.assistant}@test.com`,
    responsavelPagamento: payer,
    valorServico: value,
    valorMaterial: '0.00',
  });
  const save = async (id, patch) => {
    const current = await record('ordensServico', id);
    return commit('ordensServico', id, { ...current.data, ...patch }, Number(current.version));
  };
  const advance = (id, version, amount, status) =>
    rpc('public.book_owner_advance_save($1,$2,$3,$4)', [String(id), version, amount, status]);
  const cancel = (id, version, reason) =>
    rpc('public.book_owner_advance_cancel($1,$2,$3)', [String(id), version, reason]);
  const card = (id) => ({
    id,
    hotel: 'Unlimited',
    apartamento: '1111',
    titulo: 'Troca da resistência',
    status: 'Aberta',
  });
  await actor(ids.assistant);
  for (const id of [920, 921]) {
    await commit('ordensServico', id, card(id));
    await save(id, { status: 'Em andamento', fechamento: fechamento('80.00') });
    await advance(id, 0, '80.00', 'a_cobrar');
  }

  // Acesso: só quem registra o adiantamento cancela.
  for (const id of [ids.governance, ids.outsider]) {
    await actor(id);
    await rejects(cancel(920, 1, 'Lançado por engano'), '42501');
  }
  await actor(ids.assistant);
  // Motivo obrigatório.
  for (const reason of [null, '', '   ', 'ab', 'x'.repeat(301)])
    await rejects(cancel(920, 1, reason), '22023', /motivo/);
  await rejects(cancel(920, 0, 'Lançado por engano'), '22023');
  await rejects(cancel(920, 2, 'Lançado por engano'), 'PT409');
  await rejects(cancel(911, 1, 'Lançado por engano'), '22023', /sem adiantamento/);
  // "cancelado" não entra pela função de registrar.
  await rejects(advance(920, 1, null, 'cancelado'), '22023', /inválido/);
  // Antes de cancelar, o card continua travado.
  await rejects(
    save(920, { fechamento: fechamento('80.00', 'Book Santos') }),
    '22023',
    /proprietário/,
  );

  // Cancelar de "a cobrar": quem, quando e motivo vêm do banco.
  await actor(ids.maintainer);
  const cancelled = await cancel(920, 1, '  Lançado por engano  ');
  assert.equal(cancelled.status, 'cancelado');
  assert.equal(cancelled.cancelled_by, ids.maintainer);
  assert.equal(cancelled.cancelled_by_name, 'Manutencista');
  assert.ok(cancelled.cancelled_at);
  assert.equal(cancelled.cancel_reason, 'Lançado por engano');
  assert.equal(cancelled.charged_at, null);
  assert.equal(Number(cancelled.version), 2);

  // Cancelado é final: não cancela de novo, não anda nem muda de valor.
  await rejects(cancel(920, 2, 'De novo'), '42501', /cancelado/);
  await rejects(advance(920, 2, null, 'cobrado'), '22023', /cancelado/);
  await rejects(advance(920, 2, null, 'recebido'), '22023', /cancelado/);

  // Cancelado deixa de travar o pagador e o custo do card.
  await actor(ids.assistant);
  await save(920, { fechamento: fechamento('10.00', 'Book Santos') });
  // Novo adiantamento só com as regras do primeiro registro.
  await rejects(advance(920, 2, '10.00', 'a_cobrar'), '22023', /proprietário/);
  await save(920, { fechamento: fechamento('60.00') });
  await rejects(advance(920, 2, '60.01', 'a_cobrar'), '22023', /custo/);
  await rejects(advance(920, 1, '60.00', 'a_cobrar'), 'PT409');
  const renewed = await advance(920, 2, '60.00', 'a_cobrar');
  assert.equal(renewed.status, 'a_cobrar');
  assert.equal(Number(renewed.amount), 60);
  assert.equal(renewed.advanced_by, ids.assistant);
  assert.equal(renewed.cancelled_at, null);
  assert.equal(renewed.cancel_reason, null);
  assert.equal(Number(renewed.version), 3);
  // O novo adiantamento volta a travar o card.
  await rejects(save(920, { fechamento: fechamento('59.99') }), '22023', /custo/);

  // Cancelar de "cobrado": a cobrança fica registrada.
  await advance(921, 1, null, 'cobrado');
  const fromCharged = await cancel(921, 2, 'Proprietário pagou direto ao prestador');
  assert.equal(fromCharged.status, 'cancelado');
  assert.ok(fromCharged.charged_at);
  assert.ok(fromCharged.cancelled_at);
  await save(921, { fechamento: fechamento('80.00', 'Book Santos') });

  // Recebido não cancela: o dinheiro já entrou.
  await rejects(cancel(910, 4, 'Lançado por engano'), '42501', /recebido/);

  // Ninguém cancela direto na tabela.
  await rejects(
    db.query("update public.book_owner_advances set status='cancelado' where record_id='910'"),
    '42501',
  );

  // Auditoria e histórico do card registram cada passo.
  assert.deepEqual(
    (
      await rows(
        "select action from public.book_flow_events where record_id='920' and action ~ '(Adiantado|Adiantamento|cobrar|Cobrado|Recebido)' order by id",
      )
    ).map((r) => r.action),
    ['Adiantado pela Book Santos', 'Adiantamento cancelado', 'Adiantado pela Book Santos'],
  );
  await actor(ids.master);
  const audit = await rows(
    "select previous,current from public.book_owner_approval_audit where kind='adiantamento' and record_id in ('920','921') order by id",
  );
  // 920: registro, cancelamento, novo registro; 921: registro, cobrado, cancelamento.
  assert.equal(audit.length, 6);
  const cancels = audit.filter((a) => a.current.status === 'cancelado');
  assert.deepEqual(
    cancels.map((a) => a.previous.status),
    ['a_cobrar', 'cobrado'],
  );
  assert.ok(cancels.every((a) => a.current.cancel_reason && a.current.cancelled_by));
  // O novo registro guarda o cancelado inteiro na auditoria.
  const replaced = audit.find((a) => a.previous?.status === 'cancelado');
  assert.equal(replaced.previous.cancel_reason, 'Lançado por engano');
  assert.equal(replaced.current.status, 'a_cobrar');

  // Backup leva os cancelados.
  const backup = await rpc("public.book_backup(array['ordensServico'])");
  const saved = backup.owner_advances.find((a) => a.record_id === '921');
  assert.equal(saved.status, 'cancelado');
  assert.equal(saved.cancel_reason, 'Proprietário pagou direto ao prestador');
});
