/* Pacote P6 (Bases): peças comuns de Condomínios, Onboarding e Estoque (tabela, janela lateral,
   formulário e aviso, como no protótipo) e a tela Condomínios.
   Condomínios: tabela Condomínio, Apartamentos, Cards abertos e Vistorias vencidas (GET
   /api/bases/condominiums, migração 44). Clicar abre a leitura com os apartamentos; "+ Condomínio"
   cria pela lista de códigos (decisão R18) e Editar acrescenta apartamentos, sem renomear. */
window.BookBases = (() => {
  const esc = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const fold = (text) =>
    String(text ?? '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLocaleLowerCase('pt-BR')
      .trim();
  const icon = (name) => (window.BookIcons ? BookIcons.svg(name).outerHTML : '');
  const lb = (text, color) => `<span class="bs-lb ${color}">${esc(text)}</span>`;
  const can = (tab) => !!window.BookWorkspace?.can(tab);
  const mobile = () => matchMedia('(max-width: 760px)').matches;
  // Lista de apartamentos digitada ("101, 102" ou um por linha), como no cadastro em lote.
  const units = (text) =>
    String(text || '')
      .split(/[,;\r\n]+/)
      .map((a) => a.trim().toUpperCase())
      .filter(Boolean);
  function dataBR(value, { curta = false } = {}) {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    const dia = (x) =>
      new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(x);
    const hoje = dia(new Date()),
      ontem = dia(new Date(Date.now() - 86400000)),
      valor = dia(d);
    if (curta && valor === hoje) return 'hoje';
    if (curta && valor === ontem) return 'ontem';
    if (curta && valor.slice(6) === hoje.slice(6)) return valor.slice(0, 5);
    return valor;
  }

  // ---------- janela lateral ----------
  let dialog = null,
    origem = null;
  function ensureSheet() {
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'bsSheet';
    dialog.className = 'bs-sheet';
    dialog.setAttribute('aria-labelledby', 'bsSheetTitle');
    dialog.innerHTML = `<div class="bs-dh"><div class="t"><small id="bsSheetSub"></small><h2 id="bsSheetTitle"></h2><div class="bs-lbls" id="bsSheetLbls"></div></div><button type="button" class="bs-btn bs-g bs-fechar" data-bs-close aria-label="Fechar">${icon('x')}</button></div><div class="bs-db" id="bsSheetBody"></div>`;
    document.body.append(dialog);
    dialog.addEventListener('click', (event) => {
      // Clique fora da janela (no fundo escurecido) ou em "Fechar".
      if (event.target === dialog || event.target.closest('[data-bs-close]')) closeSheet();
    });
    dialog.addEventListener('close', () => {
      const back = origem;
      origem = null;
      if (back?.isConnected) back.focus({ preventScroll: true });
    });
    return dialog;
  }
  function sheet({ sub = '', title = '', lbls = '', body = '', focus = true }) {
    const node = ensureSheet();
    if (!node.open) origem = document.activeElement;
    node.querySelector('#bsSheetSub').textContent = sub;
    node.querySelector('#bsSheetTitle').textContent = title;
    node.querySelector('#bsSheetLbls').innerHTML = lbls;
    const area = node.querySelector('#bsSheetBody');
    area.innerHTML = body;
    area.scrollTop = 0;
    if (!node.open) node.showModal();
    const first = focus && !mobile() && area.querySelector('input:not([disabled]),select,textarea');
    (first || node.querySelector('[data-bs-close]')).focus({ preventScroll: true });
    return area;
  }
  function closeSheet() {
    if (dialog?.open) dialog.close();
  }
  const sheetOpen = () => !!dialog?.open;

  // ---------- formulário ----------
  function fieldHtml(f) {
    const id = 'bs-f-' + f.n,
      opts = typeof f.opts === 'function' ? f.opts() : f.opts || [],
      value = f.v ?? '',
      // Campos curtos de cadastro, como no protótipo: sem o botão de ditado (assets/dictation.js).
      attrs =
        ' data-no-dictation' +
        (f.disabled ? ' disabled' : '') +
        (f.im ? ` inputmode="${f.im}"` : '') +
        (f.max ? ` maxlength="${f.max}"` : '');
    let control;
    if (f.type === 'select')
      control = `<select class="bs-in" id="${id}" name="${f.n}"${attrs}>${opts
        .map((o) => {
          const [v, t] = Array.isArray(o) ? o : [o, o];
          return `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(t)}</option>`;
        })
        .join('')}</select>`;
    else if (f.type === 'textarea')
      control = `<textarea class="bs-in" id="${id}" name="${f.n}" rows="3" placeholder="${esc(f.ph || '')}"${attrs}>${esc(value)}</textarea>`;
    else if (f.type === 'chk')
      control = `<div class="bs-chk" role="group" aria-label="${esc(f.label)}">${opts
        .map(
          (o) =>
            `<label><input type="checkbox" name="${esc(o.n)}"${o.v ? ' checked' : ''}>${esc(o.t)}</label>`,
        )
        .join('')}</div>`;
    else
      control = `<input class="bs-in" id="${id}" name="${f.n}" type="text" value="${esc(value)}" placeholder="${esc(f.ph || '')}" autocomplete="off"${attrs}>`;
    const label =
      f.type === 'chk'
        ? ''
        : `<label for="${id}">${esc(f.label)}${f.req || f.type === 'select' || f.disabled ? '' : ' <span class="bs-opc">opcional</span>'}</label>`;
    return `<div class="bs-f${f.full ? ' full' : ''}" data-f="${f.n}">${label}${control}${f.hint ? `<small class="bs-dica">${esc(f.hint)}</small>` : ''}<small class="bs-erro" hidden></small></div>`;
  }
  function setErr(box, message) {
    if (!box) return;
    box.classList.toggle('bs-ruim', !!message);
    const s = box.querySelector('.bs-erro');
    if (s) {
      s.textContent = message || '';
      s.hidden = !message;
    }
  }
  function readForm(form, fields) {
    const values = {};
    let bad = null;
    for (const f of fields) {
      const box = form.querySelector(`[data-f="${f.n}"]`);
      if (f.type === 'chk') {
        for (const o of f.opts) values[o.n] = !!form.elements[o.n]?.checked;
        continue;
      }
      if (f.disabled) continue;
      const input = form.elements[f.n],
        value = String(input?.value ?? '').trim();
      let error = '';
      if (f.req && !value) error = 'Preencha este campo';
      else if (value && f.check) error = f.check(value) || '';
      setErr(box, error);
      if (error && !bad) bad = input;
      values[f.n] = value;
    }
    if (bad) {
      bad.focus();
      return null;
    }
    return values;
  }
  // onSubmit(values, form) devolve uma promessa; erro com .field marca o campo, senão aparece embaixo.
  function bindForm(form, fields, onSubmit) {
    const message = form.querySelector('.bs-form-msg');
    form.addEventListener('input', (event) => {
      const box = event.target.closest('.bs-f');
      if (box?.classList.contains('bs-ruim')) setErr(box, '');
      if (message) message.textContent = '';
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (form.getAttribute('aria-busy') === 'true') return;
      const values = readForm(form, fields);
      if (!values) return;
      const buttons = [...form.querySelectorAll('button')];
      form.setAttribute('aria-busy', 'true');
      buttons.forEach((b) => (b.disabled = true));
      if (message) message.textContent = '';
      try {
        await onSubmit(values, form);
      } catch (error) {
        const box = error.field && form.querySelector(`[data-f="${error.field}"]`);
        if (box) {
          setErr(box, error.message);
          box.querySelector('input,select,textarea')?.focus();
        } else if (message) message.textContent = error.message;
      } finally {
        form.setAttribute('aria-busy', 'false');
        buttons.forEach((b) => (b.disabled = false));
      }
    });
  }
  function formSheet({ sub, title, lbls, fields, submit = 'Salvar', onSubmit, onCancel, extra }) {
    const area = sheet({
      sub,
      title,
      lbls,
      body: `<form class="bs-form" novalidate>${fields.map(fieldHtml).join('')}<p class="bs-form-msg" role="alert"></p><div class="bs-f full bs-acts">${extra ? `<span class="bs-esq">${extra}</span>` : ''}<button type="button" class="bs-btn" data-bs-cancel>Cancelar</button><button type="submit" class="bs-btn bs-p">${esc(submit)}</button></div></form>`,
    });
    const form = area.querySelector('form');
    form.querySelector('[data-bs-cancel]').onclick = () => (onCancel ? onCancel() : closeSheet());
    bindForm(form, fields, onSubmit);
    return form;
  }
  const kv = (pairs) =>
    `<dl class="bs-kv">${pairs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;
  const readActs = (edit = true, extra = '') =>
    `${extra ? `<div class="bs-mais">${extra}</div>` : ''}<div class="bs-acts"><button class="bs-btn" type="button" data-bs-close>Fechar</button>${edit ? `<button class="bs-btn bs-p" type="button" data-bs-edit>${icon('edit')}Editar</button>` : ''}</div>`;

  // ---------- tabela ----------
  // cols: [rótulo, 'n' para número]; rows: [{cells: [html...], key, data}]
  function table(host, cols, rows, onRow) {
    const t = document.createElement('table');
    t.className = 'bs-tbl';
    t.innerHTML = `<thead><tr>${cols.map(([c, k]) => `<th scope="col" class="${k || ''}">${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows
      .map(
        (r, i) =>
          `<tr tabindex="0" data-i="${i}"${r.key ? ` data-key="${esc(r.key)}"` : ''}>${r.cells
            .map((v, j) => `<td data-l="${esc(cols[j][0])}" class="${cols[j][1] || ''}">${v}</td>`)
            .join('')}</tr>`,
      )
      .join('')}</tbody>`;
    const open = (tr) => tr && onRow(rows[Number(tr.dataset.i)], tr);
    t.addEventListener('click', (event) => open(event.target.closest('tbody tr')));
    t.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const tr = event.target.closest('tbody tr');
      if (!tr) return;
      event.preventDefault();
      open(tr);
    });
    host.replaceChildren(t);
    return t;
  }
  function flash(node) {
    if (!node) return;
    node.classList.remove('bs-novo');
    void node.offsetWidth;
    node.classList.add('bs-novo');
  }

  // ---------- aviso rápido ----------
  let toastNode = null,
    toastTimer;
  function toast(text) {
    if (!toastNode) {
      toastNode = document.createElement('div');
      toastNode.id = 'bsToast';
      toastNode.className = 'bs-toast';
      toastNode.setAttribute('role', 'status');
      toastNode.setAttribute('aria-live', 'polite');
      toastNode.innerHTML = `<span class="ti">${icon('ok')}</span><b></b><button type="button" aria-label="Fechar aviso">${icon('x')}</button>`;
      toastNode.querySelector('button').onclick = () => toastNode.classList.remove('show');
      document.body.append(toastNode);
    }
    toastNode.querySelector('b').textContent = text;
    toastNode.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastNode.classList.remove('show'), 2600);
  }

  // ---------- apartamentos com bloco, quartos, hóspedes, pet e fechadura (migração 44) ----------
  let profiles = null,
    profilesError = '',
    profilesLoading = null;
  async function loadProfiles(force = false) {
    if (profiles && !force) return profiles;
    if (profilesLoading && !force) return profilesLoading;
    profilesLoading = BookAPI.request('/api/bases/apartments')
      .then((rows) => {
        profiles = Array.isArray(rows) ? rows : [];
        profilesError = '';
        return profiles;
      })
      .catch((error) => {
        profilesError = error.message;
        profiles = null;
        throw error;
      })
      .finally(() => (profilesLoading = null));
    return profilesLoading;
  }
  const profile = (hotel, apartment) =>
    profiles?.find((p) => p.hotel === hotel && p.apartment === apartment) || {
      hotel,
      apartment,
    };
  function putProfile(row) {
    if (!profiles) profiles = [];
    const i = profiles.findIndex((p) => p.hotel === row.hotel && p.apartment === row.apartment);
    if (i < 0) profiles.push(row);
    else profiles[i] = row;
  }
  const unitTitle = (p) => (p.block ? 'Bloco ' + p.block + ' · ' : '') + p.apartment;
  const yesNo = (v) => (v === true ? 'Sim' : v === false ? 'Não' : 'Não informado');
  const plural = (n, um, varios) =>
    n == null ? 'Não informado' : n + ' ' + (n === 1 ? um : varios);
  const unitSummary = (p) =>
    [
      p.bedrooms != null ? plural(p.bedrooms, 'quarto', 'quartos') : '',
      p.guests != null ? plural(p.guests, 'hóspede', 'hóspedes') : '',
    ]
      .filter(Boolean)
      .join(' · ') || 'Sem detalhes cadastrados';

  // Leitura do apartamento (Condomínios e Onboarding): campos novos, data e ações reais.
  function openApartment(hotel, apartment, { sub = 'Condomínios', back } = {}) {
    const p = profile(hotel, apartment);
    const acoes = [
      can('condominios')
        ? '<button type="button" class="bs-btn" data-bs-info>Acessos</button>'
        : '',
      can('vistorias')
        ? '<button type="button" class="bs-btn" data-bs-vist>Vistorias</button>'
        : '',
      can('os') ? '<button type="button" class="bs-btn" data-bs-card>Abrir card</button>' : '',
      can('onboarding') && window.BookProperty?.remove
        ? '<button type="button" class="bs-btn bs-g bs-perigo" data-bs-remove>Remover</button>'
        : '',
    ].join('');
    const area = sheet({
      sub,
      title: hotel + ' · ' + unitTitle(p),
      lbls: lb('Ativo', 'green'),
      focus: false,
      body:
        kv([
          ['Condomínio', esc(hotel)],
          ['Número', esc(apartment)],
          ['Bloco', esc(p.block || 'Sem bloco')],
          ['Quartos', esc(p.bedrooms ?? 'Não informado')],
          ['Hóspedes', esc(p.guests ?? 'Não informado')],
          ['Aceita pet', esc(yesNo(p.pet))],
          ['Fechadura eletrônica', esc(yesNo(p.lock))],
          ['Cadastrado em', esc(dataBR(p.createdAt) || 'Sem data')],
          ['Situação', lb('Ativo', 'green')],
        ]) +
        (profilesError
          ? `<p class="bs-status">Bloco, quartos e hóspedes indisponíveis: ${esc(profilesError)}</p>`
          : '') +
        readActs(can('onboarding') || can('condominios'), acoes),
    });
    area
      .querySelector('[data-bs-edit]')
      ?.addEventListener('click', () => editApartment(hotel, apartment, { sub, back }));
    area
      .querySelector('[data-bs-info]')
      ?.addEventListener('click', () => window.BookProperty?.openInfo(hotel, apartment));
    area.querySelector('[data-bs-vist]')?.addEventListener('click', () => {
      closeSheet();
      window.mostrarAba?.('vistorias');
      window.selecionarHotelVistoria?.(hotel);
      window.selecionarApartamentoVistoria?.(apartment);
    });
    area.querySelector('[data-bs-card]')?.addEventListener('click', () => {
      closeSheet();
      window.abrirFormularioOS?.('', hotel, apartment);
    });
    area.querySelector('[data-bs-remove]')?.addEventListener('click', async (event) => {
      if (await BookProperty.remove(hotel, apartment, event.currentTarget)) {
        closeSheet();
        toast('Apartamento removido da operação');
      }
    });
    if (back) {
      const voltar = document.createElement('button');
      voltar.type = 'button';
      voltar.className = 'bs-btn bs-g';
      voltar.textContent = 'Voltar ao condomínio';
      voltar.onclick = back;
      const mais = area.querySelector('.bs-mais');
      if (mais) mais.prepend(voltar);
      else {
        const linha = document.createElement('div');
        linha.className = 'bs-mais';
        linha.append(voltar);
        area.querySelector('.bs-acts').before(linha);
      }
    }
  }
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i));
  function numberOptions(a, b, current, required) {
    const list = range(a, b);
    if (current != null && !list.includes(String(current))) list.push(String(current));
    return [...(required ? [] : [['', 'Não informado']]), ...list];
  }
  function editApartment(hotel, apartment, { sub, back } = {}) {
    const p = profile(hotel, apartment);
    if (profilesError || p.version == null) {
      toast('Abra de novo: os detalhes do apartamento ainda não carregaram');
      return;
    }
    const fields = [
      { n: 'a', label: 'Número', v: apartment, disabled: true, hint: 'O número não muda.' },
      { n: 'b', label: 'Bloco', ph: 'Ex.: B', v: p.block || '', max: 10 },
      {
        n: 'q',
        label: 'Quartos',
        type: 'select',
        opts: numberOptions(1, 4, p.bedrooms),
        v: p.bedrooms ?? '',
      },
      {
        n: 'h',
        label: 'Hóspedes',
        type: 'select',
        opts: numberOptions(1, 8, p.guests),
        v: p.guests ?? '',
      },
      {
        n: 'c',
        label: 'Comodidades',
        type: 'chk',
        full: true,
        opts: [
          { n: 'pet', t: 'Aceita pet', v: p.pet === true },
          { n: 'lock', t: 'Fechadura eletrônica', v: p.lock === true },
        ],
      },
    ];
    formSheet({
      sub,
      title: hotel + ' · ' + unitTitle(p),
      fields,
      submit: 'Salvar',
      onCancel: () => openApartment(hotel, apartment, { sub, back }),
      onSubmit: async (v) => {
        try {
          const saved = await BookAPI.request('/api/bases/apartments/profile', {
            method: 'POST',
            body: JSON.stringify({
              hotel,
              apartment,
              version: p.version,
              block: v.b || null,
              bedrooms: v.q === '' ? null : Number(v.q),
              guests: v.h === '' ? null : Number(v.h),
              pet: v.pet,
              lock: v.lock,
            }),
          });
          putProfile(saved);
        } catch (error) {
          if (error.status === 409) await loadProfiles(true).catch(() => {});
          throw error;
        }
        window.dispatchEvent(new Event('book:bases'));
        openApartment(hotel, apartment, { sub, back });
        toast('Alterações salvas');
      },
    });
  }

  return {
    esc,
    fold,
    icon,
    lb,
    can,
    units,
    dataBR,
    sheet,
    closeSheet,
    sheetOpen,
    formSheet,
    fieldHtml,
    bindForm,
    setErr,
    kv,
    readActs,
    table,
    flash,
    toast,
    loadProfiles,
    profile,
    putProfile,
    unitTitle,
    unitSummary,
    openApartment,
    numberOptions,
    list: () => profiles,
    get profilesError() {
      return profilesError;
    },
  };
})();

window.BookCondominios = (() => {
  const B = window.BookBases;
  const el = (id) => document.getElementById(id);
  let summary = null,
    erro = '',
    geracao = 0,
    pronto = false,
    novo = '';
  const visivel = () => el('visaoCondominios') && !el('visaoCondominios').hidden;
  function preparar() {
    if (pronto) return;
    pronto = true;
    const botao = el('condominiosNovo');
    if (botao) {
      botao.innerHTML = B.icon('plus') + '<span class="bs-rot">Condomínio</span>';
      botao.setAttribute('aria-label', 'Novo condomínio');
      botao.hidden = !B.can('onboarding');
      botao.onclick = novoCondominio;
    }
    window.addEventListener('book:catalog', () => {
      if (visivel()) carregar();
      else summary = null;
    });
    window.addEventListener('book:bases', () => visivel() && desenhar());
  }
  // Mesmo nome usado por admin.js ao abrir a aba.
  function atualizarTotais() {
    preparar();
    desenhar();
    carregar();
  }
  async function carregar() {
    const atual = ++geracao;
    el('condominiosStatus').textContent = summary ? '' : 'Carregando…';
    try {
      const data = await BookAPI.request('/api/bases/condominiums');
      if (atual !== geracao) return;
      summary = data;
      erro = '';
    } catch (error) {
      if (atual !== geracao) return;
      summary = null;
      erro = error.message;
    }
    desenhar();
  }
  function linhas() {
    if (summary?.rows)
      return summary.rows.map((r) => ({
        hotel: r.hotel,
        apartments: r.apartments,
        openCards: r.openCards,
        overdue: r.overdueInspections,
      }));
    // Sem o resumo (banco sem a 44 ou falha): o catálogo da conta, sem cards nem vistorias.
    return (window.BookCatalog?.hotels || []).map((hotel) => ({
      hotel,
      apartments: BookStore.apartments(hotel).length,
      openCards: null,
      overdue: null,
    }));
  }
  const vazio = (titulo) => `<span class="muted" title="${B.esc(titulo)}">—</span>`;
  function desenhar() {
    const host = el('condominiosTabela');
    if (!host) return;
    el('condominiosStatus').textContent = erro
      ? 'Cards abertos e vistorias vencidas indisponíveis: ' + erro
      : summary
        ? ''
        : el('condominiosStatus').textContent;
    const rows = linhas();
    if (!rows.length) {
      host.innerHTML = '<p class="bs-vazio">Nenhum condomínio cadastrado.</p>';
      return;
    }
    const t = B.table(
      host,
      [['Condomínio'], ['Apartamentos', 'n'], ['Cards abertos', 'n'], ['Vistorias vencidas', 'n']],
      rows.map((r) => ({
        key: r.hotel,
        data: r,
        cells: [
          B.esc(r.hotel),
          String(r.apartments),
          r.openCards == null ? vazio('Sem acesso aos cards') : String(r.openCards),
          r.overdue == null
            ? vazio('Sem acesso às vistorias')
            : r.overdue > 0
              ? B.lb(String(r.overdue), 'red')
              : '0',
        ],
      })),
      (row) => abrir(row.data.hotel),
    );
    if (novo) {
      B.flash([...t.querySelectorAll('tbody tr')].find((tr) => tr.dataset.key === novo));
      novo = '';
    }
  }
  const linha = (hotel) => linhas().find((r) => r.hotel === hotel);
  const numero = (v, titulo) => (v == null ? vazio(titulo) : B.esc(v));

  // Leitura do condomínio: números da tabela e os apartamentos (clicar abre o apartamento).
  async function abrir(hotel) {
    const r = linha(hotel) || { hotel, apartments: BookStore.apartments(hotel).length };
    const verCards = B.can('os')
      ? '<button type="button" class="bs-btn" data-bs-cards>Ver cards</button>'
      : '';
    const area = B.sheet({
      sub: 'Condomínios',
      title: hotel,
      focus: false,
      body:
        B.kv([
          ['Condomínio', B.esc(hotel)],
          ['Apartamentos', B.esc(r.apartments)],
          ['Cards abertos', numero(r.openCards, 'Sem acesso aos cards')],
          [
            'Vistorias vencidas',
            r.overdue > 0
              ? B.lb(String(r.overdue), 'red')
              : numero(r.overdue, 'Sem acesso às vistorias'),
          ],
        ]) +
        B.readActs(B.can('onboarding'), verCards) +
        '<section><h4>Apartamentos</h4><div class="bs-rows" id="bsCondoUnits"><p class="bs-rows-vazio">Carregando…</p></div></section>',
    });
    area.querySelector('[data-bs-edit]')?.addEventListener('click', () => editar(hotel));
    area.querySelector('[data-bs-cards]')?.addEventListener('click', () => {
      B.closeSheet();
      BookRoutine.openServices({ hotel });
    });
    await B.loadProfiles().catch(() => {});
    const host = area.querySelector('#bsCondoUnits');
    if (!host?.isConnected) return;
    const lista = BookStore.apartments(hotel);
    if (!lista.length) {
      host.innerHTML = '<p class="bs-rows-vazio">Nenhum apartamento cadastrado.</p>';
      return;
    }
    host.innerHTML = lista
      .map((a) => {
        const p = B.profile(hotel, a);
        return `<div class="bs-rw" role="button" tabindex="0" data-apt="${B.esc(a)}"><div class="t"><b>${B.esc(B.unitTitle(p))}</b><small>${B.esc(B.unitSummary(p))}</small></div>${B.lb('Ativo', 'green')}</div>`;
      })
      .join('');
    const go = (rw) =>
      rw &&
      B.openApartment(hotel, rw.dataset.apt, {
        sub: 'Condomínios · ' + hotel,
        back: () => abrir(hotel),
      });
    host.onclick = (event) => go(event.target.closest('.bs-rw'));
    host.onkeydown = (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      go(event.target.closest('.bs-rw'));
    };
  }
  const existe = (nome) =>
    (window.BookCatalog?.hotels || []).some((h) => B.fold(h) === B.fold(nome));
  function checarLista(value) {
    const lista = B.units(value);
    if (lista.length > 100) return 'Até 100 apartamentos por vez';
    if (lista.some((a) => !/^[A-Z0-9]{1,16}$/.test(a)))
      return 'Use só letras e números, separados por vírgula';
    if (new Set(lista).size !== lista.length) return 'Há apartamento repetido na lista';
    return '';
  }
  async function salvarCatalogo(input) {
    try {
      return await BookAPI.request('/api/onboarding/catalog', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    } catch (error) {
      if (error.status === 409 || error.status === 400) {
        const apartamento = /apartamento/i.test(error.message);
        // Nome igual sem contar acento ou maiúscula: o banco recusa pelo índice (23505).
        const message =
          input.kind === 'condominium' && error.status === 409 && !apartamento
            ? 'Esse condomínio já existe'
            : error.message;
        throw Object.assign(new Error(message), {
          field: apartamento || input.kind === 'apartments' ? 'a' : 'n',
        });
      }
      throw error;
    }
  }
  function novoCondominio() {
    B.formSheet({
      sub: 'Condomínios',
      title: 'Novo condomínio',
      submit: 'Criar condomínio',
      fields: [
        {
          n: 'n',
          label: 'Nome',
          req: true,
          full: true,
          ph: 'Ex.: Mirante do Gonzaga',
          max: 100,
          check: (v) => (existe(v) ? 'Esse condomínio já existe' : ''),
        },
        {
          n: 'a',
          label: 'Apartamentos',
          type: 'textarea',
          full: true,
          ph: 'Ex.: 101, 102, 194A',
          hint: 'Os números dos apartamentos, separados por vírgula. Pode deixar vazio e cadastrar depois no Onboarding.',
          check: checarLista,
        },
      ],
      onSubmit: async (v) => {
        const r = await salvarCatalogo({
          kind: 'condominium',
          hotel: v.n,
          apartments: B.units(v.a),
        });
        novo = r.hotel;
        B.closeSheet();
        B.toast('Condomínio criado');
        await BookStore.refreshCatalog().catch(() => {});
        await B.loadProfiles(true).catch(() => {});
        await carregar();
      },
    });
  }
  // Editar: o nome não muda (decisão R18); acrescenta apartamentos pela lista ou remove da operação.
  function editar(hotel) {
    const remover = window.BookProperty?.remove
      ? '<button type="button" class="bs-btn bs-g bs-perigo" data-bs-remove>Remover condomínio</button>'
      : '';
    const form = B.formSheet({
      sub: 'Condomínios',
      title: hotel,
      submit: 'Salvar',
      extra: remover,
      onCancel: () => abrir(hotel),
      fields: [
        {
          n: 'n',
          label: 'Nome',
          v: hotel,
          full: true,
          disabled: true,
          hint: 'O nome não muda: ele identifica os cards, as vistorias e os anexos do condomínio.',
        },
        {
          n: 'a',
          label: 'Adicionar apartamentos',
          type: 'textarea',
          req: true,
          full: true,
          ph: 'Ex.: 101, 102, 194A',
          hint: 'Já cadastrados: ' + (BookStore.apartments(hotel).join(', ') || 'nenhum') + '.',
          check: (value) =>
            checarLista(value) ||
            (B.units(value).some((a) => BookStore.apartments(hotel).includes(a))
              ? 'Um dos apartamentos já está cadastrado'
              : ''),
        },
      ],
      onSubmit: async (v) => {
        const r = await salvarCatalogo({ kind: 'apartments', hotel, apartments: B.units(v.a) });
        novo = hotel;
        await BookStore.refreshCatalog().catch(() => {});
        await B.loadProfiles(true).catch(() => {});
        await carregar();
        abrir(hotel);
        B.toast(
          r.created === 1 ? '1 apartamento adicionado' : r.created + ' apartamentos adicionados',
        );
      },
    });
    form.querySelector('[data-bs-remove]')?.addEventListener('click', async (event) => {
      if (await BookProperty.remove(hotel, null, event.currentTarget)) {
        B.closeSheet();
        B.toast('Condomínio removido da operação');
      }
    });
  }
  return { atualizarTotais, carregar, abrir, novoCondominio, editar };
})();
