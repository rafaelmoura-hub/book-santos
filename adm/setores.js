/* Equipe (pacote P7): painel lateral do protótipo e a tela de Setores.
   Setores: tabela Setor, Tipo, Contas e Condomínios; "+ Setor" com o formulário curto do
   protótipo; clicar na linha abre o setor para renomear, trocar condomínios e pôr ou tirar
   pessoas. Tudo passa por /api/sectors (migrações 30 e 45). A leitura de cards continua pelas
   abas da conta: o setor não muda isso. */

// Painel lateral (o "drawer" do protótipo), usado por Usuários e Setores.
window.BookTeamSheet = (() => {
  let dialog, returnFocus;
  function build() {
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.className = 'eq-drawer';
    dialog.setAttribute('aria-labelledby', 'eqTitle');
    dialog.innerHTML =
      '<div class="eq-dh"><div class="eq-dh-t"><small id="eqSub"></small><h2 id="eqTitle"></h2><div id="eqLbls" class="eq-lbls"></div></div><button type="button" class="eq-x" aria-label="Fechar"></button></div><div id="eqBody" class="eq-body"></div>';
    dialog.querySelector('.eq-x').append(BookIcons.svg('x', 'eq-ico'));
    dialog.querySelector('.eq-x').onclick = close;
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) close();
    });
    dialog.addEventListener('close', () => {
      returnFocus?.focus?.();
      returnFocus = null;
    });
    document.body.append(dialog);
    return dialog;
  }
  function open({ sub, title, labels = '', body }) {
    const d = build();
    if (!d.open) returnFocus = document.activeElement;
    d.querySelector('#eqSub').textContent = sub || '';
    d.querySelector('#eqTitle').textContent = title || '';
    d.querySelector('#eqLbls').innerHTML = labels;
    d.querySelector('#eqLbls').hidden = !labels;
    const host = d.querySelector('#eqBody');
    host.replaceChildren(body);
    if (!d.open) d.showModal();
    (host.querySelector('input:not([type=hidden]),select') || d.querySelector('.eq-x')).focus();
    return d;
  }
  function close() {
    if (dialog?.open) dialog.close();
  }
  return { open, close, isOpen: () => !!dialog?.open };
})();

window.BookSectors = (() => {
  let data = null,
    loading = null,
    busy = false,
    current = null,
    flash = null;
  const el = (id) => document.getElementById(id);
  const esc = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const fold = (value) =>
    String(value || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLocaleLowerCase('pt-BR')
      .trim();
  // Tipos do banco (030) mostrados como no protótipo: Equipe ou Terceiro (decisão R10).
  const TERCEIRO = ['governanca', 'central_reservas'];
  const isTerceiro = (sector) => TERCEIRO.includes(sector.kind);
  const tipoLb = (sector) =>
    isTerceiro(sector)
      ? '<span class="eq-lb gray">Terceiro</span>'
      : '<span class="eq-lb blue">Equipe</span>';
  const hotelName = (hotel) => (hotel === 'Unique' ? 'Unique Residence' : hotel);
  const condos = (sector) =>
    sector.kind === 'governanca' ? sector.hotel : sector.hotels.join(', ') || 'Todos';
  const initials = (name) =>
    String(name || '?')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase();
  const perfil = (person) =>
    person.mestre ? 'Mestre' : person.funcao === 'adm' ? 'Administrador' : 'Cliente';
  function status(text) {
    el('setoresStatus').textContent = text || '';
  }

  function init() {
    // Botão do menu, logo depois de Usuários (o grupo "Equipe e sistema" já existe).
    if (!el('abaSetores') && el('abaUsuarios')) {
      const button = document.createElement('button');
      button.id = 'abaSetores';
      button.type = 'button';
      button.className = 'aba';
      button.append(BookIcons.svg('users', 'nav-icon'), document.createTextNode('Setores'));
      button.addEventListener('click', () => mostrarAba('setores'));
      // Mesma regra de Usuários: só quem gerencia a equipe vê Setores.
      button.hidden = el('abaUsuarios').hidden;
      el('abaUsuarios').after(button);
    }
    const note = document.querySelector('#visaoSetores .eq-nota');
    if (note && !note.querySelector('svg')) note.prepend(BookIcons.svg('help', 'eq-ico'));
    el('novoSetor').onclick = openCreate;
  }
  function load() {
    if (loading) return loading;
    loading = loadOnce().finally(() => {
      loading = null;
    });
    return loading;
  }
  async function loadOnce() {
    el('listaSetores').setAttribute('aria-busy', 'true');
    if (!data) status('Carregando setores…');
    try {
      const result = await BookAPI.request('/api/sectors', { timeoutMs: 30000 });
      if (!Array.isArray(result?.sectors))
        throw new Error('Não foi possível ler os setores. Recarregue a página.');
      data = result;
      status('');
      render();
      return true;
    } catch (error) {
      status(error.message);
      return false;
    } finally {
      el('listaSetores').removeAttribute('aria-busy');
    }
  }
  function render() {
    if (!data) return;
    const cell = (label, html) => `<td data-l="${label}">${html}</td>`;
    el('listaSetores').innerHTML = data.sectors.length
      ? `<table class="eq-tbl eq-setores"><caption class="kb-sr">Setores</caption><thead><tr><th scope="col">Setor</th><th scope="col">Tipo</th><th scope="col">Contas</th><th scope="col">Condomínios</th></tr></thead><tbody>${data.sectors
          .map(
            (sector) =>
              `<tr tabindex="0" data-sector-id="${esc(sector.id)}" aria-label="${esc(sector.name)}: abrir setor"${flash === sector.id ? ' class="eq-new"' : ''}>` +
              cell('Setor', `<b>${esc(sector.name)}</b>`) +
              cell('Tipo', tipoLb(sector)) +
              cell(
                'Contas',
                sector.members.length
                  ? `<span class="eq-chips">${sector.members
                      .map(
                        (m) =>
                          `<span${m.paused ? ' class="paused" title="Conta pausada"' : ''}>${esc(m.nome)}${m.paused ? ' · pausada' : ''}</span>`,
                      )
                      .join('')}</span>`
                  : '<span class="eq-muted">Ninguém ainda</span>',
              ) +
              cell('Condomínios', esc(condos(sector))) +
              '</tr>',
          )
          .join('')}</tbody></table>`
      : '<p class="vazio">Nenhum setor cadastrado.</p>';
    flash = null;
    el('listaSetores')
      .querySelectorAll('tr[data-sector-id]')
      .forEach((row) => {
        row.onclick = () => openSector(row.dataset.sectorId);
        row.onkeydown = (event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          openSector(row.dataset.sectorId);
        };
      });
  }
  async function post(url, body) {
    return BookAPI.request(url, {
      method: 'POST',
      body: JSON.stringify(body),
      timeoutMs: 30000,
    });
  }

  // "+ Setor": o formulário curto do protótipo.
  function openCreate() {
    if (!data) {
      load().then((ok) => ok && openCreate());
      return;
    }
    const form = document.createElement('form');
    form.className = 'eq-form';
    form.id = 'setorNovoForm';
    form.noValidate = true;
    form.innerHTML =
      '<label>Nome do setor<input name="n" maxlength="80" placeholder="Ex.: Governança Type" autocomplete="off" data-no-dictation /></label>' +
      '<label>Tipo<select name="t"><option value="equipe">Equipe (vê os cards)</option><option value="terceiro">Terceiro (só abre chamados)</option></select></label>' +
      `<label>Condomínios<select name="c"><option value="">Todos</option>${data.condominiums
        .map((hotel) => `<option>${esc(hotel)}</option>`)
        .join('')}</select></label>` +
      '<p class="eq-err" role="alert"></p><div class="eq-acts"><button class="botao-secundario" type="button" data-cancel>Cancelar</button><button class="acao-principal" type="submit">Criar setor</button></div>';
    const error = form.querySelector('.eq-err');
    form.querySelector('[data-cancel]').onclick = () => BookTeamSheet.close();
    form.addEventListener('input', () => (error.textContent = ''));
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (busy) return;
      const nome = form.n.value.trim().replace(/\s+/g, ' ');
      if (nome.length < 2) return (error.textContent = 'Dê um nome ao setor');
      if (data.sectors.some((s) => fold(s.name) === fold(nome)))
        return (error.textContent = 'Já existe um setor com esse nome');
      if (form.t.value === 'terceiro' && !form.c.value)
        return (error.textContent =
          'Setor de terceiro é de um condomínio só. Escolha o condomínio');
      busy = true;
      error.textContent = 'Criando…';
      try {
        const saved = await post('/api/sectors', {
          nome,
          tipo: form.t.value,
          hotels: form.c.value ? [form.c.value] : [],
        });
        busy = false;
        BookTeamSheet.close();
        flash = saved?.id || null;
        await load();
        status(`Setor criado: ${nome}.`);
      } catch (failure) {
        busy = false;
        error.textContent = failure.message;
      }
    };
    BookTeamSheet.open({ sub: 'Equipe', title: 'Novo setor', body: form });
  }

  // Quem pode entrar no setor (mesmas regras de book_sector_member, migração 30).
  function candidates(sector) {
    const inside = new Set(sector.members.map((m) => m.id));
    return data.people.filter((person) => {
      if (inside.has(person.id)) return false;
      if (sector.kind === 'governanca')
        return (
          person.funcao === 'cliente' &&
          person.hotels.some((hotel) => hotelName(hotel) === hotelName(sector.hotel))
        );
      if (sector.kind === 'central_reservas') return true;
      return person.funcao === 'adm';
    });
  }
  function openSector(id) {
    const sector = data?.sectors.find((item) => item.id === id);
    if (!sector) return;
    current = sector.id;
    const body = document.createElement('div');
    body.className = 'eq-setor';
    const governance = sector.kind === 'governanca';
    const options = [...new Set([...data.condominiums, ...sector.hotels])].sort((a, b) =>
      a.localeCompare(b, 'pt-BR'),
    );
    const people = candidates(sector);
    const single = governance && sector.members.length > 0;
    body.innerHTML =
      '<form class="eq-form" id="setorForm" novalidate>' +
      `<label>Nome do setor<input name="n" maxlength="80" value="${esc(sector.name)}" autocomplete="off" data-no-dictation /></label>` +
      (governance
        ? `<div class="eq-campo"><span>Condomínio</span><p>${esc(sector.hotel)} <small>A governança é de um condomínio só; ele não muda.</small></p></div>`
        : `<fieldset class="eq-condos"><legend>Condomínios</legend><p class="eq-hint">Sem nenhum marcado, o setor vale para todos.</p><div>${options
            .map(
              (hotel) =>
                `<label><input type="checkbox" value="${esc(hotel)}"${sector.hotels.includes(hotel) ? ' checked' : ''}${data.condominiums.includes(hotel) ? '' : ' disabled'} /> ${esc(hotel)}</label>`,
            )
            .join('')}</div></fieldset>`) +
      '<p class="eq-err" role="alert" id="setorErro"></p>' +
      '<div class="eq-acts"><button class="botao-secundario" type="button" data-cancel>Fechar</button><button class="acao-principal" type="submit">Salvar</button></div></form>' +
      `<section class="eq-membros" aria-labelledby="setorContasTitulo"><h3 id="setorContasTitulo">Contas <span>${sector.members.length}</span></h3>` +
      (sector.members.length
        ? `<ul>${sector.members
            .map(
              (m) =>
                `<li><span class="eq-av" aria-hidden="true">${esc(initials(m.nome))}</span><span class="eq-pessoa"><b>${esc(m.nome)}</b><small>${esc(perfil(m))}${m.paused ? ' · conta pausada' : ''}</small></span><button type="button" class="botao-secundario eq-tirar" data-user="${esc(m.id)}" aria-label="Tirar ${esc(m.nome)} do setor">Tirar</button></li>`,
            )
            .join('')}</ul>`
        : '<p class="eq-hint">Ninguém neste setor ainda.</p>') +
      (single
        ? '<p class="eq-hint">A governança usa um único login por condomínio. Para trocar, tire a conta atual primeiro.</p>'
        : people.length
          ? `<div class="eq-por"><label>Pôr pessoa<select id="setorPessoa"><option value="">Escolha a conta</option>${people
              .map(
                (p) =>
                  `<option value="${esc(p.id)}">${esc(p.nome)} · ${esc(perfil(p))}${p.paused ? ' (pausada)' : ''}</option>`,
              )
              .join(
                '',
              )}</select></label><button type="button" class="acao-principal" id="setorPor">Pôr no setor</button></div>`
          : `<p class="eq-hint">${governance ? 'Nenhuma conta de cliente com acesso a este condomínio está livre.' : 'Todas as contas que podem entrar já estão no setor.'}</p>`) +
      '</section>';
    const form = body.querySelector('#setorForm');
    const error = body.querySelector('#setorErro');
    form.querySelector('[data-cancel]').onclick = () => BookTeamSheet.close();
    const say = (text) => {
      error.classList.remove('ok');
      error.textContent = text;
    };
    body.addEventListener('input', () => say(''));
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (busy) return;
      const nome = form.n.value.trim().replace(/\s+/g, ' ');
      if (nome.length < 2) return say('Dê um nome ao setor');
      if (data.sectors.some((s) => s.id !== sector.id && fold(s.name) === fold(nome)))
        return say('Já existe um setor com esse nome');
      const hotels = governance
        ? null
        : [...form.querySelectorAll('.eq-condos input:checked')].map((input) => input.value);
      busy = true;
      say('Salvando…');
      try {
        await post('/api/sectors', { id: sector.id, version: sector.version, nome, hotels });
        busy = false;
        flash = sector.id;
        await refresh('Setor salvo.');
      } catch (failure) {
        busy = false;
        say(failure.message);
      }
    };
    const member = async (user, on, button) => {
      if (busy || !user) return;
      busy = true;
      if (button) button.disabled = true;
      say(on ? 'Pondo no setor…' : 'Tirando do setor…');
      try {
        await post('/api/sectors/member', { sector: sector.id, user, member: on });
        busy = false;
        await refresh(on ? 'Conta posta no setor.' : 'Conta tirada do setor.');
      } catch (failure) {
        busy = false;
        if (button) button.disabled = false;
        say(failure.message);
      }
    };
    body.querySelectorAll('.eq-tirar').forEach((button) => {
      button.onclick = () => {
        const who = sector.members.find((m) => m.id === button.dataset.user);
        if (who && confirm(`Tirar ${who.nome} do setor ${sector.name}?`))
          member(who.id, false, button);
      };
    });
    const add = body.querySelector('#setorPor');
    if (add)
      add.onclick = () => {
        const user = body.querySelector('#setorPessoa').value;
        if (!user) return say('Escolha a conta');
        member(user, true, add);
      };
    BookTeamSheet.open({ sub: 'Setores', title: sector.name, labels: tipoLb(sector), body });
  }
  async function refresh(message) {
    const id = current;
    const ok = await load();
    if (!ok) return;
    status(message);
    if (id && BookTeamSheet.isOpen() && data.sectors.some((s) => s.id === id)) {
      openSector(id);
      const err = document.getElementById('setorErro');
      if (err) {
        err.textContent = message;
        err.classList.add('ok');
      }
    }
  }
  return { init, load, render, openCreate, openSector };
})();
