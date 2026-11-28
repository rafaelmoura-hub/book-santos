/* Telas de cartões da casca, iguais ao protótipo aprovado (artifacts/sistema): Início (Processos e
   Bases de dados), Bases, Equipe, Ajustes e Mais (celular), mais as telas de erro dentro da casca.
   Os números vêm de GET /api/home, que só traz o que a pessoa pode ver. Cada cartão leva à aba real. */
window.BookHubs = (() => {
  const nav = () => window.BookNavigation;
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  let home = null,
    loadedAt = 0,
    loading = null,
    errorKind = '404',
    timer = null;
  const SCREENS = ['inicio', 'bases', 'equipe', 'ajustes'];

  // Linha de número de cada cartão. Devolve [texto, destaque] ou null enquanto carrega.
  function meta(tab) {
    if (tab === 'onboarding') return ['Cadastrar apartamento'];
    if (tab === 'avaliacoes') return ['Mural e planos da equipe'];
    if (tab === 'dashboard') return ['Números da operação'];
    if (tab === 'backup') {
      let last = null;
      try {
        last = JSON.parse(localStorage.getItem('book:lastBackup') || 'null');
      } catch {}
      const date = last?.date ? new Date(last.date) : null;
      return date && Number.isFinite(date.getTime())
        ? [
            'Último em ' +
              date.toLocaleDateString('pt-BR', {
                day: '2-digit',
                month: '2-digit',
                timeZone: 'America/Sao_Paulo',
              }),
          ]
        : ['Nenhum backup neste navegador'];
    }
    if (!home) return null;
    const key = {
      os: 'services',
      chamados: 'tickets',
      vistorias: 'inspections',
      danos: 'damages',
      feedbacks: 'feedbacks',
      condominios: 'properties',
      estoque: 'stock',
      usuarios: 'users',
      suporte: 'support',
    }[tab];
    const data = key && home[key];
    if (!key) return [''];
    if (!data) return ['Número indisponível agora'];
    if (tab === 'vistorias')
      return [
        plural(data.current, 'em dia', 'em dia'),
        data.overdue ? plural(data.overdue, 'vencida', 'vencidas') : '',
      ];
    if (['os', 'chamados', 'danos', 'feedbacks'].includes(tab))
      return [
        plural(data.open, 'aberto', 'abertos'),
        data.overdue ? plural(data.overdue, 'vencido', 'vencidos') : '',
      ];
    if (tab === 'condominios')
      return [
        plural(data.hotels, 'condomínio', 'condomínios') +
          ' · ' +
          plural(data.apartments, 'apto', 'aptos'),
      ];
    if (tab === 'estoque')
      return data.alerts
        ? ['', plural(data.alerts, 'para repor', 'para repor')]
        : ['Nada para repor'];
    if (tab === 'usuarios') return [plural(data.count, 'usuário', 'usuários')];
    if (tab === 'suporte')
      return data.open
        ? ['', plural(data.open, 'em análise', 'em análise')]
        : ['Nenhum em análise'];
    return [''];
  }
  function fill(cnt, tab) {
    const value = meta(tab);
    cnt.replaceChildren();
    if (!value) {
      cnt.textContent = 'Carregando…';
      cnt.dataset.state = 'loading';
      return;
    }
    delete cnt.dataset.state;
    const [text, late] = value;
    if (text) cnt.append(text);
    if (text && late) cnt.append(' · ');
    if (late) cnt.append(el('em', '', late));
  }
  function tile(tab) {
    const link = el('a', 'casca-tile');
    link.href = '#' + nav().hash(tab);
    link.dataset.tab = tab;
    const mark = el('span', 'hi');
    mark.append(nav().icon(nav().icons[tab]));
    const cnt = el('span', 'cnt');
    cnt.dataset.count = tab;
    fill(cnt, tab);
    link.append(mark, el('b', '', nav().titles[tab]), cnt);
    return link;
  }
  function grid(tabs) {
    const box = el('div', 'casca-pipes');
    box.append(...tabs.filter(nav().allowed).map(tile));
    return box;
  }
  function section(id) {
    return document.getElementById(id);
  }
  function renderHome() {
    const host = section('visaoInicio');
    if (!host) return;
    const wrap = el('div', 'casca-home');
    const pipes = nav().pipes.filter(nav().allowed);
    const bases = nav().groups.bases.filter(nav().allowed);
    if (pipes.length) wrap.append(el('h2', '', 'Processos'), grid(pipes));
    if (bases.length) wrap.append(el('h2', '', 'Bases de dados'), grid(bases));
    // Painel do gestor (a antiga Visão geral): cartão no Início, fora do topo, para quem tem acesso.
    if (nav().allowed('dashboard')) wrap.append(el('h2', '', 'Gestão'), grid(['dashboard']));
    if (!pipes.length && !bases.length) {
      const empty = el('div', 'casca-empty');
      empty.append(
        el('h2', '', 'Seu acesso'),
        el(
          'p',
          '',
          'Use o Chat e o menu da conta no topo. Peça ao mestre a liberação das abas necessárias.',
        ),
      );
      wrap.append(empty);
    }
    host.replaceChildren(wrap);
  }
  function renderGroup(group) {
    const host = section('visao' + group[0].toUpperCase() + group.slice(1));
    if (!host) return;
    const parts = [grid(nav().groups[group])];
    // Ajustes: os links legais que saíram do rodapé, numa seção Privacidade e termos.
    if (group === 'ajustes') {
      const legal = el('section', 'casca-legal');
      const title = el('h2', '', 'Privacidade e termos');
      title.id = 'cascaLegalTitle';
      legal.setAttribute('aria-labelledby', title.id);
      legal.append(title, nav().legalLinks('casca-legal-links'));
      parts.push(legal);
    }
    host.replaceChildren(...parts);
  }
  function hubRow(tab) {
    const row = el('a', 'casca-hubrow');
    row.href = '#' + nav().hash(tab);
    const mark = el('span', 'hi');
    mark.append(nav().icon(nav().icons[tab]));
    row.append(
      mark,
      el('b', '', tab === 'equipe' ? 'Equipe' : nav().titles[tab]),
      nav().icon('chev', 'casca-icon casca-icon-sm'),
    );
    return row;
  }
  function renderMore() {
    const host = section('visaoMais');
    if (!host) return;
    const box = el('div', 'casca-hub');
    box.append(...['financeiro', 'equipe', 'ajustes'].filter(nav().allowed).map(hubRow));
    const theme = document.getElementById('themeToggle');
    if (theme) {
      const row = el('button', 'casca-hubrow casca-theme-row');
      row.type = 'button';
      const mark = el('span', 'hi');
      mark.append(nav().icon('moon'));
      row.append(
        mark,
        el(
          'b',
          '',
          document.documentElement.dataset.theme === 'dark' ? 'Modo claro' : 'Modo escuro',
        ),
      );
      row.onclick = () => theme.click();
      box.append(row);
    }
    const logout = document.querySelector('button[data-on-click="sair()"]');
    if (logout) {
      const row = el('button', 'casca-hubrow');
      row.type = 'button';
      const mark = el('span', 'hi');
      mark.append(nav().icon('logout'));
      row.append(mark, el('b', '', 'Sair'));
      row.onclick = () => logout.click();
      box.append(row);
    }
    host.replaceChildren(box);
  }
  function renderError() {
    const host = section('visaoErro');
    if (!host) return;
    const kinds = {
      404: {
        glyph: 'search',
        code: 'Erro 404',
        title: 'Página não encontrada',
      },
      sessao: {
        glyph: 'logout',
        code: 'Sessão expirada',
        title: 'Entre de novo para continuar',
      },
    };
    const kind = kinds[errorKind] || kinds[404];
    const page = el('div', 'errpage');
    const inner = el('div');
    const mark = el('div', 'mark');
    mark.append(nav().icon(kind.glyph));
    const acts = el('div', 'acts');
    if (errorKind === 'sessao') {
      const enter = el('a', 'casca-btn primary', 'Entrar');
      enter.href = '/login.html';
      acts.append(enter);
    } else {
      const back = el('a', 'casca-btn primary', 'Voltar ao início');
      back.href = '#inicio';
      acts.append(back);
    }
    const title = el('h2', '', kind.title);
    title.tabIndex = -1;
    inner.append(mark, el('div', 'code', kind.code), title, acts);
    page.append(inner);
    host.replaceChildren(page);
    host.dataset.kind = errorKind;
  }
  function refreshCounts() {
    document.querySelectorAll('[data-count]').forEach((cnt) => fill(cnt, cnt.dataset.count));
  }
  async function load(force = false) {
    if (loading) return loading;
    if (!force && home && Date.now() - loadedAt < 30000) return home;
    loading = BookAPI.request('/api/home')
      .then((data) => {
        home = data;
        loadedAt = Date.now();
        refreshCounts();
        return data;
      })
      .catch(() => {
        home = home || { unavailable: ['all'] };
        refreshCounts();
      })
      .finally(() => {
        loading = null;
      });
    return loading;
  }
  function render(tab) {
    if (tab === 'inicio') renderHome();
    else if (tab === 'mais') renderMore();
    else if (tab === 'erro') renderError();
    else if (nav().groups[tab]) renderGroup(tab);
  }
  function activate(tab) {
    if (tab !== 'erro') errorKind = '404';
    render(tab);
    clearInterval(timer);
    if (!SCREENS.includes(tab)) return;
    load();
    // Enquanto um quadro de cartões está aberto, os números se atualizam sozinhos.
    timer = setInterval(() => {
      if (!document.hidden) load(true);
    }, 60000);
  }
  function error(kind) {
    errorKind = kind;
    renderError();
  }
  window.addEventListener('book:theme', () => {
    if (!section('visaoMais')?.hidden) renderMore();
  });
  return { activate, error, load, data: () => home };
})();
