const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const {
  validateBoardFilters,
  validateInspectionTask,
  validateInspectionMove,
} = require('../server/processes');
const { validateCollaboration } = require('../server/collaboration');
const { createSupabaseApp } = require('../server/supabase-app');

// Rotas dos quadros (migração 46): leitura por fase, vistoria como tarefa e comentários no card.
const uuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const tarefa = (extra = {}) => ({
  id: uuid,
  version: 0,
  data: {
    titulo: 'Vistoria trimestral',
    tipo: 'Completa',
    hotel: 'Unlimited',
    apartamento: '618',
    prazo: '2026-12-05',
    responsavel: 'Manutenção',
    observacoes: '',
    ...extra,
  },
});

test('filtros do quadro: só busca, fase do processo, condomínio, urgência e vencidos', () => {
  assert.deepEqual(validateBoardFilters('chamados', '{}'), {});
  assert.deepEqual(
    validateBoardFilters(
      'chamados',
      JSON.stringify({
        search: ' Torneira ',
        phase: 'Em análise',
        urgency: ['Urgente', 'Urgente'],
      }),
    ),
    { search: 'Torneira', phase: 'Em análise', urgency: ['Urgente'] },
  );
  assert.deepEqual(validateBoardFilters('vistorias', { late: true, phase: 'Fazendo' }), {
    late: true,
    phase: 'Fazendo',
  });
  for (const [processo, filtros] of [
    ['reservas', {}],
    ['__proto__', {}],
    ['chamados', { phase: 'Aberto' }],
    ['danos', { phase: 'Novo' }],
    ['feedbacks', { urgency: ['Média'] }],
    ['feedbacks', { urgency: 'Alta' }],
    ['vistorias', { late: 'sim' }],
    ['chamados', { assignee: uuid }],
    ['chamados', { search: 'x'.repeat(201) }],
    ['chamados', '{nao é json'],
  ])
    assert.throws(
      () => validateBoardFilters(processo, filtros),
      (e) => e.status === 400,
    );
});

test('vistoria como tarefa: tipo, prazo e responsável da lista fixa; fase só das três', () => {
  assert.equal(validateInspectionTask(tarefa()).data.responsavel, 'Manutenção');
  for (const errado of [
    { responsavel: 'Rafael' },
    { tipo: 'Rápida' },
    { prazo: '2026-02-30' },
    { titulo: ' ' },
    { extra: 'x' },
    { apartamento: 618 },
  ])
    assert.throws(
      () => validateInspectionTask(tarefa(errado)),
      (e) => e.status === 400,
    );
  assert.deepEqual(validateInspectionMove({ id: uuid, version: 2, phase: 'Fazendo' }), {
    id: uuid,
    version: 2,
    phase: 'Fazendo',
    inspection: null,
  });
  assert.equal(
    validateInspectionMove({ id: uuid, version: 2, phase: 'Concluído', inspection: '1795' })
      .inspection,
    '1795',
  );
  for (const errado of [
    { id: uuid, version: 0, phase: 'Fazendo' },
    { id: uuid, version: 1, phase: 'Arquivado' },
    { id: uuid, version: 1, phase: 'Concluído', inspection: 'abc' },
    { id: 'x', version: 1, phase: 'Fazendo' },
  ])
    assert.throws(
      () => validateInspectionMove(errado),
      (e) => e.status === 400,
    );
});

test('feedback aceita Categoria e Origem das listas; o Grau continua obrigatório', () => {
  const feedback = (extra = {}) => ({
    id: uuid,
    version: 0,
    data: {
      assunto: 'Ar fraco',
      hotel: 'Unlimited',
      apartamento: '618',
      grau: 'Crítico',
      observacoes: '',
      anexos: [],
      ...extra,
    },
  });
  const valid = validateCollaboration(
    'feedbacks',
    feedback({ categoria: 'Elogio', origem: 'Airbnb' }),
  );
  assert.equal(valid.data.categoria, 'Elogio');
  assert.equal(valid.data.origem, 'Airbnb');
  assert.equal('categoria' in validateCollaboration('feedbacks', feedback()).data, false);
  for (const errado of [{ categoria: 'Crítico' }, { origem: 'Telefone' }, { grau: 'Elogio' }])
    assert.throws(
      () => validateCollaboration('feedbacks', feedback(errado)),
      (e) => e.status === 400,
    );
});

test('rotas dos quadros: aba de cada processo, uma página por fase e comentário no card', async (t) => {
  const pages = [],
    tasks = [],
    moves = [],
    comments = [];
  let tabs = ['chamados', 'vistorias'];
  const provider = {
    async login() {
      return { access_token: 'token' };
    },
    async profile() {
      return { id: uuid, funcao: 'adm', tabs };
    },
    async access() {
      return [{ hotel: 'Unlimited' }];
    },
    async boardPage(token, process, offset, filters) {
      pages.push({ process, offset, filters });
      return { rows: [{ id: '1', phase: filters.phase || 'Novo' }], total: 1 };
    },
    async saveInspectionTask(token, input) {
      tasks.push(input);
      return { id: input.id, version: 1 };
    },
    async moveInspectionTask(token, input) {
      moves.push(input);
      return { id: input.id, version: input.version + 1 };
    },
    async flowComment(token, input) {
      comments.push(input);
    },
    async flowDetails(token, source, id) {
      return { record: null, events: [], source, id };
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
  const get = (url) => fetch(base + url, { headers: { Cookie: cookie } });
  const post = (url, data) =>
    fetch(base + url, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  const board = await get(
    '/api/processes/board?process=chamados&filters=' +
      encodeURIComponent(JSON.stringify({ search: 'Torneira' })),
  );
  assert.equal(board.status, 200);
  const body = await board.json();
  assert.deepEqual(Object.keys(body.phases), ['Novo', 'Em análise', 'Virou card', 'Fechado']);
  assert.deepEqual(
    pages.map((p) => p.filters.phase),
    ['Novo', 'Em análise', 'Virou card', 'Fechado'],
  );
  // Com fase no filtro, só aquela fase vai ao banco; as outras voltam como "fora do filtro".
  pages.length = 0;
  const one = await (
    await get(
      '/api/processes/board?process=chamados&filters=' +
        encodeURIComponent(JSON.stringify({ phase: 'Fechado' })),
    )
  ).json();
  assert.equal(pages.length, 1);
  assert.equal(one.phases.Novo, null);
  assert.equal(
    (await get('/api/processes/page?process=vistorias&offset=50&filters=%7B%7D')).status,
    200,
  );
  assert.equal(pages.at(-1).offset, 50);
  // Sem a aba, sem quadro; filtro e página inválidos são recusados.
  assert.equal((await get('/api/processes/board?process=danos')).status, 403);
  assert.equal((await get('/api/processes/board?process=feedbacks')).status, 403);
  assert.equal(
    (await get('/api/processes/board?process=chamados&filters=%7B%22x%22%3A1%7D')).status,
    400,
  );
  assert.equal((await get('/api/processes/page?process=chamados&offset=-1')).status, 400);
  // Vistoria como tarefa: só condomínio liberado para a pessoa.
  assert.equal((await post('/api/inspection-tasks', tarefa())).status, 200);
  const outro = await post('/api/inspection-tasks', tarefa({ hotel: 'Housi', apartamento: '1' }));
  assert.equal(outro.status, 403, JSON.stringify(await outro.json()));
  assert.equal((await post('/api/inspection-tasks', tarefa({ responsavel: 'Eu' }))).status, 400);
  assert.equal(tasks.length, 1);
  assert.equal(
    (await post('/api/inspection-tasks/move', { id: uuid, version: 1, phase: 'Fazendo' })).status,
    200,
  );
  assert.deepEqual(moves, [{ id: uuid, version: 1, phase: 'Fazendo', inspection: null }]);
  // Comentário no card de chamado (id numérico) e de tarefa de vistoria (uuid).
  assert.equal(
    (await post('/api/processes/comment', { source: 'chamados', id: '101', body: 'Vou ver' }))
      .status,
    200,
  );
  assert.equal(
    (
      await post('/api/processes/comment', {
        source: 'inspectionTasks',
        id: uuid,
        body: 'Levar escada',
      })
    ).status,
    200,
  );
  assert.equal(
    (await post('/api/processes/comment', { source: 'chamados', id: uuid, body: 'x' })).status,
    400,
  );
  assert.equal((await get('/api/processes/flow?source=chamados&id=101')).status, 200);
  assert.deepEqual(
    comments.map((c) => c.source),
    ['chamados', 'inspectionTasks'],
  );
  // Sem a aba Vistorias: nem tarefa nem comentário na tarefa.
  tabs = ['chamados'];
  const login2 = await fetch(base + '/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login: 'test@example.com', senha: 'test' }),
  });
  const cookie2 = login2.headers.get('set-cookie').split(';')[0];
  const post2 = (url, data) =>
    fetch(base + url, {
      method: 'POST',
      headers: { Cookie: cookie2, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  assert.equal((await post2('/api/inspection-tasks', tarefa())).status, 403);
  assert.equal(
    (await post2('/api/processes/comment', { source: 'inspectionTasks', id: uuid, body: 'x' }))
      .status,
    403,
  );
});
