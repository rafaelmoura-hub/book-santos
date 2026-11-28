/* Tela de administração: cards (ordens de serviço): formulário, lista, detalhe, status e edição. */
function preencherApartamentos() {
  const hotel = document.getElementById('osHotel').value;
  const unidades = apartamentos(hotel);
  const campo = document.getElementById('osApartamento');
  campo.disabled = !hotel || !unidades.length;
  campo.innerHTML =
    `<option value="">${!hotel ? 'Selecione primeiro o condomínio' : unidades.length ? 'Selecione o apartamento' : 'Nenhum apartamento cadastrado'}</option>` +
    unidades.map((a) => `<option value="${escapar(a)}">${escapar(a)}</option>`).join('');
}
function abrirFormularioOS(
  chamadoId = '',
  hotelPreselecionado = '',
  apartamentoPreselecionado = '',
) {
  fecharModal();
  document.getElementById('formOS').reset();
  const c = chamadoId ? chamados().find((item) => item.id == chamadoId) : null;
  document.getElementById('osChamado').value = chamadoId || '';
  document.getElementById('osHotel').value = c?.hotel || hotelPreselecionado || '';
  preencherApartamentos();
  document.getElementById('osResponsavel').innerHTML =
    '<option value="">Selecione o responsável</option>' +
    usuariosQueFinalizam()
      .map(
        (usuario) => `<option value="${escapar(usuario.login)}">${escapar(usuario.nome)}</option>`,
      )
      .join('');
  if (c || apartamentoPreselecionado)
    document.getElementById('osApartamento').value = c?.apartamento || apartamentoPreselecionado;
  document.getElementById('osModal').style.display = 'block';
}
async function salvarOS(event) {
  event.preventDefault();
  const arquivos = [...document.getElementById('osAnexos').files];
  BookStore.validateFiles(arquivos);
  if (
    arquivos.some((arquivo) => arquivo.size > 5 * 1024 * 1024) ||
    arquivos.reduce((total, arquivo) => total + arquivo.size, 0) > 10 * 1024 * 1024
  ) {
    alert('Cada anexo pode ter até 5 MB e o conjunto até 10 MB.');
    return;
  }
  return Promise.all(
    arquivos.map(
      (arquivo) =>
        new Promise((resolve, reject) => {
          const leitor = new FileReader();
          leitor.onload = () =>
            resolve({ nome: arquivo.name, tipo: arquivo.type, dados: leitor.result });
          leitor.onerror = () => reject(new Error('Falha ao ler um anexo.'));
          leitor.readAsDataURL(arquivo);
        }),
    ),
  )
    .then(async (anexos) => {
      const order = {
        id: BookStore.id(),
        chamadoId: document.getElementById('osChamado').value || null,
        hotel: document.getElementById('osHotel').value,
        apartamento: document.getElementById('osApartamento').value,
        titulo: document.getElementById('osTitulo').value.trim(),
        descricao: document.getElementById('osDescricao').value.trim(),
        prioridade: document.getElementById('osPrioridade').value,
        responsavelLogin: document.getElementById('osResponsavel').value,
        anexos,
        status: 'Aberta',
        vencimento: document.getElementById('osVencimento').value,
        data: new Date().toLocaleString('pt-BR'),
        abertaEm: new Date().toISOString(),
        criadaPor: sessao.nome,
        criadaPorLogin: sessao.login,
      };
      const items = osList();
      items.push(order);
      try {
        await BookStore.setItem('ordensServico', JSON.stringify(items));
      } catch (erro) {
        return;
      }
      document.getElementById('osModal').style.display = 'none';
      atualizarPainel();
    })
    .catch(() => alert('Não foi possível ler um dos anexos selecionados.'));
}
/* Quadro único dos cards no motor comum (adm/quadro.js): visual do protótipo aprovado (colunas por
   fase, abas no celular e arrastar com mola no computador) com os dados do servidor (busca, filtros,
   contadores e páginas de 50 por fase). Aqui fica só o que é dos cards: fases e status, filtros da
   aba, o cartão com o seletor de fase e as travas de finalizar, recusar e reabrir. */
const FASES_OS = [
  ['Aberta', 'Novo'],
  ['Em andamento', 'Andamento'],
  ['Recusada', 'Recusado'],
  ['Finalizada', 'Finalizado'],
];
const CORES_OS = {
  Aberta: 'var(--brand)',
  'Em andamento': 'var(--orange)',
  Recusada: 'var(--n700)',
  Finalizada: 'var(--ok)',
};
// Etapa usada pelo servidor (book_service_page) para cada status do card.
const ETAPA_OS = {
  Aberta: 'Novo',
  'Em andamento': 'Em andamento',
  Recusada: 'Recusa proprietário',
  Finalizada: 'Resolvido',
};
const STATUS_DA_ETAPA_OS = Object.fromEntries(Object.entries(ETAPA_OS).map(([s, e]) => [e, s]));
const celularOS = () => window.matchMedia('(max-width: 760px)').matches;
function iconeOS(nome) {
  return window.BookIcons ? BookIcons.svg(nome, 'book-icon kb-ico').outerHTML : '';
}
function nomeResponsavelOS(login) {
  return usuariosQueFinalizam().find((usuario) => usuario.login === login)?.nome || login || '';
}
const iniciaisOS = (nome) => BookQuadro.iniciais(nome);
function urgenciaOS(o) {
  if (o.importacao?.parcial && !o.prioridadeDefinidaPeloAdmin) return '';
  return ['Normal', 'Alta', 'Urgente'].includes(o.prioridade) ? o.prioridade : '';
}
/* Linha do servidor ({id, data, version, phase}) para o formato usado pelas telas do card. */
function dadosOS(linha) {
  return { ...linha.data, id: linha.data?.id ?? linha.id, __bookVersion: linha.version };
}
function statusDaLinhaOS(linha) {
  return STATUS_DA_ETAPA_OS[linha.phase] || STATUS_DA_ETAPA_OS[BookProcesses.servicePhase(linha)];
}
// O card aberto e a troca de status leem osList(); a linha do quadro entra no cache antes.
function incluirOS(linha) {
  if (!linha) return;
  const atual = osList().find((o) => String(o.id) === String(linha.id));
  if (atual && Number(atual.__bookVersion) >= Number(linha.version)) return;
  BookStore.includeRecord('ordensServico', {
    id: String(linha.id),
    data: linha.data,
    version: Number(linha.version),
    owner_id: linha.owner_id,
  });
}
function cartaoOS(o) {
  const id = String(o.id),
    status = o.status || 'Aberta',
    titulo = o.titulo || 'Card sem título',
    prazo = BookProcesses.deadlineState(o, BookPeriods.today()),
    urgencia = urgenciaOS(o),
    responsavel = nomeResponsavelOS(o.responsavelLogin),
    anexos = Array.isArray(o.anexos) ? o.anexos.length : 0,
    parcial = !!o.importacao?.parcial;
  const textoUrgencia = urgencia ? BookProcesses.urgencyLabel(urgencia) : 'Não informada';
  const textoPrazo = o.vencimento
    ? formatarData(o.vencimento) +
      (prazo === 'late' ? ' · Vencida' : prazo === 'today' ? ' · Hoje' : '')
    : 'Sem prazo';
  return `<article class="card-os kb-card${status === 'Finalizada' ? ' kb-done' : ''}${parcial ? '' : ' kb-drag'}" data-id="${escapar(id)}" data-urgency="${urgencia || 'none'}" data-status="${escapar(status)}"><div class="kb-lbls"><span class="kb-urg"><span class="kb-sr">Urgência </span>${escapar(textoUrgencia)}</span><div class="label-chips" data-label-card="${escapar(id)}"></div></div><h3 class="kb-title"><button type="button" class="kb-open" data-kb-open="${escapar(id)}" data-focus-id="os-${escapar(id)}" aria-label="${escapar(`Abrir card #${id}: ${titulo}`)}">${escapar(titulo)}</button></h3><p class="kb-apt">${escapar(o.hotel)} · Apto ${escapar(o.apartamento)}</p><div class="kb-foot"><span class="kb-due${prazo === 'late' ? ' kb-late' : ''}">${iconeOS('cal')}<span class="kb-sr">Vencimento </span>${escapar(textoPrazo)}</span>${anexos ? `<span class="kb-files">${iconeOS('clip')}<span class="kb-sr">Anexos </span>${anexos}</span>` : ''}<span class="kb-av" title="${escapar(responsavel ? 'Responsável: ' + responsavel : 'Responsável a definir')}"><span class="kb-sr">${escapar(responsavel ? 'Responsável: ' + responsavel : 'Responsável a definir')}</span><span aria-hidden="true">${escapar(responsavel ? iniciaisOS(responsavel) : '?')}</span></span></div><label class="status-os kb-move"><span>Fase</span><select ${parcial ? 'disabled' : ''} aria-label="${escapar(`Fase do card #${id}`)}" data-kb-status="${escapar(id)}">${opcoesStatusOS(status)}</select></label></article>`;
}
function linhaListaOS(linha) {
  const o = dadosOS(linha),
    id = String(linha.id),
    status = statusDaLinhaOS(linha),
    prazo = BookProcesses.deadlineState(o, BookPeriods.today()),
    urgencia = urgenciaOS(o),
    responsavel = nomeResponsavelOS(o.responsavelLogin);
  return `<tr data-id="${escapar(id)}" data-urgency="${urgencia || 'none'}"><td data-l="Título"><button type="button" class="kb-link" data-kb-open="${escapar(id)}" data-focus-id="os-${escapar(id)}">${escapar(o.titulo || 'Card sem título')}</button><div class="label-chips" data-label-card="${escapar(id)}"></div></td><td data-l="Fase"><span class="kb-pill" data-fase="${escapar(status)}">${BookProcesses.orderStatusLabel(status)}</span></td><td data-l="Apartamento">${escapar(o.hotel)} · ${escapar(o.apartamento)}</td><td data-l="Prazo"><span class="${prazo === 'late' ? 'kb-late' : ''}">${o.vencimento ? formatarData(o.vencimento) : 'Sem prazo'}${prazo === 'late' ? ' · Vencida' : prazo === 'today' ? ' · Hoje' : ''}</span></td><td data-l="Urgência">${escapar(urgencia ? BookProcesses.urgencyLabel(urgencia) : 'Não informada')}</td><td data-l="Responsável">${escapar(responsavel || 'A definir')}</td></tr>`;
}
function opcoesStatusOS(status) {
  // Quem não está no Administrativo nem na Supervisão (migração 033) não vê Finalizado liberado.
  const semFinalizar = status !== 'Finalizada' && window.BookOwner?.podeFinalizar() === false;
  return ['Aberta', 'Em andamento', 'Recusada', 'Finalizada']
    .map(
      (value) =>
        `<option value="${value}" ${status === value ? 'selected' : ''}${value === 'Finalizada' && semFinalizar ? ' disabled' : ''}>${BookProcesses.orderStatusLabel(value)}${value === 'Finalizada' && semFinalizar ? ' (indisponível)' : ''}</option>`,
    )
    .join('');
}
/* ---------- filtros e carregamento (servidor) ---------- */
// A busca e o botão Filtrar vão para o topo da casca, que só fica na página com a aba aberta.
const campoBuscaOS = document.getElementById('filtroApartamento'),
  botaoFiltrosOS = document.getElementById('filtrosOSBotao');
function filtrosOS() {
  const valor = (id) => document.getElementById(id)?.value || '';
  const status = valor('filtroStatusOS');
  return {
    search: (campoBuscaOS?.value || '').trim(),
    phase: ETAPA_OS[status] || '',
    hotel: valor('filtroCondominioOS'),
    assignee: valor('filtroResponsavelOS'),
    period: valor('filtroPrazoOS') || 'all',
    label: valor('filtroEtiquetaOS'),
    urgency: valor('filtroUrgenciaOS'),
  };
}
function paginaOS(filtros, offset) {
  return BookAPI.request(
    '/api/processes/services?offset=' +
      offset +
      '&filters=' +
      encodeURIComponent(JSON.stringify(filtros)),
  );
}
const motorOS = BookQuadro.criar({
  area: 'listaOS',
  aviso: 'avisoQuadroOS',
  resumo: 'resumoListaOS',
  fases: FASES_OS.map(([id, nome]) => ({ id, nome, cor: CORES_OS[id] })),
  nomes: ['card', 'cards'],
  colunasLista: ['Título', 'Fase', 'Apartamento', 'Prazo', 'Urgência', 'Responsável'],
  legendaLista: 'Lista dos cards',
  pode: () => !!window.BookWorkspace?.can('os'),
  podeCriar: () => BookWorkspace.can('os'),
  podeMover: () => BookWorkspace.can('os'),
  filtros: () => filtrosOS(),
  comFase: (f, status) => ({ ...f, phase: ETAPA_OS[status] }),
  faseDoFiltro: (f) => STATUS_DA_ETAPA_OS[f.phase] || '',
  contarFiltros: () => filtrosAtivosOS(),
  pagina: (f, offset) => paginaOS(f, offset),
  async quadro(f) {
    const resposta = await BookAPI.request(
      '/api/processes/services/board?filters=' + encodeURIComponent(JSON.stringify(f)),
    );
    return Object.fromEntries(
      FASES_OS.map(([status]) => [status, resposta.phases?.[ETAPA_OS[status]] || null]),
    );
  },
  prazoDe: (linha) => linha.data?.vencimento,
  cartao: (linha) => cartaoOS(dadosOS(linha)),
  linha: (linha) => linhaListaOS(linha),
  resumoQuadro: (fases, total, carregados) =>
    `${total} ${total === 1 ? 'card' : 'cards'} · ${fases['Em andamento'].total} em andamento${carregados < total ? ` · ${carregados} na tela` : ''}`,
  aoDesenhar: () => pintarFiltrosOS(),
  depoisDeDesenhar: (area) => BookLabels.hydrate(area),
  aoTrocarVista: () => pintarFiltrosOS(),
  criar: () => abrirFormularioOS(),
  criarNaFase: 'Criar novo card',
  abrir(linha) {
    incluirOS(linha);
    abrirOS(String(linha.id));
  },
  aoMudarSelect(id, valor, linhaPorId) {
    incluirOS(linhaPorId(id));
    alterarStatusOS(id, valor);
  },
  bloqueio: (linha, para) => motivoBloqueioOS(dadosOS(linha), para),
  // Finalizar só pelo fluxo de fechamento (o mesmo do botão): o card volta e o formulário abre.
  antesDeMover: (linha, para) => para === 'Finalizada',
  async mover(linha, para) {
    const id = String(linha.id);
    incluirOS(linha);
    await alterarStatusOS(id, para);
    return osList().find((o) => String(o.id) === id)?.status === para;
  },
});
// Nomes de sempre (outras telas e o teste de navegador usam): estado do quadro e arrasto atual.
const quadroOS = motorOS.estado;
Object.defineProperty(window, 'arrastoOS', { get: () => motorOS.arrasto(), configurable: true });
const linhaOS = (id) => motorOS.linhaPorId(id);
const carregarQuadroOS = (reiniciar = false) => motorOS.carregar(reiniciar);
const desenharQuadroOS = () => motorOS.desenhar();
const irParaFaseOS = (indice, suave) => motorOS.irParaFase(indice, suave);
const avisoQuadroOS = (texto) => motorOS.aviso(texto);
let topoOS = null;
// Chamado por atualizarPainel() e ao entrar na aba: desenha o que já tem e busca de novo.
function mostrarOS() {
  ligarTopoOS();
  window.BookOwner?.carregarPermissao();
  motorOS.mostrar();
}
function filtrarQuadroOS() {
  pintarFiltrosOS();
  motorOS.filtrar();
}
// Atalhos de outras telas (painel de decisão, condomínios) abrem o quadro já filtrado.
function abrirQuadroOS(consulta = {}, visao = 'board') {
  if (!window.BookWorkspace?.can('os')) return;
  const definir = (id, valor, rotulo) => {
    const campo = document.getElementById(id);
    if (!campo) return;
    if (valor && ![...campo.options].some((o) => o.value === valor))
      campo.append(new Option(rotulo, valor));
    campo.value = valor;
  };
  campoBuscaOS.value = consulta.search || '';
  definir('filtroStatusOS', STATUS_DA_ETAPA_OS[consulta.phase] || '', consulta.phase);
  definir('filtroUrgenciaOS', consulta.urgency || '', consulta.urgency);
  definir('filtroCondominioOS', consulta.hotel || '', consulta.hotel);
  definir('filtroResponsavelOS', consulta.assignee || '', 'Responsável selecionado');
  definir('filtroPrazoOS', consulta.period || 'all', consulta.period);
  definir('filtroEtiquetaOS', consulta.label || '', 'Etiqueta selecionada');
  quadroOS.view = { list: 'lista', lista: 'lista', agenda: 'agenda' }[visao] || 'board';
  quadroOS.reiniciar = true;
  pintarFiltrosOS();
  abrirPainelFiltrosOS(filtrosAtivosOS() > 0);
  mostrarAba('os');
}
function filtrosAtivosOS() {
  const f = filtrosOS();
  return (
    ['phase', 'hotel', 'assignee', 'label', 'urgency'].filter((k) => f[k]).length +
    (f.period !== 'all' ? 1 : 0)
  );
}
function abrirPainelFiltrosOS(abrir) {
  const painel = document.getElementById('filtrosOS'),
    botao = botaoFiltrosOS;
  if (!painel || !botao) return;
  painel.hidden = !abrir;
  botao.setAttribute('aria-expanded', String(abrir));
}
function pintarFiltrosOS() {
  const botao = botaoFiltrosOS;
  if (!botao) return;
  const n = filtrosAtivosOS();
  botao.innerHTML = `${iconeOS('filter')}<span>Filtrar</span>${n ? `<b class="kb-badge">${n}</b>` : ''}`;
  botao.classList.toggle('kb-on', n > 0);
  botao.setAttribute(
    'aria-label',
    n ? `Filtrar, ${n} ${n > 1 ? 'filtros ativos' : 'filtro ativo'}` : 'Filtrar',
  );
  const responsavel = document.getElementById('filtroResponsavelOS');
  const pessoas = usuariosQueFinalizam().filter((u) => u.id);
  if (responsavel && responsavel.options.length < pessoas.length + 1) {
    const valor = responsavel.value;
    responsavel.replaceChildren(
      new Option('Todos os responsáveis', ''),
      ...pessoas.map((u) => new Option(u.nome || u.login, u.id)),
    );
    if (valor && ![...responsavel.options].some((o) => o.value === valor))
      responsavel.append(new Option('Responsável selecionado', valor));
    responsavel.value = valor;
  }
  // Lista e Agenda: a escolha fica embaixo do topo, só quando a Lista está aberta.
  document.querySelectorAll('#visaoOS [data-kb-view]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.kbView === quadroOS.view));
  });
  const sub = document.getElementById('osSubvistas');
  if (sub) sub.hidden = !['lista', 'agenda'].includes(quadroOS.view);
  topoOS?.pintar();
}
function exportarQuadroOS() {
  const linhas =
    quadroOS.view === 'board'
      ? FASES_OS.flatMap(([status]) => quadroOS.fases[status].rows)
      : quadroOS.geral.rows;
  const tabela = [
    ['Título', 'Condomínio', 'Apartamento', 'Fase', 'Responsável', 'Prazo'],
    ...linhas.map((linha) => [
      linha.data.titulo,
      linha.data.hotel,
      linha.data.apartamento,
      BookProcesses.orderStatusLabel(statusDaLinhaOS(linha)),
      linha.data.responsavelLogin,
      linha.data.vencimento,
    ]),
  ];
  const url = URL.createObjectURL(
    new Blob([BookProcesses.csv(tabela)], { type: 'text/csv;charset=utf-8' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'BOOK-TASK-cards-carregados.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// Topo da casca: Kanban / Lista / Painéis, a busca (#filtroApartamento), Filtrar (abre o painel de
// filtros da aba) e Criar card. Os mesmos campos e botões de antes, só mudam de lugar.
function ligarTopoOS() {
  if (topoOS || !window.BookNavigation) return;
  const busca = campoBuscaOS,
    botao = botaoFiltrosOS;
  topoOS = BookQuadro.topo('os', {
    motor: motorOS,
    busca,
    filtro: { botao },
    rotuloBusca: 'Buscar cards por título ou apartamento',
    criar: { rotulo: 'Criar card', acao: () => abrirFormularioOS() },
  });
  botao.addEventListener('click', () => {
    abrirPainelFiltrosOS(document.getElementById('filtrosOS').hidden);
  });
  document.querySelectorAll('#visaoOS [data-kb-view]').forEach((b) => {
    b.addEventListener('click', () => {
      motorOS.verComo(b.dataset.kbView);
      pintarFiltrosOS();
    });
  });
  document.querySelectorAll('#visaoOS [data-kb-action]').forEach((b) => {
    b.addEventListener('click', () => {
      const acao = b.dataset.kbAction;
      if (acao === 'reload') return carregarQuadroOS();
      if (acao === 'export') return exportarQuadroOS();
      if (acao === 'labels') return BookLabels.open();
      if (acao === 'mine') {
        const campo = document.getElementById('filtroResponsavelOS');
        if (!sessao?.id) return;
        if (![...campo.options].some((o) => o.value === sessao.id))
          campo.append(new Option(sessao.nome || 'Eu', sessao.id));
        campo.value = sessao.id;
      }
      if (acao === 'clear') {
        for (const id of [
          'filtroStatusOS',
          'filtroUrgenciaOS',
          'filtroCondominioOS',
          'filtroResponsavelOS',
          'filtroEtiquetaOS',
        ])
          document.getElementById(id).value = '';
        document.getElementById('filtroPrazoOS').value = 'all';
      }
      filtrarQuadroOS();
    });
  });
  pintarFiltrosOS();
}
/* ---------- travas de troca de fase (seletor, arrastar e card aberto) ---------- */
// Mesmas travas do seletor de status (alterarStatusOS); o resto o servidor confere.
function motivoBloqueioOS(o, para) {
  if (!BookWorkspace.can('os')) return 'Sem permissão para alterar cards.';
  if (o.importacao?.parcial)
    return 'Histórico parcial: os dados do imóvel ainda precisam de conferência.';
  if (o.status === 'Finalizada' && para !== 'Em andamento')
    return 'Reabra o card como Andamento para corrigir o fechamento.';
  if (para === 'Finalizada' && window.BookOwner?.podeFinalizar() === false)
    return 'Somente assistentes administrativos e supervisão finalizam cards.';
  return '';
}
function abrirOS(id) {
  const o = osList().find((item) => item.id == id);
  if (!o) return;
  document.getElementById('fechamentoIdOS').value = String(o.id);
  const chamadoVinculado = o.chamadoId ? chamados().find((c) => c.id == o.chamadoId) : null;
  const vinculo = o.chamadoId
    ? `<p><b>Chamado vinculado:</b> #${escapar(o.chamadoId)}${chamadoVinculado ? ` - ${escapar(chamadoVinculado.assunto)}` : ''}</p>`
    : '<p>Card independente</p>';
  const anexos =
    Array.isArray(o.anexos) && o.anexos.length
      ? o.anexos
          .map((a) => {
            if (a.tipo?.startsWith('image/'))
              return `<figure><img decoding="async" loading="lazy" src="${a.dados}" alt="${escapar(a.nome)}"><figcaption>${escapar(a.nome)}</figcaption></figure>`;
            if (a.tipo?.startsWith('video/'))
              return `<p>${escapar(a.nome)}<video preload="metadata" src="${a.dados}" controls></video></p>`;
            return `<p><a href="${a.dados}" download="${escapar(a.nome)}">Baixar ${escapar(a.nome)}</a></p>`;
          })
          .join('')
      : '<p>Nenhum anexo neste card</p>';
  const fotosFechamento = (o.fechamento?.fotos || [])
    .map(
      (f) =>
        `<figure><img decoding="async" loading="lazy" src="${f.dados}" alt="${escapar(f.nome)}"><figcaption>${escapar(f.nome)}</figcaption></figure>`,
    )
    .join('');
  const fechamento = o.fechamento
    ? `<h3>Dados do fechamento</h3><p><b>Data de fechamento:</b> ${formatarData(o.fechamento.data)}</p>${o.fechamento.executor ? `<p><b>Executor:</b> ${escapar(o.fechamento.executor)}</p>` : ''}<p><b>Serviço executado por terceiro:</b> ${escapar(o.fechamento.terceiro)}</p><p><b>Valor do serviço:</b> ${formatarMoeda(o.fechamento.valorServico)}</p><p><b>Tipo de material:</b> ${escapar(o.fechamento.tipoMaterial)}</p><p><b>Valor do material:</b> ${formatarMoeda(o.fechamento.valorMaterial)}</p><p><b>Descrição do material:</b> ${escapar(o.fechamento.descricaoMaterial || 'Não informado')}</p><p><b>Responsável pelo pagamento:</b> ${escapar(o.fechamento.responsavelPagamento)}</p><p><b>Quem executou:</b> ${escapar(o.fechamento.executadoPor)}</p><p><b>Custo total:</b> ${formatarMoeda(o.fechamento.custoTotal)}</p><p><b>Observações:</b> ${escapar(o.fechamento.observacao || 'Nenhuma')}</p><h4>Fotos do serviço concluído</h4>${fotosFechamento || '<p>Nenhuma foto anexada.</p>'}`
    : `<p>${o.status === 'Finalizada' ? 'Sem dados de fechamento registrados para este card.' : 'Este card ainda não foi finalizado.'}</p>`;
  const status = o.status || 'Aberta',
    fase = BookProcesses.orderStatusLabel(status),
    atual = FASES_OS.findIndex(([valor]) => valor === status),
    prazo = BookProcesses.deadlineState(o, BookPeriods.today());
  const passos = FASES_OS.map(
    ([valor, nome], i) =>
      // Recusado não é etapa obrigatória: só aparece marcado quando é a fase atual.
      `<li class="${i < atual && valor !== 'Recusada' ? 'feito' : i === atual ? 'atual' : ''}"${i === atual ? ' aria-current="step"' : ''}>${nome}</li>`,
  ).join('');
  const area = document.getElementById('osDetalhes');
  // As ações ficam num bloco fixo (#osAcoes) que acompanha a coluna da direita a cada abertura.
  const acoes = document.getElementById('osAcoes');
  area.innerHTML = `<div class="cm-head"><p class="cm-crumb">Cards<span aria-hidden="true">/</span><b>${escapar(fase)}</b></p><h2 id="osDetalhesTitulo">${escapar(o.titulo || 'Card')}</h2><p class="cm-meta">${escapar(o.hotel)} · Apto ${escapar(o.apartamento)}</p></div><div class="cm-body"><div class="cm-l" id="osDetalhesCampos"><section class="cm-sec"><h3>Descrição</h3><p class="cm-desc">${escapar(o.descricao) || 'Sem descrição.'}</p></section><section class="cm-sec cm-files"><h3>Anexos e arquivos</h3>${anexos}</section><section class="cm-sec cm-close">${o.fechamento ? '' : '<h3>Fechamento</h3>'}${fechamento}</section></div><aside class="cm-r" aria-label="Fase, resumo e ações do card"><section class="cm-box"><h3>Fase</h3><ol class="cm-steps">${passos}</ol><label class="cm-field">Status do card<select id="osDetalheStatus" data-on-change="alterarStatusOS(${Number(o.id)},this.value)" ${BookWorkspace.can('os') && !o.importacao?.parcial ? '' : 'disabled'}>${opcoesStatusOS(status)}</select></label>${o.motivoRecusa ? `<p class="cm-note"><b>${status === 'Recusada' ? 'Motivo da recusa' : 'Último motivo de recusa'}:</b> ${escapar(o.motivoRecusa)}</p>` : ''}</section><section class="cm-box"><h3>Resumo</h3><div class="cm-resumo"><p><b>Card #:</b> ${escapar(o.id)}</p><p><b>Hotel:</b> ${escapar(o.hotel)}</p><p><b>Apartamento:</b> ${escapar(o.apartamento)}</p><p><b>Abertura:</b> ${escapar(o.data)}</p><p class="deadline deadline-${prazo}"><b>Vencimento:</b> ${formatarData(o.vencimento)}</p><p><b>Urgência:</b> ${escapar(o.importacao?.parcial && !o.prioridadeDefinidaPeloAdmin ? 'Não informada' : BookProcesses.urgencyBadge(o.prioridade))}</p>${vinculo}</div></section>${conferenciaOSHtml()}</aside></div>`;
  area.querySelector('.cm-r').append(acoes);
  let editButton = document.getElementById('botaoEditarOS');
  if (!editButton) {
    editButton = document.createElement('button');
    editButton.id = 'botaoEditarOS';
    editButton.type = 'button';
    editButton.className = 'botao-secundario';
    editButton.textContent = 'Editar card';
    acoes.append(editButton);
  }
  editButton.hidden = !BookWorkspace.can('os');
  editButton.onclick = () => editarDadosOS(String(o.id));
  BookLabels.mountDetails(String(o.id));
  const botaoFechamento = document.getElementById('botaoFinalizarOS');
  botaoFechamento.hidden = o.status === 'Finalizada';
  if (o.importacao?.parcial) botaoFechamento.hidden = true;
  if (!BookWorkspace.can('os')) botaoFechamento.hidden = true;
  let reabrir = document.getElementById('botaoReabrirOS');
  if (!reabrir) {
    reabrir = document.createElement('button');
    reabrir.id = 'botaoReabrirOS';
    reabrir.type = 'button';
    reabrir.className = 'acao-principal';
    reabrir.textContent = 'Reabrir card para corrigir';
    reabrir.onclick = async () => {
      await alterarStatusOS(document.getElementById('fechamentoIdOS').value, 'Em andamento');
      abrirOS(document.getElementById('fechamentoIdOS').value);
    };
    botaoFechamento.after(reabrir);
  }
  reabrir.hidden = o.status !== 'Finalizada' || !BookWorkspace.can('os') || !!o.importacao?.parcial;
  botaoFechamento.textContent =
    o.status === 'Em andamento' || o.fechamento
      ? 'Preencher/editar informações do serviço'
      : 'Registrar informações e finalizar o card';
  window.BookOwner?.montar(o);
  montarConferenciaOS(o);
  document.getElementById('osDetalhesModal').style.display = 'block';
  window.BookRoutine?.orderOpened(String(o.id));
}
/* ---------- conferência do card (migração 47) ---------- */
// Só marcações sim/não no acompanhamento do card (book_flow_save, meta.data); não exigem nada para
// finalizar. Gravam por POST /api/processes/flow, o mesmo caminho de "Proprietário avisado".
const CONFERENCIA_OS = [
  ['servicoAprovado', 'Serviço aprovado'],
  ['fotosAnexadas', 'Fotos anexadas'],
  ['fotosAoProprietario', 'Fotos enviadas ao proprietário'],
  ['financeiroCiente', 'Financeiro ciente'],
];
// O acompanhamento é gravado inteiro: o resto dele vai junto. Responsável e prazo ficam de fora
// porque o banco os copia para o card (trocariam o responsável e o vencimento atuais).
const ACOMPANHAMENTO_OS = [
  'origem',
  'prestador',
  'motivo',
  'respostaCliente',
  'resolvidoPor',
  'proprietarioAvisado',
  'centralAvisada',
  'anuncioAtualizado',
  'protocoloAtualizado',
];
function conferenciaOSHtml() {
  return `<section class="cm-box" id="osConferencia" aria-labelledby="osConferenciaTitulo"><h3 id="osConferenciaTitulo">Conferência</h3>${CONFERENCIA_OS.map(([chave, rotulo]) => `<label class="collaboration-check"><input type="checkbox" data-conferencia="${escapar(chave)}" disabled>${escapar(rotulo)}</label>`).join('')}<p class="cm-note" role="status"></p></section>`;
}
// Corpo do POST /api/processes/flow a partir da leitura atual do card e das caixas marcadas.
function corpoConferenciaOS(id, fluxo, marcas) {
  const anterior = fluxo.meta?.data || {},
    registro = fluxo.record?.data || {},
    status = registro.status || 'Aberta',
    data = {};
  for (const chave of ACOMPANHAMENTO_OS)
    if (anterior[chave] !== undefined && anterior[chave] !== null) data[chave] = anterior[chave];
  for (const [chave] of CONFERENCIA_OS) data[chave] = !!marcas[chave];
  // Recusado: o banco exige o motivo e o copia para o card; vai o motivo que o card já tem.
  if (status === 'Recusada') data.motivo = registro.motivoRecusa || data.motivo || '';
  return {
    source: 'ordensServico',
    id: String(id),
    version: Number(fluxo.meta?.version || 0),
    recordVersion: Number(fluxo.recordVersion),
    phase: ETAPA_OS[status] || 'Novo',
    data,
  };
}
async function montarConferenciaOS(o) {
  const caixa = document.getElementById('osConferencia');
  if (!caixa) return;
  const id = String(o.id),
    aviso = caixa.querySelector('[role=status]'),
    caixas = [...caixa.querySelectorAll('[data-conferencia]')],
    pode = BookWorkspace.can('os') && !o.importacao?.parcial,
    ler = () =>
      BookAPI.request('/api/processes/flow?source=ordensServico&id=' + encodeURIComponent(id));
  const pintar = (fluxo) => {
    for (const c of caixas) {
      c.checked = !!fluxo.meta?.data?.[c.dataset.conferencia];
      c.disabled = !pode;
    }
  };
  try {
    const fluxo = await ler();
    if (caixa.isConnected) pintar(fluxo);
  } catch (error) {
    aviso.textContent = error.message;
    return;
  }
  for (const c of caixas)
    c.onchange = async () => {
      caixas.forEach((x) => (x.disabled = true));
      aviso.textContent = 'Salvando conferência…';
      const marcas = Object.fromEntries(caixas.map((x) => [x.dataset.conferencia, x.checked]));
      try {
        await BookAPI.request('/api/processes/flow', {
          method: 'POST',
          body: JSON.stringify(corpoConferenciaOS(id, await ler(), marcas)),
        });
        const salvo = await ler();
        if (!caixa.isConnected) return;
        pintar(salvo);
        aviso.textContent = 'Conferência salva.';
      } catch (error) {
        aviso.textContent = error.message;
        try {
          if (caixa.isConnected) pintar(await ler());
        } catch {
          caixas.forEach((x) => (x.disabled = !pode));
        }
      }
    };
}
async function alterarStatusOS(id, status) {
  const items = osList(),
    order = items.find((o) => o.id == id);
  if (!order) return;
  if (order.importacao?.parcial) {
    alert('Histórico parcial: os dados do imóvel ainda precisam de conferência.');
    mostrarOS();
    return;
  }
  if (!['Aberta', 'Em andamento', 'Recusada', 'Finalizada'].includes(status)) {
    alert('Status inválido.');
    mostrarOS();
    return;
  }
  if (order.status === status) return;
  const wasOpen = document.getElementById('osDetalhesModal').style.display === 'block';
  if (!BookWorkspace.can('os')) {
    alert('Sem permissão para alterar cards.');
    mostrarOS();
    return;
  }
  if (order.status === 'Finalizada' && status !== 'Finalizada') {
    if (status !== 'Em andamento') {
      alert('Reabra o card como Andamento para corrigir o fechamento.');
      mostrarOS();
      if (wasOpen) abrirOS(id);
      return;
    }
    const reason = prompt('Motivo da reabertura do card (3 a 1000 caracteres):');
    if (!reason?.trim()) {
      mostrarOS();
      if (wasOpen) abrirOS(id);
      return;
    }
    try {
      await BookAPI.request('/api/orders/reopen', {
        method: 'POST',
        body: JSON.stringify({
          id: String(order.id),
          version: order.__bookVersion,
          reason: reason.trim(),
        }),
      });
      await BookStore.refresh(true);
      atualizarPainel();
    } catch (error) {
      alert(error.message);
    }
    mostrarOS();
    if (wasOpen) abrirOS(id);
    return;
  }
  // Proprietário e setor (migração 033): explica o motivo antes de tentar; o card não sai do lugar.
  if (window.BookOwner) {
    const motivo = await BookOwner.conferirMovimento(order, status);
    if (motivo) {
      BookOwner.explicar(order, motivo);
      mostrarOS();
      if (wasOpen) abrirOS(id);
      return;
    }
  }
  if (status === 'Finalizada') {
    abrirFechamentoOS(id);
    mostrarOS();
    return;
  }
  if (status === 'Recusada') {
    const motivo = prompt(
      'Motivo da recusa do card (3 a 2000 caracteres):',
      order.motivoRecusa || '',
    );
    if (motivo === null) {
      mostrarOS();
      if (wasOpen) abrirOS(id);
      return;
    }
    if (motivo.trim().length < 3 || motivo.trim().length > 2000) {
      alert('Informe um motivo de 3 a 2000 caracteres.');
      mostrarOS();
      if (wasOpen) abrirOS(id);
      return;
    }
    order.motivoRecusa = motivo.trim();
  }
  order.status = status;
  try {
    await BookStore.setItem('ordensServico', JSON.stringify(items));
    atualizarPainel();
    if (wasOpen) abrirOS(id);
  } catch (error) {
    alert(error.message);
    mostrarOS();
    if (wasOpen) abrirOS(id);
  }
}
function editarDadosOS(id) {
  const order = osList().find((item) => String(item.id) === String(id));
  if (!order || !BookWorkspace.can('os')) return;
  let dialog = document.getElementById('editarCardDialog');
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'editarCardDialog';
    dialog.className = 'workspace-dialog';
    document.body.append(dialog);
  }
  dialog.innerHTML =
    '<form><h2>Editar card</h2><p>Status e histórico de origem são preservados.</p><label>Título<input name="titulo" required maxlength="200"></label><label>Descrição<textarea name="descricao" maxlength="10000"></textarea></label><label>Urgência<select name="prioridade"><option value="">Não informada</option><option value="Urgente">Alta</option><option value="Alta">Média</option><option value="Normal">Baixa</option></select></label><label>Vencimento<input name="vencimento" type="date"></label><p role="status"></p><button type="button">Cancelar</button><button type="submit">Salvar alterações</button></form>';
  const form = dialog.querySelector('form');
  for (const key of ['titulo', 'descricao', 'prioridade', 'vencimento'])
    form.elements[key].value = order[key] || '';
  form.querySelector('[type=button]').onclick = () => dialog.close();
  form.onsubmit = async (event) => {
    event.preventDefault();
    const submit = form.querySelector('[type=submit]');
    if (submit.disabled) return;
    submit.disabled = true;
    const document = {
      titulo: form.elements.titulo.value.trim(),
      descricao: form.elements.descricao.value.trim(),
      vencimento: form.elements.vencimento.value,
    };
    if (form.elements.prioridade.value) document.prioridade = form.elements.prioridade.value;
    try {
      const row = await BookAPI.request('/api/orders/edit', {
        method: 'POST',
        body: JSON.stringify({ id: String(order.id), version: order.__bookVersion, document }),
      });
      BookStore.includeRecord('ordensServico', row);
      dialog.close();
      atualizarPainel();
      abrirOS(id);
    } catch (error) {
      form.querySelector('[role=status]').textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  };
  dialog.showModal();
}
