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
/* Quadro único dos cards: visual do protótipo aprovado (colunas por fase, abas no celular e
   arrastar com mola no computador) com os dados do servidor (busca, filtros, contadores e
   páginas de 50 por fase). Substitui a lista local da etapa 3 e o antigo "Quadro e agenda". */
const FASES_OS = [
  ['Aberta', 'Novo'],
  ['Em andamento', 'Andamento'],
  ['Recusada', 'Recusado'],
  ['Finalizada', 'Finalizado'],
];
// Etapa usada pelo servidor (book_service_page) para cada status do card.
const ETAPA_OS = {
  Aberta: 'Novo',
  'Em andamento': 'Em andamento',
  Recusada: 'Recusa proprietário',
  Finalizada: 'Resolvido',
};
const STATUS_DA_ETAPA_OS = Object.fromEntries(Object.entries(ETAPA_OS).map(([s, e]) => [e, s]));
const PAGINA_OS = 50;
let faseQuadroOS = 0,
  recargaQuadroOS = 0,
  arrastoOS = null;
const quadroOS = {
  view: 'board',
  fases: Object.fromEntries(FASES_OS.map(([s]) => [s, { rows: [], total: 0, fora: false }])),
  geral: { rows: [], total: 0 },
  geracao: 0,
  carregado: false,
  carregando: false,
  reiniciar: false,
  erro: '',
  arrastando: false,
  pendente: false,
  ligado: false,
  ignorarClique: false,
  otimista: null,
  contadores: {},
};
const movimentoOS = () => window.matchMedia('(prefers-reduced-motion: no-preference)').matches;
const celularOS = () => window.matchMedia('(max-width: 760px)').matches;
function iconeOS(nome) {
  return window.BookIcons ? BookIcons.svg(nome, 'book-icon kb-ico').outerHTML : '';
}
function nomeResponsavelOS(login) {
  return usuariosQueFinalizam().find((usuario) => usuario.login === login)?.nome || login || '';
}
function iniciaisOS(nome) {
  const partes = String(nome || '')
    .split('@')[0]
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (!partes.length) return '?';
  return (partes[0][0] + (partes.length > 1 ? partes.at(-1)[0] : '')).toUpperCase();
}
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
function linhaOS(id) {
  for (const fase of Object.values(quadroOS.fases))
    for (const linha of fase.rows) if (String(linha.id) === String(id)) return linha;
  return quadroOS.geral.rows.find((linha) => String(linha.id) === String(id)) || null;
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
function filtrosOS() {
  const valor = (id) => document.getElementById(id)?.value || '';
  const status = valor('filtroStatusOS');
  return {
    search: valor('filtroApartamento').trim(),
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
async function buscarPaginasOS(filtros, jaCarregados, reiniciar) {
  const paginas = reiniciar ? 1 : Math.max(1, Math.ceil(jaCarregados / PAGINA_OS));
  const vistos = new Set(),
    rows = [];
  let total = 0;
  for (let pagina = 0; pagina < paginas; pagina++) {
    const resultado = await paginaOS(filtros, pagina * PAGINA_OS);
    total = Number(resultado.total) || 0;
    for (const linha of resultado.rows || [])
      if (!vistos.has(String(linha.id))) {
        vistos.add(String(linha.id));
        rows.push(linha);
      }
    if (rows.length >= total || (resultado.rows || []).length < PAGINA_OS) break;
  }
  return { rows, total };
}
// Quadro numa consulta só (50 primeiros de cada fase e os totais). Se alguma fase já tem mais de
// uma página na tela, recarrega fase a fase para não perder o que foi carregado.
async function buscarQuadroOS(filtros, reiniciar) {
  if (!reiniciar && FASES_OS.some(([s]) => quadroOS.fases[s].rows.length > PAGINA_OS))
    return Promise.all(
      FASES_OS.map(([status]) =>
        filtros.phase && filtros.phase !== ETAPA_OS[status]
          ? null
          : buscarPaginasOS(
              { ...filtros, phase: ETAPA_OS[status] },
              quadroOS.fases[status].rows.length,
              false,
            ),
      ),
    );
  const resposta = await BookAPI.request(
    '/api/processes/services/board?filters=' + encodeURIComponent(JSON.stringify(filtros)),
  );
  return FASES_OS.map(([status]) => resposta.phases?.[ETAPA_OS[status]] || null);
}
async function carregarQuadroOS(reiniciar = false) {
  if (!window.BookWorkspace?.can('os')) return;
  const geracao = ++quadroOS.geracao,
    filtros = filtrosOS();
  reiniciar = reiniciar || quadroOS.reiniciar;
  quadroOS.reiniciar = false;
  quadroOS.carregando = true;
  document.getElementById('listaOS')?.setAttribute('aria-busy', 'true');
  try {
    if (quadroOS.view === 'board') {
      const resultados = await buscarQuadroOS(filtros, reiniciar);
      if (geracao !== quadroOS.geracao) return;
      FASES_OS.forEach(([status], i) => {
        quadroOS.fases[status] = resultados[i]
          ? { ...resultados[i], fora: false }
          : { rows: [], total: 0, fora: true };
      });
    } else {
      const resultado = await buscarPaginasOS(filtros, quadroOS.geral.rows.length, reiniciar);
      if (geracao !== quadroOS.geracao) return;
      quadroOS.geral = resultado;
    }
    quadroOS.carregado = true;
    quadroOS.erro = '';
  } catch (error) {
    if (geracao !== quadroOS.geracao) return;
    quadroOS.erro = error.message;
  }
  quadroOS.carregando = false;
  quadroOS.otimista = null;
  desenharQuadroOS();
}
async function carregarMaisOS(chave) {
  const filtros = filtrosOS(),
    alvo = chave === 'geral' ? quadroOS.geral : quadroOS.fases[chave];
  if (!alvo || alvo.carregandoMais) return;
  alvo.carregandoMais = true;
  desenharQuadroOS();
  try {
    const resultado = await paginaOS(
      chave === 'geral' ? filtros : { ...filtros, phase: ETAPA_OS[chave] },
      alvo.rows.length,
    );
    const vistos = new Set(alvo.rows.map((linha) => String(linha.id)));
    alvo.rows.push(...(resultado.rows || []).filter((linha) => !vistos.has(String(linha.id))));
    alvo.total = Number(resultado.total) || alvo.total;
  } catch (error) {
    avisoQuadroOS(error.message);
  } finally {
    alvo.carregandoMais = false;
    desenharQuadroOS();
  }
}
// Chamado por atualizarPainel() e ao entrar na aba: desenha o que já tem e busca de novo.
function mostrarOS() {
  ligarQuadroOS();
  window.BookOwner?.carregarPermissao();
  desenharQuadroOS();
  if (!window.BookWorkspace?.can('os')) return;
  quadroOS.carregando = true;
  clearTimeout(recargaQuadroOS);
  recargaQuadroOS = setTimeout(() => carregarQuadroOS(), 0);
}
function filtrarQuadroOS() {
  pintarFiltrosOS();
  quadroOS.carregando = true;
  clearTimeout(recargaQuadroOS);
  carregarQuadroOS(true);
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
  document.getElementById('filtroApartamento').value = consulta.search || '';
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
    botao = document.getElementById('filtrosOSBotao');
  if (!painel || !botao) return;
  painel.hidden = !abrir;
  botao.setAttribute('aria-expanded', String(abrir));
}
function pintarFiltrosOS() {
  const botao = document.getElementById('filtrosOSBotao');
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
  document.querySelectorAll('#visaoOS [data-kb-view]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.kbView === quadroOS.view));
  });
}
function avisoQuadroOS(texto) {
  const aviso = document.getElementById('avisoQuadroOS');
  if (aviso) aviso.textContent = texto;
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
/* ---------- desenho ---------- */
// Fases como devem aparecer agora: dados do servidor mais o card que acabou de ser solto.
function fasesVisiveisOS() {
  const fases = Object.fromEntries(
    FASES_OS.map(([status]) => [
      status,
      { ...quadroOS.fases[status], rows: [...quadroOS.fases[status].rows] },
    ]),
  );
  const mov = quadroOS.otimista;
  if (mov && fases[mov.de] && fases[mov.para]) {
    const indice = fases[mov.de].rows.findIndex((linha) => String(linha.id) === mov.id);
    if (indice >= 0) {
      const [linha] = fases[mov.de].rows.splice(indice, 1);
      fases[mov.de].total = Math.max(0, fases[mov.de].total - 1);
      fases[mov.para].rows.unshift(linha);
      fases[mov.para].total += 1;
    }
  }
  return fases;
}
function resumoQuadroOS(fases) {
  const resumo = document.getElementById('resumoListaOS');
  if (!resumo) return;
  if (quadroOS.erro) resumo.textContent = quadroOS.erro;
  else if (!quadroOS.carregado) resumo.textContent = 'Carregando cards…';
  else if (quadroOS.view === 'board') {
    const total = FASES_OS.reduce((n, [s]) => n + fases[s].total, 0),
      carregados = FASES_OS.reduce((n, [s]) => n + fases[s].rows.length, 0);
    resumo.textContent = total
      ? `${total} ${total === 1 ? 'card' : 'cards'} · ${fases['Em andamento'].total} em andamento${carregados < total ? ` · ${carregados} na tela` : ''}`
      : 'Nenhum card encontrado com esses filtros.';
  } else {
    const { rows, total } = quadroOS.geral;
    resumo.textContent = total
      ? `${total} ${total === 1 ? 'card' : 'cards'}${rows.length < total ? ` · ${rows.length} na tela` : ''}${quadroOS.view === 'agenda' ? ' · em ordem de prazo' : ''}`
      : 'Nenhum card encontrado com esses filtros.';
  }
}
function desenharQuadroOS() {
  const area = document.getElementById('listaOS');
  if (!area) return;
  if (quadroOS.arrastando) {
    quadroOS.pendente = true;
    return;
  }
  quadroOS.pendente = false;
  pintarFiltrosOS();
  const fases = fasesVisiveisOS();
  resumoQuadroOS(fases);
  area.setAttribute('aria-busy', String(quadroOS.carregando));
  area.dataset.view = quadroOS.view;
  if (!quadroOS.carregado) {
    area.innerHTML = `<p class="vazio">${escapar(quadroOS.erro || 'Carregando cards…')}</p>`;
    quadroOS.html = '';
    return;
  }
  // Recarregar não tira o foco do teclado: o mesmo cartão (ou seletor) volta a ficar focado.
  const focado = area.contains(document.activeElement) ? document.activeElement : null,
    chaveFoco = focado?.dataset.focusId
      ? '[data-focus-id="' + CSS.escape(focado.dataset.focusId) + '"]'
      : focado?.dataset.kbStatus
        ? '[data-kb-status="' + CSS.escape(focado.dataset.kbStatus) + '"]'
        : '';
  // Resposta igual à que está na tela não redesenha nada (sem pulo, sem perder rolagem).
  const mudou = quadroOS.view === 'board' ? desenharColunasOS(area, fases) : desenharListaOS(area);
  if (!mudou) return;
  BookLabels.hydrate(area);
  if (chaveFoco) area.querySelector(chaveFoco)?.focus({ preventScroll: true });
}
function desenharColunasOS(area, fases) {
  const podeCriar = BookWorkspace.can('os'),
    anteriores = quadroOS.contadores;
  const quantidade = (status) => (fases[status].fora ? 0 : fases[status].total);
  const rotulo = (status, nome) =>
    fases[status].fora
      ? `${nome}: fora do filtro de status`
      : `${nome}: ${quantidade(status)} ${quantidade(status) === 1 ? 'card' : 'cards'}`;
  const abas = FASES_OS.map(
    ([status, nome]) =>
      `<button type="button" data-fase="${status}" aria-label="${escapar(rotulo(status, nome))}"><b>${fases[status].fora ? '–' : quantidade(status)}</b><span>${nome}</span></button>`,
  ).join('');
  const colunas = FASES_OS.map(([status, nome], i) => {
    const fase = fases[status];
    const criar =
      i === 0 && podeCriar
        ? `<button type="button" class="kb-add" data-kb-add>${iconeOS('plus')}<span>Criar novo card</span></button>`
        : '';
    const cartoes = fase.rows.map((linha) => cartaoOS(dadosOS(linha))).join('');
    const vazio = fase.fora
      ? '<p class="kb-empty">Fora do filtro de status.</p>'
      : fase.rows.length
        ? ''
        : '<p class="kb-empty">Nenhum card nesta fase.</p>';
    const mais =
      !fase.fora && fase.rows.length < fase.total
        ? `<button type="button" class="kb-more" data-kb-more="${status}" ${fase.carregandoMais ? 'disabled' : ''}>${fase.carregandoMais ? 'Carregando…' : 'Carregar mais'} <span>${fase.rows.length} de ${fase.total}</span></button>`
        : '';
    return `<section class="kb-phase" data-fase="${status}" aria-label="${escapar(rotulo(status, nome))}"><div class="kb-ph"><h3>${nome}</h3><span>${fase.fora ? '–' : quantidade(status)}</span></div>${criar}${cartoes}${vazio}${mais}</section>`;
  }).join('');
  const html = `<div class="kb-wrap"><div class="kb-tabs" role="group" aria-label="Fases do quadro">${abas}<i class="kb-ind" aria-hidden="true"></i></div><div class="kb-board">${colunas}</div></div>`;
  if (html === quadroOS.html && area.querySelector('.kb-board')) return false;
  quadroOS.html = html;
  const rolagem = area.querySelector('.kb-board')?.scrollLeft || 0;
  area.innerHTML = html;
  marcarFaseOS(faseQuadroOS);
  const quadro = area.querySelector('.kb-board');
  if (celularOS()) irParaFaseOS(faseQuadroOS, false);
  else quadro.scrollLeft = rolagem;
  // Contador que mudou sobe ou desce com cor, como no protótipo.
  const atuais = {};
  for (const [status] of FASES_OS) {
    atuais[status] = fases[status].fora ? null : quantidade(status);
    const antes = anteriores[status];
    if (movimentoOS() && antes != null && atuais[status] != null && antes !== atuais[status])
      area
        .querySelector(`.kb-phase[data-fase="${status}"] .kb-ph span`)
        ?.classList.add(atuais[status] > antes ? 'kb-inc' : 'kb-dec');
  }
  quadroOS.contadores = atuais;
  pintarIndicadorOS();
  return true;
}
function desenharListaOS(area) {
  const hoje = BookPeriods.today(),
    agenda = quadroOS.view === 'agenda';
  const linhas = [...quadroOS.geral.rows];
  if (agenda)
    linhas.sort(
      (a, b) =>
        String(a.data.vencimento || '9999-12-31').localeCompare(
          String(b.data.vencimento || '9999-12-31'),
        ) || String(b.id).localeCompare(String(a.id)),
    );
  const linhaHtml = (linha) => {
    const o = dadosOS(linha),
      id = String(linha.id),
      status = statusDaLinhaOS(linha),
      prazo = BookProcesses.deadlineState(o, hoje),
      urgencia = urgenciaOS(o),
      responsavel = nomeResponsavelOS(o.responsavelLogin);
    return `<tr data-id="${escapar(id)}" data-urgency="${urgencia || 'none'}"><td data-l="Título"><button type="button" class="kb-link" data-kb-open="${escapar(id)}" data-focus-id="os-${escapar(id)}">${escapar(o.titulo || 'Card sem título')}</button><div class="label-chips" data-label-card="${escapar(id)}"></div></td><td data-l="Fase"><span class="kb-pill" data-fase="${escapar(status)}">${BookProcesses.orderStatusLabel(status)}</span></td><td data-l="Apartamento">${escapar(o.hotel)} · ${escapar(o.apartamento)}</td><td data-l="Prazo"><span class="${prazo === 'late' ? 'kb-late' : ''}">${o.vencimento ? formatarData(o.vencimento) : 'Sem prazo'}${prazo === 'late' ? ' · Vencida' : prazo === 'today' ? ' · Hoje' : ''}</span></td><td data-l="Urgência">${escapar(urgencia ? BookProcesses.urgencyLabel(urgencia) : 'Não informada')}</td><td data-l="Responsável">${escapar(responsavel || 'A definir')}</td></tr>`;
  };
  let corpo = '';
  if (agenda) {
    let dia = null;
    for (const linha of linhas) {
      const data = linha.data.vencimento || '';
      if (data !== dia) {
        dia = data;
        const titulo = !data
          ? 'Sem prazo'
          : formatarData(data) + (data === hoje ? ' · Hoje' : data < hoje ? ' · Vencido' : '');
        corpo += `<tr class="kb-day"><th colspan="6" scope="colgroup">${escapar(titulo)}</th></tr>`;
      }
      corpo += linhaHtml(linha);
    }
  } else corpo = linhas.map(linhaHtml).join('');
  const { rows, total, carregandoMais } = quadroOS.geral;
  const mais =
    rows.length < total
      ? `<button type="button" class="kb-more" data-kb-more="geral" ${carregandoMais ? 'disabled' : ''}>${carregandoMais ? 'Carregando…' : 'Carregar mais'} <span>${rows.length} de ${total}</span></button>`
      : '';
  const html = linhas.length
    ? `<div class="kb-list"><table class="kb-table"><caption class="kb-sr">${agenda ? 'Agenda dos cards por prazo' : 'Lista dos cards'}</caption><thead><tr><th scope="col">Título</th><th scope="col">Fase</th><th scope="col">Apartamento</th><th scope="col">Prazo</th><th scope="col">Urgência</th><th scope="col">Responsável</th></tr></thead><tbody>${corpo}</tbody></table>${mais}</div>`
    : '<p class="kb-empty">Nenhum card encontrado com esses filtros.</p>';
  if (html === quadroOS.html) return false;
  quadroOS.html = html;
  area.innerHTML = html;
  return true;
}
/* ---------- abas do celular (deslizar entre fases) ---------- */
function irParaFaseOS(indice, suave = true) {
  const quadro = document.querySelector('#listaOS .kb-board');
  const coluna = quadro?.children[indice];
  if (!coluna) return;
  const comportamento = suave && movimentoOS() ? 'smooth' : 'auto';
  quadro.scrollTo({ left: coluna.offsetLeft - quadro.offsetLeft, behavior: comportamento });
  marcarFaseOS(indice);
}
function marcarFaseOS(indice) {
  faseQuadroOS = indice;
  document.querySelectorAll('#listaOS .kb-tabs button').forEach((aba, i) => {
    aba.classList.toggle('on', i === indice);
    if (i === indice) aba.setAttribute('aria-current', 'true');
    else aba.removeAttribute('aria-current');
  });
}
function pintarIndicadorOS() {
  const quadro = document.querySelector('#listaOS .kb-board'),
    indicador = document.querySelector('#listaOS .kb-ind');
  if (!quadro || !indicador) return;
  const posicao = quadro.scrollLeft / (quadro.clientWidth || 1);
  indicador.style.transform = `translateX(${posicao * 100}%)`;
  return posicao;
}
/* ---------- eventos (ligados uma vez; o quadro é redesenhado por dentro) ---------- */
function ligarQuadroOS() {
  const area = document.getElementById('listaOS');
  if (!area || quadroOS.ligado) return;
  quadroOS.ligado = true;
  area.addEventListener('click', (event) => {
    const alvo = event.target;
    const aba = alvo.closest('.kb-tabs button');
    if (aba) return irParaFaseOS([...aba.parentElement.querySelectorAll('button')].indexOf(aba));
    if (alvo.closest('[data-kb-add]')) return abrirFormularioOS();
    const mais = alvo.closest('[data-kb-more]');
    if (mais) return carregarMaisOS(mais.dataset.kbMore);
    const abrir = alvo.closest('[data-kb-open]');
    if (abrir) {
      if (quadroOS.ignorarClique) return;
      incluirOS(linhaOS(abrir.dataset.kbOpen));
      abrirOS(abrir.dataset.kbOpen);
    }
  });
  area.addEventListener('change', (event) => {
    const campo = event.target.closest('select[data-kb-status]');
    if (!campo) return;
    incluirOS(linhaOS(campo.dataset.kbStatus));
    alterarStatusOS(campo.dataset.kbStatus, campo.value);
  });
  let quadroPendente = 0;
  // A rolagem não sobe pela página; a escuta na captura pega a do quadro redesenhado.
  area.addEventListener(
    'scroll',
    (event) => {
      if (!event.target.classList?.contains('kb-board') || quadroPendente) return;
      quadroPendente = requestAnimationFrame(() => {
        quadroPendente = 0;
        const quadro = event.target;
        if (quadro.scrollWidth <= quadro.clientWidth + 1) return;
        const posicao = pintarIndicadorOS();
        marcarFaseOS(Math.min(FASES_OS.length - 1, Math.round(posicao)));
      });
    },
    { capture: true, passive: true },
  );
  area.addEventListener('pointerdown', iniciarToqueOS);
  document.getElementById('filtrosOSBotao')?.addEventListener('click', () => {
    abrirPainelFiltrosOS(document.getElementById('filtrosOS').hidden);
  });
  document.querySelectorAll('#visaoOS [data-kb-view]').forEach((botao) => {
    botao.addEventListener('click', () => {
      if (quadroOS.view === botao.dataset.kbView) return;
      quadroOS.view = botao.dataset.kbView;
      quadroOS.carregado = false;
      filtrarQuadroOS();
      desenharQuadroOS();
    });
  });
  document.querySelectorAll('#visaoOS [data-kb-action]').forEach((botao) => {
    botao.addEventListener('click', () => {
      const acao = botao.dataset.kbAction;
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
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && arrastoOS && !arrastoOS.soltando) {
      event.preventDefault();
      arrastoOS.cancelar();
    }
  });
}
/* ---------- arrastar entre fases (computador), com a mola do protótipo ---------- */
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
function ancoraFinalOS(coluna) {
  return coluna.querySelector(':scope > .kb-more') || null;
}
function iniciarToqueOS(event) {
  if (celularOS() || event.button > 0 || event.pointerType === 'touch' || arrastoOS) return;
  if (quadroOS.view !== 'board' || quadroOS.arrastando) return;
  const cartao = event.target.closest('.kb-card.kb-drag');
  if (!cartao || event.target.closest('.kb-move')) return;
  const linha = linhaOS(cartao.dataset.id);
  if (!linha || !BookWorkspace.can('os')) return;
  const inicioX = event.clientX,
    inicioY = event.clientY;
  let iniciou = false;
  const mover = (ev) => {
    if (!iniciou) {
      if (Math.hypot(ev.clientX - inicioX, ev.clientY - inicioY) < 4) return;
      iniciou = true;
      comecarArrastoOS(event, cartao, linha);
    }
    if (!arrastoOS || arrastoOS.soltando) return;
    arrastoOS.tx = ev.clientX;
    arrastoOS.ty = ev.clientY;
    posicionarArrastoOS(ev.clientX, ev.clientY);
  };
  const soltar = () => {
    removeEventListener('pointermove', mover);
    removeEventListener('pointerup', soltar);
    removeEventListener('pointercancel', soltar);
    if (!iniciou || !arrastoOS || arrastoOS.soltando) return;
    // O clique que vem junto com o soltar não abre o card.
    quadroOS.ignorarClique = true;
    setTimeout(() => (quadroOS.ignorarClique = false), 0);
    arrastoOS.soltar();
  };
  addEventListener('pointermove', mover);
  addEventListener('pointerup', soltar);
  addEventListener('pointercancel', soltar);
}
function comecarArrastoOS(event, cartao, linha) {
  const quadro = cartao.closest('.kb-board'),
    r = cartao.getBoundingClientRect(),
    fantasma = cartao.cloneNode(true),
    o = dadosOS(linha);
  fantasma.classList.add('kb-ghost');
  fantasma.setAttribute('aria-hidden', 'true');
  fantasma.inert = true;
  fantasma.querySelectorAll('[data-focus-id],[data-kb-open],[data-kb-status]').forEach((n) => {
    n.removeAttribute('data-focus-id');
    n.removeAttribute('data-kb-open');
    n.removeAttribute('data-kb-status');
  });
  fantasma.style.width = cartao.offsetWidth + 'px';
  const gx = event.clientX - r.left,
    gy = event.clientY - r.top;
  fantasma.style.transformOrigin = `${gx}px ${gy}px`;
  fantasma.style.transform = `translate(${r.left}px,${r.top}px)`;
  document.body.append(fantasma);
  document.body.classList.add('kb-dragging');
  window.getSelection?.()?.removeAllRanges();
  const de = cartao.parentElement,
    proximoOriginal = cartao.nextElementSibling,
    vaga = document.createElement('div');
  vaga.className = 'kb-slot';
  vaga.style.height = cartao.offsetHeight + 'px';
  de.insertBefore(vaga, cartao);
  cartao.remove();
  quadroOS.arrastando = true;
  const bloqueios = new Map();
  for (const coluna of quadro.querySelectorAll('.kb-phase')) {
    const motivo = coluna === de ? '' : motivoBloqueioOS(o, coluna.dataset.fase);
    if (motivo) {
      bloqueios.set(coluna, motivo);
      coluna.classList.add('kb-off');
      coluna.setAttribute('aria-disabled', 'true');
      const nota = document.createElement('p');
      nota.className = 'kb-deny';
      nota.textContent = 'Indisponível: ' + motivo;
      coluna.querySelector('.kb-ph').after(nota);
    } else if (coluna !== de) coluna.classList.add('kb-ok');
  }
  const d = {
    cartao,
    linha,
    o,
    quadro,
    fantasma,
    vaga,
    de,
    proximoOriginal,
    bloqueios,
    gx,
    gy,
    x: event.clientX,
    y: event.clientY,
    tx: event.clientX,
    ty: event.clientY,
    vx: 0,
    vy: 0,
    r: 0,
    s: 1,
    ts: 1.03,
    vs: 0,
    t: 0,
    soltando: false,
  };
  d.soltar = () => {
    const alvo = d.vaga.getBoundingClientRect();
    d.soltando = true;
    d.tx = alvo.left + d.gx;
    d.ty = alvo.top + d.gy;
    d.ts = 1;
    d.fantasma.classList.add('kb-drop');
  };
  d.cancelar = () => {
    voltarVagaOS(d);
    d.soltar();
  };
  arrastoOS = d;
  requestAnimationFrame(quadroMolaOS);
}
function voltarVagaOS(d) {
  const destino =
    d.proximoOriginal && d.proximoOriginal.parentElement === d.de
      ? d.proximoOriginal
      : ancoraFinalOS(d.de);
  if (d.vaga.parentElement !== d.de || d.vaga.nextElementSibling !== destino)
    flipOS(d.quadro, () => d.de.insertBefore(d.vaga, destino));
}
// Os outros cartões deslizam para abrir espaço (técnica FLIP), só com movimento liberado.
function flipOS(quadro, mudar) {
  if (!movimentoOS()) return mudar();
  const cartoes = [...quadro.querySelectorAll('.kb-card')],
    antes = new Map(cartoes.map((c) => [c, c.getBoundingClientRect()]));
  mudar();
  for (const c of cartoes) {
    const a = antes.get(c),
      r = c.getBoundingClientRect(),
      dx = a.left - r.left,
      dy = a.top - r.top;
    if (!dx && !dy) continue;
    c.classList.remove('kb-flip');
    c.style.transform = `translate(${dx}px,${dy}px)`;
    c.getBoundingClientRect();
    c.classList.add('kb-flip');
    c.style.transform = '';
    c.addEventListener('transitionend', () => c.classList.remove('kb-flip'), { once: true });
  }
}
function posicionarArrastoOS(x, y) {
  const d = arrastoOS,
    colunas = [...d.quadro.querySelectorAll('.kb-phase')];
  const coluna =
    colunas.find((c) => {
      const r = c.getBoundingClientRect();
      return x >= r.left - 8 && x <= r.right + 8;
    }) || null;
  // Fora das colunas (no vão entre elas) a vaga fica onde está, como no protótipo.
  if (!coluna) return;
  colunas.forEach((c) => c.classList.toggle('kb-over', c === coluna));
  if (coluna === d.de || d.bloqueios.has(coluna)) {
    avisoQuadroOS(d.bloqueios.get(coluna) || '');
    return voltarVagaOS(d);
  }
  avisoQuadroOS('');
  const cartoes = [...coluna.querySelectorAll(':scope > .kb-card')];
  const proximo =
    cartoes.find((c) => {
      const r = c.getBoundingClientRect();
      return y < r.top + r.height / 2;
    }) || ancoraFinalOS(coluna);
  if (d.vaga.parentElement === coluna && d.vaga.nextElementSibling === proximo) return;
  flipOS(d.quadro, () => coluna.insertBefore(d.vaga, proximo));
}
function quadroMolaOS(t) {
  const d = arrastoOS;
  if (!d) return;
  const dt = Math.min(0.032, (t - (d.t || t)) / 1000 || 0.016),
    k = 560,
    c = 2 * Math.sqrt(k) * 0.74;
  d.t = t;
  if (movimentoOS()) {
    for (const eixo of ['x', 'y']) {
      const v = 'v' + eixo,
        a = -k * (d[eixo] - d['t' + eixo]) - c * d[v];
      d[v] += a * dt;
      d[eixo] += d[v] * dt;
    }
    const giro = d.soltando ? 0 : Math.max(-3, Math.min(3, d.vx / 120));
    d.r += (giro - d.r) * Math.min(1, dt * 14);
    const as = -k * (d.s - d.ts) - c * d.vs;
    d.vs += as * dt;
    d.s += d.vs * dt;
  } else {
    d.x = d.tx;
    d.y = d.ty;
    d.vx = d.vy = d.vs = d.r = 0;
    d.s = d.ts;
  }
  d.fantasma.style.transform = `translate(${d.x - d.gx}px,${d.y - d.gy}px) scale(${d.s}) rotate(${d.r}deg)`;
  // Perto da borda da janela a página rola junto, para alcançar cards longe da vista.
  if (!d.soltando && (d.ty < 48 || d.ty > innerHeight - 48)) {
    window.scrollBy(0, d.ty < 48 ? -14 : 14);
    posicionarArrastoOS(d.tx, d.ty);
  }
  if (
    d.soltando &&
    Math.abs(d.x - d.tx) < 0.4 &&
    Math.abs(d.y - d.ty) < 0.4 &&
    Math.hypot(d.vx, d.vy) < 6 &&
    Math.abs(d.s - d.ts) < 0.002
  )
    return terminarArrastoOS();
  requestAnimationFrame(quadroMolaOS);
}
function terminarArrastoOS() {
  const d = arrastoOS;
  arrastoOS = null;
  const para = d.vaga.parentElement,
    destino = para?.dataset.fase,
    id = String(d.linha.id);
  d.quadro.querySelectorAll('.kb-phase').forEach((c) => {
    c.classList.remove('kb-off', 'kb-ok', 'kb-over');
    c.removeAttribute('aria-disabled');
  });
  d.quadro.querySelectorAll('.kb-deny').forEach((n) => n.remove());
  d.fantasma.remove();
  document.body.classList.remove('kb-dragging');
  // O card volta exatamente para onde estava (mesma coluna e mesma posição).
  const devolver = () => {
    d.vaga.remove();
    d.de.insertBefore(
      d.cartao,
      d.proximoOriginal && d.proximoOriginal.parentElement === d.de
        ? d.proximoOriginal
        : ancoraFinalOS(d.de),
    );
    quadroOS.arrastando = false;
    if (quadroOS.pendente) desenharQuadroOS();
  };
  if (!para || para === d.de || d.bloqueios.has(para)) return devolver();
  if (destino === 'Finalizada') {
    // Finalizar só pelo fluxo de fechamento (o mesmo do botão): o card volta e o formulário abre.
    devolver();
    incluirOS(d.linha);
    return alterarStatusOS(id, 'Finalizada');
  }
  d.vaga.remove();
  quadroOS.arrastando = false;
  quadroOS.otimista = { id, de: d.de.dataset.fase, para: destino };
  incluirOS(d.linha);
  desenharQuadroOS();
  Promise.resolve(alterarStatusOS(id, destino))
    .catch((error) => alert(error.message))
    .finally(() => {
      // Cancelou o motivo ou o servidor recusou: o card volta para onde estava.
      if (osList().find((o) => String(o.id) === id)?.status !== destino) {
        quadroOS.otimista = null;
        desenharQuadroOS();
      }
      carregarQuadroOS();
    });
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
    ? `<h3>Dados do fechamento</h3><p><b>Data de fechamento:</b> ${formatarData(o.fechamento.data)}</p><p><b>Serviço executado por terceiro:</b> ${escapar(o.fechamento.terceiro)}</p><p><b>Valor do serviço:</b> ${formatarMoeda(o.fechamento.valorServico)}</p><p><b>Tipo de material:</b> ${escapar(o.fechamento.tipoMaterial)}</p><p><b>Valor do material:</b> ${formatarMoeda(o.fechamento.valorMaterial)}</p><p><b>Descrição do material:</b> ${escapar(o.fechamento.descricaoMaterial || 'Não informado')}</p><p><b>Responsável pelo pagamento:</b> ${escapar(o.fechamento.responsavelPagamento)}</p><p><b>Quem executou:</b> ${escapar(o.fechamento.executadoPor)}</p><p><b>Custo total:</b> ${formatarMoeda(o.fechamento.custoTotal)}</p><p><b>Observações:</b> ${escapar(o.fechamento.observacao || 'Nenhuma')}</p><h4>Fotos do serviço concluído</h4>${fotosFechamento || '<p>Nenhuma foto anexada.</p>'}`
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
  area.innerHTML = `<div class="cm-head"><p class="cm-crumb">Cards<span aria-hidden="true">/</span><b>${escapar(fase)}</b></p><h2 id="osDetalhesTitulo">${escapar(o.titulo || 'Card')}</h2><p class="cm-meta">${escapar(o.hotel)} · Apto ${escapar(o.apartamento)}</p></div><div class="cm-body"><div class="cm-l" id="osDetalhesCampos"><section class="cm-sec"><h3>Descrição</h3><p class="cm-desc">${escapar(o.descricao) || 'Sem descrição.'}</p></section><section class="cm-sec cm-files"><h3>Anexos e arquivos</h3>${anexos}</section><section class="cm-sec cm-close">${o.fechamento ? '' : '<h3>Fechamento</h3>'}${fechamento}</section></div><aside class="cm-r" aria-label="Fase, resumo e ações do card"><section class="cm-box"><h3>Fase</h3><ol class="cm-steps">${passos}</ol><label class="cm-field">Status do card<select id="osDetalheStatus" data-on-change="alterarStatusOS(${Number(o.id)},this.value)" ${BookWorkspace.can('os') && !o.importacao?.parcial ? '' : 'disabled'}>${opcoesStatusOS(status)}</select></label>${o.motivoRecusa ? `<p class="cm-note"><b>${status === 'Recusada' ? 'Motivo da recusa' : 'Último motivo de recusa'}:</b> ${escapar(o.motivoRecusa)}</p>` : ''}</section><section class="cm-box"><h3>Resumo</h3><div class="cm-resumo"><p><b>Card #:</b> ${escapar(o.id)}</p><p><b>Hotel:</b> ${escapar(o.hotel)}</p><p><b>Apartamento:</b> ${escapar(o.apartamento)}</p><p><b>Abertura:</b> ${escapar(o.data)}</p><p class="deadline deadline-${prazo}"><b>Vencimento:</b> ${formatarData(o.vencimento)}</p><p><b>Urgência:</b> ${escapar(o.importacao?.parcial && !o.prioridadeDefinidaPeloAdmin ? 'Não informada' : BookProcesses.urgencyBadge(o.prioridade))}</p>${vinculo}</div></section></aside></div>`;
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
  document.getElementById('osDetalhesModal').style.display = 'block';
  window.BookRoutine?.orderOpened(String(o.id));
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
    '<form><h2>Editar card</h2><p>Status e histórico de origem são preservados.</p><label>Título<input name="titulo" required maxlength="200"></label><label>Descrição<textarea name="descricao" maxlength="10000"></textarea></label><label>Urgência<select name="prioridade"><option value="">Não informada</option><option value="Urgente">🔴⚠️ Alta</option><option value="Alta">🟡⚠️ Média</option><option value="Normal">🟢⚠️ Baixa</option></select></label><label>Vencimento<input name="vencimento" type="date"></label><p role="status"></p><button type="button">Cancelar</button><button type="submit">Salvar alterações</button></form>';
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
