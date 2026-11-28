(async () => {
  const clearLegacy = () => {
    try {
      localStorage.removeItem('usuarioLogado');
      localStorage.removeItem('usuariosBookSantos');
    } catch {}
  };
  // Marca, só nesta aba, que o painel já abriu: um 401 depois disso é sessão expirada, não primeiro acesso.
  const SESSION_MARK = 'book:panel-open';
  const mark = (value) => {
    try {
      if (value) sessionStorage.setItem(SESSION_MARK, '1');
      else sessionStorage.removeItem(SESSION_MARK);
    } catch {}
  };
  const wasOpen = () => {
    try {
      return sessionStorage.getItem(SESSION_MARK) === '1';
    } catch {
      return false;
    }
  };
  // Telas de erro com o desenho do protótipo (artifacts/sistema): ícone, código, título e ações.
  const ICONS = {
    x: ['M6.5 6.5l11 11M17.5 6.5l-11 11'],
    logout: ['M14 4.5h3.5A1.5 1.5 0 0 1 19 6v12a1.5 1.5 0 0 1-1.5 1.5H14', 'M10 8 6 12l4 4M6 12h9'],
  };
  function errorPage(kind, detail) {
    const pages = {
      500: {
        icon: 'x',
        code: 'Erro 500',
        title: 'Algo deu errado do nosso lado',
      },
      sessao: {
        icon: 'logout',
        code: 'Sessão expirada',
        title: 'Entre de novo para continuar',
      },
    };
    const page = pages[kind];
    document.body.hidden = false;
    document.querySelector('main')?.setAttribute('hidden', '');
    const panel = document.createElement('section');
    panel.className = 'session-error errpage';
    panel.setAttribute('role', 'alert');
    const inner = document.createElement('div');
    const icon = document.createElement('div');
    icon.className = 'mark';
    if (document.createElementNS) {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      for (const d of ICONS[page.icon]) {
        const path = document.createElementNS(ns, 'path');
        path.setAttribute('d', d);
        svg.append(path);
      }
      icon.append(svg);
    }
    const code = document.createElement('div');
    code.className = 'code';
    code.textContent = page.code;
    const title = document.createElement('h1');
    title.textContent = page.title;
    title.tabIndex = -1;
    // Como no protótipo, a tela mostra só ícone, código, título e ações.
    if (detail) console.warn('BOOK TASK:', detail);
    const actions = document.createElement('div');
    actions.className = 'acts';
    if (kind === 'sessao') {
      const enter = document.createElement('a');
      enter.className = 'errpage-btn primary';
      enter.href = '/login.html';
      enter.textContent = 'Entrar';
      actions.append(enter);
    } else {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'errpage-btn primary';
      retry.textContent = 'Tentar de novo';
      retry.onclick = () => location.reload();
      const support = document.createElement('a');
      support.className = 'errpage-btn';
      support.href = '/legal/empresa';
      support.textContent = 'Falar com o suporte';
      actions.append(retry, support);
    }
    inner.append(icon, code, title, actions);
    panel.append(inner);
    document.body.prepend(panel);
    title.focus({ preventScroll: true });
  }
  // Uma chamada da API que volta 401 com o painel aberto: mostra "Sessão expirada" (adm/navigation.js).
  globalThis.addEventListener?.('book:session-expired', () => {
    if (!document.querySelector('.casca-rail')) errorPage('sessao');
  });
  try {
    const user = await BookAPI.request('/api/session');
    const role = location.pathname.startsWith('/cliente/') ? 'cliente' : 'adm';
    if (user.funcao !== role) {
      location.replace('/login.html');
      return;
    }
    clearLegacy();
    await new Promise((resolve, reject) => {
      const store = document.createElement('script');
      store.src = '../assets/store.js';
      store.onload = resolve;
      store.onerror = () => reject(new Error('Não foi possível carregar a interface.'));
      document.body.appendChild(store);
    });
    document.body.hidden = false;
    try {
      await BookStore.init(user);
    } catch (error) {
      errorPage(500, error.message);
      return;
    }
    const script = document.createElement('script');
    script.src = document.body.dataset.screen;
    script.onerror = () => errorPage(500, 'A tela não carregou.');
    script.onload = () => {
      mark(true);
      BookStore.protectActions();
    };
    document.body.hidden = false;
    document.body.appendChild(script);
  } catch (error) {
    clearLegacy();
    if ([401, 403].includes(error.status)) {
      // Primeiro acesso ou saída: vai direto ao login. Sessão que caiu com o painel aberto: avisa antes.
      if (error.status === 401 && wasOpen()) {
        mark(false);
        errorPage('sessao');
        return;
      }
      location.replace('/login.html');
      return;
    }
    errorPage(500, error.message);
  }
})();
