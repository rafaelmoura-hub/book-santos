const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

// Migração 45 (pacote P7, Equipe): usuário pausado, setor com vários condomínios e a leitura da
// tela de Setores. O banco recebe as migrações até a 44, ganha dados como os de produção
// (Rafael e André no Administrativo, Liliana na Supervisão) e só então recebe a 45, duas vezes,
// para provar que ela não muda nem apaga o que já existia.
const dir = path.join(__dirname, '..', 'supabase', 'migrations');
const db = new PGlite();
const ids = {
  master: '11111111-1111-4111-8111-111111111111',
  rafael: '22222222-2222-4222-8222-222222222222',
  andre: '33333333-3333-4333-8333-333333333333',
  liliana: '44444444-4444-4444-8444-444444444444',
  equipeUnique: '55555555-5555-4555-8555-555555555555',
  governanca: '66666666-6666-4666-8666-666666666666',
  cliente: '77777777-7777-4777-8777-777777777777',
  clienteUnique: '88888888-8888-4888-8888-888888888888',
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
const sectorId = async (name) => {
  await asOwner();
  return (await rows('select id from public.book_sectors where name=$1', [name]))[0].id;
};
const version = async (table, id) => {
  await asOwner();
  return Number((await rows(`select version from public.${table} where id=$1`, [id]))[0].version);
};
const overview = () => rpc('public.book_sectors_overview()');
const edit = (sector, v, name, kind, hotels) =>
  rpc('public.book_sector_edit($1,$2,$3,$4,$5)', [sector, v, name, kind, hotels]);
let before45;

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
  const apply = async (list) => {
    for (const file of list) {
      const sql = readFileSync(path.join(dir, file), 'utf8');
      await db.exec(sql);
      await db.exec(sql);
    }
  };
  const split = files.findIndex((f) => f >= '202611280045');
  assert.ok(split > 0, 'migração 45 ausente');
  await apply(files.slice(0, split));
  const staff = ['chamados', 'chat', 'os', 'vistorias', 'condominios'];
  for (const [id, name, role, master, tabs, hotels] of [
    [ids.master, 'Mestre', 'adm', true, staff, []],
    [ids.rafael, 'Rafael', 'adm', false, staff, ['Unlimited', 'Lume Alto da Boa Vista']],
    [ids.andre, 'André', 'adm', false, staff, ['Unlimited']],
    [ids.liliana, 'Liliana', 'adm', false, staff, ['Unlimited']],
    [ids.equipeUnique, 'Equipe Unique', 'adm', false, ['os'], ['Unique Residence']],
    [ids.governanca, 'Governança Unlimited', 'cliente', false, [], ['Unlimited']],
    [ids.cliente, 'Cliente Unlimited', 'cliente', false, [], ['Unlimited']],
    [ids.clienteUnique, 'Cliente Unique', 'cliente', false, [], ['Unique Residence']],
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
  // Como no banco real: Rafael e André no Administrativo, Liliana na Supervisão e a governança
  // do Unlimited com o login do condomínio.
  await actor(ids.master);
  await db.query('select public.book_sector_member($1,$2,true)', [
    await sectorId('Administrativo'),
    ids.rafael,
  ]);
  await actor(ids.master);
  await db.query('select public.book_sector_member($1,$2,true)', [
    await sectorId('Administrativo'),
    ids.andre,
  ]);
  await actor(ids.master);
  await db.query('select public.book_sector_member($1,$2,true)', [
    await sectorId('Supervisão'),
    ids.liliana,
  ]);
  await actor(ids.master);
  const gov = await rpc(
    "public.book_sector_save(null,0,'Governança Unlimited','governanca','Unlimited')",
  );
  await db.query('select public.book_sector_member($1,$2,true)', [gov.id, ids.governanca]);
  await asOwner();
  const snapshot = async () => ({
    profiles: await rows(
      'select id,nome,login,funcao,mestre,tabs,version from public.book_profiles order by id',
    ),
    sectors: await rows('select * from public.book_sectors order by id'),
    members: await rows('select * from public.book_sector_members order by sector_id,user_id'),
    audit: await rows('select * from public.book_sector_audit order by id'),
    userAudit: await rows('select * from public.book_user_audit order by id'),
  });
  before45 = await snapshot();
  await apply(files.slice(split));
  await asOwner();
  assert.deepEqual(await snapshot(), before45, 'a 45 mudou dado existente');
});
after(() => db.close());

test('a 45 só acrescenta: coluna nula, tabela com RLS e funções security definer sem anon', async () => {
  await asOwner();
  assert.deepEqual(
    (await rows('select count(*)::int n from public.book_profiles where paused_at is not null'))[0]
      .n,
    0,
  );
  assert.equal(
    (
      await rows(
        "select relrowsecurity r from pg_class where oid='public.book_sector_hotels'::regclass",
      )
    )[0].r,
    true,
  );
  for (const fn of [
    'public.book_user_pause(uuid,bigint,boolean)',
    'public.book_sectors_overview()',
    'public.book_sector_edit(uuid,bigint,text,text,text[])',
  ]) {
    const [info] = await rows(
      `select prosecdef,proconfig,has_function_privilege('anon',$1::regprocedure,'execute') anon,has_function_privilege('authenticated',$1::regprocedure,'execute') auth from pg_proc where oid=$1::regprocedure`,
      [fn],
    );
    assert.equal(info.prosecdef, true, fn);
    assert.deepEqual(info.proconfig, ['search_path=""'], fn);
    assert.equal(info.anon, false, fn);
    assert.equal(info.auth, true, fn);
  }
  // Sem escrita direta: tudo passa pelas funções.
  const grants = await rows(
    "select grantee,privilege_type from information_schema.role_table_grants where table_schema='public' and table_name='book_sector_hotels' order by 1,2",
  );
  assert.deepEqual(
    grants.filter((g) => ['anon', 'authenticated', 'PUBLIC'].includes(g.grantee)),
    [{ grantee: 'authenticated', privilege_type: 'SELECT' }],
  );
  // As funções da 41 continuam as mesmas (a 45 não redefine nenhuma).
  const sql = readFileSync(path.join(dir, '202611280045_team_sectors.sql'), 'utf8');
  for (const name of [
    'book_catalog_file_valid',
    'book_validate_record',
    'book_can_read_file_v12',
    'book_save_feedback',
    'book_process_save',
    'book_owner_approval_mark',
    'book_sector_save',
    'book_sector_member',
    'book_manage_user',
    'book_registered_files',
    'book_upload_files',
    'book_read_files',
  ])
    assert.ok(
      !new RegExp('(function|policy)\\s+(public\\.)?' + name + '\\b', 'i').test(sql),
      'a 45 não pode redefinir ' + name,
    );
  assert.ok(!/\bdrop\s+(table|column|function)\b/i.test(sql));
});

test('tela de Setores: mestre e administradores leem; cliente e governança não', async () => {
  await actor(ids.master);
  const data = await overview();
  const by = Object.fromEntries(data.sectors.map((s) => [s.name, s]));
  assert.deepEqual(
    data.sectors.map((s) => s.name),
    ['Administrativo', 'Supervisão', 'Manutenção', 'Governança Unlimited', 'Central de reservas'],
  );
  assert.deepEqual(
    by.Administrativo.members.map((m) => m.nome),
    ['André', 'Rafael'],
  );
  assert.deepEqual(
    by['Supervisão'].members.map((m) => m.nome),
    ['Liliana'],
  );
  assert.equal(by['Governança Unlimited'].hotel, 'Unlimited');
  assert.deepEqual(by['Manutenção'].hotels, []);
  // O mestre vê todas as contas; o administrador do Unlimited não vê o cliente do Unique.
  assert.ok(data.people.some((p) => p.id === ids.clienteUnique));
  await actor(ids.rafael);
  const rafael = await overview();
  assert.equal(rafael.sectors.length, 5);
  assert.ok(!rafael.people.some((p) => p.id === ids.clienteUnique));
  assert.ok(
    rafael.people.some((p) => p.id === ids.equipeUnique),
    'equipe aparece toda',
  );
  assert.deepEqual(rafael.people.find((p) => p.id === ids.equipeUnique).hotels, []);
  assert.deepEqual(rafael.condominiums, ['Lume Alto da Boa Vista', 'Unlimited']);
  for (const who of [ids.cliente, ids.governanca]) {
    await actor(who);
    await rejects(overview(), '42501');
  }
});

test('setor com vários condomínios: cria, troca e respeita o acesso de quem mexe', async () => {
  await actor(ids.master);
  const created = await edit(null, 0, 'Limpeza', 'outro', [
    'Unlimited',
    'Lume Alto da Boa Vista',
    'Unlimited',
  ]);
  assert.deepEqual(created.hotels, ['Lume Alto da Boa Vista', 'Unlimited']);
  assert.equal(Number(created.version), 1);
  // Rafael (Unlimited e Lume) tira o Lume e renomeia; a versão sobe uma vez.
  await actor(ids.rafael);
  const renamed = await edit(created.id, 1, 'Limpeza e enxoval', null, ['Unlimited']);
  assert.equal(renamed.name, 'Limpeza e enxoval');
  assert.deepEqual(renamed.hotels, ['Unlimited']);
  assert.equal(Number(renamed.version), 2);
  // Versão antiga: recusa sem mexer.
  await rejects(edit(created.id, 1, 'Outro nome', null, []), 'PT409');
  // Sem acesso ao Unique Residence: não põe nem tira.
  await rejects(
    edit(created.id, 2, 'Limpeza e enxoval', null, ['Unlimited', 'Unique Residence']),
    '42501',
  );
  await actor(ids.master);
  await edit(created.id, 2, 'Limpeza e enxoval', null, ['Unlimited', 'Unique Residence']);
  await actor(ids.rafael);
  await rejects(edit(created.id, 3, 'Limpeza e enxoval', null, ['Unlimited']), '42501');
  // Sem lista de condomínios: só renomeia e mantém os condomínios.
  const kept = await edit(created.id, 3, 'Limpeza', null, null);
  assert.deepEqual(kept.hotels, ['Unique Residence', 'Unlimited']);
  // Lista vazia = Todos.
  await actor(ids.master);
  assert.deepEqual((await edit(created.id, 4, 'Limpeza', null, [])).hotels, []);
  // Condomínio que não existe, nome repetido e governança com dois condomínios.
  await rejects(edit(null, 0, 'Setor X', 'outro', ['Não existe']), '22023');
  await rejects(edit(null, 0, 'administrativo', 'outro', []), 'PT409');
  await rejects(
    edit(null, 0, 'Governança Lume', 'governanca', ['Unlimited', 'Lume Alto da Boa Vista']),
    '22023',
  );
  const gov = await edit(null, 0, 'Governança Lume', 'governanca', ['Lume Alto da Boa Vista']);
  assert.equal(gov.hotel, 'Lume Alto da Boa Vista');
  await rejects(edit(gov.id, 1, 'Governança Lume', null, ['Unlimited']), '22023');
  // Cliente, governança e equipe sem acesso não organizam setores.
  for (const who of [ids.cliente, ids.governanca]) {
    await actor(who);
    await rejects(edit(null, 0, 'Invasor', 'outro', []), '42501');
    await rejects(edit(created.id, 5, 'Invasor', null, []), '42501');
  }
  await asOwner();
  const audit = await rows(
    "select action from public.book_sector_audit where sector_id=$1 and action='condomínios alterados'",
    [created.id],
  );
  assert.equal(audit.length, 4);
});

test('membros: pôr e tirar pessoas, e só quem é do setor lê os condomínios dele', async () => {
  await actor(ids.master);
  const central = await sectorId('Central de reservas');
  await actor(ids.master);
  const v = await version('book_sectors', central);
  await actor(ids.master);
  await edit(central, v, 'Central de reservas', null, ['Unlimited']);
  await db.query('select public.book_sector_member($1,$2,true)', [central, ids.cliente]);
  // O cliente do setor lê os condomínios do próprio setor e nada mais.
  await actor(ids.cliente);
  const visible = await rows('select sector_id,hotel from public.book_sector_hotels');
  assert.deepEqual(visible, [{ sector_id: central, hotel: 'Unlimited' }]);
  await actor(ids.clienteUnique);
  assert.deepEqual(await rows('select * from public.book_sector_hotels'), []);
  // Ninguém grava direto na tabela nova.
  for (const who of [ids.master, ids.rafael, ids.cliente]) {
    await actor(who);
    await rejects(
      db.query('insert into public.book_sector_hotels(sector_id,hotel) values($1,$2)', [
        central,
        'Unlimited',
      ]),
      '42501',
    );
    await rejects(db.query('delete from public.book_sector_hotels'), '42501');
  }
  // A governança e o cliente não põem pessoas em setores (regra da 30, usada pela tela).
  for (const who of [ids.governanca, ids.cliente]) {
    await actor(who);
    await rejects(
      db.query('select public.book_sector_member($1,$2,true)', [
        await sectorId('Administrativo'),
        who,
      ]),
      '42501',
    );
  }
  await actor(ids.rafael);
  await db.query('select public.book_sector_member($1,$2,false)', [central, ids.cliente]);
  await actor(ids.master);
  const data = await overview();
  assert.deepEqual(data.sectors.find((s) => s.id === central).members, []);
});

test('pausa: só o mestre pausa e reativa, com versão e auditoria; o mestre está protegido', async () => {
  const pause = (target, v, on) => rpc('public.book_user_pause($1,$2,$3)', [target, v, on]);
  const v1 = await version('book_profiles', ids.andre);
  for (const who of [ids.rafael, ids.cliente, ids.governanca]) {
    await actor(who);
    await rejects(pause(ids.andre, v1, true), '42501');
  }
  await actor(ids.master);
  await rejects(pause(ids.master, await version('book_profiles', ids.master), true), '42501');
  await actor(ids.master);
  await rejects(pause(ids.andre, v1 + 5, true), 'PT409');
  const paused = await pause(ids.andre, v1, true);
  assert.equal(paused.changed, true);
  assert.equal(Number(paused.version), v1 + 1);
  assert.ok(paused.paused_at);
  // Pausar de novo não muda nada.
  assert.equal((await pause(ids.andre, v1 + 1, true)).changed, false);
  // A pausa aparece na tela de Setores e o André continua no Administrativo (a conta fica).
  const andre = (await overview()).sectors
    .find((s) => s.name === 'Administrativo')
    .members.find((m) => m.id === ids.andre);
  assert.equal(andre.paused, true);
  // O próprio André lê a pausa no perfil (o servidor recusa a sessão com isso).
  await actor(ids.andre);
  const [own] = await rows('select paused_at from public.book_profiles where id=$1', [ids.andre]);
  assert.ok(own.paused_at);
  await rejects(
    db.query('update public.book_profiles set paused_at=null where id=$1', [ids.andre]),
    '42501',
  );
  await actor(ids.master);
  const back = await pause(ids.andre, v1 + 1, false);
  assert.equal(back.paused_at, null);
  await asOwner();
  assert.equal(
    (await rows('select count(*)::int n from auth.users where id=$1', [ids.andre]))[0].n,
    1,
    'a conta do Supabase continua',
  );
  const audit = await rows(
    'select old_data,new_data from public.book_user_audit where user_id=$1 order by id',
    [ids.andre],
  );
  assert.equal(audit.length, 2);
  assert.equal(audit[0].old_data.paused_at, null);
  assert.ok(audit[0].new_data.paused_at);
  // Editar permissões depois da pausa continua funcionando com a versão nova.
  await actor(ids.master);
  await db.query('select public.book_manage_user($1,$2,$3,$4,$5,$6)', [
    ids.andre,
    'André',
    'adm',
    ['Unlimited'],
    v1 + 2,
    ['os'],
  ]);
});
