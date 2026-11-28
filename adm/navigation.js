/* Casca do painel, igual ao protótipo aprovado (artifacts/sistema): trilho de 72 px com Início, Chat,
   Bases, Financeiro, Equipe e Ajustes; tema e Sair no pé; topo por tela; menu de baixo no celular.
   As abas continuam sendo os botões .aba de sempre (com as mesmas permissões e o mesmo mostrarAba):
   eles ficam guardados num menu escondido e a casca só aponta para eles. */
window.BookNavigation = (() => {
  // Processos ficam no Início; o resto em três grupos de cartões (como no protótipo).
  const PIPES = ['os', 'chamados', 'vistorias', 'danos', 'feedbacks'];
  const GROUPS = {
    bases: ['condominios', 'onboarding', 'estoque'],
    equipe: ['avaliacoes', 'usuarios', 'setores'],
    ajustes: ['suporte', 'backup'],
  };
  const HUBS = ['inicio', 'bases', 'equipe', 'ajustes', 'mais', 'erro'];
  const TITLES = {
    inicio: 'Início',
    chat: 'Chat',
    bases: 'Bases de dados',
    financeiro: 'Financeiro',
    equipe: 'Equipe',
    ajustes: 'Ajustes',
    mais: 'Mais',
    os: 'Solicitação de serviço',
    chamados: 'Chamados',
    vistorias: 'Vistorias',
    danos: 'Quebras',
    feedbacks: 'Feedbacks',
    condominios: 'Condomínios',
    onboarding: 'Onboarding',
    estoque: 'Estoque',
    avaliacoes: 'Avaliações',
    usuarios: 'Usuários',
    setores: 'Setores',
    suporte: 'Suporte',
    backup: 'Backup',
    dashboard: 'Painel do gestor',
    erro: 'Página não encontrada',
  };
  const ICONS = {
    inicio: 'home',
    chat: 'message',
    bases: 'building',
    financeiro: 'wallet',
    equipe: 'users',
    ajustes: 'cog',
    mais: 'more',
    os: 'kanban',
    chamados: 'inbox',
    vistorias: 'check',
    danos: 'break',
    feedbacks: 'star',
    condominios: 'building',
    onboarding: 'key',
    estoque: 'box',
    avaliacoes: 'award',
    usuarios: 'users',
    setores: 'users',
    suporte: 'help',
    backup: 'drive',
    dashboard: 'kanban',
  };
  const RAIL = [
    ['inicio', 'Início'],
    ['chat', 'Chat'],
    ['bases', 'Bases'],
    ['financeiro', 'Financeiro'],
    '-',
    ['equipe', 'Equipe'],
    ['ajustes', 'Ajustes'],
  ];
  const BOTTOM = [
    ['inicio', 'home', 'Início'],
    ['chat', 'chat', 'Chat'],
    ['bases', 'bases', 'Bases'],
    ['mais', 'more', 'Mais'],
  ];
  // Endereço (#) de cada tela, com os nomes do protótipo.
  const HASH = { os: 'cards', danos: 'quebras' };
  const PARENT = { dashboard: 'inicio', equipe: 'mais', ajustes: 'mais' };
  for (const pipe of PIPES) PARENT[pipe] = 'inicio';
  for (const [group, kids] of Object.entries(GROUPS)) for (const kid of kids) PARENT[kid] = group;
  // Ícones do protótipo que não estão em assets/icons.js.
  const EXTRA = {
    cog: ['M4 7.5h9M17.6 7.5H20M4 16.5h2.4M11 16.5h9', 'c15.3 7.5 2.3', 'c8.7 16.5 2.3'],
    chev: ['m10 7 5 5-5 5'],
    down: ['m7 10 5 5 5-5'],
    refresh: ['M19.5 12a7.5 7.5 0 1 1-2.2-5.3', 'M19.5 4.5v4h-4'],
  };
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const small = () => matchMedia('(max-width:760px)').matches;
  let registry, rail, header, top, bottom, command, account, accountButton, accountBadge, toast;
  let current = 'inicio',
    requestedTab = null,
    dismissedVersion = null;
  const slots = new Map();

  function icon(name, className = 'casca-icon') {
    if (window.BookIcons?.has(name)) return BookIcons.svg(name, className);
    const ns = 'http://www.w3.org/2000/svg';
    const node = document.createElementNS(ns, 'svg');
    node.setAttribute('viewBox', '0 0 24 24');
    node.setAttribute('aria-hidden', 'true');
    node.setAttribute('focusable', 'false');
    node.setAttribute('class', className);
    for (const shape of EXTRA[name] || []) {
      const circle = /^c([\d.]+) ([\d.]+) ([\d.]+)$/.exec(shape);
      const child = document.createElementNS(ns, circle ? 'circle' : 'path');
      if (circle) circle.slice(1).forEach((v, i) => child.setAttribute(['cx', 'cy', 'r'][i], v));
      else child.setAttribute('d', shape);
      node.append(child);
    }
    return node;
  }
  // Símbolo da marca (book-task-simbolo.svg do protótipo), com as cores do tema.
  function logo() {
    const ns = 'http://www.w3.org/2000/svg';
    const node = document.createElementNS(ns, 'svg');
    node.setAttribute('viewBox', '0 0 100 72');
    node.setAttribute('width', '34');
    node.setAttribute('height', '24');
    node.setAttribute('class', 'casca-logo');
    node.setAttribute('role', 'img');
    node.setAttribute('aria-label', 'BOOK TASK');
    for (const [d, className] of [
      ['M50 0 0 32v40l50-32z', 'casca-logo-a'],
      ['m50 0 50 32v40L50 40z', 'casca-logo-b'],
    ]) {
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', d);
      path.setAttribute('class', className);
      node.append(path);
    }
    return node;
  }
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const tabButton = (tab) =>
    document.getElementById('aba' + (tab === 'os' ? 'OS' : tab[0].toUpperCase() + tab.slice(1)));
  // Tela liberada: a aba existe e não está escondida (mesma regra de permissões de antes).
  function allowed(tab) {
    if (['inicio', 'mais', 'erro'].includes(tab)) return true;
    if (GROUPS[tab]) return GROUPS[tab].some(allowed);
    const button = tabButton(tab);
    return !!button && !button.hidden;
  }
  const hashFor = (tab) => HASH[tab] || tab;
  function tabFor(hash) {
    const name = decodeURIComponent(String(hash || '').replace(/^#/, ''));
    if (!name) return null;
    const found = Object.entries(HASH).find(([, value]) => value === name)?.[0] || name;
    if (found === 'erro') return null;
    return TITLES[found] ? found : 'erro';
  }
  // Item do trilho (computador) e do menu de baixo (celular) que fica aceso em cada tela.
  function railKey(tab) {
    if (tab === 'mais') return small() ? 'mais' : null;
    let key = tab;
    while (PARENT[key] && !RAIL.some((r) => r[0] === key)) key = PARENT[key];
    return key;
  }
  function bottomKey(tab) {
    if (tab === 'chat') return 'chat';
    if (tab === 'bases' || PARENT[tab] === 'bases') return 'bases';
    if (tab === 'inicio' || PARENT[tab] === 'inicio') return 'inicio';
    if (tab === 'erro') return null;
    return 'mais';
  }
  function count(host) {
    const badge = el('span', 'layout-count');
    badge.setAttribute('aria-hidden', 'true');
    badge.hidden = true;
    host.append(badge);
    return badge;
  }

  /* ---------- trilho ---------- */
  function buildRail() {
    rail = el('div', 'casca-rail');
    rail.id = 'cascaRail';
    rail.setAttribute('role', 'navigation');
    rail.setAttribute('aria-label', 'Menu principal');
    rail.append(logo());
    for (const item of RAIL) {
      if (item === '-') {
        rail.append(el('hr', 'casca-sep'));
        continue;
      }
      const [key, label] = item;
      const link = el('a', 'casca-item');
      link.href = '#' + hashFor(key);
      link.dataset.casca = key;
      link.append(icon(ICONS[key]), el('span', 'nl', label));
      rail.append(link);
    }
    rail.append(el('span', 'casca-grow'));
    // Tema e Sair: os mesmos botões de antes (mesmas funções), no pé do trilho.
    const theme = document.getElementById('themeToggle');
    if (theme) {
      theme.classList.add('casca-item', 'casca-theme');
      theme.prepend(
        icon('moon', 'casca-icon casca-theme-moon'),
        icon('sun', 'casca-icon casca-theme-sun'),
      );
      theme.append(el('span', 'nl casca-theme-label'));
      rail.append(theme);
    }
    const logout = header.querySelector(':scope > button[data-on-click="sair()"]');
    if (logout) {
      logout.classList.add('casca-item', 'casca-logout');
      logout.replaceChildren(icon('logout'), el('span', 'nl', 'Sair'));
      rail.append(logout);
    }
    document.body.prepend(rail);
    const chatBadge = document.getElementById('chatBadge');
    const chatLink = rail.querySelector('[data-casca="chat"]');
    if (chatBadge && chatLink) mirrorChat(chatBadge, chatLink, count(chatLink));
  }
  function syncTheme() {
    const dark = document.documentElement.dataset.theme === 'dark';
    const theme = document.getElementById('themeToggle');
    if (theme) {
      const label = theme.querySelector('.casca-theme-label');
      if (label) label.textContent = dark ? 'Claro' : 'Escuro';
      theme.setAttribute(
        'aria-label',
        dark ? 'Mudar para o modo claro' : 'Mudar para o modo escuro',
      );
    }
    document.querySelectorAll('.casca-theme-row b').forEach((b) => {
      b.textContent = dark ? 'Modo claro' : 'Modo escuro';
    });
  }
  // Contador de conversas não lidas: o mesmo #chatBadge de antes, repetido no trilho e no celular.
  function mirrorChat(source, host, badge) {
    const sync = () => {
      const value = Number.parseInt(source.textContent, 10) || 0;
      badge.textContent = source.textContent;
      badge.hidden = source.hidden || !value;
      host.setAttribute(
        'aria-label',
        'Chat' + (badge.hidden ? '' : ', ' + source.textContent + ' não lidas'),
      );
    };
    new MutationObserver(sync).observe(source, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true,
    });
    sync();
  }

  /* ---------- topo ---------- */
  function buildTop() {
    header.classList.add('casca-top');
    header.querySelector(':scope > .brand-heading')?.setAttribute('hidden', '');
    top = el('div', 'casca-top-main');
    header.prepend(top);
  }
  /* ---------- sincronização: fora do topo, como no protótipo ----------
     Os botões criados por assets/store.js (Atualizar, Carregar mais, Exportar) vão para o menu da
     conta, com as mesmas funções. A barra fica só com o estado e aparece como aviso flutuante quando
     há problema (erro ao gravar ou ao atualizar), até a próxima atualização dar certo. */
  function takeSync() {
    const sync = document.querySelector('body > .sync-toolbar');
    if (!sync) return [];
    sync.classList.add('casca-sync');
    const status = sync.querySelector(':scope > [role="status"]');
    const moved = [...sync.querySelectorAll(':scope > button')];
    const old = sync.querySelector(':scope > .sync-tools');
    const exportButton = [...(old?.querySelectorAll(':scope > button') || [])].find((b) =>
      b.textContent.includes('Exportar'),
    );
    if (exportButton) moved.push(exportButton);
    // O resto das Opções (Segurança da conta) já está no menu da conta.
    old?.remove();
    for (const button of moved) {
      const text = button.textContent.trim();
      const [glyph, label] =
        text === 'Atualizar'
          ? ['refresh', 'Atualizar dados']
          : text === 'Carregar mais'
            ? ['down', 'Carregar registros anteriores']
            : ['drive', 'Exportar dados antigos'];
      if (text.startsWith('Exportar')) button.title = 'Exportar dados antigos deste navegador';
      if (text === 'Carregar mais')
        button.title =
          'Filtros e gráficos usam os registros carregados. Use para consultar o histórico anterior.';
      button.replaceChildren(
        icon(glyph, 'layout-menu-icon'),
        el('span', 'layout-menu-label', label),
      );
    }
    // No aviso de erro, um atalho para tentar de novo (o mesmo Atualizar do menu).
    const retry = el('button', 'casca-sync-retry', 'Tentar de novo');
    retry.type = 'button';
    retry.onclick = () => moved[0]?.click();
    sync.replaceChildren(...[status].filter(Boolean), retry);
    if (status) {
      const show = () =>
        sync.classList.toggle('casca-sync-error', status.dataset.state === 'error');
      new MutationObserver(show).observe(status, {
        attributes: true,
        attributeFilter: ['data-state'],
      });
      show();
    }
    return moved;
  }
  const LEGAL = [
    ['privacidade', 'Privacidade'],
    ['termos', 'Termos'],
    ['cookies', 'Cookies'],
    ['reembolso', 'Reembolso'],
    ['lgpd', 'Direitos LGPD'],
    ['empresa', 'Empresa'],
  ];
  // Links legais (o antigo rodapé): no menu da conta e na seção Privacidade e termos de Ajustes.
  function legalLinks(className) {
    const box = el('nav', className);
    box.setAttribute('aria-label', 'Privacidade e termos');
    for (const [path, text] of LEGAL) {
      const link = el('a', '', text);
      link.href = '/legal/' + path;
      box.append(link);
    }
    return box;
  }
  function pipeMenu(tab) {
    const wrap = el('div', 'casca-pipe');
    const button = el('button', 'casca-pipesel');
    button.type = 'button';
    button.setAttribute('aria-haspopup', 'true');
    button.setAttribute('aria-expanded', 'false');
    const title = el('h1', 'casca-title', TITLES[tab]);
    button.append(title, icon('down', 'casca-icon casca-icon-sm'));
    const menu = el('div', 'casca-pmenu');
    menu.id = 'cascaPipeMenu';
    menu.hidden = true;
    button.setAttribute('aria-controls', menu.id);
    for (const pipe of PIPES.filter(allowed)) {
      const link = el('a');
      link.href = '#' + hashFor(pipe);
      if (pipe === tab) link.setAttribute('aria-current', 'page');
      link.append(
        icon(ICONS[pipe], 'casca-icon casca-icon-sm'),
        document.createTextNode(TITLES[pipe]),
      );
      menu.append(link);
    }
    const close = (focus) => {
      menu.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      if (focus) button.focus();
    };
    button.onclick = (event) => {
      event.stopPropagation();
      menu.hidden = !menu.hidden;
      button.setAttribute('aria-expanded', String(!menu.hidden));
      if (!menu.hidden) menu.querySelector('a')?.focus();
    };
    menu.addEventListener('keydown', (event) => {
      const links = [...menu.querySelectorAll('a')];
      const at = links.indexOf(document.activeElement);
      if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
      } else if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault();
        links[(at + (event.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length]?.focus();
      }
    });
    menu.addEventListener('click', () => close(false));
    document.addEventListener('click', (event) => {
      if (!wrap.contains(event.target)) close(false);
    });
    wrap.append(button, menu);
    return wrap;
  }
  function renderTop(tab) {
    if (!top) return;
    const parts = [];
    const parent = PARENT[tab];
    if (parent && !PIPES.includes(tab) && allowed(parent)) {
      const back = el('a', 'casca-back');
      back.href = '#' + hashFor(parent);
      back.setAttribute('aria-label', 'Voltar para ' + TITLES[parent]);
      back.append(icon('chev', 'casca-icon casca-icon-sm'));
      parts.push(back);
    }
    parts.push(
      PIPES.includes(tab) ? pipeMenu(tab) : el('h1', 'casca-title', TITLES[tab] || 'Início'),
    );
    const slot = el('div', 'casca-slot');
    const tools = slots.get(tab);
    if (tools) slot.append(tools);
    parts.push(slot);
    top.replaceChildren(...parts);
    header.classList.toggle('casca-top-hidden', tab === 'erro');
    document.title = (TITLES[tab] || 'Início') + ' · BOOK TASK';
  }

  /* ---------- menu da conta (avatar): Avisos, IA, Suporte, Notas, Segurança e a busca ---------- */
  function decorate(button, name, label) {
    if (!button || button.querySelector('.layout-menu-icon')) return;
    const text = el('span', 'layout-menu-label', label);
    button.replaceChildren(
      BookIcons.svg(name, 'layout-menu-icon'),
      text,
      ...button.querySelectorAll('.workspace-badge'),
    );
  }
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
    accountBadge.textContent = text;
    accountBadge.hidden = !total;
    accountButton.setAttribute(
      'aria-label',
      'Conta e ferramentas' + (total ? ', ' + text + ' avisos novos' : ''),
    );
  }
  function initAccount() {
    let user = {};
    try {
      user = JSON.parse(BookStore.getItem('usuarioLogado') || '{}') || {};
    } catch {}
    const name = user.nome || 'Minha conta';
    accountButton = el('button', 'layout-account-button');
    accountButton.type = 'button';
    accountButton.setAttribute('aria-expanded', 'false');
    accountButton.setAttribute('aria-controls', 'layoutAccount');
    const avatar = el(
      'span',
      'layout-avatar',
      name
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((word) => word[0])
        .join('')
        .toLocaleUpperCase('pt-BR') || '?',
    );
    avatar.setAttribute('aria-hidden', 'true');
    accountBadge = count(accountButton);
    accountButton.prepend(avatar);
    account = el('div', 'layout-account');
    account.id = 'layoutAccount';
    account.setAttribute('popover', '');
    account.setAttribute('role', 'region');
    account.setAttribute('aria-label', 'Conta e ferramentas');
    const who = el('div', 'layout-account-who');
    who.append(el('strong', '', name), el('span', '', user.login || ''));
    const tools = el('div', 'layout-account-tools');
    tools.setAttribute('role', 'group');
    tools.setAttribute('aria-label', 'Ferramentas');
    const bottomTools = el('div', 'layout-account-bottom');
    const notices = header.querySelector(':scope > .notifications-control');
    if (notices) {
      tools.append(notices);
      decorate(notices.querySelector('#notificationsToggle'), 'bell', 'Avisos');
    }
    const actions = header.querySelector(':scope > .workspace-actions');
    if (actions) {
      tools.append(actions);
      for (const [target, glyph, label] of [
        ['aiDialog', 'chat', 'Assistente de IA'],
        ['supportDialog', 'help', 'Suporte'],
        ['notesDialog', 'doc', 'Notas e lembretes'],
      ])
        decorate(actions.querySelector(`[data-workspace-target="${target}"]`), glyph, label);
    }
    if (window.BookAccount) {
      const security = el('button');
      security.type = 'button';
      decorate(security, 'lock', 'Segurança da conta');
      security.onclick = () => BookAccount.security();
      bottomTools.append(security);
    }
    const search = el('button', 'layout-search-button');
    search.type = 'button';
    search.setAttribute('aria-haspopup', 'dialog');
    search.setAttribute('aria-keyshortcuts', mac ? 'Meta+K' : 'Control+K');
    search.append(
      BookIcons.svg('search', 'layout-menu-icon'),
      el('span', 'layout-menu-label', 'Buscar uma tela'),
      el('kbd', '', mac ? '⌘ K' : 'Ctrl K'),
    );
    search.onclick = openCommand;
    bottomTools.append(search);
    const data = el('div', 'layout-account-bottom layout-account-data');
    data.setAttribute('role', 'group');
    data.setAttribute('aria-label', 'Dados');
    data.append(...takeSync());
    account.append(who, tools, bottomTools);
    if (data.children.length) account.append(data);
    account.append(legalLinks('layout-account-legal'));
    header.append(accountButton, account);
    accountButton.setAttribute('popovertarget', account.id);
    account.addEventListener('toggle', (event) => {
      const open = event.newState === 'open';
      accountButton.setAttribute('aria-expanded', String(open));
      if (open) account.querySelector('button:not([hidden])')?.focus();
      else if (document.activeElement === document.body || account.contains(document.activeElement))
        accountButton.focus({ preventScroll: true });
    });
    // Escolher um item fecha o menu; o painel aberto pelo item fica com o foco.
    account.addEventListener('click', (event) => {
      if (event.isTrusted && event.target.closest('button') && account.matches(':popover-open'))
        account.hidePopover();
    });
    account.addEventListener('keydown', (event) => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      const items = [...account.querySelectorAll('button')].filter(
        (b) => b.getClientRects().length,
      );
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
    syncBadges();
  }

  /* ---------- busca de telas (Ctrl K) ---------- */
  const fold = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR');
  function buildCommand() {
    command = el('dialog', 'layout-command');
    command.setAttribute('aria-labelledby', 'layoutCommandTitle');
    const heading = el('h2', '', 'Ir para uma tela');
    heading.id = 'layoutCommandTitle';
    const cancel = el('button', 'botao-secundario', 'Fechar');
    cancel.type = 'button';
    cancel.onclick = () => command.close();
    const input = el('input');
    input.type = 'search';
    input.placeholder = 'Buscar uma tela…';
    input.setAttribute('aria-label', 'Buscar uma tela');
    const results = el('div', 'layout-command-results');
    const render = () => {
      const filter = fold(input.value);
      const screens = [
        'inicio',
        'chat',
        'financeiro',
        ...PIPES,
        'dashboard',
        ...Object.entries(GROUPS).flatMap(([group, kids]) => [group, ...kids]),
      ].filter((tab) => allowed(tab) && fold(TITLES[tab]).includes(filter));
      results.replaceChildren(
        ...screens.map((tab) => {
          const option = el('button');
          option.type = 'button';
          option.append(icon(ICONS[tab], 'nav-icon'), el('span', '', TITLES[tab]));
          option.onclick = () => {
            command.close();
            go(tab);
            document.querySelector('main')?.focus({ preventScroll: true });
          };
          return option;
        }),
      );
      if (!screens.length) results.textContent = 'Nenhuma tela encontrada.';
    };
    command.render = render;
    command.input = input;
    input.oninput = render;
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
    command.append(heading, cancel, input, results);
    document.body.append(command);
    document.addEventListener('keydown', (e) => {
      // Ctrl K (Command K no Mac), só com a combinação exata: digitar num campo não abre a busca.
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
        openCommand();
      }
    });
  }
  function openCommand() {
    if (account?.matches(':popover-open')) account.hidePopover();
    command.input.value = '';
    command.render();
    command.showModal();
    command.input.focus();
  }

  /* ---------- menu de baixo (celular) ---------- */
  function buildBottom() {
    bottom = el('nav', 'mobile-bottom casca-bottom');
    bottom.setAttribute('aria-label', 'Atalhos do celular');
    for (const [key, tab, label] of BOTTOM) {
      const link = el('a');
      link.href = '#' + hashFor(key);
      link.dataset.mobileTab = tab;
      link.dataset.casca = key;
      link.append(icon(ICONS[key]), el('span', 'casca-bottom-label', label));
      link.hidden = !allowed(key);
      bottom.append(link);
    }
    document.body.append(bottom);
    const chatBadge = document.getElementById('chatBadge');
    const chat = bottom.querySelector('[data-casca="chat"]');
    if (chatBadge && chat) mirrorChat(chatBadge, chat, count(chat));
  }

  /* ---------- avisos: nova versão e sem internet (sem fila: decisão R14) ---------- */
  function showToast(kind, glyph, title, text, actions = []) {
    toast.className = 'casca-toast ' + kind;
    const close = el('button', 'casca-toast-x');
    close.type = 'button';
    close.setAttribute('aria-label', 'Fechar aviso');
    close.append(icon('x', 'casca-icon casca-icon-sm'));
    close.onclick = () => hideToast(kind);
    const mark = el('span', 'casca-toast-i');
    mark.append(icon(glyph));
    const parts = [mark, el('b', '', title), close, el('p', '', text)];
    if (actions.length) {
      const row = el('div', 'casca-toast-acts');
      row.append(...actions);
      parts.push(row);
    }
    toast.replaceChildren(...parts);
    toast.hidden = false;
    requestAnimationFrame(() => toast.classList.add('show'));
  }
  function hideToast(kind) {
    if (kind && !toast.classList.contains(kind)) return;
    toast.classList.remove('show');
    toast.hidden = true;
  }
  const pageVersion = () =>
    new URL(
      document.querySelector('script[src*="navigation.js"]')?.src || location.href,
    ).searchParams.get('v');
  async function checkVersion() {
    if (document.hidden || navigator.onLine === false) return;
    let version;
    try {
      const response = await fetch('/health', { cache: 'no-store', credentials: 'same-origin' });
      version = (await response.json())?.version;
    } catch {
      return;
    }
    const loaded = pageVersion();
    if (!version || !loaded || version === loaded || version === dismissedVersion) return;
    const now = el('button', 'acao-principal', 'Atualizar agora');
    now.type = 'button';
    now.onclick = () => location.reload();
    const later = el('button', 'botao-secundario casca-ghost', 'Depois');
    later.type = 'button';
    later.onclick = () => {
      dismissedVersion = version;
      hideToast('update');
    };
    showToast('update', 'refresh', 'Nova versão disponível', 'Atualize para usar as melhorias.', [
      now,
      later,
    ]);
  }
  function offline() {
    showToast(
      'offline',
      'help',
      'Sem internet',
      'Confira a conexão. Os dados voltam a atualizar quando ela voltar.',
    );
  }
  function buildToasts() {
    toast = el('div', 'casca-toast');
    toast.id = 'cascaToast';
    toast.hidden = true;
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.append(toast);
    window.addEventListener('offline', offline);
    window.addEventListener('online', () => hideToast('offline'));
    if (navigator.onLine === false) offline();
    setInterval(checkVersion, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', checkVersion);
    setTimeout(checkVersion, 4000);
  }

  /* ---------- navegação ---------- */
  function go(tab) {
    if (!tab) return;
    if (!allowed(tab)) tab = 'inicio';
    if (tab === current && !document.getElementById('visao' + suffix(tab))?.hidden) return;
    mostrarAba(tab);
  }
  const suffix = (tab) => (tab === 'os' ? 'OS' : tab[0].toUpperCase() + tab.slice(1));
  function activate(tab) {
    current = tab;
    const lit = railKey(tab);
    rail?.querySelectorAll('[data-casca]').forEach((link) => {
      if (link.dataset.casca === lit) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    const below = bottomKey(tab);
    bottom?.querySelectorAll('[data-casca]').forEach((link) => {
      if (link.dataset.casca === below) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    renderTop(tab);
    const hash = '#' + hashFor(tab);
    if (location.hash !== hash) history.replaceState(history.state, '', hash);
    window.BookHubs?.activate(tab);
  }
  function syncPermissions() {
    rail?.querySelectorAll('a[data-casca]').forEach((link) => {
      link.hidden = !allowed(link.dataset.casca);
    });
    const sep = rail?.querySelector('.casca-sep');
    if (sep) sep.hidden = !['equipe', 'ajustes'].some(allowed);
    bottom?.querySelectorAll('a[data-casca]').forEach((link) => {
      link.hidden = !allowed(link.dataset.casca);
    });
  }
  function init() {
    registry = document.querySelector('body > nav');
    header = document.querySelector('body > header');
    if (!registry || !header) return;
    requestedTab = tabFor(location.hash);
    // Os botões .aba continuam valendo (permissões, contador do chat, mostrarAba), fora da tela.
    registry.classList.add('casca-registry');
    registry.setAttribute('aria-label', 'Abas');
    registry.hidden = true;
    buildRail();
    buildTop();
    initAccount();
    buildCommand();
    buildBottom();
    buildToasts();
    syncPermissions();
    syncTheme();
    window.addEventListener('book:theme', syncTheme);
    new MutationObserver(syncPermissions).observe(registry, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['hidden'],
    });
    window.addEventListener('hashchange', () => {
      const tab = tabFor(location.hash);
      if (!tab) return;
      if (tab === 'erro') return mostrarAba('erro');
      go(tab);
      // Tela sem permissão: o endereço volta para a tela aberta.
      if (current !== tab && location.hash !== '#' + hashFor(current))
        history.replaceState(history.state, '', '#' + hashFor(current));
    });
    matchMedia('(max-width:760px)').addEventListener('change', () => activate(current));
    window.addEventListener('book:session-expired', () => error('sessao'));
  }
  // Telas de erro dentro da casca (404 e sessão expirada), com o desenho do protótipo.
  function error(kind) {
    window.BookHubs?.error(kind);
    mostrarAba('erro');
  }
  // Ferramentas de uma tela no topo (por exemplo o quadro): o contêiner só aparece nessa tela.
  function tools(tab) {
    if (!slots.has(tab)) slots.set(tab, el('div', 'casca-tools'));
    if (tab === current) renderTop(tab);
    return slots.get(tab);
  }
  return {
    init,
    activate,
    tools,
    error,
    allowed,
    go,
    hub: (tab) => HUBS.includes(tab),
    requested: () => requestedTab,
    titles: TITLES,
    icons: ICONS,
    groups: GROUPS,
    pipes: PIPES,
    hash: hashFor,
    icon,
    legalLinks,
    showUpdate: checkVersion,
    offline,
  };
})();
