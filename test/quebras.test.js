const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { readFileSync, readdirSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { definitions } = require('../assets/processes');
const { validateProcess, DAMAGE_PHOTO_MESSAGE } = require('../server/processes');
const { createSupabaseApp } = require('../server/supabase-app');

// Quebras do Pipefy = processo "danos" (Danos e reposições) do BOOK TASK.
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const png =
  'data:image/png;base64,' + Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]).toString('base64');
const pdf = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4').toString('base64');
const damage = (anexos = [], version = 0, extra = {}) => ({
  id,
  kind: 'danos',
  version,
  phase: 'Comunicação',
  hotel: 'Unlimited',
  apartment: '618',
  data: {
    titulo: 'Taça quebrada',
    observacoes: 'Informada pela governança',
    prioridade: 'Normal',
    responsavel: null,
    prazo: '',
    anexos,
    checks: {},
    item: 'Taça',
    quantidade: '1',
    origem: 'Governança',
    ...extra,
  },
});

test('quebra nova exige foto do item; registro antigo sem foto continua editável', () => {
  const photoError = (e) => e.status === 400 && e.message === DAMAGE_PHOTO_MESSAGE;
  assert.throws(() => validateProcess(damage([])), photoError);
  assert.throws(() => validateProcess(damage([{ nome: 'orcamento.pdf', dados: pdf }])), photoError);
  assert.equal(validateProcess(damage([{ nome: 'taca.png', dados: png }])).kind, 'danos');
  assert.equal(
    validateProcess(
      damage([
        { nome: 'orcamento.pdf', dados: pdf },
        { nome: 'taca.png', dados: png },
      ]),
    ).data.anexos.length,
    2,
  );
  // Edição de quebra que já existe (versão 1 ou mais) não exige foto.
  assert.equal(validateProcess(damage([], 1)).version, 1);
  assert.equal(validateProcess(damage([], 7)).version, 7);
  // A regra vale só para quebras: os outros processos seguem sem foto obrigatória.
  const plan = {
    id,
    kind: 'desempenho',
    version: 0,
    phase: 'Avaliação',
    hotel: null,
    apartment: null,
    data: {
      titulo: 'Plano',
      observacoes: '',
      prioridade: 'Normal',
      responsavel: null,
      prazo: '',
      anexos: [],
      checks: {},
      funcionario: id,
      inicio: '2026-10-01',
      fim: '2026-10-28',
    },
  };
  assert.equal(validateProcess(plan).kind, 'desempenho');
});

test('quebras pela API: foto na criação, edição sem foto e serviço vinculado', async (t) => {
  const saved = [],
    uploads = [],
    services = [];
  const provider = {
    async login() {
      return { access_token: 'token' };
    },
    async profile() {
      return { id, funcao: 'adm', tabs: ['danos', 'os'] };
    },
    async access() {
      return [{ hotel: 'Unlimited' }];
    },
    async saveProcess(token, input) {
      saved.push(input);
    },
    async upload(token, name, bytes, type) {
      uploads.push({ name, type });
    },
    async removeFiles() {},
    async processService(token, input) {
      services.push(input);
      return input.recordId;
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
  const post = (url, data) =>
    fetch(base + url, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  const missing = await post('/api/processes', damage([]));
  assert.equal(missing.status, 400);
  assert.match(JSON.stringify(await missing.json()), /foto do item danificado/);
  assert.equal(saved.length, 0);
  assert.equal(uploads.length, 0);
  assert.equal(
    (await post('/api/processes', damage([{ nome: 'taca.png', dados: png }]))).status,
    200,
  );
  assert.equal(saved.length, 1);
  assert.deepEqual(
    uploads.map((u) => u.type),
    ['image/png'],
  );
  assert.match(saved[0].data.anexos[0].dados, /^\/api\/files\//);
  // Quebra antiga (importada sem foto) segue editável.
  assert.equal((await post('/api/processes', damage([], 1, { cobrar: 'Sim' }))).status, 200);
  assert.equal(saved.length, 2);
  const linked = await post('/api/processes/service', {
    source: 'process',
    id,
    version: 2,
    recordId: '777001',
  });
  assert.equal(linked.status, 200);
  assert.deepEqual(await linked.json(), { id: '777001' });
  assert.deepEqual(services, [{ source: 'process', id, version: 2, recordId: '777001' }]);
});

// Banco local com as migrações até a 29 (as da 30 em diante estão em preparação).
const db = new PGlite();
const master = '11111111-1111-4111-8111-111111111111';
const actor = async (who) => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [who]);
  await db.exec('set role authenticated');
};
const save = (processId, phase, document, version = 0) =>
  db.query("select public.book_process_save($1,'danos',$2,'Unlimited','618',$3,$4)", [
    processId,
    version,
    phase,
    document,
  ]);
const baseDocument = (extra = {}) => ({
  titulo: 'Taça quebrada',
  observacoes: 'Hóspede quebrou uma taça',
  prioridade: 'Normal',
  responsavel: null,
  prazo: '',
  anexos: [],
  checks: {},
  item: 'Taça',
  quantidade: '1',
  origem: 'Governança',
  ...extra,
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
  const dir = path.join(__dirname, '..', 'supabase', 'migrations');
  const files = readdirSync(dir)
    // Até a 29, mais a 37 (opções e card da quebra) e a 39 (opções do Pipefy em Quem informou).
    .filter(
      (f) =>
        f.endsWith('.sql') &&
        (f < '202611280030' || f.startsWith('202611280037') || f.startsWith('202611280039')),
    )
    .sort();
  // Mesma ordem do teste principal: a 22 (MFA) entra depois da 24.
  const mfa = files.splice(
    files.findIndex((f) => f.includes('_mfa')),
    1,
  )[0];
  files.splice(files.findIndex((f) => f.includes('_card_edit')) + 1, 0, mfa);
  for (const file of files) await db.exec(readFileSync(path.join(dir, file), 'utf8'));
  await db.query('insert into auth.users(id,email) values($1,$2)', [master, 'mestre@test.com']);
  await db.query(
    "insert into public.book_profiles(id,nome,login,funcao,mestre) values($1,'Mestre','mestre@test.com','adm',true)",
    [master],
  );
});
after(() => db.close());

test('banco aceita cada opção de "Quem informou" que a tela oferece', async () => {
  // Protege contra incluir opção só na tela: o banco (book_process_save) tem lista própria.
  await actor(master);
  const origem = definitions.danos.fields.find((f) => f.key === 'origem');
  assert.equal(origem.label, 'Quem informou');
  for (const option of ['Vistoria pós Check-out', 'Administração Condomínio', 'Prevenção'])
    assert.ok(origem.options.includes(option), option);
  for (const option of origem.options)
    await save(randomUUID(), 'Comunicação', baseDocument({ origem: option }));
  await assert.rejects(
    save(randomUUID(), 'Comunicação', baseDocument({ origem: 'Inventada' })),
    (e) => e.code === '22023',
  );
});

test('banco aceita cada situação da cobrança que a tela oferece, inclusive Pago e Pago pelo AirCover', async () => {
  await actor(master);
  const cobranca = definitions.danos.fields.find((f) => f.key === 'cobranca');
  assert.ok(cobranca.options.includes('Pago') && cobranca.options.includes('Pago pelo AirCover'));
  for (const option of cobranca.options)
    await save(randomUUID(), 'Comunicação', baseDocument({ cobranca: option }));
  await assert.rejects(
    save(randomUUID(), 'Comunicação', baseDocument({ cobranca: 'Inventada' })),
    (e) => e.code === '22023',
  );
});

test('quebra paga em reposição gera card de serviço vinculado com dados e fotos da quebra', async () => {
  await db.exec('reset role');
  const file = `${master}/Unlimited/${randomUUID()}`;
  await db.query("insert into storage.objects(bucket_id,name) values('book-attachments',$1)", [
    file,
  ]);
  await actor(master);
  const paid = randomUUID();
  const document = baseDocument({
    anexos: [{ nome: 'taca.png', dados: '/api/files/' + file }],
    hospede: 'Hóspede de teste',
    canal: 'Airbnb',
    codigo: 'RES-01',
    cobrar: 'Sim',
    cobranca: 'Pago',
    valor: '150.00',
  });
  await save(paid, 'Comunicação', document);
  await save(paid, 'Reposição', document, 1);
  const serviceId = (
    await db.query("select public.book_process_service('process',$1,2,'777001') id", [paid])
  ).rows[0].id;
  assert.equal(serviceId, '777001');
  const card = (
    await db.query(
      "select data,hotel from public.book_records where collection='ordensServico' and id='777001'",
    )
  ).rows[0];
  assert.equal(card.hotel, 'Unlimited');
  assert.equal(card.data.apartamento, '618');
  assert.equal(card.data.titulo, 'Taça quebrada');
  // Decisão V5A: a descrição começa com item, quantidade e valor do dano.
  assert.equal(
    card.data.descricao,
    'Item: ' +
      document.item +
      ' · Quantidade: ' +
      document.quantidade +
      ' · Valor do dano: R$ 150,00\nHóspede quebrou uma taça',
  );
  assert.equal(card.data.origem, 'danos');
  assert.equal(card.data.processId, paid);
  assert.equal(card.data.status, 'Aberta');
  assert.equal(card.data.prioridade, 'Normal');
  assert.deepEqual(card.data.anexos, document.anexos);
  // Os campos da quebra não viram campos do card: ficam só no texto da descrição.
  for (const key of ['item', 'quantidade', 'valor', 'cobrar', 'cobranca', 'hospede', 'codigo'])
    assert.equal(card.data[key], undefined, key);
  const process = (
    await db.query('select service_id,version from public.book_processes where id=$1', [paid])
  ).rows[0];
  assert.equal(process.service_id, '777001');
  assert.equal(Number(process.version), 3);
  // Repetir não cria outro card: devolve o mesmo vínculo.
  assert.equal(
    (await db.query("select public.book_process_service('process',$1,3,'777002') id", [paid]))
      .rows[0].id,
    '777001',
  );
  // O vínculo não depende de cobrança: quebra não cobrada também pode gerar serviço.
  const unpaid = randomUUID();
  await save(unpaid, 'Comunicação', baseDocument({ cobrar: 'Não' }));
  assert.equal(
    (await db.query("select public.book_process_service('process',$1,1,'777003') id", [unpaid]))
      .rows[0].id,
    '777003',
  );
  // Nada é gerado sozinho: quebra salva sem pedir o serviço fica sem card.
  const waiting = randomUUID();
  await save(waiting, 'Reposição', baseDocument({ cobrar: 'Sim', cobranca: 'Encerrada' }));
  assert.equal(
    (await db.query('select service_id from public.book_processes where id=$1', [waiting])).rows[0]
      .service_id,
    null,
  );
});
