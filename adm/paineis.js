/* Painéis por processo (pacote P4), iguais ao protótipo aprovado (artifacts/sistema/graficos.part.html):
   quatro números no topo, gráfico por fase, abertos e finalizados por semana, cards por condomínio e
   custo por quem paga, cada um com "Ver em tabela", mais os gráficos que o mestre e os administradores
   acrescentam (R13). Os números vêm de GET /api/paineis (migração 48), com os dados reais.
   Uso: BookPaineis.render(container, processo, { chooser, gestor, onView }).
   Hoje abre pelo "Painel do gestor" (decision.js) e pelo cartão Painéis de Ajustes. */
window.BookPaineis = (() => {
  const PIPES = ['os', 'chamados', 'vistorias', 'danos', 'feedbacks'];
  const TITLES = {
    os: 'Solicitação de serviço',
    chamados: 'Chamados',
    vistorias: 'Vistorias',
    danos: 'Quebras',
    feedbacks: 'Feedbacks',
  };
  const UNIT = {
    os: 'cards',
    chamados: 'chamados',
    vistorias: 'vistorias',
    danos: 'quebras',
    feedbacks: 'feedbacks',
  };
  const PHASES = {
    os: ['Novo', 'Em andamento', 'Recusa proprietário', 'Resolvido'],
    chamados: ['Aberto', 'Novo', 'Em análise', 'Virou card', 'Fechado'],
    vistorias: ['Registrada', 'Em revisão', 'Concluída'],
    danos: ['Comunicação', 'Aguardando', 'Reposição', 'Arquivado'],
    feedbacks: ['Feedback', 'Em andamento', 'Concluído'],
  };
  const PERIODS = [
    ['30', 'Últimos 30 dias'],
    ['90', 'Últimos 90 dias'],
    ['365', 'Últimos 12 meses'],
  ];
  const BLUE = '#005EFC',
    ORANGE = '#F47230';
  const esc = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const fmt = (v) => Math.round(Number(v) || 0).toLocaleString('pt-BR');
  const brl = (v) =>
    'R$ ' +
    (Number(v) || 0).toLocaleString('pt-BR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    });
  const dec = (v) => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  const can = (tab) => window.BookWorkspace?.can(tab) ?? false;
  const phaseLabel = (p) => window.BookProcesses?.phaseLabel?.(p) || p;
  const shortDate = (iso) =>
    String(iso || '')
      .slice(5, 10)
      .split('-')
      .reverse()
      .join('/');
  function niceMax(m) {
    if (m <= 0) return 4;
    const p = Math.pow(10, Math.floor(Math.log10(m / 4))),
      s = [1, 2, 5, 10].map((x) => x * p).find((x) => x * 4 >= m) || 10 * p;
    return Math.max(4, s * 4);
  }
  const NS = (t, a) =>
    '<' +
    t +
    ' ' +
    Object.entries(a)
      .map(([k, v]) => k + '="' + v + '"')
      .join(' ') +
    '/>';
  const tick = (v, money) =>
    money && v >= 1000 ? (v / 1000).toLocaleString('pt-BR') + ' mil' : fmt(v);

  /* ---- gráficos (mesmo desenho do protótipo: eixo com 5 marcas, grade, valor no topo) ---- */
  function colChart(labels, values, o = {}) {
    const W = 560,
      H = 230,
      m = { l: 44, r: 10, t: 22, b: 34 },
      iw = W - m.l - m.r,
      ih = H - m.t - m.b,
      max = niceMax(Math.max(0, ...values)),
      band = iw / Math.max(1, labels.length),
      bw = Math.min(24, band * 0.5),
      f = o.money ? brl : fmt,
      unit = o.unit ? ' ' + o.unit : '';
    let s = `<svg class="gx-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.title || 'Gráfico de colunas')}">`;
    for (let i = 0; i <= 4; i++) {
      const v = (max / 4) * i,
        y = m.t + ih - ih * (v / max);
      s +=
        NS('line', { class: i ? 'grd' : 'base', x1: m.l, x2: W - m.r, y1: y, y2: y }) +
        `<text class="tk" x="${m.l - 8}" y="${y + 4}" text-anchor="end">${tick(v, o.money)}</text>`;
    }
    const step = labels.length > 8 ? Math.ceil(labels.length / 8) : 1;
    labels.forEach((l, i) => {
      const v = values[i],
        h = ih * (v / max),
        x = m.l + band * i + (band - bw) / 2,
        y = m.t + ih - h,
        r = Math.min(4, h),
        tip = esc(l) + '|' + esc(f(v) + (o.money ? '' : unit));
      if (h > 0)
        s += `<path data-tip="${tip}" fill="${o.color || BLUE}" d="M${x},${m.t + ih}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${m.t + ih}Z"/>`;
      s += NS('rect', {
        class: 'hit',
        'data-tip': tip,
        x: m.l + band * i,
        y: m.t,
        width: band,
        height: ih,
      });
      s += `<text class="val" x="${x + bw / 2}" y="${y - 6}" text-anchor="middle">${f(v)}</text>`;
      if (i % step === 0) {
        const short = String(l).length > 14 ? String(l).slice(0, 13) + '…' : l;
        s += `<text class="lbx" x="${x + bw / 2}" y="${H - 12}" text-anchor="middle">${esc(short)}</text>`;
      }
    });
    return s + '</svg>';
  }
  function hbarChart(labels, values, o = {}) {
    const pairs = labels.map((l, i) => [l, values[i]]).sort((a, b) => b[1] - a[1]);
    const W = 560,
      row = 30,
      m = { l: 150, r: 64, t: 6, b: 26 },
      H = m.t + m.b + row * Math.max(1, pairs.length),
      iw = W - m.l - m.r,
      max = niceMax(Math.max(0, ...values)),
      bh = 16,
      f = o.money ? brl : fmt,
      unit = o.unit ? ' ' + o.unit : '';
    let s = `<svg class="gx-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.title || 'Ranking')}">`;
    for (let i = 0; i <= 4; i++) {
      const v = (max / 4) * i,
        x = m.l + iw * (v / max);
      s +=
        NS('line', { class: i ? 'grd' : 'base', x1: x, x2: x, y1: m.t, y2: H - m.b }) +
        `<text class="tk" x="${x}" y="${H - 8}" text-anchor="middle">${tick(v, o.money)}</text>`;
    }
    pairs.forEach(([l, v], i) => {
      const y = m.t + row * i + (row - bh) / 2,
        w = iw * (v / max),
        r = Math.min(4, w),
        tip = esc(l) + '|' + esc(f(v) + (o.money ? '' : unit)),
        short = String(l).length > 22 ? String(l).slice(0, 21) + '…' : l;
      s += `<text class="lbx" x="${m.l - 10}" y="${y + bh / 2 + 4}" text-anchor="end">${esc(short)}</text>`;
      if (w > 0)
        s += `<path data-tip="${tip}" fill="${o.color || BLUE}" d="M${m.l},${y}H${m.l + w - r}Q${m.l + w},${y} ${m.l + w},${y + r}V${y + bh - r}Q${m.l + w},${y + bh} ${m.l + w - r},${y + bh}H${m.l}Z"/>`;
      s += NS('rect', {
        class: 'hit',
        'data-tip': tip,
        x: 0,
        y: m.t + row * i,
        width: W,
        height: row,
      });
      s += `<text class="val" x="${m.l + w + 8}" y="${y + bh / 2 + 4}">${f(v)}</text>`;
    });
    return s + '</svg>';
  }
  function lineChart(xlabels, series, o = {}) {
    const W = 560,
      H = 240,
      m = { l: 40, r: 48, t: 16, b: 30 },
      iw = W - m.l - m.r,
      ih = H - m.t - m.b,
      max = niceMax(Math.max(0, ...series.flatMap((s) => s.values))),
      n = xlabels.length,
      x = (i) => m.l + iw * (n > 1 ? i / (n - 1) : 0.5),
      y = (v) => m.t + ih - ih * (v / max);
    let s = `<svg class="gx-svg gx-line" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.title || 'Gráfico de linha')}">`;
    for (let i = 0; i <= 4; i++) {
      const v = (max / 4) * i,
        yy = y(v);
      s +=
        NS('line', { class: i ? 'grd' : 'base', x1: m.l, x2: W - m.r, y1: yy, y2: yy }) +
        `<text class="tk" x="${m.l - 8}" y="${yy + 4}" text-anchor="end">${fmt(v)}</text>`;
    }
    xlabels.forEach((l, i) => {
      if (n <= 8 || i % 2 === 0)
        s += `<text class="tk" x="${x(i)}" y="${H - 10}" text-anchor="middle">${esc(l)}</text>`;
    });
    s += NS('line', { class: 'xh', x1: 0, x2: 0, y1: m.t, y2: m.t + ih });
    series.forEach((se) => {
      s += `<polyline fill="none" stroke="${se.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${se.values.map((v, i) => x(i) + ',' + y(v)).join(' ')}"/>`;
      s += `<circle cx="${x(n - 1)}" cy="${y(se.values[n - 1])}" r="4" fill="${se.color}" stroke="#fff" stroke-width="2"/>`;
    });
    const ends = series.map((se) => ({ se, yy: y(se.values[n - 1]) })).sort((a, b) => a.yy - b.yy);
    for (let i = 1; i < ends.length; i++)
      if (ends[i].yy - ends[i - 1].yy < 14) ends[i].yy = ends[i - 1].yy + 14;
    ends.forEach((e) => {
      s += `<text class="val" x="${x(n - 1) + 10}" y="${e.yy + 4}">${fmt(e.se.values[n - 1])}</text>`;
    });
    const data = encodeURIComponent(
      JSON.stringify({
        xl: xlabels,
        se: series.map((z) => ({ n: z.name, c: z.color, v: z.values })),
        m,
        iw,
      }),
    );
    s += NS('rect', {
      class: 'hit gx-lhit',
      x: m.l,
      y: m.t,
      width: iw,
      height: ih,
      'data-l': data,
    });
    return s + '</svg>';
  }
  const legend = (items) =>
    '<div class="gx-legend">' +
    items.map((i) => `<span><i style="background:${i[1]}"></i>${esc(i[0])}</span>`).join('') +
    '</div>';
  const tableView = (head, rows) =>
    '<details class="gx-table"><summary>Ver em tabela</summary><table><thead><tr>' +
    head.map((h, i) => `<th class="${i ? 'n' : ''}" scope="col">${esc(h)}</th>`).join('') +
    '</tr></thead><tbody>' +
    rows
      .map(
        (r) =>
          '<tr>' + r.map((c, i) => `<td class="${i ? 'n' : ''}">${esc(c)}</td>`).join('') + '</tr>',
      )
      .join('') +
    '</tbody></table></details>';
  const arrow = (up) =>
    `<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${up ? 'M6 9.5V2.5M3 5.5l3-3 3 3' : 'M6 2.5v7M3 6.5l3 3 3-3'}"/></svg>`;
  const empty = (text) => `<p class="gx-empty">${esc(text)}</p>`;

  /* ---- dados do painel em grupos ---- */
  const BYNAME = {
    fase: 'Fase',
    condominio: 'Condomínio',
    urgencia: 'Urgência',
    pagador: 'Quem paga',
  };
  function group(p, by) {
    if (by === 'fase') {
      const order = PHASES[p.process] || [];
      const rows = [...(p.byPhase || [])].sort(
        (a, b) =>
          (order.indexOf(a.label) + 1 || 99) - (order.indexOf(b.label) + 1 || 99) ||
          String(a.label).localeCompare(String(b.label), 'pt-BR'),
      );
      return rows.map((r) => ({ ...r, label: phaseLabel(r.label) }));
    }
    if (by === 'condominio') return p.byHotel || [];
    if (by === 'urgencia') return p.byUrgency || [];
    if (by === 'pagador') return p.byPayer || [];
    return [];
  }
  function renderCfg(p, cfg) {
    const money = cfg.measure === 'custo',
      unit = UNIT[p.process];
    if (money && !p.cost) return empty('Custo só aparece para quem tem a aba Financeiro.');
    if (cfg.chart === 'numero') {
      const value = money
        ? (p.byPayer || []).reduce((sum, r) => sum + Number(r.cost || 0), 0)
        : p.open;
      return `<div class="gx-kpis gx-one"><div class="gx-kpi"><small>${money ? 'Custo no período' : 'Abertos agora'}</small><b>${money ? brl(value) : fmt(value)}</b><span class="dl">${esc(periodName(cfg.period, money))}</span></div></div>`;
    }
    if (cfg.chart === 'linha' || cfg.group === 'semana') {
      const weeks = p.weeks || [],
        labels = weeks.map((w) => shortDate(w.start)),
        a = weeks.map((w) => Number(w.created)),
        f = weeks.map((w) => Number(w.done));
      if (!weeks.length) return empty('Sem dados no período.');
      return (
        legend([
          ['Abertos', BLUE],
          ['Finalizados', ORANGE],
        ]) +
        lineChart(
          labels,
          [
            { name: 'Abertos', color: BLUE, values: a },
            { name: 'Finalizados', color: ORANGE, values: f },
          ],
          { title: cfg.title },
        ) +
        tableView(
          ['Semana', 'Abertos', 'Finalizados'],
          labels.map((d, i) => [d, fmt(a[i]), fmt(f[i])]),
        )
      );
    }
    const rows = group(p, cfg.group).filter((r) => (money ? r.cost != null : true));
    const labels = rows.map((r) => r.label),
      values = rows.map((r) => Number((money ? r.cost : r.count) || 0));
    if (!rows.length || values.every((v) => !v))
      return empty(money ? 'Nenhum custo no período.' : 'Nenhum registro para mostrar.');
    const o = { money, unit, title: cfg.title };
    return (
      (cfg.chart === 'hbar' ? hbarChart(labels, values, o) : colChart(labels, values, o)) +
      tableView(
        [BYNAME[cfg.group] || 'Grupo', money ? 'Custo' : unit[0].toUpperCase() + unit.slice(1)],
        rows.map((r, i) => [r.label, money ? brl(values[i]) : fmt(values[i])]),
      )
    );
  }
  const periodName = (period, money) =>
    money ? (PERIODS.find((x) => x[0] === String(period)) || PERIODS[0])[1] : 'Agora';
  function card(title, sub, body, extra = '') {
    return `<section class="gx-card"><h2><span>${esc(title)}</span><span class="grow"></span>${extra}</h2><p class="sub">${esc(sub)}</p>${body}</section>`;
  }
  function kpis(p) {
    const weeks = p.weeks || [],
      cur = weeks.slice(4).reduce((s, w) => s + Number(w.done), 0),
      prev = weeks.slice(0, 4).reduce((s, w) => s + Number(w.done), 0),
      dp = prev ? Math.round(((cur - prev) / prev) * 100) : null,
      late = p.overdue,
      avg = p.avgDays == null ? null : Number(p.avgDays),
      avgPrev = p.avgDaysPrev == null ? null : Number(p.avgDaysPrev);
    const lateHtml =
      late == null
        ? '<b>—</b><span class="dl">sem prazo neste processo</span>'
        : `<b class="${late ? 'bad' : ''}">${fmt(late)}</b><span class="dl${late ? ' bad' : ''}">${late ? 'precisam de atenção' : 'nenhum'}</span>`;
    const finHtml =
      dp == null
        ? '<span class="dl">sem base nas 4 semanas antes</span>'
        : `<span class="dl ${dp >= 0 ? 'good' : 'bad'}">${arrow(dp >= 0)}${dp >= 0 ? '+' : ''}${dp}% vs. 4 semanas antes</span>`;
    let avgHtml = '<b>—</b><span class="dl">nenhum finalizado em 4 semanas</span>';
    if (avg != null) {
      const diff = avgPrev == null ? null : Math.round((avg - avgPrev) * 10) / 10;
      avgHtml =
        `<b>${dec(avg)} ${avg === 1 ? 'dia' : 'dias'}</b>` +
        (diff == null
          ? '<span class="dl">sem base nas 4 semanas antes</span>'
          : `<span class="dl ${diff <= 0 ? 'good' : 'bad'}">${arrow(diff > 0)}${dec(Math.abs(diff))} ${Math.abs(diff) === 1 ? 'dia' : 'dias'} vs. 4 semanas antes</span>`);
    }
    return `<div class="gx-kpis"><div class="gx-kpi"><small>Abertos agora</small><b>${fmt(p.open)}</b></div><div class="gx-kpi"><small>Vencidos</small>${lateHtml}</div><div class="gx-kpi"><small>Finalizados nas últimas 4 semanas</small><b>${fmt(cur)}</b>${finHtml}</div><div class="gx-kpi"><small>Tempo médio até finalizar</small>${avgHtml}</div></div>`;
  }

  /* ---- montagem de um painel num container ---- */
  function render(container, processo, options = {}) {
    if (!container) return null;
    const state = {
      process: PIPES.includes(processo) && can(processo) ? processo : PIPES.find(can) || 'os',
      period: '30',
      view: options.view || 'equipe',
      data: new Map(),
      generation: 0,
    };
    const root = document.createElement('div');
    root.className = 'gx-wrap';
    root.innerHTML =
      '<div class="gx-filters"></div><p class="gx-status" role="status" aria-live="polite"></p><div class="gx-body"></div>';
    container.replaceChildren(root);
    const bar = root.querySelector('.gx-filters'),
      status = root.querySelector('.gx-status'),
      body = root.querySelector('.gx-body');
    const select = (label, options2, value, onchange) => {
      const wrap = document.createElement('label');
      wrap.className = 'gx-sel';
      const sr = document.createElement('span');
      sr.className = 'kb-sr';
      sr.textContent = label;
      const s = document.createElement('select');
      for (const [v, t] of options2) s.append(new Option(t, v));
      s.value = value;
      s.onchange = () => onchange(s.value);
      wrap.append(sr, s);
      return wrap;
    };
    function toolbar() {
      bar.replaceChildren();
      if (options.chooser !== false)
        bar.append(
          select(
            'Processo',
            PIPES.filter(can).map((p) => [p, TITLES[p]]),
            state.process,
            (v) => {
              state.process = v;
              state.data.clear();
              load();
            },
          ),
        );
      bar.append(
        select('Período', PERIODS, state.period, (v) => {
          state.period = v;
          load();
        }),
      );
      const views = [
        ['equipe', 'Painel da equipe'],
        ['meu', 'Meu painel'],
      ];
      if (options.gestor) views.push(['gestor', 'Painel do gestor']);
      bar.append(
        select('Painel', views, state.view, (v) => {
          state.view = v;
          state.data.clear();
          options.onView?.(v);
          load();
        }),
      );
      const grow = document.createElement('span');
      grow.className = 'grow';
      bar.append(grow);
      if (state.view !== 'gestor' && state.canBuild) {
        const add = document.createElement('button');
        add.type = 'button';
        add.className = 'gx-btn';
        add.dataset.gxAdd = '';
        add.innerHTML = '<span aria-hidden="true">+</span> Adicionar gráfico';
        add.onclick = () => builder();
        bar.append(add);
      }
    }
    async function fetchPanel(period) {
      const key = state.process + ':' + period + ':' + state.view;
      if (!state.data.has(key))
        state.data.set(
          key,
          BookAPI.request(
            `/api/paineis?process=${encodeURIComponent(state.process)}&days=${period}&mine=${state.view === 'meu' ? 1 : 0}`,
            { timeoutMs: 35000 },
          ).catch((error) => {
            state.data.delete(key);
            throw error;
          }),
        );
      return state.data.get(key);
    }
    async function load() {
      toolbar();
      root.dataset.view = state.view;
      if (state.view === 'gestor') {
        body.replaceChildren();
        status.textContent = '';
        return;
      }
      const generation = ++state.generation;
      body.setAttribute('aria-busy', 'true');
      status.textContent = 'Carregando o painel…';
      try {
        const p = await fetchPanel(state.period);
        const extraPeriods = [
          ...new Set(
            (p.charts || [])
              .filter((c) => c.measure === 'custo' && c.period !== state.period)
              .map((c) => c.period),
          ),
        ];
        const others = Object.fromEntries(
          await Promise.all(extraPeriods.map(async (d) => [d, await fetchPanel(d)])),
        );
        if (generation !== state.generation) return;
        const before = state.canBuild;
        state.canBuild = !!p.canBuild;
        if (before !== state.canBuild) toolbar();
        draw(p, others);
        const mine = state.view === 'meu' ? ' Só o que você abriu ou é responsável.' : '';
        status.textContent = `${TITLES[state.process]} · ${fmt(p.total)} ${UNIT[state.process]} no total.${mine}`;
      } catch (error) {
        if (generation !== state.generation) return;
        body.replaceChildren();
        status.textContent = error.message || 'Não foi possível carregar o painel.';
      } finally {
        if (generation === state.generation) body.setAttribute('aria-busy', 'false');
      }
    }
    function draw(p, others) {
      const unit = UNIT[p.process],
        cards = [
          card(
            'Por fase',
            `Quantos ${unit} estão em cada fase agora`,
            renderCfg(p, {
              chart: 'col',
              measure: 'cards',
              group: 'fase',
              title: unit + ' por fase',
            }),
          ),
          card(
            'Abertos e finalizados por semana',
            'Últimas 8 semanas',
            renderCfg(p, {
              chart: 'linha',
              measure: 'cards',
              group: 'semana',
              title: 'Abertos e finalizados por semana',
            }),
          ),
        ];
      if (p.process === 'os') {
        cards.push(
          card(
            'Cards abertos por condomínio',
            'Do maior para o menor',
            renderCfg(p, {
              chart: 'hbar',
              measure: 'cards',
              group: 'condominio',
              title: 'Cards abertos por condomínio',
            }),
          ),
        );
        if (p.cost)
          cards.push(
            card(
              'Custo por quem paga',
              periodName(state.period, true),
              renderCfg(p, {
                chart: 'hbar',
                measure: 'custo',
                group: 'pagador',
                period: state.period,
                title: 'Custo por quem paga',
              }),
            ),
          );
      }
      for (const c of p.charts || []) {
        const source =
          c.measure === 'custo' && c.period !== state.period ? others[c.period] || p : p;
        const remove = state.canBuild
          ? `<button class="gx-rm" type="button" data-gx-rm="${esc(c.id)}" aria-label="Remover gráfico ${esc(c.title)}" title="Remover gráfico">×</button>`
          : '';
        cards.push(
          card(
            c.title,
            (c.measure === 'custo' ? periodName(c.period, true) : 'Agora') +
              (c.createdBy ? ' · por ' + c.createdBy : ''),
            renderCfg(source, c),
            remove,
          ),
        );
      }
      body.innerHTML = kpis(p) + '<div class="gx-grid">' + cards.join('') + '</div>';
      body.querySelectorAll('[data-gx-rm]').forEach((b) => {
        b.onclick = async () => {
          if (!confirm('Remover este gráfico do painel? Ele some para todos.')) return;
          b.disabled = true;
          try {
            await BookAPI.request('/api/paineis/charts/remove', {
              method: 'POST',
              body: JSON.stringify({ id: b.dataset.gxRm }),
            });
            state.data.clear();
            await load();
            status.textContent = 'Gráfico removido.';
          } catch (error) {
            b.disabled = false;
            status.textContent = error.message;
          }
        };
      });
    }
    /* ---- montador de gráfico (formato, o que medir, agrupar por, período, título) ---- */
    const TYPES = [
      [
        'col',
        'Colunas',
        '<svg viewBox="0 0 44 28" fill="currentColor" aria-hidden="true"><rect x="5" y="14" width="7" height="12" rx="1.5"/><rect x="18" y="6" width="7" height="20" rx="1.5"/><rect x="31" y="10" width="7" height="16" rx="1.5"/></svg>',
      ],
      [
        'hbar',
        'Ranking',
        '<svg viewBox="0 0 44 28" fill="currentColor" aria-hidden="true"><rect x="4" y="3" width="34" height="6" rx="1.5"/><rect x="4" y="11" width="24" height="6" rx="1.5"/><rect x="4" y="19" width="14" height="6" rx="1.5"/></svg>',
      ],
      [
        'linha',
        'Linha',
        '<svg viewBox="0 0 44 28" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3,22 14,14 24,18 33,7 41,10"/></svg>',
      ],
      [
        'numero',
        'Número',
        '<svg viewBox="0 0 44 28" aria-hidden="true"><text x="22" y="21" text-anchor="middle" font-size="18" font-weight="700" fill="currentColor" font-family="Inter,sans-serif">24</text></svg>',
      ],
    ];
    function builder() {
      const os = state.process === 'os';
      const d = document.createElement('dialog');
      d.className = 'gx-dialog gx-builder';
      d.setAttribute('aria-labelledby', 'gxBuilderTitle');
      d.innerHTML =
        `<form class="gx-form" method="dialog"><div class="gx-head"><div><small>${esc(TITLES[state.process])}</small><h3 id="gxBuilderTitle">Adicionar gráfico</h3></div><button type="button" class="gx-x" data-close aria-label="Fechar">×</button></div>` +
        '<div><h4>Formato</h4><div class="gx-types">' +
        TYPES.map(
          (t, i) =>
            `<button type="button" data-gt="${t[0]}" class="${i ? '' : 'on'}" aria-pressed="${!i}">${t[2]}${t[1]}</button>`,
        ).join('') +
        '</div></div><div class="row2"><label><h4>O que medir</h4><select name="m"><option value="cards">Quantidade de ' +
        esc(UNIT[state.process]) +
        '</option>' +
        (os ? '<option value="custo">Custo total (R$)</option>' : '') +
        '</select></label><label><h4>Agrupar por</h4><select name="g"><option value="fase">Fase</option><option value="condominio">Condomínio</option>' +
        (['os', 'danos'].includes(state.process)
          ? '<option value="urgencia">Urgência</option>'
          : '') +
        (os ? '<option value="pagador">Quem paga</option>' : '') +
        '</select></label></div><div class="row2"><label><h4>Período</h4><select name="p">' +
        PERIODS.map((p) => `<option value="${p[0]}">${p[1]}</option>`).join('') +
        '</select></label><label><h4>Título</h4><input name="t" maxlength="80"></label></div><p class="who">Quem vê: todos com acesso a este processo. Quem monta e edita: mestre e administradores.</p><p class="gx-err" role="alert"></p><div class="acts2"><button class="gx-btn" type="button" data-close>Cancelar</button><button class="gx-btn p" type="submit">Adicionar</button></div></form>';
      document.body.append(d);
      const f = d.querySelector('form');
      let type = 'col';
      const auto = () => {
        const g = f.g.selectedOptions[0].textContent.toLowerCase(),
          m =
            f.m.value === 'custo'
              ? 'Custo'
              : UNIT[state.process][0].toUpperCase() + UNIT[state.process].slice(1);
        f.t.placeholder =
          type === 'linha'
            ? 'Abertos e finalizados por semana'
            : type === 'numero'
              ? f.m.value === 'custo'
                ? 'Custo no período'
                : 'Abertos agora'
              : m + ' por ' + g;
        f.g.disabled = type === 'linha' || type === 'numero';
      };
      f.querySelectorAll('[data-gt]').forEach(
        (b) =>
          (b.onclick = () => {
            type = b.dataset.gt;
            f.querySelectorAll('[data-gt]').forEach((x) => {
              x.classList.toggle('on', x === b);
              x.setAttribute('aria-pressed', String(x === b));
            });
            auto();
          }),
      );
      f.m.onchange = auto;
      f.g.onchange = auto;
      auto();
      const close = () => {
        d.close();
        d.remove();
      };
      d.querySelectorAll('[data-close]').forEach((b) => (b.onclick = close));
      d.addEventListener('cancel', (e) => {
        e.preventDefault();
        close();
      });
      f.onsubmit = async (e) => {
        e.preventDefault();
        const submit = f.querySelector('[type=submit]');
        submit.disabled = true;
        try {
          await BookAPI.request('/api/paineis/charts', {
            method: 'POST',
            body: JSON.stringify({
              process: state.process,
              title: f.t.value.trim() || f.t.placeholder,
              chart: type,
              measure: f.m.value,
              group:
                type === 'linha'
                  ? 'semana'
                  : f.g.disabled && type === 'numero'
                    ? 'fase'
                    : f.g.value,
              period: f.p.value,
            }),
          });
          close();
          state.data.clear();
          await load();
          status.textContent = 'Gráfico adicionado.';
        } catch (error) {
          submit.disabled = false;
          d.querySelector('.gx-err').textContent = error.message;
        }
      };
      d.showModal();
    }
    options.onView?.(state.view);
    load();
    return {
      reload: () => {
        state.data.clear();
        return load();
      },
      setView: (view) => {
        state.view = view;
        options.onView?.(view);
        return load();
      },
      state,
    };
  }

  /* ---- dica ao passar o mouse (uma só para a página) ---- */
  const tip = document.createElement('div');
  tip.className = 'gx-tip';
  tip.setAttribute('role', 'tooltip');
  document.body.append(tip);
  const place = (x, y) => {
    const w = tip.offsetWidth,
      h = tip.offsetHeight;
    tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, x + 14)) + 'px';
    tip.style.top = Math.max(8, y - h - 12) + 'px';
  };
  document.addEventListener(
    'pointermove',
    (e) => {
      const target = e.target instanceof Element ? e.target : null;
      const lh = target?.closest('.gx-lhit');
      if (lh) {
        const d = JSON.parse(decodeURIComponent(lh.dataset.l)),
          svg = lh.ownerSVGElement,
          pt = svg.createSVGPoint();
        pt.x = e.clientX;
        pt.y = e.clientY;
        const p = pt.matrixTransform(svg.getScreenCTM().inverse()),
          n = d.xl.length,
          i = Math.max(0, Math.min(n - 1, Math.round(((p.x - d.m.l) / d.iw) * (n - 1)))),
          xx = d.m.l + d.iw * (n > 1 ? i / (n - 1) : 0.5),
          xh = svg.querySelector('.xh');
        xh.setAttribute('x1', xx);
        xh.setAttribute('x2', xx);
        xh.style.opacity = 1;
        tip.innerHTML =
          '<small>Semana de ' +
          esc(d.xl[i]) +
          '</small>' +
          d.se
            .map(
              (s) =>
                `<div class="r"><i style="background:${s.c}"></i><b>${fmt(s.v[i])}</b> ${esc(s.n)}</div>`,
            )
            .join('');
        tip.classList.add('on');
        place(e.clientX, e.clientY);
        return;
      }
      const t = target?.closest('[data-tip]');
      if (t && t.closest('.gx-svg')) {
        const [l, v] = t.dataset.tip.split('|');
        tip.innerHTML = '<b>' + esc(v) + '</b><br><small>' + esc(l) + '</small>';
        tip.classList.add('on');
        place(e.clientX, e.clientY);
        return;
      }
      if (tip.classList.contains('on')) {
        tip.classList.remove('on');
        document.querySelectorAll('.gx-svg .xh').forEach((x) => (x.style.opacity = 0));
      }
    },
    { passive: true },
  );

  /* ---- cartão Painéis em Ajustes: abre os painéis numa janela ---- */
  let dialog = null;
  function open(processo) {
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'paineisDialog';
      dialog.className = 'gx-dialog gx-full';
      dialog.setAttribute('aria-labelledby', 'paineisTitle');
      dialog.innerHTML =
        '<div class="gx-head"><h3 id="paineisTitle">Painéis</h3><button type="button" class="gx-x" aria-label="Fechar painéis">×</button></div><div class="gx-host"></div>';
      document.body.append(dialog);
      dialog.querySelector('.gx-x').onclick = () => dialog.close();
    }
    render(dialog.querySelector('.gx-host'), processo);
    if (!dialog.open) dialog.showModal();
  }
  function ajustesTile() {
    const host = document.getElementById('visaoAjustes');
    const grid = host?.querySelector('.casca-pipes');
    if (!grid || grid.querySelector('[data-paineis]') || !PIPES.some(can)) return;
    const nav = window.BookNavigation;
    const link = document.createElement('a');
    link.className = 'casca-tile';
    link.href = '#ajustes';
    link.dataset.paineis = '';
    const mark = document.createElement('span');
    mark.className = 'hi';
    if (nav?.icon) mark.append(nav.icon('kanban'));
    const title = document.createElement('b');
    title.textContent = 'Painéis';
    const cnt = document.createElement('span');
    cnt.className = 'cnt';
    cnt.textContent = 'Gráficos por processo';
    link.append(mark, title, cnt);
    link.onclick = (e) => {
      e.preventDefault();
      open();
    };
    grid.append(link);
  }
  function watchAjustes() {
    const host = document.getElementById('visaoAjustes');
    if (!host) return;
    new MutationObserver(ajustesTile).observe(host, { childList: true, subtree: true });
    ajustesTile();
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', watchAjustes);
  else watchAjustes();

  return { render, open, TITLES };
})();
