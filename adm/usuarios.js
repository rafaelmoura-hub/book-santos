/* Usuários (pacote P7): tabela do protótipo (Nome, Perfil, Condomínios, Telas, Situação).
   Clicar na linha abre a leitura no painel lateral, com Editar e Pausar ou Reativar.
   Criar e editar continuam no formulário real (e-mail, senha, abas e condomínios). */
window.BookUsers = (() => {
  let users = [],
    editing = null,
    saving = false,
    canCreate = false,
    loaded = false,
    loading = null,
    pausing = false;
  const el = (id) => document.getElementById(id);
  const esc = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const tabLabels = () => (window.BookWorkspace && BookWorkspace.labels) || {};
  const allHotels = () => (window.BookCatalog && BookCatalog.hotels) || [];
  const lb = (text, color) => `<span class="eq-lb ${color}">${esc(text)}</span>`;
  const perfil = (user) =>
    user.mestre ? 'Mestre' : user.funcao === 'adm' ? 'Administrador' : 'Cliente';
  function condominios(user) {
    if (user.mestre) return 'Todos';
    const list = (user.book_hotel_access || []).map((row) => row.hotel);
    const all = allHotels();
    if (list.length && all.length && all.every((hotel) => list.includes(hotel))) return 'Todos';
    return list.join(', ') || 'Nenhum';
  }
  function telas(user) {
    if (user.funcao !== 'adm') return 'Chamados';
    const labels = tabLabels(),
      ids = Object.keys(labels);
    if (user.mestre) return String(ids.length || 'Todas');
    const tabs = (user.tabs ?? ids).filter((tab) => tab in labels);
    if (ids.length && tabs.length === ids.length) return String(ids.length);
    if (!tabs.length) return 'Nenhuma';
    return tabs.length <= 3 ? tabs.map((tab) => labels[tab]).join(', ') : `${tabs.length} telas`;
  }
  const situacao = (user) => (user.paused_at ? lb('Pausado', 'gray') : lb('Ativo', 'green'));
  function tabFields() {
    if (el('usuarioAbas')) return;
    const field = document.createElement('fieldset');
    field.id = 'usuarioAbas';
    field.className = 'usuario-hoteis';
    const legend = document.createElement('legend');
    legend.textContent = 'Abas permitidas';
    field.append(legend);
    for (const [id, name] of Object.entries(BookWorkspace.labels)) {
      const label = document.createElement('label'),
        checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = id;
      checkbox.checked = true;
      label.append(checkbox, document.createTextNode(' ' + name));
      field.append(label);
    }
    el('usuarioFuncao').closest('label').after(field);
    const toggle = () => {
      field.hidden = el('usuarioFuncao').value !== 'adm';
    };
    el('usuarioFuncao').addEventListener('change', toggle);
    toggle();
  }
  function render() {
    const query = el('buscaUsuario').value.trim().toLocaleLowerCase('pt-BR');
    const selected = users.filter((user) =>
      `${user.nome} ${user.login}`.toLocaleLowerCase('pt-BR').includes(query),
    );
    const cell = (label, html) => `<td data-l="${label}">${html}</td>`;
    el('listaUsuarios').innerHTML = selected.length
      ? `<table class="eq-tbl eq-usuarios"><caption class="kb-sr">Usuários</caption><thead><tr><th scope="col">Nome</th><th scope="col">Perfil</th><th scope="col">Condomínios</th><th scope="col">Telas</th><th scope="col">Situação</th></tr></thead><tbody>${selected
          .map(
            (user) =>
              `<tr tabindex="0" data-user-id="${esc(user.id)}" aria-label="${esc(user.nome)}: abrir">` +
              cell('Nome', esc(user.nome)) +
              cell('Perfil', esc(perfil(user))) +
              cell('Condomínios', esc(condominios(user))) +
              cell('Telas', esc(telas(user))) +
              cell('Situação', situacao(user)) +
              '</tr>',
          )
          .join('')}</tbody></table>`
      : '<p class="vazio">Nenhum usuário encontrado.</p>';
    el('listaUsuarios')
      .querySelectorAll('tr[data-user-id]')
      .forEach((row) => {
        row.onclick = () => view(row.dataset.userId);
        row.onkeydown = (event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          view(row.dataset.userId);
        };
      });
  }
  function load() {
    if (loading) return loading;
    loading = loadOnce().finally(() => {
      loading = null;
    });
    return loading;
  }
  async function loadOnce() {
    el('novoUsuario').disabled = true;
    el('novoUsuario').textContent = 'Carregando usuários…';
    el('novoUsuario').setAttribute('aria-busy', 'true');
    el('usuariosStatus').textContent = 'Carregando usuários…';
    try {
      const data = await BookAPI.request('/api/manage/users', { timeoutMs: 30000 });
      if (!Array.isArray(data?.users))
        throw new Error('Não foi possível ler a lista de usuários. Recarregue a página.');
      users = data.users;
      canCreate = data.canCreate === true;
      loaded = true;
      el('usuariosStatus').textContent = canCreate
        ? ''
        : 'Cadastro de contas indisponível: confira SUPABASE_SECRET_KEY no Render e publique a configuração.';
      render();
      return true;
    } catch (error) {
      loaded = false;
      el('usuariosStatus').textContent = error.message;
      return false;
    } finally {
      el('novoUsuario').disabled = false;
      el('novoUsuario').textContent = '+ Novo usuário';
      el('novoUsuario').removeAttribute('aria-busy');
    }
  }
  // Leitura da linha, como no protótipo: dados, situação e as ações.
  function view(id) {
    const user = users.find((item) => item.id === id);
    if (!user || !window.BookTeamSheet) return;
    const body = document.createElement('div');
    const rows = [
      ['Nome', user.nome],
      ['E-mail', user.login],
      ['Perfil', perfil(user)],
      ['Condomínios', condominios(user)],
      ['Telas', telas(user)],
    ];
    body.innerHTML =
      `<dl class="eq-kv">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}<div><dt>Situação</dt><dd>${situacao(user)}</dd></div></dl>` +
      (user.mestre
        ? '<p class="eq-hint">Conta protegida: o mestre não é editado nem pausado por esta tela.</p>'
        : user.paused_at
          ? '<p class="eq-hint">Conta pausada: a pessoa não entra no sistema. A conta continua guardada e volta como estava ao reativar.</p>'
          : '') +
      '<p class="eq-err" role="alert" id="usuarioLeituraErro"></p><div class="eq-acts"></div>';
    const acts = body.querySelector('.eq-acts');
    const button = (text, className, onClick, icon) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = className;
      if (icon && window.BookIcons) b.append(BookIcons.svg(icon, 'eq-ico'));
      b.append(document.createTextNode(text));
      b.onclick = onClick;
      acts.append(b);
      return b;
    };
    button('Fechar', 'botao-secundario', () => BookTeamSheet.close());
    if (!user.mestre) {
      button(user.paused_at ? 'Reativar' : 'Pausar', 'botao-secundario', () =>
        pause(user, !user.paused_at),
      ).id = 'usuarioPausar';
      button(
        'Editar',
        'acao-principal',
        () => {
          BookTeamSheet.close();
          open(user.id);
        },
        'edit',
      ).id = 'usuarioEditar';
    }
    BookTeamSheet.open({
      sub: 'Usuários',
      title: user.nome,
      labels: user.mestre ? lb('Conta protegida', 'blue') : situacao(user),
      body,
    });
  }
  async function pause(user, paused) {
    if (pausing) return;
    const text = paused
      ? `Pausar a conta de ${user.nome}? A pessoa sai do sistema na hora e não consegue entrar até ser reativada. Nada é apagado.`
      : `Reativar a conta de ${user.nome}? A pessoa volta a entrar com o mesmo e-mail e senha.`;
    if (!confirm(text)) return;
    pausing = true;
    const error = el('usuarioLeituraErro');
    if (error) error.textContent = paused ? 'Pausando…' : 'Reativando…';
    try {
      await BookAPI.request('/api/manage/users/pause', {
        method: 'POST',
        body: JSON.stringify({ id: user.id, version: user.version, paused }),
        timeoutMs: 30000,
      });
      pausing = false;
      await load();
      view(user.id);
      el('usuariosStatus').textContent = paused
        ? `${user.nome}: conta pausada.`
        : `${user.nome}: conta reativada.`;
    } catch (failure) {
      pausing = false;
      if (error) error.textContent = failure.message;
    }
  }
  async function open(id) {
    tabFields();
    if (saving) return;
    if (!loaded && !(await load())) return;
    if (!id && !canCreate) {
      el('usuariosStatus').textContent =
        'Cadastro de contas indisponível: confira SUPABASE_SECRET_KEY no Render e publique a configuração. A chave deve começar com sb_secret_.';
      return;
    }
    editing = id ? users.find((user) => user.id === id) : null;
    if ((id && (!editing || editing.mestre)) || (!id && !canCreate)) return;
    el('formUsuario').reset();
    el('usuarioErro').textContent = '';
    el('usuarioTitulo').textContent = editing ? 'Editar usuário e permissões' : 'Novo usuário';
    el('usuarioNome').value = editing?.nome || '';
    el('usuarioEmail').value = editing?.login || '';
    el('usuarioEmail').disabled = !!editing;
    el('usuarioSenhaLabel').hidden = !!editing;
    el('usuarioSenha').disabled = !!editing;
    el('usuarioSenha').required = !editing;
    el('usuarioFuncao').value = editing?.funcao || 'cliente';
    el('usuarioAbas').hidden = el('usuarioFuncao').value !== 'adm';
    el('usuarioAbas')
      .querySelectorAll('input')
      .forEach((input) => {
        input.checked = (editing?.tabs ?? Object.keys(BookWorkspace.labels)).includes(input.value);
      });
    for (const hotel of BookCatalog.hotels)
      el(`usuario${hotel}`).checked = !!editing?.book_hotel_access?.some(
        (row) => row.hotel === hotel,
      );
    el('usuarioModal').style.display = 'block';
    el('usuarioNome').focus();
  }
  function close() {
    if (saving) return;
    el('usuarioSenha').value = '';
    el('usuarioModal').style.display = 'none';
    el('novoUsuario').focus();
  }
  async function save(event) {
    event.preventDefault();
    if (saving || !el('formUsuario').reportValidity()) return;
    const input = {
      nome: el('usuarioNome').value.trim(),
      funcao: el('usuarioFuncao').value,
      hotels: BookCatalog.hotels.filter((hotel) => el(`usuario${hotel}`).checked),
    };
    input.tabs =
      input.funcao === 'adm'
        ? [...el('usuarioAbas').querySelectorAll('input:checked')].map((field) => field.value)
        : [];
    if (editing) {
      input.id = editing.id;
      input.version = editing.version;
    } else {
      input.login = el('usuarioEmail').value.trim();
      input.senha = el('usuarioSenha').value;
    }
    saving = true;
    el('salvarUsuario').disabled = true;
    el('cancelarUsuario').disabled = true;
    el('usuarioErro').textContent = 'Salvando…';
    let confirmed = false;
    try {
      await BookAPI.request('/api/manage/users', {
        method: 'POST',
        body: JSON.stringify(input),
        timeoutMs: 120000,
      });
      confirmed = true;
    } catch (error) {
      el('usuarioErro').textContent = error.message;
    } finally {
      saving = false;
      el('salvarUsuario').disabled = false;
      el('cancelarUsuario').disabled = false;
      // Keep passwords out of the page after any submission attempt.
      el('usuarioSenha').value = '';
      delete input.senha;
    }
    if (confirmed) {
      close();
      await load();
      try {
        await atualizarUsuarios();
      } catch {
        /* List will refresh on the next visit. */
      }
    }
  }
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && el('usuarioModal').style.display === 'block') close();
  });
  return { load, render, open, close, save, view, pause };
})();
