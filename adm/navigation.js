window.BookNavigation = (() => {
  const groups = [
    ['atendimento', 'Atendimento', ['chamados', 'chat', 'feedbacks']],
    ['operacao', 'Operação', ['os', 'vistorias', 'danos']],
    ['imoveis', 'Imóveis', ['condominios', 'onboarding']],
    ['gestao', 'Gestão', ['estoque', 'financeiro']],
    ['equipe', 'Equipe e sistema', ['avaliacoes', 'usuarios', 'suporte', 'backup']],
  ];
  const items = new Map();
  let nav, breadcrumb, command, menuToggle, mobile;
  const desktop = () => window.matchMedia('(min-width:1051px)').matches;
  // Ícones do protótipo aprovado (assets/icons.js), um por aba.
  const iconNames = {
    dashboard: 'home',
    chamados: 'inbox',
    chat: 'message',
    feedbacks: 'star',
    os: 'kanban',
    vistorias: 'check',
    danos: 'break',
    condominios: 'building',
    onboarding: 'key',
    estoque: 'box',
    financeiro: 'wallet',
    avaliacoes: 'award',
    usuarios: 'users',
    suporte: 'help',
    backup: 'drive',
  };
  const icon = (tab) => BookIcons.svg(iconNames[tab] || 'doc', 'nav-icon');
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  let account, accountButton, accountBadge;
  function visible(node) {
    return !!node && node.getClientRects().length > 0;
  }
  // Soma os avisos que ficaram dentro do menu (Avisos, Suporte) e mostra no botão do menu.
  function syncBadges() {
    if (!account) return;
    let total = 0,
      overflow = false;
    for (const marker of account.querySelectorAll('.workspace-badge')) {
      if (marker.hidden) continue;
      if (marker.textContent.includes('+')) overflow = true;
      total += Number.parseInt(marker.textContent, 10) || 0;
    }
    const text = overflow || total > 99 ? '99+' : String(total);
    for (const host of [
      accountBadge,
      document.querySelector('.mobile-bottom [data-mobile-tab="more"] .layout-count'),
    ]) {
      if (!host) continue;
      host.textContent = text;
      host.hidden = !total;
    }
    accountButton.setAttribute(
      'aria-label',
      'Conta e ferramentas' + (total ? ', ' + text + ' avisos novos' : ''),
    );
  }
  function decorate(button, name, label) {
    if (!button || button.querySelector('.layout-menu-icon')) return;
    const text = document.createElement('span');
    text.className = 'layout-menu-label';
    text.textContent = label;
    button.replaceChildren(
      BookIcons.svg(name, 'layout-menu-icon'),
      text,
      ...button.querySelectorAll('.workspace-badge'),
    );
  }
  // Leva Avisos, IA, Suporte, Notas, tema e Sair para o menu da conta, sem trocar os botões
  // originais: as mesmas funções, estados (aria-pressed) e contadores continuam valendo.
  function adopt(header) {
    const tools = account.querySelector('.layout-account-tools'),
      bottom = account.querySelector('.layout-account-bottom');
    const notices = header.querySelector(':scope > .notifications-control');
    if (notices) {
      tools.append(notices);
      decorate(notices.querySelector('#notificationsToggle'), 'bell', 'Avisos');
    }
    const actions = header.querySelector(':scope > .workspace-actions');
    if (actions) {
      tools.append(actions);
      for (const [target, name, label] of [
        ['aiDialog', 'chat', 'Assistente de IA'],
        ['supportDialog', 'help', 'Suporte'],
        ['notesDialog', 'doc', 'Notas e lembretes'],
      ])
        decorate(actions.querySelector(`[data-workspace-target="${target}"]`), name, label);
    }
    const theme = header.querySelector(':scope > #themeToggle');
    if (theme) {
      theme.prepend(
        BookIcons.svg('moon', 'layout-menu-icon layout-theme-moon'),
        BookIcons.svg('sun', 'layout-menu-icon layout-theme-sun'),
      );
      bottom.prepend(theme);
    }
    const logout = header.querySelector(':scope > button[data-on-click="sair()"]');
    if (logout) {
      decorate(logout, 'logout', 'Sair');
      account.append(document.createElement('hr'), logout);
    }
    syncBadges();
  }
  function initAccount(header) {
    let user = {};
    try {
      user = JSON.parse(BookStore.getItem('usuarioLogado') || '{}') || {};
    } catch {}
    const name = user.nome || 'Minha conta';
    accountButton = document.createElement('button');
    accountButton.type = 'button';
    accountButton.className = 'layout-account-button';
    accountButton.setAttribute('aria-expanded', 'false');
    accountButton.setAttribute('aria-controls', 'layoutAccount');
    const avatar = document.createElement('span');
    avatar.className = 'layout-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent =
      name
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((word) => word[0])
        .join('')
        .toLocaleUpperCase('pt-BR') || '?';
    accountBadge = document.createElement('span');
    accountBadge.className = 'layout-count';
    accountBadge.setAttribute('aria-hidden', 'true');
    accountBadge.hidden = true;
    accountButton.append(avatar, accountBadge);
    account = document.createElement('div');
    account.id = 'layoutAccount';
    account.className = 'layout-account';
    account.setAttribute('popover', '');
    account.setAttribute('role', 'region');
    account.setAttribute('aria-label', 'Conta e ferramentas');
    const who = document.createElement('div');
    who.className = 'layout-account-who';
    const strong = document.createElement('strong');
    strong.textContent = name;
    const login = document.createElement('span');
    login.textContent = user.login || '';
    who.append(strong, login);
    const tools = document.createElement('div');
    tools.className = 'layout-account-tools';
    tools.setAttribute('role', 'group');
    tools.setAttribute('aria-label', 'Ferramentas');
    const bottom = document.createElement('div');
    bottom.className = 'layout-account-bottom';
    if (window.BookAccount) {
      const security = document.createElement('button');
      security.type = 'button';
      decorate(security, 'lock', 'Segurança da conta');
      security.onclick = () => BookAccount.security();
      bottom.append(security);
    }
    account.append(who, tools, bottom);
    header.append(accountButton, account);
    // popovertarget: o navegador abre, fecha com Esc ou clique fora e trata o botão como dono.
    accountButton.setAttribute('popovertarget', account.id);
    account.addEventListener('toggle', (event) => {
      const open = event.newState === 'open';
      accountButton.setAttribute('aria-expanded', String(open));
      if (open) account.querySelector('button:not([hidden])')?.focus();
      else if (document.activeElement === document.body || account.contains(document.activeElement))
        accountButton.focus({ preventScroll: true });
    });
    // Escolher um item (clique ou Enter) fecha o menu; o painel aberto pelo item fica com o foco.
    // Cliques feitos por código (atalhos do celular que chamam o botão original) não mexem no menu.
    account.addEventListener('click', (event) => {
      if (event.isTrusted && event.target.closest('button') && account.matches(':popover-open'))
        account.hidePopover();
    });
    account.addEventListener('keydown', (event) => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      const items = [...account.querySelectorAll('button')].filter(visible);
      const at = items.indexOf(document.activeElement);
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? items.length - 1
            : (at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      event.preventDefault();
      items[next]?.focus();
    });
    new MutationObserver(syncBadges).observe(account, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['hidden'],
    });
    adopt(header);
  }
  function closeMenu() {
    document.body.classList.remove('layout-nav-open');
    menuToggle?.setAttribute('aria-expanded', 'false');
    mobile?.menu(false);
    if (document.querySelector('main')) document.querySelector('main').inert = false;
  }
  function initShell() {
    const header = document.querySelector('body > header');
    if (!header) return;
    menuToggle = document.createElement('button');
    menuToggle.type = 'button';
    menuToggle.className = 'layout-menu-toggle';
    menuToggle.textContent = '☰ Menu';
    menuToggle.setAttribute('aria-expanded', 'false');
    nav.id = 'principalNavigation';
    menuToggle.setAttribute('aria-controls', nav.id);
    menuToggle.onclick = () => {
      const open = document.body.classList.toggle('layout-nav-open');
      menuToggle.setAttribute('aria-expanded', String(open));
      mobile?.menu(open);
      if (matchMedia('(max-width:760px)').matches) {
        document.querySelector('main').inert = open;
        if (open) nav.querySelectorAll('.nav-group').forEach((group) => (group.open = true));
      }
      if (open) nav.querySelector('.aba:not([hidden])')?.focus();
    };
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'layout-nav-close';
    close.textContent = 'Fechar menu';
    close.onclick = () => {
      closeMenu();
      (matchMedia('(max-width:760px)').matches
        ? document.querySelector('.mobile-bottom [data-mobile-tab="more"]')
        : menuToggle
      )?.focus();
    };
    nav.prepend(close);
    breadcrumb = document.createElement('div');
    breadcrumb.className = 'layout-breadcrumb';
    breadcrumb.setAttribute('aria-label', 'Localização atual');
    // Busca do topo, como no protótipo: campo "Buscar" com Ctrl K. Abre a busca de abas que já existia.
    const search = document.createElement('button');
    search.type = 'button';
    search.className = 'layout-search-button';
    search.setAttribute('aria-haspopup', 'dialog');
    search.setAttribute('aria-label', 'Buscar uma aba (' + (mac ? 'Command' : 'Ctrl') + ' K)');
    search.setAttribute('aria-keyshortcuts', mac ? 'Meta+K' : 'Control+K');
    const searchLabel = document.createElement('span');
    searchLabel.className = 'layout-search-label';
    searchLabel.textContent = 'Buscar';
    const key = document.createElement('kbd');
    key.textContent = mac ? '⌘ K' : 'Ctrl K';
    search.append(BookIcons.svg('search', 'layout-search-icon'), searchLabel, key);
    command = document.createElement('dialog');
    command.className = 'layout-command';
    command.setAttribute('aria-labelledby', 'layoutCommandTitle');
    const heading = document.createElement('h2');
    heading.id = 'layoutCommandTitle';
    heading.textContent = 'Ir para uma aba';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'botao-secundario';
    cancel.textContent = 'Fechar';
    cancel.onclick = () => command.close();
    const input = document.createElement('input');
    input.type = 'search';
    input.placeholder = 'Buscar uma aba…';
    input.setAttribute('aria-label', 'Buscar uma aba');
    const results = document.createElement('div');
    results.className = 'layout-command-results';
    const sync = document.querySelector('body > .sync-toolbar');
    if (sync) header.after(sync);
    const render = () => {
      const filter = input.value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleLowerCase('pt-BR');
      const buttons = [...nav.querySelectorAll('.aba:not([hidden])')].filter((b) =>
        tabLabel(b)
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLocaleLowerCase('pt-BR')
          .includes(filter),
      );
      results.replaceChildren(
        ...buttons.map((b) => {
          const option = document.createElement('button');
          option.type = 'button';
          const text = document.createElement('span');
          text.textContent = tabLabel(b);
          const glyph = b.querySelector('.nav-icon')?.cloneNode(true);
          if (glyph) option.append(glyph);
          option.append(text);
          option.onclick = () => {
            command.close();
            b.click();
            document.querySelector('main')?.focus({ preventScroll: true });
          };
          return option;
        }),
      );
      if (!buttons.length) results.textContent = 'Nenhuma aba encontrada.';
    };
    const open = () => {
      input.value = '';
      render();
      command.showModal();
      input.focus();
    };
    input.oninput = render;
    // Enter abre o primeiro resultado; setas andam pela lista.
    command.addEventListener('keydown', (e) => {
      const options = [...results.querySelectorAll('button')];
      if (e.key === 'Enter' && e.target === input && options.length) {
        e.preventDefault();
        options[0].click();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!options.length) return;
        const at = options.indexOf(document.activeElement);
        e.preventDefault();
        if (e.key === 'ArrowUp' && at <= 0) input.focus();
        else options[Math.min(options.length - 1, e.key === 'ArrowDown' ? at + 1 : at - 1)].focus();
      }
    });
    search.onclick = open;
    command.append(heading, cancel, input, results);
    document.body.append(command);
    header.prepend(menuToggle, breadcrumb, search);
    initAccount(header);
    document.addEventListener('keydown', (e) => {
      // Ctrl K (Command K no Mac). Só com essa combinação exata: digitar num campo não dispara a
      // busca, e no Mac o Ctrl K dos campos de texto (apagar até o fim da linha) continua igual.
      const combo = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (
        combo &&
        !e.altKey &&
        !e.shiftKey &&
        !e.isComposing &&
        !e.repeat &&
        e.key.toLowerCase() === 'k' &&
        !document.querySelector('dialog[open]') &&
        !document.querySelector('.modal[style*="display: block"]')
      ) {
        e.preventDefault();
        open();
      }
      if (e.key === 'Escape' && document.body.classList.contains('layout-nav-open')) {
        closeMenu();
        (matchMedia('(max-width:760px)').matches
          ? document.querySelector('.mobile-bottom [data-mobile-tab="more"]')
          : menuToggle
        )?.focus();
      }
    });
    document.addEventListener('click', (e) => {
      if (
        document.body.classList.contains('layout-nav-open') &&
        !nav.contains(e.target) &&
        !menuToggle.contains(e.target) &&
        !mobile?.contains(e.target) &&
        !(matchMedia('(max-width:760px)').matches && header.contains(e.target))
      )
        closeMenu();
    });
  }
  const tabButton = (tab) =>
    document.getElementById('aba' + (tab === 'os' ? 'OS' : tab[0].toUpperCase() + tab.slice(1)));
  // Nome da aba sem o contador (ex.: "Chat" e não "Chat 2").
  const tabLabel = (button) =>
    [...button.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  function activate(tab) {
    if (!nav) return;
    for (const [details, tabs] of items) {
      const selected = tabs.includes(tab);
      details.open = desktop() || selected;
      details.classList.toggle('nav-group-active', selected);
    }
    if (breadcrumb) {
      const group = groups.find((g) => g[2].includes(tab));
      const home = BookIcons.svg('home', 'layout-breadcrumb-icon');
      const label = document.createElement('span');
      label.className = 'layout-group';
      label.textContent = group ? group[1] + ' ›' : '';
      const current = document.createElement('strong');
      current.textContent = (tabButton(tab) && tabLabel(tabButton(tab))) || 'Seu acesso';
      breadcrumb.replaceChildren(home, label, current);
    }
    closeMenu();
    mobile?.activate(tab);
  }
  function init() {
    nav = document.querySelector('body > nav');
    if (!nav) return;
    nav.classList.add('grouped-navigation');
    const overview = tabButton('dashboard');
    if (overview) nav.prepend(overview);
    for (const [key, title, tabs] of groups) {
      const buttons = tabs.map(tabButton).filter(Boolean);
      if (!buttons.some((button) => !button.hidden)) continue;
      const details = document.createElement('details');
      details.className = 'nav-group';
      details.id = 'menu-' + key;
      const summary = document.createElement('summary');
      summary.textContent = title;
      const list = document.createElement('div');
      list.className = 'nav-group-items';
      list.setAttribute('role', 'group');
      list.setAttribute('aria-label', title);
      list.append(...buttons);
      details.append(summary, list);
      nav.append(details);
      items.set(details, tabs);
      details.open = desktop();
      summary.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          details.open = false;
          summary.focus();
        }
      });
      list.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          details.open = false;
          summary.focus();
        }
      });
    }
    for (const tab of ['dashboard', ...groups.flatMap((g) => g[2])]) {
      const button = tabButton(tab);
      if (button) button.prepend(icon(tab));
    }
    initShell();
    mobile = BookMobile.initAdmin({
      button: tabButton,
      label: (tab) => (tabButton(tab) && tabLabel(tabButton(tab))) || tab,
      toggle: () => menuToggle.click(),
      close: closeMenu,
      home: () => mostrarAba('inicio'),
    });
    syncBadges();
    matchMedia('(max-width:760px)').addEventListener('change', closeMenu);
    const hotelList = document.querySelector('#visaoCondominios .hoteis'),
      history = document.getElementById('historico');
    if (hotelList && history) {
      const columns = document.createElement('div');
      columns.className = 'layout-properties';
      hotelList.before(columns);
      columns.append(hotelList, history);
    }
  }
  return { init, activate };
})();
