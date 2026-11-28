const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

// Card de serviço aberto (migração 47): botão Apagar nos comentários da linha do tempo e as caixas
// da Conferência. Sem navegador: um DOM mínimo, só com o que adm/activity.js usa.
class Elemento {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attrs = {};
    this.className = '';
    this.textContent = '';
  }
  append(...nodes) {
    this.children.push(...nodes);
  }
  setAttribute(name, value) {
    this.attrs[name] = String(value);
  }
  getAttribute(name) {
    return this.attrs[name] ?? null;
  }
}
const botoes = (row) => row.children.filter((n) => n.tagName === 'BUTTON');
const texto = (row) => row.children.find((n) => n.tagName === 'P');

function carregarActivity({ confirmar = true, sessao } = {}) {
  const pedidos = [],
    perguntas = [];
  const context = {
    document: { createElement: (tag) => new Elemento(tag), getElementById: () => null },
    window: {},
    confirm: (msg) => {
      perguntas.push(msg);
      return confirmar;
    },
    BookAPI: {
      request: async (url, opts) => {
        pedidos.push({ url, opts });
        return { ok: true };
      },
    },
    sessao,
  };
  vm.runInNewContext(readFileSync('adm/activity.js', 'utf8'), context);
  return { A: context.window.BookActivity, pedidos, perguntas };
}
const autor = { id: '22222222-2222-4222-8222-222222222222', nome: 'Ana', mestre: false };
const outro = { id: '33333333-3333-4333-8333-333333333333', nome: 'Bia', mestre: false };
const mestre = { id: '11111111-1111-4111-8111-111111111111', nome: 'Mestre', mestre: true };
const comentario = (extra = {}) => ({
  id: '12',
  action: 'Comentário',
  actor_id: autor.id,
  actor_name: 'Ana',
  body: 'Trocar o sifão',
  created_at: '2026-11-28T12:00:00Z',
  apagado: false,
  ...extra,
});

test('quem vê o botão Apagar: autor ou mestre; importado do Pipefy só o mestre', () => {
  const { A } = carregarActivity();
  assert.equal(A.podeApagarComentario(comentario(), autor), true);
  assert.equal(A.podeApagarComentario(comentario(), outro), false);
  assert.equal(A.podeApagarComentario(comentario(), mestre), true);
  const importado = comentario({
    actor_id: autor.id,
    current: { importacao: { origem: 'Pipefy' } },
  });
  assert.equal(A.podeApagarComentario(importado, autor), false);
  assert.equal(A.podeApagarComentario(importado, mestre), true);
  // Já apagado, outro tipo de evento, sem id ou sem sessão: nunca.
  assert.equal(A.podeApagarComentario(comentario({ apagado: true }), mestre), false);
  assert.equal(
    A.podeApagarComentario(comentario({ action: 'Acompanhamento atualizado' }), mestre),
    false,
  );
  assert.equal(A.podeApagarComentario(comentario({ id: undefined }), mestre), false);
  assert.equal(A.podeApagarComentario(comentario(), null), false);
  assert.equal(A.podeApagarComentario(comentario({ actor_id: undefined }), autor), false);
});

test('sem usuário informado, a regra usa a sessão logada da tela', () => {
  assert.equal(carregarActivity({ sessao: autor }).A.podeApagarComentario(comentario()), true);
  assert.equal(carregarActivity({ sessao: outro }).A.podeApagarComentario(comentario()), false);
});

test('linha do tempo: comentário com Apagar, apagado em texto discreto e texto sem HTML', () => {
  const { A } = carregarActivity({ sessao: autor });
  const aoApagar = () => {};
  const vivo = A.eventNode(comentario({ body: '<img src=x onerror=alert(1)>' }), {
    podeEscrever: true,
    aoApagar,
  });
  assert.equal(vivo.className, 'routine-event');
  assert.equal(texto(vivo).textContent, '<img src=x onerror=alert(1)>');
  const [botao] = botoes(vivo);
  assert.equal(botao.textContent, 'Apagar');
  assert.equal(botao.type, 'button');
  assert.equal(botao.className, 'botao-secundario');
  assert.equal(botao.getAttribute('aria-label'), 'Apagar comentário de Ana');

  const apagado = A.eventNode(comentario({ apagado: true, body: '' }), {
    podeEscrever: true,
    aoApagar,
  });
  assert.equal(texto(apagado).textContent, 'Comentário apagado');
  assert.equal(texto(apagado).className, 'workspace-hint');
  assert.equal(botoes(apagado).length, 0);

  // Sem acesso de escrita aos cards ou comentário de outra pessoa: sem botão.
  assert.equal(botoes(A.eventNode(comentario(), { podeEscrever: false, aoApagar })).length, 0);
  assert.equal(
    botoes(A.eventNode(comentario({ actor_id: outro.id }), { podeEscrever: true, aoApagar }))
      .length,
    0,
  );
  // Outros eventos continuam iguais (fase no texto, sem botão).
  const fase = A.eventNode(
    { action: 'Acompanhamento atualizado', actor_name: 'Ana', current: { phase: 'Novo' } },
    { podeEscrever: true, aoApagar },
  );
  assert.equal(texto(fase).textContent, 'Novo');
  assert.equal(botoes(fase).length, 0);
});

test('o botão chama quem recarrega a linha do tempo com o comentário clicado', () => {
  const { A } = carregarActivity({ sessao: mestre });
  const chamadas = [];
  const row = A.eventNode(comentario(), {
    podeEscrever: true,
    aoApagar: (e, b) => chamadas.push([e.id, b.textContent]),
  });
  botoes(row)[0].onclick();
  assert.deepEqual(chamadas, [['12', 'Apagar']]);
});

test('apagar pede confirmação e só então chama POST /api/processes/comment/delete', async () => {
  const nao = carregarActivity({ confirmar: false });
  assert.equal(await nao.A.apagarComentario('12'), false);
  assert.equal(nao.pedidos.length, 0);
  assert.match(nao.perguntas[0], /^Apagar este comentário\?/);

  const sim = carregarActivity({ confirmar: true });
  assert.equal(await sim.A.apagarComentario(12), true);
  assert.equal(sim.pedidos.length, 1);
  assert.equal(sim.pedidos[0].url, '/api/processes/comment/delete');
  assert.equal(sim.pedidos[0].opts.method, 'POST');
  assert.deepEqual(JSON.parse(sim.pedidos[0].opts.body), { id: '12' });
});

test('card aberto recarrega a linha do tempo depois de apagar', () => {
  const fonte = readFileSync('adm/activity.js', 'utf8');
  const inicio = fonte.indexOf('async function remove(');
  const remove = fonte.slice(inicio, fonte.indexOf('if (BookWorkspace.can', inicio));
  assert.match(remove, /apagarComentario\(e\.id\)/);
  assert.match(remove, /await read\(\)/);
  const rotina = readFileSync('adm/routine.js', 'utf8');
  const removeComment = rotina.slice(
    rotina.indexOf('async function removeComment('),
    rotina.indexOf('function orderOpened('),
  );
  assert.match(removeComment, /BookActivity\.apagarComentario\(e\.id\)/);
  assert.match(removeComment, /renderFlow\(\)/);
  assert.match(rotina, /e\.apagado \? 'Comentário apagado'/);
});

/* ---------- Conferência (adm/cards.js) ---------- */
function carregarConferencia({ fluxos, pode = true }) {
  const cards = readFileSync('adm/cards.js', 'utf8'),
    util = readFileSync('adm/utilidades.js', 'utf8');
  const pedidos = [];
  let leitura = 0;
  const context = {
    BookWorkspace: { can: () => pode },
    BookAPI: {
      request: async (url, opts) => {
        pedidos.push({ url, opts });
        if (opts?.method === 'POST') return { ok: true };
        return fluxos[Math.min(leitura++, fluxos.length - 1)];
      },
    },
    document: { getElementById: (id) => context.__dom[id] || null },
    __dom: {},
  };
  vm.runInNewContext(
    util.slice(util.indexOf('const escapar'), util.indexOf('function formatarData')) +
      cards.slice(cards.indexOf('const ETAPA_OS'), cards.indexOf('const STATUS_DA_ETAPA_OS')) +
      cards.slice(
        cards.indexOf('/* ---------- conferência do card'),
        cards.indexOf('async function alterarStatusOS('),
      ) +
      ';this.__api={conferenciaOSHtml,corpoConferenciaOS,montarConferenciaOS};',
    context,
  );
  return { api: context.__api, context, pedidos };
}
const fluxo = (status, data = {}, extra = {}) => ({
  record: { id: '77', version: 4, data: { id: 77, status, ...extra } },
  recordVersion: 4,
  meta: { version: 2, phase: 'Novo', data },
  events: [],
});

test('Conferência: título, os 4 rótulos e as chaves do banco', () => {
  const { api } = carregarConferencia({ fluxos: [] });
  const html = api.conferenciaOSHtml();
  assert.match(html, /<section class="cm-box" id="osConferencia"/);
  assert.match(html, /<h3 id="osConferenciaTitulo">Conferência<\/h3>/);
  const caixas = [...html.matchAll(/data-conferencia="([^"]+)" disabled>([^<]+)<\/label>/g)].map(
    (m) => [m[1], m[2]],
  );
  assert.deepEqual(caixas, [
    ['servicoAprovado', 'Serviço aprovado'],
    ['fotosAnexadas', 'Fotos anexadas'],
    ['fotosAoProprietario', 'Fotos enviadas ao proprietário'],
    ['financeiroCiente', 'Financeiro ciente'],
  ]);
  assert.equal((html.match(/class="collaboration-check"/g) || []).length, 4);
  // As chaves são exatamente as que o servidor aceita (CONFERENCE_KEYS).
  const { CONFERENCE_KEYS } = require('../server/processes');
  assert.deepEqual(
    caixas.map(([k]) => k),
    CONFERENCE_KEYS,
  );
});

test('Conferência: o corpo guarda o resto do acompanhamento e não mexe em responsável e prazo', () => {
  const { api } = carregarConferencia({ fluxos: [] });
  const corpo = api.corpoConferenciaOS(
    '77',
    fluxo('Em andamento', {
      origem: 'Vistoria',
      proprietarioAvisado: true,
      responsavel: '11111111-1111-4111-8111-111111111111',
      prazo: '2026-01-01',
      servicoAprovado: false,
    }),
    { servicoAprovado: true, fotosAnexadas: false, fotosAoProprietario: true },
  );
  assert.deepEqual(JSON.parse(JSON.stringify(corpo)), {
    source: 'ordensServico',
    id: '77',
    version: 2,
    recordVersion: 4,
    phase: 'Em andamento',
    data: {
      origem: 'Vistoria',
      proprietarioAvisado: true,
      servicoAprovado: true,
      fotosAnexadas: false,
      fotosAoProprietario: true,
      financeiroCiente: false,
    },
  });
  // O que o card manda passa na validação do servidor.
  const { validateFlow } = require('../server/processes');
  assert.doesNotThrow(() => validateFlow(corpo));
  // Fase segue o status do card; recusado leva o motivo que o card já tem.
  assert.equal(api.corpoConferenciaOS('77', fluxo('Aberta'), {}).phase, 'Novo');
  assert.equal(api.corpoConferenciaOS('77', fluxo('Finalizada'), {}).phase, 'Resolvido');
  const recusado = api.corpoConferenciaOS(
    '77',
    fluxo('Recusada', { motivo: 'antigo' }, { motivoRecusa: 'Proprietário não aprovou' }),
    {},
  );
  assert.equal(recusado.phase, 'Recusa proprietário');
  assert.equal(recusado.data.motivo, 'Proprietário não aprovou');
  // Card sem acompanhamento ainda: versão 0.
  assert.equal(api.corpoConferenciaOS('77', { ...fluxo('Aberta'), meta: null }, {}).version, 0);
});

function caixaFalsa() {
  const aviso = { textContent: '' };
  const caixas = [
    'servicoAprovado',
    'fotosAnexadas',
    'fotosAoProprietario',
    'financeiroCiente',
  ].map((k) => ({ dataset: { conferencia: k }, checked: false, disabled: true }));
  return {
    aviso,
    caixas,
    el: {
      isConnected: true,
      querySelector: () => aviso,
      querySelectorAll: () => caixas,
    },
  };
}

test('Conferência: marca o que está gravado e grava pelo POST /api/processes/flow', async () => {
  const antes = fluxo('Em andamento', { servicoAprovado: true, centralAvisada: true });
  const depois = fluxo('Em andamento', {
    servicoAprovado: true,
    centralAvisada: true,
    financeiroCiente: true,
  });
  const { api, context, pedidos } = carregarConferencia({ fluxos: [antes, antes, depois] });
  const f = caixaFalsa();
  context.__dom.osConferencia = f.el;
  await api.montarConferenciaOS({ id: 77, status: 'Em andamento' });
  assert.deepEqual(
    f.caixas.map((c) => [c.checked, c.disabled]),
    [
      [true, false],
      [false, false],
      [false, false],
      [false, false],
    ],
  );
  assert.equal(pedidos[0].url, '/api/processes/flow?source=ordensServico&id=77');
  f.caixas[3].checked = true;
  await f.caixas[3].onchange();
  const post = pedidos.find((p) => p.opts?.method === 'POST');
  assert.equal(post.url, '/api/processes/flow');
  const corpo = JSON.parse(post.opts.body);
  assert.equal(corpo.source, 'ordensServico');
  assert.equal(corpo.id, '77');
  assert.equal(corpo.version, 2);
  assert.equal(corpo.recordVersion, 4);
  assert.equal(corpo.data.servicoAprovado, true);
  assert.equal(corpo.data.financeiroCiente, true);
  assert.equal(corpo.data.centralAvisada, true);
  assert.equal(f.aviso.textContent, 'Conferência salva.');
  assert.equal(f.caixas[3].checked, true);
  assert.ok(f.caixas.every((c) => !c.disabled));
});

test('Conferência: sem acesso a Cards ou card importado parcial, as caixas ficam travadas', async () => {
  for (const [pode, card] of [
    [false, { id: 77, status: 'Aberta' }],
    [true, { id: 77, status: 'Aberta', importacao: { parcial: true } }],
  ]) {
    const { api, context } = carregarConferencia({ fluxos: [fluxo('Aberta')], pode });
    const f = caixaFalsa();
    context.__dom.osConferencia = f.el;
    await api.montarConferenciaOS(card);
    assert.ok(f.caixas.every((c) => c.disabled));
  }
});

test('o card de serviço aberto monta a Conferência na coluna da direita', () => {
  const cards = readFileSync('adm/cards.js', 'utf8');
  const abrir = cards.slice(
    cards.indexOf('function abrirOS('),
    cards.indexOf('/* ---------- conferência'),
  );
  assert.match(abrir, /\$\{vinculo\}<\/div><\/section>\$\{conferenciaOSHtml\(\)\}<\/aside>/);
  assert.match(abrir, /montarConferenciaOS\(o\)/);
});
