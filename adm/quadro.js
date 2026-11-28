/* Motor do quadro dos processos (pacote P2): o mesmo visual e o mesmo comportamento do protótipo
   aprovado para Solicitação de serviço, Chamados, Vistorias, Quebras e Feedbacks.
   - criar(cfg): quadro com colunas por fase, abas no celular, Lista, arrastar com mola no
     computador, Carregar mais por fase e contadores que sobem e descem;
   - topo(tab, opts): Kanban / Lista / Painéis, Buscar, Filtrar e o botão criar, no topo da casca
     (BookNavigation.tools);
   - cartao(desc) e linha(desc): o cartão e a linha da lista no padrão do protótipo;
   - janela(opts): o card aberto (campos da fase, etapas clicáveis, Mover, Outra fase e
     comentários com Enter);
   - folha(opts): o formulário de criar (gaveta da direita, com obrigatórios e erros por campo);
   - paineis(host, opts): "Cards por fase" do processo. */
window.BookQuadro = (() => {
  const PAGINA = 50;
  const esc = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const movimento = () => matchMedia('(prefers-reduced-motion: no-preference)').matches;
  const celular = () => matchMedia('(max-width: 760px)').matches;
  // Urgência: o banco guarda Normal, Alta e Urgente; a tela mostra Baixa, Média e Alta (R9).
  const URGENCIA = { Urgente: 'Alta', Alta: 'Média', Normal: 'Baixa' };
  const URGENCIA_BANCO = { Alta: 'Urgente', Média: 'Alta', Baixa: 'Normal' };
  function icone(nome, classe = 'book-icon kb-ico') {
    if (window.BookIcons?.has(nome)) return BookIcons.svg(nome, classe).outerHTML;
    return window.BookNavigation ? BookNavigation.icon(nome, classe).outerHTML : '';
  }
  function iniciais(nome) {
    const partes = String(nome || '')
      .split('@')[0]
      .split(/[\s._-]+/)
      .filter(Boolean);
    if (!partes.length) return '?';
    return (partes[0][0] + (partes.length > 1 ? partes.at(-1)[0] : '')).toUpperCase();
  }
  function dataCurta(valor) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(valor || ''));
    return m ? `${m[3]}/${m[2]}` : '';
  }
  function hoje() {
    return window.BookPeriods?.today() || new Date().toISOString().slice(0, 10);
  }
  // Prazo como no protótipo: "Hoje", "dd/mm" e vencido em vermelho.
  function prazo(valor, aberto = true) {
    if (!valor) return { texto: 'Sem prazo', vencido: false };
    const dia = String(valor).slice(0, 10),
      h = hoje();
    if (!aberto) return { texto: dataCurta(dia), vencido: false };
    if (dia === h) return { texto: 'Hoje', vencido: false, hoje: true };
    return { texto: dataCurta(dia), vencido: dia < h };
  }
  function etiqueta(texto, cor = 'gray', classe = '') {
    return `<span class="pq-lb ${esc(cor)} ${classe}">${esc(texto)}</span>`;
  }

  /* ---------- cartão e linha ---------- */
  // desc: {id, titulo, apt, etiquetas:[[texto,cor]], urgencia (banco), tom, prazo:{texto,vencido},
  //        anexos, comentarios, avatar, avatarTitulo, feito, arrastavel, foco}
  function cartao(desc) {
    const id = String(desc.id),
      titulo = desc.titulo || 'Sem título';
    const lbls = (desc.etiquetas || []).map(([t, c]) => etiqueta(t, c)).join('');
    const p = desc.prazo || { texto: 'Sem prazo' };
    const avatar = desc.avatar || '?';
    return `<article class="kb-card${desc.feito ? ' kb-done' : ''}${desc.arrastavel === false ? '' : ' kb-drag'}" data-id="${esc(id)}" data-urgency="${esc(desc.urgencia || 'none')}"${desc.tom ? ` data-tone="${esc(desc.tom)}"` : ''}>${lbls ? `<div class="kb-lbls">${lbls}</div>` : ''}<h3 class="kb-title"><button type="button" class="kb-open" data-kb-open="${esc(id)}" data-focus-id="${esc((desc.foco || 'pq') + '-' + id)}" aria-label="${esc('Abrir: ' + titulo)}">${esc(titulo)}</button></h3><p class="kb-apt">${esc(desc.apt || '')}</p><div class="kb-foot"><span class="kb-due${p.vencido ? ' kb-late' : ''}">${icone('cal')}<span class="kb-sr">Prazo </span>${esc(p.texto)}</span>${desc.anexos ? `<span class="kb-files">${icone('clip')}<span class="kb-sr">Anexos </span>${Number(desc.anexos)}</span>` : ''}${desc.comentarios ? `<span class="kb-cmts">${icone('message')}<span class="kb-sr">Comentários </span>${Number(desc.comentarios)}</span>` : ''}<span class="kb-av" title="${esc(desc.avatarTitulo || '')}"><span class="kb-sr">${esc(desc.avatarTitulo || '')}</span><span aria-hidden="true">${esc(avatar)}</span></span></div></article>`;
  }
  function linha(desc, fase) {
    const id = String(desc.id),
      p = desc.prazo || { texto: 'Sem prazo' };
    return `<tr data-id="${esc(id)}" data-urgency="${esc(desc.urgencia || 'none')}"><td data-l="Título"><button type="button" class="kb-link" data-kb-open="${esc(id)}" data-focus-id="${esc((desc.foco || 'pq') + '-' + id)}">${esc(desc.titulo || 'Sem título')}</button></td><td data-l="Fase"><span class="kb-pill" style="--pc:${esc(fase.cor)}">${esc(fase.nome)}</span></td><td data-l="Apartamento">${esc(desc.apt || '')}</td><td data-l="Prazo"><span class="${p.vencido ? 'kb-late' : ''}">${esc(p.texto)}</span></td><td data-l="Resp."><span class="kb-av" title="${esc(desc.avatarTitulo || '')}">${esc(desc.avatar || '?')}</span></td></tr>`;
  }

  /* ---------- motor ---------- */
  function criar(cfg) {
    const FASES = cfg.fases;
    const st = {
      view: 'board',
      fases: Object.fromEntries(FASES.map((f) => [f.id, { rows: [], total: 0, fora: false }])),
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
      html: '',
      // Busca e filtro do topo (Urgência Alta/Média/Baixa e Só vencidos), como no protótipo.
      filtros: { search: '', urg: [], late: false },
    };
    let faseAtual = 0,
      arrasto = null,
      recarga = 0;
    const area = () => document.getElementById(cfg.area);
    const nomeFase = (id) => FASES.find((f) => f.id === id)?.nome || id;
    const filtros = () => cfg.filtros?.(st) || filtrosPadrao();
    function filtrosPadrao() {
      const f = {};
      if (st.filtros.search.trim()) f.search = st.filtros.search.trim();
      if (st.filtros.urg.length) f.urgency = st.filtros.urg.map((u) => URGENCIA_BANCO[u]);
      if (st.filtros.late) f.late = true;
      return f;
    }
    const comFase = (f, fase) => (cfg.comFase ? cfg.comFase(f, fase) : { ...f, phase: fase });
    const faseDoFiltro = (f) => (cfg.faseDoFiltro ? cfg.faseDoFiltro(f) : f.phase || '');
    const idDe = (row) => String(cfg.idDe ? cfg.idDe(row) : row.id);
    function linhaPorId(id) {
      for (const fase of Object.values(st.fases))
        for (const row of fase.rows) if (idDe(row) === String(id)) return row;
      return st.geral.rows.find((row) => idDe(row) === String(id)) || null;
    }
    async function pagina(f, offset) {
      return cfg.pagina(f, offset);
    }
    async function buscarPaginas(f, jaCarregados, reiniciar) {
      const paginas = reiniciar ? 1 : Math.max(1, Math.ceil(jaCarregados / PAGINA));
      const vistos = new Set(),
        rows = [];
      let total = 0;
      for (let n = 0; n < paginas; n++) {
        const r = await pagina(f, n * PAGINA);
        total = Number(r.total) || 0;
        for (const row of r.rows || [])
          if (!vistos.has(idDe(row))) {
            vistos.add(idDe(row));
            rows.push(row);
          }
        if (rows.length >= total || (r.rows || []).length < PAGINA) break;
      }
      return { rows, total };
    }
    // Quadro numa consulta só (50 primeiros de cada fase e os totais). Se alguma fase já tem mais
    // de uma página na tela, recarrega fase a fase para não perder o que foi carregado.
    async function buscarQuadro(f, reiniciar) {
      const alvo = faseDoFiltro(f);
      if (!reiniciar && FASES.some((x) => st.fases[x.id].rows.length > PAGINA))
        return Promise.all(
          FASES.map((x) =>
            alvo && alvo !== x.id
              ? null
              : buscarPaginas(comFase(f, x.id), st.fases[x.id].rows.length, false),
          ),
        );
      const r = await cfg.quadro(f);
      return FASES.map((x) => r?.[x.id] || null);
    }
    async function carregar(reiniciar = false) {
      if (cfg.pode && !cfg.pode()) return;
      const geracao = ++st.geracao,
        f = filtros();
      reiniciar = reiniciar || st.reiniciar;
      st.reiniciar = false;
      st.carregando = true;
      area()?.setAttribute('aria-busy', 'true');
      try {
        if (st.view === 'board' || st.view === 'paineis') {
          const resultados = await buscarQuadro(f, reiniciar);
          if (geracao !== st.geracao) return;
          FASES.forEach((x, i) => {
            st.fases[x.id] = resultados[i]
              ? { ...resultados[i], fora: false }
              : { rows: [], total: 0, fora: true };
          });
        } else {
          const r = await buscarPaginas(f, st.geral.rows.length, reiniciar);
          if (geracao !== st.geracao) return;
          st.geral = r;
        }
        st.carregado = true;
        st.erro = '';
      } catch (error) {
        if (geracao !== st.geracao) return;
        st.erro = error.message;
      }
      st.carregando = false;
      st.otimista = null;
      desenhar();
    }
    async function carregarMais(chave) {
      const f = filtros(),
        alvo = chave === 'geral' ? st.geral : st.fases[chave];
      if (!alvo || alvo.carregandoMais) return;
      alvo.carregandoMais = true;
      desenhar();
      try {
        const r = await pagina(chave === 'geral' ? f : comFase(f, chave), alvo.rows.length);
        const vistos = new Set(alvo.rows.map(idDe));
        alvo.rows.push(...(r.rows || []).filter((row) => !vistos.has(idDe(row))));
        alvo.total = Number(r.total) || alvo.total;
      } catch (error) {
        aviso(error.message);
      } finally {
        alvo.carregandoMais = false;
        desenhar();
      }
    }
    function mostrar() {
      ligar();
      desenhar();
      if (cfg.pode && !cfg.pode()) return;
      st.carregando = true;
      clearTimeout(recarga);
      recarga = setTimeout(() => carregar(), 0);
    }
    function filtrar() {
      cfg.aoFiltrar?.();
      st.carregando = true;
      clearTimeout(recarga);
      carregar(true);
    }
    function verComo(view) {
      if (st.view === view) return;
      const antes = st.view;
      st.view = view;
      // Painéis usa os totais do quadro; Lista e Agenda usam a lista geral.
      const precisa =
        ['board', 'paineis'].includes(view) !== ['board', 'paineis'].includes(antes) ||
        (view === 'agenda') !== (antes === 'agenda');
      if (precisa) {
        st.carregado = false;
        filtrar();
      }
      desenhar();
      cfg.aoTrocarVista?.(view);
    }
    // Erro (padrão, em vermelho) ou sucesso (ok = true, em verde).
    function aviso(texto, ok = false) {
      const el = cfg.aviso && document.getElementById(cfg.aviso);
      if (!el) return;
      el.textContent = texto;
      el.classList.toggle('pq-ok', !!ok && !!texto);
    }
    function ativos() {
      return (cfg.contarFiltros ? cfg.contarFiltros(st) : 0) || 0;
    }
    /* ---------- desenho ---------- */
    function fasesVisiveis() {
      const fases = Object.fromEntries(
        FASES.map((x) => [x.id, { ...st.fases[x.id], rows: [...st.fases[x.id].rows] }]),
      );
      const mov = st.otimista;
      if (mov && fases[mov.de] && fases[mov.para]) {
        const i = fases[mov.de].rows.findIndex((row) => idDe(row) === mov.id);
        if (i >= 0) {
          const [row] = fases[mov.de].rows.splice(i, 1);
          fases[mov.de].total = Math.max(0, fases[mov.de].total - 1);
          fases[mov.para].rows.unshift(cfg.moverLinha ? cfg.moverLinha(row, mov.para) : row);
          fases[mov.para].total += 1;
        }
      }
      return fases;
    }
    const nomes = cfg.nomes || ['card', 'cards'];
    const plural = (n) => (n === 1 ? nomes[0] : nomes[1]);
    function resumo(fases) {
      const el = cfg.resumo && document.getElementById(cfg.resumo);
      if (!el) return;
      if (st.erro) el.textContent = st.erro;
      else if (!st.carregado) el.textContent = `Carregando ${nomes[1]}…`;
      else if (st.view === 'board' || st.view === 'paineis') {
        const total = FASES.reduce((n, x) => n + fases[x.id].total, 0),
          carregados = FASES.reduce((n, x) => n + fases[x.id].rows.length, 0);
        el.textContent = total
          ? cfg.resumoQuadro
            ? cfg.resumoQuadro(fases, total, carregados)
            : `${total} ${plural(total)}${carregados < total ? ` · ${carregados} na tela` : ''}`
          : `Nenhum ${nomes[0]} encontrado com esses filtros.`;
      } else {
        const { rows, total } = st.geral;
        el.textContent = total
          ? `${total} ${plural(total)}${rows.length < total ? ` · ${rows.length} na tela` : ''}${st.view === 'agenda' ? ' · em ordem de prazo' : ''}`
          : `Nenhum ${nomes[0]} encontrado com esses filtros.`;
      }
    }
    function desenhar() {
      const el = area();
      if (!el) return;
      if (st.arrastando) {
        st.pendente = true;
        return;
      }
      st.pendente = false;
      cfg.aoDesenhar?.(st);
      const fases = fasesVisiveis();
      resumo(fases);
      el.classList.add('kb-host');
      el.setAttribute('aria-busy', String(st.carregando));
      el.dataset.view = st.view;
      if (!st.carregado) {
        el.innerHTML = `<p class="vazio">${esc(st.erro || `Carregando ${nomes[1]}…`)}</p>`;
        st.html = '';
        return;
      }
      // Recarregar não tira o foco do teclado: o mesmo cartão (ou seletor) volta a ficar focado.
      const focado = el.contains(document.activeElement) ? document.activeElement : null,
        chave = focado?.dataset.focusId
          ? '[data-focus-id="' + CSS.escape(focado.dataset.focusId) + '"]'
          : focado?.dataset.kbStatus
            ? '[data-kb-status="' + CSS.escape(focado.dataset.kbStatus) + '"]'
            : '';
      const mudou =
        st.view === 'board'
          ? desenharColunas(el, fases)
          : st.view === 'paineis'
            ? desenharPaineis(el, fases)
            : desenharLista(el);
      if (!mudou) return;
      cfg.depoisDeDesenhar?.(el);
      if (chave) el.querySelector(chave)?.focus({ preventScroll: true });
    }
    function semResultado() {
      const n = ativos();
      return n || st.filtros.search.trim()
        ? `<div class="pq-none"><span>Nenhum ${esc(nomes[0])} com essa busca ou filtro.</span><button type="button" class="pq-btn" data-pq-clear>Limpar</button></div>`
        : '';
    }
    function desenharColunas(el, fases) {
      const anteriores = st.contadores;
      const quantidade = (id) => (fases[id].fora ? 0 : fases[id].total);
      const rotulo = (x) =>
        fases[x.id].fora
          ? `${x.nome}: fora do filtro de status`
          : `${x.nome}: ${quantidade(x.id)} ${plural(quantidade(x.id))}`;
      const abas = FASES.map(
        (x) =>
          `<button type="button" data-fase="${esc(x.id)}" aria-label="${esc(rotulo(x))}"><b>${fases[x.id].fora ? '–' : quantidade(x.id)}</b><span>${esc(x.nome)}</span></button>`,
      ).join('');
      const podeCriar = cfg.criar && (!cfg.podeCriar || cfg.podeCriar());
      const colunas = FASES.map((x, i) => {
        const fase = fases[x.id];
        const criar =
          i === 0 && podeCriar
            ? `<button type="button" class="kb-add" data-kb-add>${icone('plus')}<span>${esc(cfg.criarNaFase || 'Criar novo card')}</span></button>`
            : '';
        const cartoes = fase.rows.map((row) => cfg.cartao(row, x.id)).join('');
        const vazio = fase.fora
          ? '<p class="kb-empty">Fora do filtro de status.</p>'
          : fase.rows.length
            ? ''
            : `<p class="kb-empty">Nenhum ${esc(nomes[0])} nesta fase.</p>`;
        const mais =
          !fase.fora && fase.rows.length < fase.total
            ? `<button type="button" class="kb-more" data-kb-more="${esc(x.id)}" ${fase.carregandoMais ? 'disabled' : ''}>${fase.carregandoMais ? 'Carregando…' : 'Carregar mais'} <span>${fase.rows.length} de ${fase.total}</span></button>`
            : '';
        return `<section class="kb-phase" data-fase="${esc(x.id)}" style="--pc:${esc(x.cor)}" aria-label="${esc(rotulo(x))}"><div class="kb-ph"><h3>${esc(x.nome)}</h3><span>${fase.fora ? '–' : quantidade(x.id)}</span></div>${criar}${cartoes}${vazio}${mais}</section>`;
      }).join('');
      const total = FASES.reduce((n, x) => n + quantidade(x.id), 0);
      const html = `<div class="kb-wrap">${total ? '' : semResultado()}<div class="kb-tabs" role="group" aria-label="Fases do quadro" style="--n:${FASES.length}">${abas}<i class="kb-ind" aria-hidden="true"></i></div><div class="kb-board">${colunas}</div></div>`;
      if (html === st.html && el.querySelector('.kb-board')) return false;
      st.html = html;
      const rolagem = el.querySelector('.kb-board')?.scrollLeft || 0;
      el.innerHTML = html;
      marcarFase(faseAtual);
      const quadro = el.querySelector('.kb-board');
      if (celular()) irParaFase(faseAtual, false);
      else quadro.scrollLeft = rolagem;
      const atuais = {};
      for (const x of FASES) {
        atuais[x.id] = fases[x.id].fora ? null : quantidade(x.id);
        const antes = anteriores[x.id];
        if (movimento() && antes != null && atuais[x.id] != null && antes !== atuais[x.id])
          el.querySelector(`.kb-phase[data-fase="${CSS.escape(x.id)}"] .kb-ph span`)?.classList.add(
            atuais[x.id] > antes ? 'kb-inc' : 'kb-dec',
          );
      }
      st.contadores = atuais;
      pintarIndicador();
      return true;
    }
    function desenharLista(el) {
      const agenda = st.view === 'agenda';
      const rows = [...st.geral.rows];
      if (agenda && cfg.prazoDe)
        rows.sort(
          (a, b) =>
            String(cfg.prazoDe(a) || '9999-12-31').localeCompare(
              String(cfg.prazoDe(b) || '9999-12-31'),
            ) || idDe(b).localeCompare(idDe(a)),
        );
      let corpo = '';
      const colunas = cfg.colunasLista || ['Título', 'Fase', 'Apartamento', 'Prazo', 'Resp.'];
      if (agenda && cfg.prazoDe) {
        let dia = null;
        const h = hoje();
        for (const row of rows) {
          const data = cfg.prazoDe(row) || '';
          if (data !== dia) {
            dia = data;
            const titulo = !data
              ? 'Sem prazo'
              : (window.formatarData ? formatarData(data) : data) +
                (data === h ? ' · Hoje' : data < h ? ' · Vencido' : '');
            corpo += `<tr class="kb-day"><th colspan="${colunas.length}" scope="colgroup">${esc(titulo)}</th></tr>`;
          }
          corpo += cfg.linha(row);
        }
      } else corpo = rows.map((row) => cfg.linha(row)).join('');
      const { total, carregandoMais } = st.geral;
      const mais =
        rows.length < total
          ? `<button type="button" class="kb-more" data-kb-more="geral" ${carregandoMais ? 'disabled' : ''}>${carregandoMais ? 'Carregando…' : 'Carregar mais'} <span>${rows.length} de ${total}</span></button>`
          : '';
      const html = rows.length
        ? `<div class="kb-list"><table class="kb-table"><caption class="kb-sr">${esc(agenda ? 'Agenda por prazo' : cfg.legendaLista || 'Lista')}</caption><thead><tr>${colunas.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>${corpo}</tbody></table>${mais}</div>`
        : semResultado() ||
          `<p class="kb-empty">Nenhum ${esc(nomes[0])} encontrado com esses filtros.</p>`;
      if (html === st.html) return false;
      st.html = html;
      el.innerHTML = html;
      return true;
    }
    function desenharPaineis(el, fases) {
      const html = paineisHtml(
        FASES.map((x) => [x.nome, fases[x.id].fora ? 0 : fases[x.id].total, x.cor]),
        cfg.paineisExtra?.() || '',
      );
      if (html === st.html) return false;
      st.html = html;
      el.innerHTML = html;
      return true;
    }
    /* ---------- abas do celular (deslizar entre fases) ---------- */
    function irParaFase(indice, suave = true) {
      const quadro = area()?.querySelector('.kb-board');
      const coluna = quadro?.children[indice];
      if (!coluna) return;
      quadro.scrollTo({
        left: coluna.offsetLeft - quadro.offsetLeft,
        behavior: suave && movimento() ? 'smooth' : 'auto',
      });
      marcarFase(indice);
    }
    function marcarFase(indice) {
      faseAtual = indice;
      area()
        ?.querySelectorAll('.kb-tabs button')
        .forEach((aba, i) => {
          aba.classList.toggle('on', i === indice);
          if (i === indice) aba.setAttribute('aria-current', 'true');
          else aba.removeAttribute('aria-current');
        });
    }
    function pintarIndicador() {
      const quadro = area()?.querySelector('.kb-board'),
        indicador = area()?.querySelector('.kb-ind');
      if (!quadro || !indicador) return;
      const posicao = quadro.scrollLeft / (quadro.clientWidth || 1);
      indicador.style.transform = `translateX(${posicao * 100}%)`;
      return posicao;
    }
    /* ---------- eventos (ligados uma vez; o quadro é redesenhado por dentro) ---------- */
    function ligar() {
      const el = area();
      if (!el || st.ligado) return;
      st.ligado = true;
      el.addEventListener('click', (event) => {
        const alvo = event.target;
        const aba = alvo.closest('.kb-tabs button');
        if (aba) return irParaFase([...aba.parentElement.querySelectorAll('button')].indexOf(aba));
        if (alvo.closest('[data-kb-add]')) return cfg.criar?.();
        if (alvo.closest('[data-pq-clear]')) return limparFiltros();
        const mais = alvo.closest('[data-kb-more]');
        if (mais) return carregarMais(mais.dataset.kbMore);
        const abrir = alvo.closest('[data-kb-open]');
        if (abrir) {
          if (st.ignorarClique) return;
          const row = linhaPorId(abrir.dataset.kbOpen);
          if (row) cfg.abrir(row);
          else cfg.abrirId?.(abrir.dataset.kbOpen);
        }
      });
      el.addEventListener('change', (event) => {
        const campo = event.target.closest('select[data-kb-status]');
        if (campo) cfg.aoMudarSelect?.(campo.dataset.kbStatus, campo.value, linhaPorId);
      });
      let pendente = 0;
      el.addEventListener(
        'scroll',
        (event) => {
          if (!event.target.classList?.contains('kb-board') || pendente) return;
          pendente = requestAnimationFrame(() => {
            pendente = 0;
            const quadro = event.target;
            if (quadro.scrollWidth <= quadro.clientWidth + 1) return;
            const posicao = pintarIndicador();
            marcarFase(Math.min(FASES.length - 1, Math.round(posicao)));
          });
        },
        { capture: true, passive: true },
      );
      el.addEventListener('pointerdown', iniciarToque);
      addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && arrasto && !arrasto.soltando) {
          event.preventDefault();
          arrasto.cancelar();
        }
      });
    }
    function limparFiltros() {
      st.filtros = { search: '', urg: [], late: false };
      cfg.aoLimpar?.();
      filtrar();
    }
    /* ---------- arrastar entre fases (computador), com a mola do protótipo ---------- */
    const ancoraFinal = (coluna) => coluna.querySelector(':scope > .kb-more') || null;
    function iniciarToque(event) {
      if (celular() || event.button > 0 || event.pointerType === 'touch' || arrasto) return;
      if (st.view !== 'board' || st.arrastando || !cfg.mover) return;
      const cartaoEl = event.target.closest('.kb-card.kb-drag');
      if (!cartaoEl || event.target.closest('.kb-move')) return;
      const row = linhaPorId(cartaoEl.dataset.id);
      if (!row || (cfg.podeMover && !cfg.podeMover())) return;
      const x0 = event.clientX,
        y0 = event.clientY;
      let iniciou = false;
      const mover = (ev) => {
        if (!iniciou) {
          if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
          iniciou = true;
          comecar(event, cartaoEl, row);
        }
        if (!arrasto || arrasto.soltando) return;
        arrasto.tx = ev.clientX;
        arrasto.ty = ev.clientY;
        posicionar(ev.clientX, ev.clientY);
      };
      const soltar = () => {
        removeEventListener('pointermove', mover);
        removeEventListener('pointerup', soltar);
        removeEventListener('pointercancel', soltar);
        if (!iniciou || !arrasto || arrasto.soltando) return;
        // O clique que vem junto com o soltar não abre o card.
        st.ignorarClique = true;
        setTimeout(() => (st.ignorarClique = false), 0);
        arrasto.soltar();
      };
      addEventListener('pointermove', mover);
      addEventListener('pointerup', soltar);
      addEventListener('pointercancel', soltar);
    }
    function comecar(event, cartaoEl, row) {
      const quadro = cartaoEl.closest('.kb-board'),
        r = cartaoEl.getBoundingClientRect(),
        fantasma = cartaoEl.cloneNode(true);
      fantasma.classList.add('kb-ghost');
      fantasma.setAttribute('aria-hidden', 'true');
      fantasma.inert = true;
      fantasma.querySelectorAll('[data-focus-id],[data-kb-open],[data-kb-status]').forEach((n) => {
        n.removeAttribute('data-focus-id');
        n.removeAttribute('data-kb-open');
        n.removeAttribute('data-kb-status');
      });
      fantasma.style.width = cartaoEl.offsetWidth + 'px';
      const gx = event.clientX - r.left,
        gy = event.clientY - r.top;
      fantasma.style.transformOrigin = `${gx}px ${gy}px`;
      fantasma.style.transform = `translate(${r.left}px,${r.top}px)`;
      document.body.append(fantasma);
      document.body.classList.add('kb-dragging');
      window.getSelection?.()?.removeAllRanges();
      const de = cartaoEl.parentElement,
        proximoOriginal = cartaoEl.nextElementSibling,
        vaga = document.createElement('div');
      vaga.className = 'kb-slot';
      vaga.style.height = cartaoEl.offsetHeight + 'px';
      de.insertBefore(vaga, cartaoEl);
      cartaoEl.remove();
      st.arrastando = true;
      const bloqueios = new Map();
      for (const coluna of quadro.querySelectorAll('.kb-phase')) {
        const motivo = coluna === de ? '' : cfg.bloqueio?.(row, coluna.dataset.fase) || '';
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
        cartao: cartaoEl,
        row,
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
        voltarVaga(d);
        d.soltar();
      };
      arrasto = d;
      requestAnimationFrame(mola);
    }
    function voltarVaga(d) {
      const destino =
        d.proximoOriginal && d.proximoOriginal.parentElement === d.de
          ? d.proximoOriginal
          : ancoraFinal(d.de);
      if (d.vaga.parentElement !== d.de || d.vaga.nextElementSibling !== destino)
        flip(d.quadro, () => d.de.insertBefore(d.vaga, destino));
    }
    // Os outros cartões deslizam para abrir espaço (técnica FLIP), só com movimento liberado.
    function flip(quadro, mudar) {
      if (!movimento()) return mudar();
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
    function posicionar(x, y) {
      const d = arrasto,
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
        aviso(d.bloqueios.get(coluna) || '');
        return voltarVaga(d);
      }
      aviso('');
      const cartoes = [...coluna.querySelectorAll(':scope > .kb-card')];
      const proximo =
        cartoes.find((c) => {
          const r = c.getBoundingClientRect();
          return y < r.top + r.height / 2;
        }) || ancoraFinal(coluna);
      if (d.vaga.parentElement === coluna && d.vaga.nextElementSibling === proximo) return;
      flip(d.quadro, () => coluna.insertBefore(d.vaga, proximo));
    }
    function mola(t) {
      const d = arrasto;
      if (!d) return;
      const dt = Math.min(0.032, (t - (d.t || t)) / 1000 || 0.016),
        k = 560,
        c = 2 * Math.sqrt(k) * 0.74;
      d.t = t;
      if (movimento()) {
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
        posicionar(d.tx, d.ty);
      }
      if (
        d.soltando &&
        Math.abs(d.x - d.tx) < 0.4 &&
        Math.abs(d.y - d.ty) < 0.4 &&
        Math.hypot(d.vx, d.vy) < 6 &&
        Math.abs(d.s - d.ts) < 0.002
      )
        return terminar();
      requestAnimationFrame(mola);
    }
    function terminar() {
      const d = arrasto;
      arrasto = null;
      const para = d.vaga.parentElement,
        destino = para?.dataset.fase,
        id = idDe(d.row);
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
            : ancoraFinal(d.de),
        );
        st.arrastando = false;
        if (st.pendente) desenhar();
      };
      if (!para || para === d.de || d.bloqueios.has(para)) return devolver();
      // Fase que abre um formulário antes (Finalizado, Virou card, Concluído...): o card volta e
      // o formulário abre; ele só muda de fase depois de salvo.
      if (cfg.antesDeMover?.(d.row, destino)) {
        devolver();
        return Promise.resolve(cfg.mover(d.row, destino, d.de.dataset.fase)).catch((e) =>
          alert(e.message),
        );
      }
      d.vaga.remove();
      st.arrastando = false;
      st.otimista = { id, de: d.de.dataset.fase, para: destino };
      desenhar();
      Promise.resolve(cfg.mover(d.row, destino, d.de.dataset.fase))
        .catch((error) => {
          alert(error.message);
          return false;
        })
        .then((ok) => {
          // Cancelou ou o servidor recusou: o card volta para onde estava.
          if (!ok) {
            st.otimista = null;
            desenhar();
          }
          carregar();
        });
    }
    return {
      estado: st,
      fases: FASES,
      carregar,
      carregarMais,
      mostrar,
      desenhar,
      filtrar,
      verComo,
      aviso,
      ligar,
      linhaPorId,
      irParaFase,
      faseAtual: () => faseAtual,
      arrasto: () => arrasto,
      limparFiltros,
      nomeFase,
      filtrosServidor: filtros,
    };
  }

  /* ---------- painéis ---------- */
  function paineisHtml(barras, extra = '') {
    const max = Math.max(1, ...barras.map((b) => b[1]));
    return `<div class="pq-panels"><div class="pq-bar"><span class="pq-sel" title="Painel da equipe">Painel da equipe</span>${window.BookNavigation?.allowed('dashboard') ? '<span class="pq-grow"></span><a class="pq-btn" href="#dashboard">Painel do gestor</a>' : ''}</div><div class="pq-grid">${`<section class="pq-panel"><h2>Cards por fase</h2><div class="pq-hbars">${barras
      .map(
        ([nome, n, cor]) =>
          `<div class="pq-hb" style="--c:${esc(cor)}"><span>${esc(nome)}</span><i style="width:${Math.max(3, (n / max) * 100)}%"></i><em>${Number(n)}</em></div>`,
      )
      .join('')}</div></section>`}${extra}</div></div>`;
  }

  /* ---------- topo: Kanban / Lista / Painéis, Buscar, Filtrar e criar ---------- */
  // opts: {motor, criar:{rotulo, acao}, busca (input existente, opcional), filtro: 'pop' ou
  //        {botao, painel} (botão e painel existentes), views}
  function topo(tab, opts) {
    const host = window.BookNavigation?.tools(tab);
    if (!host) return null;
    const motor = opts.motor;
    host.classList.add('pq-tools');
    host.replaceChildren();
    const views = document.createElement('div');
    views.className = 'pq-views';
    views.setAttribute('role', 'group');
    views.setAttribute('aria-label', 'Forma de ver');
    for (const [v, nome] of opts.views || [
      ['board', 'Kanban'],
      ['lista', 'Lista'],
      ['paineis', 'Painéis'],
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.pqView = v;
      b.textContent = nome;
      b.onclick = () => {
        motor.verComo(v);
        pintar();
      };
      views.append(b);
    }
    const grow = document.createElement('span');
    grow.className = 'pq-grow';
    // Busca: título e apartamento (no celular vira lupa e abre a linha de busca embaixo do topo).
    const busca = document.createElement('label');
    busca.className = 'pq-search';
    busca.innerHTML = icone('search', 'book-icon pq-ico');
    const input =
      opts.busca ||
      Object.assign(document.createElement('input'), {
        type: 'search',
        maxLength: 200,
        placeholder: 'Buscar',
        autocomplete: 'off',
      });
    input.setAttribute('aria-label', opts.rotuloBusca || 'Buscar por título ou apartamento');
    if (!opts.busca) {
      let espera = 0;
      input.addEventListener('input', () => {
        motor.estado.filtros.search = input.value;
        clearTimeout(espera);
        espera = setTimeout(() => motor.filtrar(), 250);
      });
    }
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && celular()) {
        event.stopPropagation();
        abrirBusca(false);
      }
    });
    busca.append(input);
    const fechar = document.createElement('button');
    fechar.type = 'button';
    fechar.className = 'pq-btn pq-icon pq-search-close';
    fechar.setAttribute('aria-label', 'Fechar busca');
    fechar.innerHTML = icone('x', 'book-icon pq-ico');
    fechar.onclick = () => abrirBusca(false);
    busca.append(fechar);
    const lupa = document.createElement('button');
    lupa.type = 'button';
    lupa.className = 'pq-btn pq-icon pq-lupa';
    lupa.setAttribute('aria-label', 'Buscar');
    lupa.innerHTML = icone('search', 'book-icon pq-ico');
    lupa.onclick = () => abrirBusca(!host.classList.contains('pq-busca-aberta'));
    function abrirBusca(abrir) {
      host.classList.toggle('pq-busca-aberta', abrir);
      lupa.setAttribute('aria-expanded', String(abrir));
      if (abrir) setTimeout(() => input.focus(), 30);
      else if (input.value) {
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    const filtro =
      opts.filtro?.botao || Object.assign(document.createElement('button'), { type: 'button' });
    filtro.classList.add('pq-btn', 'pq-filter');
    filtro.setAttribute('aria-haspopup', 'dialog');
    if (!opts.filtro?.botao) filtro.onclick = () => abrirFiltro(filtro, motor, pintar);
    host.append(views, grow, busca, lupa, filtro);
    if (opts.criar) {
      const criar = document.createElement('button');
      criar.type = 'button';
      criar.className = 'pq-btn pq-primary pq-create';
      criar.dataset.pqCreate = tab;
      criar.innerHTML = `${icone('plus', 'book-icon pq-ico')}<span>${esc(opts.criar.rotulo)}</span>`;
      criar.setAttribute('aria-label', opts.criar.rotulo);
      criar.onclick = () => opts.criar.acao();
      host.append(criar);
    }
    function pintar() {
      views.querySelectorAll('button').forEach((b) => {
        const on =
          b.dataset.pqView === motor.estado.view ||
          (b.dataset.pqView === 'lista' && motor.estado.view === 'agenda');
        b.setAttribute('aria-pressed', String(on));
      });
      if (opts.filtro?.botao) return;
      const s = motor.estado.filtros,
        n = s.urg.length + (s.late ? 1 : 0);
      filtro.innerHTML = `${icone('filter', 'book-icon pq-ico')}<span>Filtrar</span>${n ? `<b class="kb-badge">${n}</b>` : ''}`;
      filtro.classList.toggle('kb-on', n > 0);
      filtro.setAttribute(
        'aria-label',
        n ? `Filtrar, ${n} ${n > 1 ? 'filtros ativos' : 'filtro ativo'}` : 'Filtrar',
      );
      if (!opts.busca && input.value !== s.search) input.value = s.search;
    }
    pintar();
    return { pintar, input, filtro, abrirBusca };
  }
  // Filtrar do protótipo: Urgência (Alta, Média, Baixa), Prazo (Só vencidos), Limpar e Aplicar.
  let pop = null;
  function fecharPop() {
    if (!pop) return null;
    const gatilho = pop.gatilho;
    pop.el.remove();
    pop = null;
    gatilho?.setAttribute('aria-expanded', 'false');
    return gatilho;
  }
  document.addEventListener('click', (event) => {
    // Trocar o tema (trilho) não fecha o filtro aberto.
    if (
      pop &&
      !pop.el.contains(event.target) &&
      !pop.gatilho.contains(event.target) &&
      !event.target.closest?.('#themeToggle')
    )
      fecharPop();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && pop) {
      const g = fecharPop();
      g?.focus();
    }
  });
  function abrirFiltro(botao, motor, pintar) {
    if (fecharPop() === botao) return;
    const s = motor.estado.filtros;
    const el = document.createElement('div');
    el.className = 'pq-pop';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Filtrar');
    const caixa = (rotulo, attr, marcado) =>
      `<label class="pq-check"><input type="checkbox" ${attr} ${marcado ? 'checked' : ''}><span>${esc(rotulo)}</span></label>`;
    el.innerHTML = `<h4>Urgência</h4><div class="pq-checks">${['Alta', 'Média', 'Baixa'].map((u) => caixa(u, `data-u="${u}"`, s.urg.includes(u))).join('')}</div><h4>Prazo</h4><div class="pq-checks">${caixa('Só vencidos', 'data-late', s.late)}</div><div class="pq-acts"><button type="button" class="pq-btn" data-pq-fclear>Limpar</button><button type="button" class="pq-btn pq-primary" data-pq-fapply>Aplicar</button></div>`;
    document.body.append(el);
    const r = botao.getBoundingClientRect();
    const w = el.offsetWidth;
    el.style.left = Math.max(12, Math.min(r.right - w, innerWidth - w - 12)) + 'px';
    el.style.top = r.bottom + 6 + 'px';
    pop = { el, gatilho: botao };
    botao.setAttribute('aria-expanded', 'true');
    el.querySelector('input')?.focus();
    el.onclick = (event) => {
      if (event.target.closest('[data-pq-fapply]')) {
        s.urg = [...el.querySelectorAll('[data-u]:checked')].map((i) => i.dataset.u);
        s.late = !!el.querySelector('[data-late]:checked');
        fecharPop();
        pintar();
        motor.filtrar();
        botao.focus();
      } else if (event.target.closest('[data-pq-fclear]')) {
        s.urg = [];
        s.late = false;
        fecharPop();
        pintar();
        motor.filtrar();
        botao.focus();
      }
    };
  }

  /* ---------- card aberto ---------- */
  // opts: {processo, fase, titulo, meta (html), campos (html), etapas:[{id,nome}], atual,
  //        moverPara(faseId), principal:{rotulo, acao, icone}, outra:{rotulo, acao} ou lista,
  //        comentarios:{source, id}, acoes:[{rotulo, acao}], aoFechar}
  let janelaEl = null;
  function janela(opts) {
    if (!janelaEl) {
      janelaEl = document.createElement('dialog');
      janelaEl.id = 'pqCard';
      janelaEl.className = 'pq-card';
      janelaEl.setAttribute('aria-labelledby', 'pqCardTitulo');
      document.body.append(janelaEl);
      janelaEl.addEventListener('click', (event) => {
        if (event.target === janelaEl) janelaEl.close();
      });
      janelaEl.addEventListener('close', () => janelaEl.aoFechar?.());
    }
    const d = janelaEl;
    d.aoFechar = opts.aoFechar;
    const atual = opts.etapas.findIndex((e) => e.id === opts.atual);
    const etapas = opts.etapas
      .map(
        (e, i) =>
          `<li class="${i < atual && !e.lateral ? 'done' : i === atual ? 'cur' : ''}"><button type="button" data-pq-phase="${esc(e.id)}"${i === atual || opts.bloqueado ? ' disabled' : ''}${i === atual ? ' aria-current="step"' : ''}>${esc(e.nome)}</button></li>`,
      )
      .join('');
    const proxima = opts.principal
      ? `<button type="button" class="pq-btn pq-primary pq-mvgo" data-pq-main>${opts.principal.icone ? icone(opts.principal.icone, 'book-icon pq-ico') : ''}<span>${esc(opts.principal.rotulo)}</span>${opts.principal.icone ? '' : icone('chev', 'book-icon pq-ico')}</button>`
      : '';
    const outras = opts.outras || [];
    const outra = opts.outra
      ? `<button type="button" class="pq-mvother" data-pq-other>${esc(opts.outra.rotulo)}</button>`
      : outras.length
        ? `<button type="button" class="pq-mvother" data-pq-others aria-expanded="false">Outra fase${icone('down', 'book-icon pq-ico')}</button><div class="pq-mvlist" hidden>${outras.map((e) => `<button type="button" data-pq-phase="${esc(e.id)}"><i style="background:${esc(e.cor)}"></i>${esc(e.nome)}</button>`).join('')}</div>`
        : '';
    const acoes = (opts.acoes || [])
      .map(
        (a, i) =>
          `<button type="button" class="pq-btn" data-pq-acao="${i}">${esc(a.rotulo)}</button>`,
      )
      .join('');
    d.innerHTML = `<div class="pq-sheet"><div class="pq-dh"><div class="pq-t"><span class="pq-crumb">${esc(opts.processo)}<span aria-hidden="true">/</span><b>${esc(opts.fase)}</b></span><h2 id="pqCardTitulo">${esc(opts.titulo)}</h2><div class="pq-meta">${opts.meta || ''}</div></div><button type="button" class="pq-btn pq-icon" data-pq-close aria-label="Fechar">${icone('x', 'book-icon pq-ico')}</button></div><div class="pq-body"><div class="pq-l"><div class="pq-cmf">${opts.campos || ''}</div></div><div class="pq-r"><div class="pq-mvbox"><ol class="pq-stp">${etapas}</ol>${opts.bloqueado ? '' : proxima + outra}<p class="pq-err pq-mvnote" role="alert" hidden></p>${acoes ? `<div class="pq-acoes">${acoes}</div>` : ''}</div>${opts.comentarios ? `<div class="pq-coms"><h4>Comentários</h4><div class="pq-cmts" aria-live="polite"><p class="pq-muted">Carregando comentários…</p></div><textarea class="pq-in pq-ta" rows="2" placeholder="Escrever comentário" aria-label="Escrever comentário" maxlength="2000"></textarea><small class="pq-hint">Enter envia · Shift+Enter quebra a linha</small></div>` : ''}</div></div></div>`;
    const nota = d.querySelector('.pq-mvnote');
    const erro = (texto) => {
      nota.textContent = texto || '';
      nota.hidden = !texto;
    };
    const correr = async (fn) => {
      erro('');
      try {
        await fn();
      } catch (error) {
        erro(error.message);
      }
    };
    d.querySelector('[data-pq-close]').onclick = () => d.close();
    d.querySelectorAll('[data-pq-phase]').forEach((b) => {
      b.onclick = () => !b.disabled && correr(() => opts.moverPara(b.dataset.pqPhase));
    });
    d.querySelector('[data-pq-main]')?.addEventListener('click', () =>
      correr(() => opts.principal.acao()),
    );
    d.querySelector('[data-pq-other]')?.addEventListener('click', () =>
      correr(() => opts.outra.acao()),
    );
    const lista = d.querySelector('.pq-mvlist');
    d.querySelector('[data-pq-others]')?.addEventListener('click', (event) => {
      lista.hidden = !lista.hidden;
      event.currentTarget.setAttribute('aria-expanded', String(!lista.hidden));
    });
    d.querySelectorAll('[data-pq-acao]').forEach((b) => {
      b.onclick = () => correr(() => opts.acoes[Number(b.dataset.pqAcao)].acao());
    });
    if (opts.comentarios) comentarios(d, opts.comentarios);
    opts.depois?.(d, { erro });
    if (!d.open) d.showModal();
    d.querySelector('.pq-sheet').scrollTop = 0;
    return { el: d, erro, fechar: () => d.close() };
  }
  function fechar() {
    if (janelaEl?.open) janelaEl.close();
  }
  function quando(iso) {
    const data = new Date(iso);
    if (!Number.isFinite(data.getTime())) return '';
    const h = data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const dia = data.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    if (dia === hoje()) return 'hoje ' + h;
    return data.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + h;
  }
  const comentarioHtml = (e) =>
    `<div class="pq-cmt"><b>${esc(e.actor_name)}</b><small>${esc(quando(e.created_at))}</small><p>${esc(e.body)}</p></div>`;
  async function comentarios(d, { source, id, aoComentar }) {
    const lista = d.querySelector('.pq-cmts'),
      campo = d.querySelector('.pq-ta');
    const carregar = async () => {
      try {
        const r = await BookAPI.request(
          '/api/processes/flow?source=' +
            encodeURIComponent(source) +
            '&id=' +
            encodeURIComponent(id),
        );
        if (!d.isConnected) return;
        const eventos = (r.events || []).filter((e) => e.action === 'Comentário').reverse();
        lista.innerHTML = eventos.length
          ? eventos.map(comentarioHtml).join('')
          : '<p class="pq-muted">Nenhum comentário ainda.</p>';
      } catch (error) {
        lista.innerHTML = `<p class="pq-err">${esc(error.message)}</p>`;
      }
    };
    carregar();
    let enviando = false;
    campo.addEventListener('input', () => campo.classList.remove('pq-bad'));
    campo.addEventListener('keydown', async (event) => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      const texto = campo.value.trim();
      if (!texto) return campo.classList.add('pq-bad');
      if (enviando) return;
      enviando = true;
      campo.setAttribute('aria-busy', 'true');
      try {
        await BookAPI.request('/api/processes/comment', {
          method: 'POST',
          body: JSON.stringify({ source, id, body: texto }),
        });
        campo.value = '';
        lista.querySelector('.pq-muted')?.remove();
        lista.insertAdjacentHTML(
          'beforeend',
          comentarioHtml({
            actor_name: (typeof sessao !== 'undefined' && sessao?.nome) || 'Você',
            created_at: new Date().toISOString(),
            body: texto,
          }),
        );
        const novo = lista.lastElementChild;
        novo.classList.add('pq-new');
        novo.scrollIntoView({ block: 'nearest' });
        aoComentar?.();
      } catch (error) {
        campo.classList.add('pq-bad');
        lista.insertAdjacentHTML('beforeend', `<p class="pq-err">${esc(error.message)}</p>`);
      } finally {
        enviando = false;
        campo.removeAttribute('aria-busy');
      }
    });
  }

  /* ---------- formulário de criar (gaveta da direita) ---------- */
  // campos: [{n, label, tipo:'text'|'select'|'date'|'number'|'textarea'|'file', opcoes, valor,
  //           obrigatorio, cheio, placeholder, ajuda, conferir(v)->erro, aoMudar(el, form)}]
  let folhaEl = null;
  function folha(opts) {
    if (!folhaEl) {
      folhaEl = document.createElement('dialog');
      folhaEl.id = 'pqFolha';
      folhaEl.className = 'pq-folha';
      folhaEl.setAttribute('aria-labelledby', 'pqFolhaTitulo');
      document.body.append(folhaEl);
      folhaEl.addEventListener('click', (event) => {
        if (event.target === folhaEl && !folhaEl.ocupado) folhaEl.close();
      });
      folhaEl.addEventListener('cancel', (event) => {
        if (folhaEl.ocupado) event.preventDefault();
      });
    }
    const d = folhaEl;
    const campo = (f) => {
      const id = 'pq-f-' + f.n;
      const valor = typeof f.valor === 'function' ? f.valor() : (f.valor ?? '');
      const opcoes = typeof f.opcoes === 'function' ? f.opcoes() : f.opcoes || [];
      let c;
      if (f.tipo === 'select')
        c = `<select class="pq-in" id="${id}" name="${esc(f.n)}">${f.vazio ? `<option value="">${esc(f.vazio)}</option>` : ''}${opcoes
          .map((o) => (Array.isArray(o) ? o : [o, o]))
          .map(
            ([v, t]) =>
              `<option value="${esc(v)}"${String(v) === String(valor) ? ' selected' : ''}>${esc(t)}</option>`,
          )
          .join('')}</select>`;
      else if (f.tipo === 'textarea')
        c = `<textarea class="pq-in" id="${id}" name="${esc(f.n)}" rows="3" maxlength="${f.max || 2000}" placeholder="${esc(f.placeholder || '')}">${esc(valor)}</textarea>`;
      else if (f.tipo === 'file')
        c = `<input class="pq-in pq-file" id="${id}" name="${esc(f.n)}" type="file" ${f.multiplo ? 'multiple' : ''} accept="${esc(f.aceita || '')}">`;
      else
        c = `<input class="pq-in" id="${id}" name="${esc(f.n)}" type="${f.tipo || 'text'}" value="${esc(valor)}" placeholder="${esc(f.placeholder || '')}" maxlength="${f.max || 200}"${f.inputmode ? ` inputmode="${f.inputmode}"` : ''}${f.tipo === 'number' ? ' min="1" step="1"' : ''} autocomplete="off" data-no-dictation>`;
      return `<div class="pq-f${f.cheio ? ' full' : ''}" data-f="${esc(f.n)}"><label for="${id}">${esc(f.label)}${f.obrigatorio || f.tipo === 'select' ? '' : ' <span class="pq-opt">opcional</span>'}</label>${c}${f.ajuda ? `<small class="pq-hint">${esc(f.ajuda)}</small>` : ''}<small class="pq-err" hidden></small></div>`;
    };
    d.innerHTML = `<div class="pq-sheet"><div class="pq-dh"><div class="pq-t">${opts.sub ? `<small>${esc(opts.sub)}</small>` : ''}<h2 id="pqFolhaTitulo">${esc(opts.titulo)}</h2></div><button type="button" class="pq-btn pq-icon" data-pq-close aria-label="Fechar">${icone('x', 'book-icon pq-ico')}</button></div><form class="pq-form" novalidate>${opts.campos.map(campo).join('')}<p class="pq-err pq-form-err full" role="alert" hidden></p><div class="pq-f full pq-acts"><button type="button" class="pq-btn" data-pq-close>Cancelar</button><button type="submit" class="pq-btn pq-primary">${esc(opts.enviar || 'Criar')}</button></div></form></div>`;
    const form = d.querySelector('form');
    const marcar = (box, texto) => {
      if (!box) return;
      box.classList.toggle('pq-bad', !!texto);
      const s = box.querySelector('.pq-err');
      s.textContent = texto || '';
      s.hidden = !texto;
    };
    const geral = (texto) => {
      const p = form.querySelector('.pq-form-err');
      p.textContent = texto || '';
      p.hidden = !texto;
    };
    d.querySelectorAll('[data-pq-close]').forEach(
      (b) => (b.onclick = () => !d.ocupado && d.close()),
    );
    form.addEventListener('input', (event) => marcar(event.target.closest('.pq-f'), ''));
    for (const f of opts.campos)
      if (f.aoMudar) {
        const el = form.elements[f.n];
        el.addEventListener('change', () => f.aoMudar(el, form));
        f.aoMudar(el, form, true);
      }
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (d.ocupado) return;
      geral('');
      const valores = {};
      let primeiro = null;
      for (const f of opts.campos) {
        const el = form.elements[f.n];
        const v = f.tipo === 'file' ? [...el.files] : el.value.trim();
        let e = '';
        if (f.obrigatorio && (f.tipo === 'file' ? !v.length : !v))
          e = f.tipo === 'file' ? 'Adicione pelo menos uma foto' : 'Preencha este campo';
        else if (f.conferir) e = f.conferir(v, form) || '';
        marcar(el.closest('.pq-f'), e);
        if (e && !primeiro) primeiro = el;
        valores[f.n] = v;
      }
      if (primeiro) return primeiro.focus();
      d.ocupado = true;
      const botao = form.querySelector('[type=submit]');
      botao.disabled = true;
      form.setAttribute('aria-busy', 'true');
      try {
        await opts.aoEnviar(valores);
        d.ocupado = false;
        d.close();
      } catch (error) {
        geral(error.message);
      } finally {
        d.ocupado = false;
        botao.disabled = false;
        form.removeAttribute('aria-busy');
      }
    };
    d.showModal();
    if (!celular()) setTimeout(() => form.querySelector('input,select,textarea')?.focus(), 60);
    return { el: d, form };
  }

  return {
    criar,
    topo,
    cartao,
    linha,
    janela,
    fechar,
    folha,
    paineisHtml,
    icone,
    iniciais,
    prazo,
    etiqueta,
    esc,
    URGENCIA,
    URGENCIA_BANCO,
    PAGINA,
  };
})();
