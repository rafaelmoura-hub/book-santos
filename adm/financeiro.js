/* Financeiro no padrão do protótipo: tabela por quem paga (Cards, Serviço, Material e Total, com a
   linha Total) e os seletores de período e de mês no topo. Os números vêm do banco
   (GET /api/finance/payers, migração 042). Clicar em quem paga abre os cards dele no período. */
window.BookFinance = (() => {
  const ORDEM = ['Proprietário', 'Hóspede', 'Book Santos', 'Airbnb', 'Governança'];
  const MESES = [
    'Janeiro',
    'Fevereiro',
    'Março',
    'Abril',
    'Maio',
    'Junho',
    'Julho',
    'Agosto',
    'Setembro',
    'Outubro',
    'Novembro',
    'Dezembro',
  ];
  const ICONES = {
    Proprietário: [
      'dono',
      '<path d="M3.5 10.6 12 3.8l8.5 6.8"/><path d="M5.5 9.2V19a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9.2"/><circle cx="10" cy="14" r="2.2"/><path d="M12.2 14h4.3M15 14v1.8"/>',
    ],
    Hóspede: [
      'hospede',
      '<rect x="4" y="8" width="16" height="11.5" rx="2"/><path d="M9 8V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v2M8 8v11.5M16 8v11.5"/>',
    ],
    Governança: [
      'gov',
      '<path d="M5 9.5h14l-1.6 9.6a1.6 1.6 0 0 1-1.6 1.4H8.2a1.6 1.6 0 0 1-1.6-1.4Z"/><path d="M4 9.5h16M8.5 9.5a3.5 3.5 0 0 1 7 0M12 13v4"/>',
    ],
  };
  const estado = {
    pronto: false,
    geracao: 0,
    dados: null,
    pagador: null,
    linhas: [],
    cursor: null,
    ocupado: false,
  };
  const el = (id) => document.getElementById(id);
  const esc = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const dinheiro = (valor) =>
    valor === null || valor === undefined ? '—' : BookMoney.format(valor);
  const iso = (d) => d.toISOString().slice(0, 10);
  function icone(pagador) {
    if (pagador === 'Book Santos')
      return '<img src="/assets/booksantos-icone.png" alt="" width="24" height="24">';
    if (pagador === 'Airbnb')
      return '<img class="fin-pad3" src="/assets/airbnb.svg" alt="" width="20" height="20">';
    const def = ICONES[pagador];
    if (!def) return '';
    return `<svg class="fin-ico fin-${def[0]}" viewBox="0 0 24 24" aria-hidden="true">${def[1]}</svg>`;
  }
  // Opções do segundo seletor: os últimos períodos até o atual, do mais novo para o mais velho.
  function opcoes(tipo) {
    const hoje = new Date(BookPeriods.today() + 'T12:00:00Z');
    const lista = [];
    if (tipo === 'mes')
      for (let i = 0; i < 24; i++) {
        const d = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() - i, 1, 12));
        lista.push([iso(d), `${MESES[d.getUTCMonth()]} ${d.getUTCFullYear()}`]);
      }
    if (tipo === 'ano')
      for (let i = 0; i < 6; i++) {
        const ano = hoje.getUTCFullYear() - i;
        lista.push([`${ano}-01-01`, String(ano)]);
      }
    if (tipo === 'semana') {
      let ref = BookPeriods.range('semana', BookPeriods.today()).start;
      for (let i = 0; i < 26; i++) {
        lista.push([ref, BookPeriods.range('semana', ref).label]);
        ref = BookPeriods.move('semana', ref, -1);
      }
    }
    return lista;
  }
  function prepararControles() {
    if (estado.pronto) return;
    estado.pronto = true;
    el('financeiroPeriodo').addEventListener('change', () => {
      preencherReferencia();
      changePeriod();
    });
    el('financeiroRef').addEventListener('change', changePeriod);
    el('financeiroTabela').addEventListener('click', (event) => {
      const botao = event.target.closest('[data-pagador]');
      if (botao) abrirPagador(botao.dataset.pagador);
    });
    el('financeiroFecharDetalhe').addEventListener('click', fecharDetalhe);
    el('financeiroMais').addEventListener('click', () => carregarCards(true));
    preencherReferencia();
  }
  function preencherReferencia() {
    const tipo = el('financeiroPeriodo').value;
    const campo = el('financeiroRef');
    campo.replaceChildren(...opcoes(tipo).map(([valor, rotulo]) => new Option(rotulo, valor)));
    el('financeiroRefCampo').hidden = tipo === 'all';
    el('financeiroRefRotulo').textContent =
      { mes: 'Mês', ano: 'Ano', semana: 'Semana' }[tipo] || 'Período';
  }
  function consulta() {
    const tipo = el('financeiroPeriodo').value;
    const query = new URLSearchParams({ period: tipo });
    if (tipo !== 'all') query.set('date', el('financeiroRef').value);
    return query;
  }
  function rotuloPeriodo() {
    const tipo = el('financeiroPeriodo').value;
    return tipo === 'all'
      ? 'todo o histórico'
      : el('financeiroRef').selectedOptions[0]?.textContent || '';
  }
  function linhas(dados) {
    const porNome = new Map(dados.payers.map((p) => [p.payer, p]));
    const nomes = [...ORDEM, ...dados.payers.map((p) => p.payer).filter((n) => !ORDEM.includes(n))];
    return nomes.map(
      (nome) =>
        porNome.get(nome) || {
          payer: nome,
          cards: 0,
          service: dados.partial ? null : '0.00',
          material: dados.partial ? null : '0.00',
          total: '0.00',
        },
    );
  }
  function totalGeral(dados, lista) {
    if (dados.total) return dados.total;
    // Banco sem a 042: soma os grupos completos (não paginados) do resumo antigo.
    return {
      cards: lista.reduce((n, p) => n + Number(p.cards || 0), 0),
      service: null,
      material: null,
      total: BookMoney.sum(lista.map((p) => p.total || '0')),
    };
  }
  function desenharTabela() {
    const dados = estado.dados;
    if (!dados) return;
    const lista = linhas(dados),
      total = totalGeral(dados, lista);
    const celula = (rotulo, valor, classe = 'n') =>
      `<td data-l="${rotulo}" class="${classe}">${valor}</td>`;
    const corpo = lista
      .map(
        (p) =>
          `<tr data-payer="${esc(p.payer)}"${p.payer === estado.pagador ? ' class="fin-on"' : ''}><td data-l="Quem paga"><button type="button" class="fin-pc" data-pagador="${esc(p.payer)}" aria-label="${esc(`Ver os cards de ${p.payer}`)}"${p.payer === estado.pagador ? ' aria-expanded="true"' : ' aria-expanded="false"'}><span class="fin-pi">${icone(p.payer)}</span>${esc(p.payer)}</button></td>${celula('Cards', esc(p.cards))}${celula('Serviço', esc(dinheiro(p.service)))}${celula('Material', esc(dinheiro(p.material)))}${celula('Total', esc(dinheiro(p.total)))}</tr>`,
      )
      .join('');
    el('financeiroTabela').innerHTML =
      `<table class="fin-tbl"><caption class="kb-sr">Custo por quem paga, ${esc(rotuloPeriodo())}</caption><thead><tr><th scope="col">Quem paga</th><th scope="col" class="n">Cards</th><th scope="col" class="n">Serviço</th><th scope="col" class="n">Material</th><th scope="col" class="n">Total</th></tr></thead><tbody>${corpo}</tbody><tfoot><tr><td data-l="Quem paga">Total</td>${celula('Cards', esc(total.cards))}${celula('Serviço', esc(dinheiro(total.service)))}${celula('Material', esc(dinheiro(total.material)))}${celula('Total', esc(dinheiro(total.total)))}</tr></tfoot></table>` +
      (dados.partial
        ? '<p class="fin-nota">Serviço e material por quem paga aparecem depois que a migração 042 for aplicada no banco.</p>'
        : '');
  }
  async function load() {
    prepararControles();
    const atual = ++estado.geracao;
    el('financeiroStatus').textContent = 'Consultando o financeiro…';
    el('financeiroTabela').setAttribute('aria-busy', 'true');
    try {
      const dados = await BookAPI.request('/api/finance/payers?' + consulta(), {
        timeoutMs: 45000,
      });
      if (atual !== estado.geracao) return;
      if (!Array.isArray(dados.payers)) throw new Error('Não foi possível ler o financeiro.');
      estado.dados = dados;
      el('financeiroStatus').textContent = '';
      desenharTabela();
      if (estado.pagador) carregarCards(false);
    } catch (error) {
      if (atual === estado.geracao) el('financeiroStatus').textContent = error.message;
    } finally {
      if (atual === estado.geracao) el('financeiroTabela').removeAttribute('aria-busy');
    }
  }
  function changePeriod() {
    estado.linhas = [];
    estado.cursor = null;
    return load();
  }
  function move(direcao) {
    const campo = el('financeiroRef');
    const indice = campo.selectedIndex - direcao;
    if (indice < 0 || indice >= campo.options.length) return;
    campo.selectedIndex = indice;
    return changePeriod();
  }
  function abrirPagador(pagador) {
    if (estado.pagador === pagador) return fecharDetalhe();
    estado.pagador = pagador;
    estado.linhas = [];
    estado.cursor = null;
    desenharTabela();
    el('financeiroDetalhe').hidden = false;
    el('financeiroDetalheTitulo').textContent = `Cards de ${pagador} · ${rotuloPeriodo()}`;
    carregarCards(false);
  }
  function fecharDetalhe() {
    estado.pagador = null;
    el('financeiroDetalhe').hidden = true;
    desenharTabela();
  }
  async function carregarCards(mais) {
    if (!estado.pagador || (mais && (estado.ocupado || !estado.cursor))) return;
    const pagador = estado.pagador,
      atual = estado.geracao;
    const query = consulta();
    query.set('payer', pagador);
    if (mais) query.set('cursor', estado.cursor);
    estado.ocupado = true;
    el('financeiroMais').disabled = true;
    el('financeiroDetalheTitulo').textContent = `Cards de ${pagador} · ${rotuloPeriodo()}`;
    try {
      const dados = await BookAPI.request('/api/finance?' + query, { timeoutMs: 45000 });
      if (atual !== estado.geracao || pagador !== estado.pagador) return;
      estado.linhas = mais
        ? [...new Map([...estado.linhas, ...dados.records].map((r) => [r.id, r])).values()]
        : dados.records;
      estado.cursor = dados.next;
      desenharCards();
    } catch (error) {
      el('financeiroLista').innerHTML = `<p class="fin-nota">${esc(error.message)}</p>`;
    } finally {
      estado.ocupado = false;
      el('financeiroMais').disabled = false;
      el('financeiroMais').hidden = !estado.cursor;
    }
  }
  function desenharCards() {
    const colunas = ['Card', 'Imóvel', 'Serviço', 'Material', 'Total', 'Situação'];
    const linha = (r) =>
      `<tr class="financeiro-card"><td data-l="Card"><strong>${esc(r.title || 'Card sem assunto')}</strong><small>#${esc(r.id)} · ${esc(BookPeriods.display(r.date))}</small></td><td data-l="Imóvel">${esc(r.hotel)} · ${esc(r.apartment)}</td><td data-l="Serviço" class="n">${esc(dinheiro(r.service))}</td><td data-l="Material" class="n">${esc(dinheiro(r.material))}</td><td data-l="Total" class="n"><strong>${esc(dinheiro(r.total))}</strong></td><td data-l="Situação">${esc(BookProcesses.orderStatusLabel(r.status))}${r.status === 'Finalizada' ? '' : '<small>Valor provisório</small>'}</td></tr>`;
    el('financeiroLista').innerHTML = estado.linhas.length
      ? `<table class="fin-tbl fin-cards"><caption class="kb-sr">Cards de ${esc(estado.pagador)}</caption><thead><tr>${colunas.map((c, i) => `<th scope="col"${i >= 2 && i <= 4 ? ' class="n"' : ''}>${c}</th>`).join('')}</tr></thead><tbody>${estado.linhas.map(linha).join('')}</tbody></table>`
      : '<p class="fin-nota">Nenhum card deste pagador no período.</p>';
  }
  return { load, changePeriod, move, more: () => carregarCards(true) };
})();
