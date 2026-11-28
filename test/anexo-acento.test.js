const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { filePath, hotelFolder } = require('../assets/catalog');
const { storeAttachments } = require('../server/operations');

// Migração 41: o Storage recusa chave com acento ("InvalidKey"), então a pasta do anexo é o nome
// do condomínio sem acento. Mesma montagem do banco de test/base-tecnica.test.js.
const dir = path.join(__dirname, '..', 'supabase', 'migrations');
const db = new PGlite();
const ids = {
  master: '11111111-1111-4111-8111-111111111111',
  embare: '22222222-2222-4222-8222-222222222222',
  unlimited: '33333333-3333-4333-8333-333333333333',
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
// Simula o objeto já gravado no Storage (o envio real é feito pelo servidor).
const upload = async (owner, folder) => {
  const name = `${owner}/${folder}/${randomUUID()}`;
  await asOwner();
  await db.query("insert into storage.objects(bucket_id,name) values('book-attachments',$1)", [
    name,
  ]);
  return name;
};
// Lê o objeto pelas políticas de storage.objects, como o Storage faz para quem baixa.
const visible = async (name) =>
  (await rows('select name from storage.objects where name=$1', [name])).length === 1;
const card = (id, hotel, apartamento, file) => ({
  id,
  hotel,
  apartamento,
  titulo: 'Troca do chuveiro',
  status: 'Aberta',
  anexos: [{ nome: 'foto.png', dados: '/api/files/' + file }],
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
  for (const [id, name, master, tabs, hotels] of [
    [ids.master, 'Mestre', true, ['os', 'onboarding', 'danos'], []],
    [ids.embare, 'Equipe Embaré', false, ['os', 'danos'], ['Embaré']],
    [ids.unlimited, 'Equipe Unlimited', false, ['os', 'danos'], ['Unlimited']],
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
  await db.query(
    "insert into public.book_condominiums(name) values('Tarumã'),('Casa Boracéia') on conflict do nothing",
  );
});
after(() => db.close());

test('pasta do anexo: a regra da tela/servidor e a do banco dão o mesmo resultado', async () => {
  const expected = {
    Embaré: 'Embare',
    Xangô: 'Xango',
    Tarumã: 'Taruma',
    'Casa Boracéia': 'Casa Boraceia',
    'Lume Alto da Boa Vista': 'Lume Alto da Boa Vista',
    Unlimited: 'Unlimited',
  };
  const id = randomUUID();
  for (const [name, folder] of Object.entries(expected)) {
    assert.equal(hotelFolder(name), folder, name);
    assert.equal(await rpc('public.book_hotel_folder($1)', [name]), folder, name);
    // Só caracteres que o Storage aceita (mesma validação do Supabase Storage).
    assert.match(folder, /^(\w|\/|!|-|\.|\*|'|\(|\)| |&|\$|@|=|;|:|\+|,|\?)*$/);
    assert.equal(filePath(`${id}/${folder}/${id}`), true, folder);
    assert.equal(await rpc('public.book_hotel_from_folder($1)', [folder]), name, folder);
  }
  // Caractere sem versão sem acento vira "_" nos dois lados.
  assert.equal(hotelFolder('Ærø'), '_r_');
  assert.equal(await rpc("public.book_hotel_folder('Ærø')"), '_r_');
  assert.equal(await rpc("public.book_hotel_from_folder('Embaré')"), null);
  assert.equal(await rpc("public.book_hotel_from_folder('Inexistente')"), null);

  // O servidor monta o caminho com a pasta sem acento.
  const png =
    'data:image/png;base64,' + Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]).toString('base64');
  const uploads = [];
  const [saved] = await storeAttachments(
    [{ data: { hotel: 'Embaré', anexoData: png } }],
    { id },
    async (...args) => uploads.push(args),
  );
  assert.match(saved.data.anexoData, new RegExp(`^/api/files/${id}/Embare/[a-f0-9-]{36}$`));
  assert.equal(uploads[0][0], saved.data.anexoData.slice('/api/files/'.length));
  assert.equal(filePath(uploads[0][0]), true);
});

test('dois condomínios não podem cair na mesma pasta', async () => {
  await asOwner();
  assert.equal((await rows("select 1 from public.book_condominiums where name='Xangô'")).length, 1);
  await rejects(db.query("insert into public.book_condominiums(name) values('Xango')"), '23505');
  await actor(ids.master);
  await rejects(
    db.query("select public.book_catalog_add('condominium','Embare',array['101'])"),
    '23505',
  );
  // Condomínio novo com acento e pasta própria continua entrando.
  await asOwner();
  await db.query("insert into public.book_condominiums(name) values('Pérola')");
  assert.equal(await rpc("public.book_hotel_from_folder('Perola')"), 'Pérola');
});

test('card do Embaré com anexo na pasta sem acento: grava e lê quem tem acesso; outro condomínio não', async () => {
  // Envio pelo Storage: quem tem o Embaré envia na pasta Embare; quem não tem é barrado.
  await actor(ids.unlimited);
  await rejects(
    db.query("insert into storage.objects(bucket_id,name) values('book-attachments',$1)", [
      `${ids.unlimited}/Embare/${randomUUID()}`,
    ]),
    '42501',
  );
  await actor(ids.embare);
  const sent = `${ids.embare}/Embare/${randomUUID()}`;
  await db.query("insert into storage.objects(bucket_id,name) values('book-attachments',$1)", [
    sent,
  ]);
  assert.equal(await visible(sent), true);

  const file = await upload(ids.embare, 'Embare');
  await actor(ids.embare);
  await commit('ordensServico', 7001, card(7001, 'Embaré', '904', file));
  const [record] = await rows(
    "select data from public.book_records where collection='ordensServico' and id='7001'",
  );
  assert.equal(record.data.anexos[0].dados, '/api/files/' + file);
  assert.equal(await rpc('public.book_can_read_file($1)', [file]), true);
  assert.equal(await visible(file), true);

  // Anexo de outro condomínio não entra no card do Embaré.
  const other = await upload(ids.embare, 'Unlimited');
  await actor(ids.embare);
  await rejects(commit('ordensServico', 7002, card(7002, 'Embaré', '904', other)), '42501');

  // Sem acesso ao Embaré não lê o arquivo nem pela função nem pelo Storage.
  await actor(ids.unlimited);
  assert.equal(await rpc('public.book_can_read_file($1)', [file]), false);
  assert.equal(await visible(file), false);
  await rejects(commit('ordensServico', 7003, card(7003, 'Embaré', '904', file)), '42501');

  // O mestre lê. Mesmo ele não grava no card do Embaré um anexo da pasta de outro condomínio.
  await actor(ids.master);
  assert.equal(await rpc('public.book_can_read_file($1)', [file]), true);
  assert.equal(await visible(file), true);
  const masterOther = await upload(ids.master, 'Unlimited');
  await actor(ids.master);
  await rejects(
    commit('ordensServico', 7004, card(7004, 'Embaré', '904', masterOther)),
    '22023',
    /Anexo inexistente ou sem acesso/,
  );

  // Print da aprovação do proprietário na pasta sem acento vale para o card do Embaré.
  await actor(ids.embare);
  const print = await upload(ids.embare, 'Embare');
  const wrong = await upload(ids.embare, 'Unlimited');
  await actor(ids.embare);
  const mark = (ref) =>
    rpc("public.book_owner_approval_mark('7001',0,'150.00',$1,'print.png')", ['/api/files/' + ref]);
  await rejects(mark(wrong), '22023');
  assert.equal((await mark(print)).hotel, 'Embaré');
});

test('processo (quebra) do Embaré aceita anexo na pasta sem acento', async () => {
  await asOwner();
  const phase = (await rpc("public.book_process_phases('danos')"))[0];
  const file = await upload(ids.embare, 'Embare');
  const wrong = await upload(ids.embare, 'Unlimited');
  const save = (id, ref) =>
    db.query("select public.book_process_save($1,'danos',0,'Embaré','904',$2,$3::jsonb)", [
      id,
      phase,
      JSON.stringify({
        titulo: 'Toalha manchada',
        observacoes: '',
        prioridade: 'Normal',
        checks: {},
        anexos: [{ nome: 'foto.png', dados: '/api/files/' + ref }],
        item: 'Toalha',
        quantidade: '1',
        origem: 'Vistoria',
      }),
    ]);
  await actor(ids.embare);
  await rejects(save(randomUUID(), wrong), '42501', /Anexo/);
  const id = randomUUID();
  await save(id, file);
  assert.equal(
    (await rows('select hotel from public.book_processes where id=$1', [id]))[0].hotel,
    'Embaré',
  );
});

test('Unlimited com o caminho de sempre continua funcionando', async () => {
  const file = await upload(ids.unlimited, 'Unlimited');
  assert.equal(await rpc('public.book_hotel_folder($1)', ['Unlimited']), 'Unlimited');
  await actor(ids.unlimited);
  await commit('ordensServico', 7101, card(7101, 'Unlimited', '1111', file));
  assert.equal(await rpc('public.book_can_read_file($1)', [file]), true);
  assert.equal(await visible(file), true);
  assert.equal(await rpc('public.book_catalog_file_valid($1)', ['/api/files/' + file]), true);
  await actor(ids.embare);
  assert.equal(await rpc('public.book_can_read_file($1)', [file]), false);
  assert.equal(await visible(file), false);
});
