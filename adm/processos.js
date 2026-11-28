/* Chamados, Vistorias, Quebras e Feedbacks no mesmo quadro (pacote P3), iguais ao protótipo:
   fases, cartões, card aberto com etapas, Mover e Outra fase, formulários de criar (N2 a N5) e
   comentários no card (Q21). Os dados vêm das leituras por fase da migração 46
   (GET /api/processes/board e /api/processes/page) e as gravações usam as rotas de sempre:
   chamado por /api/data, quebra por /api/processes, feedback por /api/feedbacks e
   /api/processes/flow, vistoria por /api/inspection-tasks. */
window.BookProcessos = (() => {
  const Q = BookQuadro;
  const esc = Q.esc;
  const req = (url, body) =>
    BookAPI.request(url, body ? { method: 'POST', body: JSON.stringify(body) } : {});
  const COR = {
    azul: 'var(--brand)',
    laranja: 'var(--orange)',
    verde: 'var(--ok)',
    cinza: 'var(--n700)',
    amarelo: '#D69000',
  };
  // Como no protótipo: "Unique · 1309" e "Lume · 51".
  const curto = (hotel) =>
    String(hotel || '')
      .replace(/ Residence$/, '')
      .replace(/ Alto da Boa Vista$/, '');
  const apt = (hotel, apartamento) => curto(hotel) + (apartamento ? ' · ' + apartamento : '');
  const hoje = () => BookPeriods.today();
  const somarDias = (dias) => {
    const d = new Date(hoje() + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + dias);
    return d.toISOString().slice(0, 10);
  };
  const moeda = (v) => (window.formatarMoeda ? formatarMoeda(v) : 'R$ ' + v);
  // "há 12 min", "há 2 h", "ontem" e "dd/mm", como os cartões de chamado do protótipo.
  function quando(iso, reserva = '') {
    const t = Date.parse(iso);
    // Sem data gravada pelo banco: usa o dia do campo "data" (dd/mm/aaaa, hora).
    if (!Number.isFinite(t)) return /^(\d{2}\/\d{2})\//.exec(reserva || '')?.[1] || '';
    const min = Math.round((Date.now() - t) / 60000);
    if (min < 60) return 'há ' + Math.max(1, min) + ' min';
    if (min < 24 * 60) return 'há ' + Math.round(min / 60) + ' h';
    if (min < 48 * 60) return 'ontem';
    return new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  }
  let pessoas = [];
  const nomePessoa = (id) => pessoas.find((p) => p.id === id)?.nome || '';
  async function carregarPessoas() {
    if (pessoas.length) return;
    try {
      pessoas = (await req('/api/users')).filter((p) => p.funcao === 'adm');
    } catch {
      pessoas = [];
    }
  }
  const lerArquivo = (arquivo) =>
    new Promise((resolve, reject) => {
      const leitor = new FileReader();
      leitor.onload = () => resolve({ nome: arquivo.name, dados: leitor.result });
      leitor.onerror = () => reject(Error('Não foi possível ler ' + arquivo.name));
      leitor.readAsDataURL(arquivo);
    });
  async function anexosDe(arquivos) {
    BookStore.validateFiles(arquivos);
    if (
      arquivos.some((a) => a.size > 5 * 1024 * 1024) ||
      arquivos.reduce((t, a) => t + a.size, 0) > 10 * 1024 * 1024
    )
      throw Error('Cada anexo pode ter até 5 MB e o conjunto até 10 MB.');
    return Promise.all(arquivos.map(lerArquivo));
  }
  /* ---------- campos comuns do formulário e do card aberto ---------- */
  const campoCondominio = (valor = '') => ({
    n: 'c',
    label: 'Condomínio',
    tipo: 'select',
    opcoes: () => BookCatalog.hotels,
    valor: valor || BookCatalog.hotels[0],
    aoMudar(el, form) {
      const sel = form.elements.a;
      const atual = sel.value;
      sel.replaceChildren(
        new Option('Selecione o apartamento', ''),
        ...BookStore.apartments(el.value).map((a) => new Option(a, a)),
      );
      if ([...sel.options].some((o) => o.value === atual)) sel.value = atual;
    },
  });
  const campoApartamento = {
    n: 'a',
    label: 'Apartamento',
    tipo: 'select',
    opcoes: [],
    vazio: 'Selecione o apartamento',
    obrigatorio: true,
  };
  const campoUrgencia = {
    n: 'u',
    label: 'Urgência',
    tipo: 'select',
    opcoes: [
      ['Urgente', 'Alta'],
      ['Alta', 'Média'],
      ['Normal', 'Baixa'],
    ],
    valor: 'Alta',
  };
  // Campo do card aberto (rótulo em cima, como no protótipo); valor editável ou só leitura.
  function fld(label, inner, { cheio = false, obrigatorio = false, nome = '' } = {}) {
    return `<div class="pq-f${cheio ? ' full' : ''}"${nome ? ` data-cf="${esc(nome)}"` : ''}><label${nome ? ` for="pq-cf-${esc(nome)}"` : ''}>${esc(label)}${obrigatorio ? ' <i>*</i>' : ''}</label>${inner}<small class="pq-err" hidden></small></div>`;
  }
  function sel(nome, opcoes, valor, { vazio = '', desligado = false } = {}) {
    const lista = opcoes.map((o) => (Array.isArray(o) ? o : [o, o]));
    if (valor && !lista.some(([v]) => v === valor)) lista.unshift([valor, valor]);
    return `<select class="pq-in" id="pq-cf-${esc(nome)}" name="${esc(nome)}"${desligado ? ' disabled' : ''}>${vazio ? `<option value="">${esc(vazio)}</option>` : ''}${lista.map(([v, t]) => `<option value="${esc(v)}"${v === valor ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  }
  const texto = (nome, valor, extra = '') =>
    `<input class="pq-in" id="pq-cf-${esc(nome)}" name="${esc(nome)}" value="${esc(valor ?? '')}" autocomplete="off" data-no-dictation${extra}>`;
  const leitura = (valor, vazio = '—') => `<div class="pq-in pq-ro">${esc(valor || vazio)}</div>`;
  function fotos(lista) {
    const itens = (lista || []).filter((a) => a?.dados);
    if (!itens.length) return '<p class="pq-muted">Nenhuma foto.</p>';
    return `<div class="pq-files">${itens
      .map((a) =>
        /\.(png|jpe?g|webp|gif)$/i.test(a.nome || '') || String(a.dados).startsWith('data:image')
          ? `<a class="pq-thumb" href="${esc(a.dados)}" target="_blank" rel="noopener" title="${esc(a.nome)}"><img src="${esc(a.dados)}" alt="${esc(a.nome)}" loading="lazy" decoding="async"></a>`
          : `<a class="pq-thumb pq-doc" href="${esc(a.dados)}" target="_blank" rel="noopener">${esc(a.nome || 'Arquivo')}</a>`,
      )
      .join('')}</div>`;
  }
  const valorCampo = (el, nome) => el.querySelector(`[name="${nome}"]`)?.value?.trim() ?? '';
  function marcarCampo(el, nome, erro) {
    const box = el.querySelector(`[data-cf="${nome}"]`);
    if (!box) return;
    box.classList.toggle('pq-bad', !!erro);
    const s = box.querySelector('.pq-err');
    s.textContent = erro || '';
    s.hidden = !erro;
  }
  // Fase final só com os obrigatórios ("Preencha os campos obrigatórios para finalizar.").
  function conferir(el, obrigatorios) {
    let primeiro = null;
    for (const nome of obrigatorios) {
      const vazio = !valorCampo(el, nome);
      marcarCampo(el, nome, vazio ? 'Preencha este campo' : '');
      if (vazio && !primeiro) primeiro = el.querySelector(`[name="${nome}"]`);
    }
    if (!primeiro) return true;
    primeiro.focus();
    throw Error('Preencha os campos obrigatórios para finalizar.');
  }

  /* ---------- processos ---------- */
  const P = {};
  function quadroDe(processo, tab) {
    return {
      quadro: async (f) =>
        (
          await req(
            '/api/processes/board?process=' +
              processo +
              '&filters=' +
              encodeURIComponent(JSON.stringify(f)),
          )
        ).phases,
      pagina: (f, offset) =>
        req(
          '/api/processes/page?process=' +
            processo +
            '&offset=' +
            offset +
            '&filters=' +
            encodeURIComponent(JSON.stringify(f)),
        ),
      pode: () => !!window.BookWorkspace?.can(tab),
      podeCriar: () => BookWorkspace.can(tab),
      podeMover: () => BookWorkspace.can(tab),
      contarFiltros: (st) => st.filtros.urg.length + (st.filtros.late ? 1 : 0),
      prazoDe: (row) => row.due,
    };
  }
  // Depois de gravar: o quadro recarrega e o card aberto volta com a versão nova.
  async function recarregar(processo, reabrirId) {
    const p = P[processo];
    await p.motor.carregar();
    if (!reabrirId) return Q.fechar();
    const row = p.motor.linhaPorId(reabrirId);
    if (row) p.abrir(row);
    else Q.fechar();
  }
  function avisar(processo, texto) {
    P[processo].motor.aviso(texto, true);
    clearTimeout(P[processo].avisoTempo);
    P[processo].avisoTempo = setTimeout(() => P[processo].motor.aviso(''), 4000);
  }

  /* ===== Chamados: Novo, Em análise, Virou card, Fechado (R3) ===== */
  const CHAMADO_CATEGORIAS = ['Hidráulica', 'Elétrica', 'Hóspede', 'Outro'];
  P.chamados = {
    tab: 'chamados',
    nome: 'Chamados',
    criarRotulo: 'Novo chamado',
    fases: [
      { id: 'Novo', nome: 'Novo', cor: COR.azul },
      { id: 'Em análise', nome: 'Em análise', cor: COR.laranja },
      { id: 'Virou card', nome: 'Virou card', cor: COR.verde },
      { id: 'Fechado', nome: 'Fechado', cor: COR.cinza },
    ],
    cartao(row) {
      const d = row.data || {};
      const etiquetas = [];
      if (d.categoria) etiquetas.push([d.categoria, d.categoria === 'Hóspede' ? 'blue' : 'gray']);
      if (row.cardId) etiquetas.push(['Card #' + row.cardId, 'blue']);
      return {
        id: row.id,
        foco: 'chamado',
        titulo: d.assunto || 'Chamado sem assunto',
        apt: apt(row.hotel, row.apartment),
        etiquetas,
        urgencia: row.urgency || 'none',
        tom: row.phase === 'Virou card' ? 'green' : row.phase === 'Fechado' ? 'mute' : undefined,
        feito: row.phase === 'Fechado',
        prazo: { texto: quando(d.criadaEm, d.data) },
        anexos: d.anexoData ? 1 : 0,
        comentarios: Number(row.comments) || 0,
        avatar: Q.iniciais(d.criadaPor),
        avatarTitulo: d.criadaPor ? 'Aberto por ' + d.criadaPor : '',
        arrastavel: true,
      };
    },
    bloqueio(row, para) {
      if (row.cardId && ['Novo', 'Em análise'].includes(para))
        return `Este chamado já virou o card #${row.cardId}.`;
      if (para === 'Virou card' && !BookWorkspace.can('os'))
        return 'Abrir card de serviço exige acesso a Cards.';
      return '';
    },
    // Virou card abre o formulário do card de serviço; ele só muda de fase depois de salvo.
    antesDeMover: (row, para) => para === 'Virou card',
    async mover(row, para) {
      const d = { ...row.data };
      if (para === 'Virou card') {
        if (row.cardId) return false;
        Q.fechar();
        abrirFormularioOS(String(row.id));
        return false;
      }
      if (para === 'Fechado') {
        d.status = 'Fechado';
        d.fechadaEm = new Date().toISOString();
      } else {
        if (row.cardId) throw Error(`Este chamado já virou o card #${row.cardId}.`);
        d.status = 'Aberto';
        d.fase = para;
        delete d.fechadaEm;
      }
      await gravarChamado(row, d);
      return true;
    },
    criar() {
      Q.folha({
        titulo: 'Novo chamado',
        enviar: 'Abrir chamado',
        campos: [
          {
            n: 't',
            label: 'O que aconteceu',
            obrigatorio: true,
            cheio: true,
            max: 100,
            placeholder: 'Ex.: Chuveiro sem água quente',
          },
          campoCondominio(),
          campoApartamento,
          { n: 'k', label: 'Categoria', tipo: 'select', opcoes: CHAMADO_CATEGORIAS },
          campoUrgencia,
          {
            n: 'd',
            label: 'Descrição',
            tipo: 'textarea',
            cheio: true,
            max: 2000,
            placeholder: 'Detalhes para a equipe',
          },
        ],
        async aoEnviar(v) {
          const id = String(BookStore.id());
          await req('/api/data', {
            changes: [
              {
                collection: 'chamados',
                id,
                version: 0,
                data: {
                  id,
                  hotel: v.c,
                  apartamento: v.a,
                  assunto: v.t,
                  descricao: v.d || v.t,
                  categoria: v.k,
                  prioridade: v.u,
                  fase: 'Novo',
                  status: 'Aberto',
                  data: new Date().toLocaleString('pt-BR'),
                },
              },
            ],
          });
          avisar('chamados', 'Chamado criado.');
          P.chamados.motor.filtrar();
          window.BookStore?.refresh?.().catch?.(() => {});
        },
      });
    },
    abrir(row) {
      const d = row.data || {};
      const p = P.chamados;
      const proxima = row.cardId
        ? {
            rotulo: 'Ver card #' + row.cardId,
            icone: 'kanban',
            acao: () => verCardServico(row.cardId),
          }
        : row.phase === 'Fechado'
          ? { rotulo: 'Reabrir chamado', icone: 'refresh', acao: () => moverJanela('Novo') }
          : BookWorkspace.can('os')
            ? {
                rotulo: 'Abrir card de serviço',
                icone: 'kanban',
                acao: () => p.mover(row, 'Virou card'),
              }
            : null;
      async function moverJanela(para) {
        const motivo = p.bloqueio(row, para);
        if (motivo) throw Error(motivo);
        if (await p.mover(row, para)) {
          avisar('chamados', 'Movido para ' + para);
          await recarregar('chamados');
        }
      }
      Q.janela({
        processo: 'Chamados',
        fase: row.phase,
        titulo: d.assunto || 'Chamado',
        meta: `<span>${esc(apt(row.hotel, row.apartment))}</span>${d.categoria ? Q.etiqueta(d.categoria, d.categoria === 'Hóspede' ? 'blue' : 'gray') : ''}${row.urgency ? Q.etiqueta(Q.URGENCIA[row.urgency], row.urgency === 'Urgente' ? 'red' : row.urgency === 'Alta' ? 'orange' : 'gray') : ''}<span>${Q.icone('cal')} ${esc(quando(d.criadaEm, d.data))}</span>`,
        campos:
          fld('Categoria', sel('categoria', CHAMADO_CATEGORIAS, d.categoria || ''), {
            nome: 'categoria',
          }) +
          fld('Aberto por', leitura(d.criadaPor)) +
          fld(
            'Urgência',
            sel(
              'prioridade',
              [
                ['Urgente', 'Alta'],
                ['Alta', 'Média'],
                ['Normal', 'Baixa'],
              ],
              row.urgency || '',
              { vazio: 'Não informada' },
            ),
            { nome: 'prioridade' },
          ) +
          fld('Situação', leitura(d.status === 'Fechado' ? 'Fechado' : 'Aberto')) +
          fld(
            'Descrição',
            `<div class="pq-in pq-ro pq-texto">${esc(d.descricao || 'Sem descrição')}</div>`,
            {
              cheio: true,
            },
          ) +
          fld(
            'Fotos',
            fotos(d.anexoData ? [{ nome: d.anexoNome || 'Anexo', dados: d.anexoData }] : []),
            { cheio: true },
          ),
        etapas: p.fases,
        atual: row.phase,
        moverPara: moverJanela,
        principal: proxima,
        outra:
          row.phase !== 'Fechado'
            ? { rotulo: 'Fechar sem card', acao: () => moverJanela('Fechado') }
            : null,
        comentarios: {
          source: 'chamados',
          id: String(row.id),
          aoComentar: () => p.motor.carregar(),
        },
        depois(el) {
          // Categoria e urgência gravam na hora, como os campos do protótipo.
          for (const nome of ['categoria', 'prioridade'])
            el.querySelector(`[name="${nome}"]`).addEventListener('change', async (event) => {
              const novo = { ...row.data, [nome]: event.target.value };
              if (!novo.prioridade) delete novo.prioridade;
              try {
                await gravarChamado(row, novo);
                await recarregar('chamados', String(row.id));
              } catch (error) {
                marcarCampo(el, nome, error.message);
              }
            });
        },
      });
    },
  };
  async function gravarChamado(row, data) {
    await req('/api/data', {
      changes: [{ collection: 'chamados', id: String(row.id), version: Number(row.version), data }],
    });
  }
  async function verCardServico(id) {
    Q.fechar();
    try {
      const flow = await req(
        '/api/processes/flow?source=ordensServico&id=' + encodeURIComponent(id),
      );
      BookStore.includeRecord('ordensServico', flow.record);
      mostrarAba('os');
      abrirOS(String(id));
    } catch (error) {
      alert(error.message);
    }
  }

  /* ===== Vistorias como tarefa com prazo (R4): Caixa de entrada, Fazendo, Concluído ===== */
  const VISTORIA_TIPOS = [
    ['Vistoria trimestral', 'Completa'],
    ['Vistoria pós check-out', 'Simplificada'],
  ];
  const RESPONSAVEIS = ['Administrativo', 'Manutenção'];
  const itensChecklist = (tipo) =>
    Object.values(
      tipo === 'Simplificada' ? gruposChecklistSimplificada : gruposChecklistVistoria,
    ).reduce((n, lista) => n + lista.length, 0);
  P.vistorias = {
    tab: 'vistorias',
    nome: 'Vistorias',
    criarRotulo: 'Nova vistoria',
    criarNaFase: 'Nova vistoria',
    nomes: ['vistoria', 'vistorias'],
    fases: [
      { id: 'Caixa de entrada', nome: 'Caixa de entrada', cor: COR.azul },
      { id: 'Fazendo', nome: 'Fazendo', cor: COR.laranja },
      { id: 'Concluído', nome: 'Concluído', cor: COR.verde },
    ],
    cartao(row) {
      const registro = row.kind === 'registro' ? row.data : row.data?.registro;
      const feito = row.phase === 'Concluído';
      const p = feito
        ? { texto: Q.prazo(registro?.data || row.due, false).texto || 'Concluída' }
        : row.due === hoje()
          ? { texto: 'Hoje', vencido: false }
          : row.due < hoje()
            ? { texto: 'Venceu ' + Q.prazo(row.due, false).texto, vencido: true }
            : { texto: 'Vence ' + Q.prazo(row.due, false).texto };
      return {
        id: row.id,
        foco: 'vistoria',
        titulo: row.title,
        apt: apt(row.hotel, row.apartment),
        etiquetas: row.tipo ? [[row.tipo, row.tipo === 'Completa' ? 'blue' : 'gray']] : [],
        urgencia: row.urgency || 'none',
        feito,
        prazo: p,
        anexos: (registro?.fotos || []).length,
        comentarios: Number(row.comments) || 0,
        avatar: Q.iniciais(row.responsavel),
        avatarTitulo: row.responsavel ? 'Responsável: ' + row.responsavel : '',
        arrastavel: row.kind === 'tarefa' && !feito,
      };
    },
    bloqueio(row, para) {
      if (row.kind !== 'tarefa') return 'Vistoria registrada fica em Concluído.';
      if (row.phase === 'Concluído') return 'Vistoria concluída não volta de fase.';
      return '';
    },
    // Concluir abre o checklist; a vistoria só vai para Concluído depois de salvo.
    antesDeMover: (row, para) => para === 'Concluído',
    async mover(row, para) {
      if (para === 'Concluído') {
        Q.fechar();
        abrirChecklistDaTarefa(row);
        return false;
      }
      await req('/api/inspection-tasks/move', {
        id: row.id,
        version: Number(row.version),
        phase: para,
      });
      return true;
    },
    criar() {
      Q.folha({
        titulo: 'Nova vistoria',
        enviar: 'Criar vistoria',
        campos: [
          {
            n: 't',
            label: 'Tipo',
            tipo: 'select',
            cheio: true,
            opcoes: VISTORIA_TIPOS.map(([t]) => t),
          },
          campoCondominio(),
          campoApartamento,
          {
            n: 'd',
            label: 'Prazo',
            tipo: 'date',
            obrigatorio: true,
            valor: () => somarDias(7),
            conferir: (v) => (BookProcesses.date(v) ? '' : 'Informe uma data válida'),
          },
          { n: 'r', label: 'Responsável', tipo: 'select', opcoes: RESPONSAVEIS },
        ],
        async aoEnviar(v) {
          const tipo = VISTORIA_TIPOS.find(([t]) => t === v.t)?.[1] || 'Completa';
          await req('/api/inspection-tasks', {
            id: crypto.randomUUID(),
            version: 0,
            data: {
              titulo: v.t,
              tipo,
              hotel: v.c,
              apartamento: v.a,
              prazo: v.d,
              responsavel: v.r,
              observacoes: '',
            },
          });
          avisar('vistorias', 'Vistoria criada.');
          P.vistorias.motor.filtrar();
        },
      });
    },
    abrir(row) {
      const p = P.vistorias;
      const registro = row.kind === 'registro' ? row.data : row.data?.registro;
      const feito = row.phase === 'Concluído';
      const checklist = registro
        ? `<div class="pq-checklist">${Object.entries(registro.checklist || {})
            .map(([grupo, respostas]) => {
              const lista = Object.entries(respostas || {});
              const problemas = lista.filter(([, r]) => r === 'Com problema');
              return `<details><summary><b>${esc(grupo)}</b> · ${lista.length} itens${problemas.length ? ` · <span class="pq-late">${problemas.length} com problema</span>` : ''}</summary><ul>${lista.map(([item, r]) => `<li><span>${esc(item)}</span><b${r === 'Com problema' ? ' class="pq-late"' : ''}>${esc(r)}</b></li>`).join('')}</ul></details>`;
            })
            .join('')}</div>`
        : `<button type="button" class="pq-btn" data-pq-checklist>Preencher checklist (${itensChecklist(row.tipo)} itens)</button><small class="pq-hint">O checklist é o do sistema: ${itensChecklist('Completa')} itens na completa e ${itensChecklist('Simplificada')} na simplificada.</small>`;
      const tarefa = row.kind === 'tarefa';
      const editavel = tarefa && !feito && BookWorkspace.can('vistorias');
      const ordem = p.fases.map((f) => f.id),
        i = ordem.indexOf(row.phase),
        proxima = ordem[i + 1];
      async function moverJanela(para) {
        const motivo = p.bloqueio(row, para);
        if (motivo) throw Error(motivo);
        if (await p.mover(row, para)) {
          avisar('vistorias', 'Movido para ' + para);
          await recarregar('vistorias');
        }
      }
      Q.janela({
        processo: 'Vistorias',
        fase: row.phase,
        titulo: row.title,
        meta: `<span>${esc(apt(row.hotel, row.apartment))}</span>${row.tipo ? Q.etiqueta(row.tipo, row.tipo === 'Completa' ? 'blue' : 'gray') : ''}<span class="${!feito && row.due < hoje() ? 'pq-late' : ''}">${Q.icone('cal')} ${esc(feito ? 'Concluída' : row.due ? 'Prazo ' + Q.prazo(row.due, false).texto : 'Sem prazo')}</span>`,
        campos:
          fld(
            'Tipo',
            editavel ? sel('tipo', ['Completa', 'Simplificada'], row.tipo) : leitura(row.tipo),
            { obrigatorio: true, nome: 'tipo' },
          ) +
          fld(
            'Responsável',
            editavel
              ? sel('responsavel', RESPONSAVEIS, row.responsavel)
              : leitura(registro && !tarefa ? registro.responsavel : row.responsavel),
            { obrigatorio: true, nome: 'responsavel' },
          ) +
          (tarefa
            ? fld(
                'Prazo',
                editavel
                  ? texto('prazo', row.due, ' type="date"')
                  : leitura(Q.prazo(row.due, false).texto),
                { nome: 'prazo' },
              )
            : fld('Data da vistoria', leitura(Q.prazo(registro?.data, false).texto))) +
          fld('Checklist', checklist, { cheio: true, obrigatorio: true, nome: 'checklist' }) +
          (registro?.observacoes
            ? fld(
                'Observações',
                `<div class="pq-in pq-ro pq-texto">${esc(registro.observacoes)}</div>`,
                {
                  cheio: true,
                },
              )
            : '') +
          fld('Fotos', fotos(registro?.fotos), { cheio: true }),
        etapas: p.fases,
        atual: row.phase,
        bloqueado: !tarefa || feito,
        moverPara: moverJanela,
        principal: proxima
          ? { rotulo: 'Mover para ' + proxima, acao: () => moverJanela(proxima) }
          : null,
        outras: p.fases.filter((f) => f.id !== row.phase && f.id !== proxima),
        acoes:
          !tarefa && BookWorkspace.can('os')
            ? [
                {
                  rotulo: 'Abrir card de serviço',
                  acao: async () => {
                    const r = await req('/api/processes/service', {
                      source: 'vistorias',
                      id: String(row.id),
                      version: Number(row.version),
                      recordId: String(BookStore.id()),
                    });
                    await verCardServico(r.id);
                  },
                },
              ]
            : [],
        comentarios: {
          source: row.source || (tarefa ? 'inspectionTasks' : 'vistorias'),
          id: String(row.id),
          aoComentar: () => p.motor.carregar(),
        },
        depois(el) {
          el.querySelector('[data-pq-checklist]')?.addEventListener('click', () => {
            Q.fechar();
            abrirChecklistDaTarefa(row);
          });
          if (!editavel) return;
          for (const nome of ['tipo', 'responsavel', 'prazo'])
            el.querySelector(`[name="${nome}"]`)?.addEventListener('change', async () => {
              try {
                await req('/api/inspection-tasks', {
                  id: row.id,
                  version: Number(row.version),
                  data: {
                    titulo: row.title,
                    tipo: valorCampo(el, 'tipo'),
                    hotel: row.hotel,
                    apartamento: row.apartment,
                    prazo: valorCampo(el, 'prazo') || row.due,
                    responsavel: valorCampo(el, 'responsavel'),
                    observacoes: row.data?.observacoes || '',
                  },
                });
                await recarregar('vistorias', String(row.id));
              } catch (error) {
                marcarCampo(el, nome, error.message);
              }
            });
        },
      });
    },
  };
  // Checklist salvo (vistoria registrada) pela tela de sempre: a tarefa vai para Concluído.
  async function concluirVistoria(tarefa, inspecao) {
    try {
      await req('/api/inspection-tasks/move', {
        id: tarefa.id,
        version: Number(tarefa.version),
        phase: 'Concluído',
        inspection: String(inspecao),
      });
      avisar('vistorias', 'Vistoria concluída.');
    } catch (error) {
      alert(error.message);
    }
    P.vistorias.motor.carregar();
  }

  /* ===== Quebras: Comunicação, Aguardando, Reposição, Arquivado ===== */
  const ORIGENS = BookProcesses.definitions.danos.fields.find((f) => f.key === 'origem').options;
  const COBRAR = BookProcesses.definitions.danos.fields.find((f) => f.key === 'cobrar').options;
  const COBRANCA = BookProcesses.definitions.danos.fields.find((f) => f.key === 'cobranca').options;
  const tituloQuebra = (d) =>
    d.item ? `${d.item} · ${d.quantidade || 1} un.` : d.titulo || 'Quebra';
  P.danos = {
    tab: 'danos',
    nome: 'Quebras',
    criarRotulo: 'Nova quebra',
    criarNaFase: 'Registrar quebra',
    nomes: ['quebra', 'quebras'],
    fases: [
      { id: 'Comunicação', nome: 'Comunicação', cor: COR.azul },
      { id: 'Aguardando', nome: 'Aguardando', cor: COR.laranja },
      { id: 'Reposição', nome: 'Reposição', cor: COR.amarelo },
      { id: 'Arquivado', nome: 'Arquivado', cor: COR.verde },
    ],
    cartao(row) {
      const d = row.data || {};
      const etiquetas = [];
      if (d.origem) etiquetas.push([d.origem, 'gray']);
      if (d.canal === 'Airbnb') etiquetas.push(['Airbnb', 'gray']);
      if (/^Pago/.test(d.cobranca || '')) etiquetas.push([d.cobranca, 'green']);
      const responsavel = nomePessoa(d.responsavel);
      return {
        id: row.id,
        foco: 'quebra',
        titulo: tituloQuebra(d),
        apt: apt(row.hotel, row.apartment),
        etiquetas,
        urgencia: row.urgency || 'none',
        feito: row.phase === 'Arquivado',
        prazo: { texto: d.valor ? moeda(d.valor) : 'Sem valor' },
        anexos: (d.anexos || []).length,
        comentarios: Number(row.comments) || 0,
        avatar: Q.iniciais(responsavel || d.origem),
        avatarTitulo: responsavel ? 'Responsável: ' + responsavel : 'Quem informou: ' + d.origem,
      };
    },
    async mover(row, para) {
      await salvarQuebra(row, para, row.data);
      return true;
    },
    criar() {
      Q.folha({
        titulo: 'Registrar quebra',
        enviar: 'Registrar',
        campos: [
          { n: 't', label: 'Item', obrigatorio: true, max: 120, placeholder: 'Ex.: Copo de vidro' },
          {
            n: 'q',
            label: 'Quantidade',
            tipo: 'number',
            obrigatorio: true,
            valor: '1',
            inputmode: 'numeric',
            conferir: (v) =>
              /^\d+$/.test(v) && Number(v) > 0 && Number(v) <= 10000
                ? ''
                : 'Informe um número inteiro',
          },
          campoCondominio(),
          campoApartamento,
          {
            n: 'p',
            label: 'Valor',
            placeholder: 'R$ 0,00',
            inputmode: 'decimal',
            conferir: (v) => {
              if (!v) return '';
              try {
                BookMoney.parse(v);
                return '';
              } catch {
                return 'Valor inválido';
              }
            },
          },
          // Mantido do real (decisão de 28/11, R6): quem informou a quebra.
          { n: 'o', label: 'Quem informou', tipo: 'select', opcoes: ORIGENS, obrigatorio: true },
          {
            n: 'f',
            label: 'Foto do item danificado',
            tipo: 'file',
            cheio: true,
            obrigatorio: true,
            multiplo: true,
            aceita: 'image/jpeg,image/png,image/webp,image/gif',
            conferir: (lista) =>
              lista.some((a) => a.type.startsWith('image/')) ? '' : 'Adicione pelo menos uma foto',
          },
        ],
        async aoEnviar(v) {
          const anexos = await anexosDe(v.f);
          await req('/api/processes', {
            id: crypto.randomUUID(),
            kind: 'danos',
            version: 0,
            phase: 'Comunicação',
            hotel: v.c,
            apartment: v.a,
            data: {
              titulo: `${v.t} · ${v.q} un.`,
              observacoes: '',
              prioridade: 'Normal',
              responsavel: null,
              prazo: '',
              anexos,
              checks: {},
              item: v.t,
              quantidade: v.q,
              origem: v.o,
              valor: v.p ? BookMoney.parse(v.p) : '',
            },
          });
          avisar('danos', 'Quebra registrada.');
          P.danos.motor.filtrar();
        },
      });
    },
    abrir(row) {
      const p = P.danos,
        d = row.data || {};
      const pode = BookWorkspace.can('danos');
      const ordem = p.fases.map((f) => f.id),
        proxima = ordem[ordem.indexOf(row.phase) + 1];
      const lerCampos = (el) => ({
        ...d,
        item: valorCampo(el, 'item'),
        quantidade: valorCampo(el, 'quantidade'),
        cobrar: valorCampo(el, 'cobrar'),
        valor: valorCampo(el, 'valor') ? BookMoney.parse(valorCampo(el, 'valor')) : '',
        origem: valorCampo(el, 'origem'),
        cobranca: valorCampo(el, 'cobranca'),
      });
      let janelaEl = null;
      async function moverJanela(para) {
        const dados = lerCampos(janelaEl);
        if (para === 'Arquivado') conferir(janelaEl, ['item', 'quantidade', 'origem']);
        await salvarQuebra(row, para, { ...dados, titulo: tituloQuebra(dados) });
        avisar('danos', 'Movido para ' + para);
        await recarregar('danos');
      }
      const acoes = [];
      if (pode)
        acoes.push({
          rotulo: 'Salvar alterações',
          acao: async () => {
            const dados = lerCampos(janelaEl);
            conferir(janelaEl, ['item', 'quantidade', 'origem']);
            await salvarQuebra(row, row.phase, { ...dados, titulo: tituloQuebra(dados) });
            await recarregar('danos', String(row.id));
          },
        });
      if (BookWorkspace.can('os'))
        acoes.push(
          row.service_id
            ? { rotulo: 'Ver card #' + row.service_id, acao: () => verCardServico(row.service_id) }
            : {
                rotulo: 'Abrir card de serviço',
                acao: async () => {
                  const r = await req('/api/processes/service', {
                    source: 'process',
                    id: row.id,
                    version: Number(row.version),
                    recordId: String(BookStore.id()),
                  });
                  await verCardServico(r.id);
                },
              },
        );
      const valorTela = d.valor ? String(d.valor).replace('.', ',') : '';
      const r = Q.janela({
        processo: 'Quebras',
        fase: row.phase,
        titulo: tituloQuebra(d),
        meta: `<span>${esc(apt(row.hotel, row.apartment))}</span>${d.origem ? Q.etiqueta(d.origem, 'gray') : ''}<span>${esc(d.valor ? moeda(d.valor) : 'Sem valor')}</span>`,
        campos:
          fld('Item danificado', texto('item', d.item, ' maxlength="200"'), {
            obrigatorio: true,
            nome: 'item',
          }) +
          fld('Quantidade', texto('quantidade', d.quantidade, ' inputmode="numeric"'), {
            obrigatorio: true,
            nome: 'quantidade',
          }) +
          fld('Cobrar do hóspede?', sel('cobrar', COBRAR, d.cobrar || 'A avaliar'), {
            nome: 'cobrar',
          }) +
          fld(
            'Valor',
            `<div class="pq-money"><span>R$</span>${texto('valor', valorTela, ' inputmode="decimal" placeholder="0,00"')}</div>`,
            { nome: 'valor' },
          ) +
          fld('Quem informou', sel('origem', ORIGENS, d.origem || ''), {
            obrigatorio: true,
            nome: 'origem',
          }) +
          fld('Situação da cobrança', sel('cobranca', COBRANCA, d.cobranca || 'Não definida'), {
            nome: 'cobranca',
          }) +
          fld('Fotos', fotos(d.anexos), { cheio: true }),
        etapas: p.fases,
        atual: row.phase,
        bloqueado: !pode,
        moverPara: moverJanela,
        principal: proxima
          ? { rotulo: 'Mover para ' + proxima, acao: () => moverJanela(proxima) }
          : null,
        outras: p.fases.filter((f) => f.id !== row.phase && f.id !== proxima),
        acoes,
        comentarios: { source: 'process', id: row.id, aoComentar: () => p.motor.carregar() },
      });
      janelaEl = r.el;
      if (!pode) janelaEl.querySelectorAll('.pq-cmf .pq-in').forEach((n) => (n.disabled = true));
    },
  };
  async function salvarQuebra(row, fase, dados) {
    await req('/api/processes', {
      id: row.id,
      kind: 'danos',
      version: Number(row.version),
      phase: fase,
      hotel: row.hotel,
      apartment: row.apartment,
      data: {
        titulo: dados.titulo || tituloQuebra(dados),
        observacoes: dados.observacoes || '',
        prioridade: dados.prioridade || 'Normal',
        responsavel: dados.responsavel || null,
        prazo: dados.prazo || '',
        anexos: dados.anexos || [],
        checks: dados.checks || {},
        ...Object.fromEntries(
          BookProcesses.definitions.danos.fields.map((f) => [f.key, String(dados[f.key] ?? '')]),
        ),
      },
    });
  }

  /* ===== Feedbacks: Feedback, Em andamento, Concluído, com Categoria (R5) ===== */
  const CATEGORIAS = ['Reclamação', 'Elogio', 'Sugestão'];
  const ORIGENS_FEEDBACK = ['Airbnb', 'Site', 'WhatsApp', 'Instagram', 'E-mail'];
  const GRAUS = ['Crítico', 'Razoável', 'Irrelevante'];
  const corCategoria = { Reclamação: 'red', Elogio: 'green', Sugestão: 'blue' };
  P.feedbacks = {
    tab: 'feedbacks',
    nome: 'Feedbacks',
    criarRotulo: 'Novo feedback',
    criarNaFase: 'Novo feedback',
    nomes: ['feedback', 'feedbacks'],
    fases: flowPhasesFeedback().map((id, i) => ({
      id,
      nome: id,
      cor: [COR.azul, COR.laranja, COR.verde][i],
    })),
    cartao(row) {
      const d = row.data || {};
      const etiquetas = [];
      if (row.category) etiquetas.push([row.category, corCategoria[row.category]]);
      if (row.channel) etiquetas.push([row.channel, 'gray']);
      if (!row.category && d.grau) etiquetas.push([d.grau, 'gray']);
      const quem = nomePessoa(row.meta?.resolvidoPor);
      return {
        id: row.id,
        foco: 'feedback',
        titulo: d.assunto || 'Feedback',
        apt: apt(row.hotel, d.apartamento),
        etiquetas,
        urgencia: row.urgency || 'none',
        tom: corCategoria[row.category],
        feito: row.phase === 'Concluído',
        prazo: { texto: Q.prazo(String(row.createdAt || '').slice(0, 10), false).texto },
        anexos: (d.anexos || []).length,
        comentarios: Number(row.comments) || 0,
        avatar: quem ? Q.iniciais(quem) : '?',
        avatarTitulo: quem ? 'Resolvido por ' + quem : 'A definir',
      };
    },
    bloqueio(row, para) {
      if (para === 'Concluído' && !((row.meta?.respostaCliente || '').trim().length >= 3))
        return 'Abra o feedback e preencha a resposta ao cliente para concluir.';
      return '';
    },
    async mover(row, para) {
      await salvarEtapaFeedback(row, para, row.meta || {});
      return true;
    },
    criar() {
      Q.folha({
        titulo: 'Novo feedback',
        enviar: 'Criar feedback',
        campos: [
          {
            n: 't',
            label: 'Resumo',
            obrigatorio: true,
            cheio: true,
            max: 120,
            placeholder: 'Ex.: Faltou toalha de rosto',
          },
          campoCondominio(),
          campoApartamento,
          { n: 'k', label: 'Tipo', tipo: 'select', opcoes: CATEGORIAS },
          { n: 'o', label: 'Canal', tipo: 'select', opcoes: ORIGENS_FEEDBACK },
          // O Grau continua (R5): Crítico vira urgência Alta no card de serviço.
          { n: 'g', label: 'Grau', tipo: 'select', opcoes: GRAUS, valor: 'Razoável' },
          {
            n: 'b',
            label: 'Observações',
            tipo: 'textarea',
            cheio: true,
            max: 8000,
          },
          {
            n: 'f',
            label: 'Anexos',
            tipo: 'file',
            cheio: true,
            multiplo: true,
            aceita:
              'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,application/pdf',
          },
        ],
        async aoEnviar(v) {
          const anexos = await anexosDe(v.f);
          await req('/api/feedbacks', {
            id: crypto.randomUUID(),
            version: 0,
            data: {
              assunto: v.t,
              hotel: v.c,
              apartamento: v.a,
              grau: v.g,
              observacoes: v.b,
              anexos,
              categoria: v.k,
              origem: v.o,
            },
          });
          avisar('feedbacks', 'Feedback criado.');
          P.feedbacks.motor.filtrar();
        },
      });
    },
    abrir(row) {
      const p = P.feedbacks,
        d = row.data || {},
        meta = row.meta || {};
      const importado = d.importacao?.parcial === true;
      const pode = BookWorkspace.can('feedbacks');
      const ordem = p.fases.map((f) => f.id),
        proxima = ordem[ordem.indexOf(row.phase) + 1];
      let janelaEl = null;
      const metaTela = () => ({
        ...meta,
        respostaCliente: valorCampo(janelaEl, 'respostaCliente'),
        resolvidoPor: valorCampo(janelaEl, 'resolvidoPor'),
      });
      async function moverJanela(para) {
        if (para === 'Concluído') conferir(janelaEl, ['respostaCliente', 'resolvidoPor']);
        await salvarEtapaFeedback(row, para, metaTela());
        avisar('feedbacks', 'Movido para ' + para);
        await recarregar('feedbacks');
      }
      const acoes = [];
      if (pode)
        acoes.push({
          rotulo: 'Salvar alterações',
          acao: async () => {
            const categoria = valorCampo(janelaEl, 'categoria'),
              origem = valorCampo(janelaEl, 'origem'),
              grau = valorCampo(janelaEl, 'grau');
            let versao = Number(row.version);
            if (
              !importado &&
              (categoria !== (row.category || '') ||
                origem !== (row.channel || '') ||
                grau !== d.grau)
            ) {
              if (!categoria) {
                marcarCampo(janelaEl, 'categoria', 'Preencha este campo');
                throw Error('Escolha a categoria do feedback.');
              }
              const { importacao, ...resto } = d;
              await req('/api/feedbacks', {
                id: row.id,
                version: versao,
                data: { ...resto, hotel: row.hotel, categoria, origem, grau },
              });
              versao += 1;
            }
            const m = metaTela();
            if (
              m.respostaCliente !== (meta.respostaCliente || '') ||
              m.resolvidoPor !== (meta.resolvidoPor || '')
            )
              await salvarEtapaFeedback({ ...row, version: versao }, row.phase, m);
            await recarregar('feedbacks', String(row.id));
          },
        });
      if (pode && !importado)
        acoes.push({
          rotulo: 'Editar assunto e anexos',
          acao: () => {
            Q.fechar();
            BookCollaboration.editFeedback(row);
          },
        });
      if (BookWorkspace.can('os') && !importado)
        acoes.push(
          row.serviceId
            ? { rotulo: 'Ver card #' + row.serviceId, acao: () => verCardServico(row.serviceId) }
            : {
                rotulo: 'Abrir card de serviço',
                acao: async () => {
                  const r = await req('/api/feedbacks/service', {
                    id: row.id,
                    version: Number(row.version),
                    recordId: String(BookStore.id()),
                  });
                  await verCardServico(r.id);
                },
              },
        );
      const r = Q.janela({
        processo: 'Feedbacks',
        fase: row.phase,
        titulo: d.assunto || 'Feedback',
        meta: `<span>${esc(apt(row.hotel, d.apartamento))}</span>${row.category ? Q.etiqueta(row.category, corCategoria[row.category]) : ''}${row.channel ? Q.etiqueta(row.channel, 'gray') : ''}<span>${Q.icone('cal')} ${esc(Q.prazo(String(row.createdAt || '').slice(0, 10), false).texto)}</span>`,
        campos:
          fld(
            'Categoria',
            sel('categoria', CATEGORIAS, row.category || '', {
              vazio: 'Escolher categoria',
              desligado: importado,
            }),
            { obrigatorio: true, nome: 'categoria' },
          ) +
          fld(
            'Origem',
            sel('origem', ORIGENS_FEEDBACK, row.channel || '', {
              vazio: 'Não informada',
              desligado: importado,
            }),
            { nome: 'origem' },
          ) +
          fld('Grau', sel('grau', GRAUS, d.grau || 'Razoável', { desligado: importado }), {
            nome: 'grau',
          }) +
          fld(
            'Resolvido por',
            sel(
              'resolvidoPor',
              pessoas.map((x) => [x.id, x.nome]),
              meta.resolvidoPor || '',
              { vazio: 'A definir' },
            ),
            { nome: 'resolvidoPor' },
          ) +
          fld(
            'Resposta ao cliente',
            `<textarea class="pq-in" id="pq-cf-respostaCliente" name="respostaCliente" rows="3" maxlength="2000" placeholder="Escrever resposta">${esc(meta.respostaCliente || '')}</textarea>`,
            { cheio: true, nome: 'respostaCliente' },
          ) +
          (d.observacoes
            ? fld('Observações', `<div class="pq-in pq-ro pq-texto">${esc(d.observacoes)}</div>`, {
                cheio: true,
              })
            : '') +
          (importado
            ? fld(
                'Histórico importado',
                `<div class="pq-in pq-ro pq-texto">Imóvel e responsável precisam de conferência antes de editar ou gerar serviço.</div>`,
                { cheio: true },
              )
            : '') +
          fld('Anexos', fotos(d.anexos), { cheio: true }),
        etapas: p.fases,
        atual: row.phase,
        bloqueado: !pode,
        moverPara: moverJanela,
        principal: proxima
          ? { rotulo: 'Mover para ' + proxima, acao: () => moverJanela(proxima) }
          : null,
        outras: p.fases.filter((f) => f.id !== row.phase && f.id !== proxima),
        acoes,
        comentarios: { source: 'feedbacks', id: row.id, aoComentar: () => p.motor.carregar() },
      });
      janelaEl = r.el;
    },
  };
  function flowPhasesFeedback() {
    return BookProcesses.flowPhases.feedbacks;
  }
  async function salvarEtapaFeedback(row, fase, meta) {
    const data = {};
    for (const k of [
      'origem',
      'prestador',
      'motivo',
      'respostaCliente',
      'resolvidoPor',
      'proprietarioAvisado',
      'centralAvisada',
      'anuncioAtualizado',
      'protocoloAtualizado',
    ])
      if (meta[k] !== undefined && meta[k] !== null) data[k] = meta[k];
    await req('/api/processes/flow', {
      source: 'feedbacks',
      id: row.id,
      version: Number(row.metaVersion || 0),
      recordVersion: Number(row.version),
      phase: fase,
      data,
    });
  }

  /* ---------- montagem ---------- */
  const SUFIXO = {
    chamados: 'Chamados',
    vistorias: 'Vistorias',
    danos: 'Danos',
    feedbacks: 'Feedbacks',
  };
  function montar(processo) {
    const p = P[processo];
    if (p.motor) return p;
    const secao = document.getElementById('visao' + SUFIXO[processo]);
    if (!secao) return null;
    let quadro = document.getElementById('quadro' + SUFIXO[processo]);
    if (!quadro) {
      const caixa = document.createElement('div');
      caixa.className = 'pq-board-host';
      caixa.innerHTML = `<p id="aviso${SUFIXO[processo]}" class="kb-notice" role="status" aria-live="polite"></p><p id="resumo${SUFIXO[processo]}" class="pq-resumo" aria-live="polite"></p><div id="quadro${SUFIXO[processo]}"></div>`;
      secao.prepend(caixa);
      quadro = document.getElementById('quadro' + SUFIXO[processo]);
    }
    p.motor = Q.criar({
      ...quadroDe(processo, p.tab),
      area: 'quadro' + SUFIXO[processo],
      aviso: 'aviso' + SUFIXO[processo],
      resumo: 'resumo' + SUFIXO[processo],
      fases: p.fases,
      nomes: p.nomes || ['card', 'cards'],
      criarNaFase: p.criarNaFase || p.criarRotulo,
      legendaLista: 'Lista de ' + p.nome.toLowerCase(),
      cartao: (row) => Q.cartao(p.cartao(row)),
      linha: (row) =>
        Q.linha(
          p.cartao(row),
          p.fases.find((f) => f.id === row.phase) || { nome: row.phase, cor: COR.cinza },
        ),
      criar: () => p.criar(),
      abrir: (row) => p.abrir(row),
      bloqueio: p.bloqueio ? (row, para) => p.bloqueio(row, para) : undefined,
      antesDeMover: p.antesDeMover,
      mover: (row, para) => p.mover(row, para),
      moverLinha: (row, para) => ({ ...row, phase: para }),
      aoDesenhar: () => p.topo?.pintar(),
    });
    p.topo = Q.topo(p.tab, {
      motor: p.motor,
      criar: { rotulo: p.criarRotulo, acao: () => p.criar() },
      rotuloBusca: 'Buscar ' + p.nome.toLowerCase() + ' por título ou apartamento',
    });
    return p;
  }
  function mostrar(processo) {
    if (!P[processo] || !window.BookWorkspace?.can(P[processo].tab)) return;
    const p = montar(processo);
    if (!p) return;
    carregarPessoas().then(() => p.motor.desenhar());
    p.motor.mostrar();
  }
  // Vistorias: o quadro é a tela; "Por apartamento" (histórico, informações e datas de cada
  // apartamento) abre pelos atalhos de Condomínios e do painel e volta ao quadro pelo botão.
  function vistoriasPorApartamento(abrir) {
    const lista = document.getElementById('vistoriasApartamentos'),
      quadro = document.querySelector('#visaoVistorias > .pq-board-host');
    if (!lista) return;
    lista.hidden = !abrir;
    if (quadro) quadro.hidden = abrir;
  }
  function init() {
    const secao = document.getElementById('visaoVistorias');
    if (secao)
      new MutationObserver(() => {
        if (secao.hidden) vistoriasPorApartamento(false);
      }).observe(secao, { attributes: true, attributeFilter: ['hidden'] });
    document
      .getElementById('vistoriasVoltarQuadro')
      ?.addEventListener('click', () => vistoriasPorApartamento(false));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  return {
    mostrar,
    processos: P,
    motor: (processo) => P[processo]?.motor,
    concluirVistoria,
    vistoriasPorApartamento,
    abrirCartao: (processo, id) => {
      const row = P[processo]?.motor?.linhaPorId(id);
      if (row) P[processo].abrir(row);
      return !!row;
    },
  };
})();
