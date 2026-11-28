// Optional local browser check; uses simulated data and never contacts Supabase.
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSupabaseApp } = require('../server/supabase-app');
const Catalog = require('../assets/catalog');
const Processes = require('../assets/processes');
const { auditVisualState } = require('./visual-audit');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const chrome =
  process.env.CHROME_BIN || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
async function main() {
  if (!fs.existsSync(chrome))
    throw new Error('Defina CHROME_BIN com o caminho do Chrome instalado.');
  const master = {
    id: '11111111-1111-4111-8111-111111111111',
    nome: 'Mestre',
    login: 'master@example.com',
    funcao: 'adm',
    mestre: true,
    version: 1,
    book_hotel_access: [],
  };
  const users = [master];
  let writes = 0;
  const client = {
    id: '22222222-2222-4222-8222-222222222222',
    nome: 'Cliente teste',
    login: 'cliente@example.com',
    funcao: 'cliente',
    mestre: false,
  };
  const records = new Map();
  const addedCatalog = new Map(),
    removedHotels = new Set(),
    removedUnits = new Set(),
    apartmentInfoRows = new Map(),
    apartmentProfileRows = new Map(),
    catalogTimes = new Map();
  const uploaded = new Map();
  const noteRows = new Map(),
    supportRows = new Map(),
    ticketChatRows = new Map(),
    ticketParticipants = new Map(),
    chatFiles = new Map(),
    chatFavorites = new Set(),
    chatTagCatalog = [],
    chatTicketTags = new Map(),
    teamRows = [],
    teamReads = new Map(),
    reminderRows = new Map(),
    feedbackRows = new Map(),
    evaluationRows = [],
    processRows = new Map(),
    flowMetas = new Map(),
    flowRows = [],
    inspectionTasks = new Map();
  dashboardRows = [];
  // A conversa do chamado tem id próprio (uuid), como book_support_tickets.
  const ticketUuid = (id) => '00000000-0000-4000-8000-' + String(id).padStart(12, '0').slice(-12);
  let notificationState = { chat: { count: 0 }, support: { count: 0 } },
    dueReminderQueue = [],
    refuseCardCommit = null;
  // Proprietário no card (P8): limite por apartamento, aprovação, adiantamento e quem finaliza.
  const ownerLimits = new Map(),
    ownerApprovals = new Map(),
    ownerAdvances = new Map();
  let finalizeAllowed = true;
  // Equipe (P7): contas e setores simulados, no formato de book_sectors_overview (migração 45).
  const sectorPeople = [
    { id: 'a0000000-0000-4000-8000-000000000001', nome: 'Rafael', funcao: 'adm', hotels: [] },
    { id: 'a0000000-0000-4000-8000-000000000002', nome: 'André', funcao: 'adm', hotels: [] },
    { id: 'a0000000-0000-4000-8000-000000000003', nome: 'Liliana', funcao: 'adm', hotels: [] },
    {
      id: 'a0000000-0000-4000-8000-000000000004',
      nome: 'Governança Unlimited',
      funcao: 'cliente',
      hotels: ['Unlimited'],
    },
    {
      id: 'a0000000-0000-4000-8000-000000000005',
      nome: 'Central de reservas',
      funcao: 'cliente',
      hotels: ['Unlimited', 'Unique Residence'],
      paused: true,
    },
  ];
  const sectorRows = [
    ['Administrativo', 'administrativo', null, [], [0, 1]],
    ['Supervisão', 'supervisao', null, [], [2]],
    [
      'Manutenção',
      'manutencao',
      null,
      ['Lume Alto da Boa Vista', 'Unique Residence', 'Unlimited'],
      [],
    ],
    ['Governança Unlimited', 'governanca', 'Unlimited', [], [3]],
    ['Central de reservas', 'central_reservas', null, [], [4]],
  ].map(([name, kind, hotel, hotels, members], i) => ({
    id: 'b0000000-0000-4000-8000-00000000000' + (i + 1),
    name,
    kind,
    hotel,
    hotels,
    version: 1,
    members: members.map((n) => sectorPeople[n].id),
  }));
  const sectorWrites = [];
  const centsOf = (value) => Math.round(Number(value || 0) * 100);
  const ownerCost = (doc) => {
    const f = doc?.fechamento || {};
    return Math.max(centsOf(f.custoTotal), centsOf(f.valorServico) + centsOf(f.valorMaterial));
  };
  // Mesmos lançamentos do financeiro simulado: a lista de cards e a tabela por quem paga.
  const financeRows = [
    {
      id: '1',
      date: '2026-10-22',
      hotel: 'Unlimited',
      apartment: '1111',
      title: 'Conserto',
      description: 'Troca de torneira',
      status: 'Finalizada',
      payer: 'Book Santos',
      service: '0.10',
      material: '0.20',
      total: '0.30',
    },
    {
      id: '2',
      date: '2026-09-14',
      hotel: 'Unique Residence',
      apartment: '1111',
      title: 'Limpeza',
      description: 'Limpeza geral',
      status: 'Em andamento',
      payer: 'Airbnb',
      service: '2.50',
      material: '0.00',
      total: '2.50',
    },
    {
      id: '3',
      date: '2026-10-05',
      hotel: 'Unlimited',
      apartment: '1111',
      title: 'Troca do chuveiro',
      description: 'Chuveiro queimado',
      status: 'Finalizada',
      payer: 'Proprietário',
      service: '180.00',
      material: '95.40',
      total: '275.40',
    },
  ];
  const identity = (token) =>
    token === 'client-token' ? client : token === 'limited-token' ? users[1] : master;
  records.set('chamados/101', {
    id: '101',
    version: 1,
    owner_id: client.id,
    data: {
      id: 101,
      hotel: 'Be Urban',
      apartamento: '214',
      assunto: 'Torneira',
      descricao: 'Vazamento',
      categoria: 'Hidráulica',
      status: 'Aberto',
      criadaPor: client.nome,
      criadaPorLogin: client.login,
      data: '23/10/2026',
    },
  });
  const labelCatalog = [],
    cardLabelRows = new Map();
  const provider = {
    async recoverPassword() {},
    async verifyRecovery() {
      return { access_token: 'recovery', user: { id: 'recovery-test' } };
    },
    async updatePassword() {},
    async logoutAll() {},
    async mfaFactors() {
      return [];
    },
    async mfaEnroll() {
      return { id: 'test-factor', totp: { secret: 'SIMULATED-KEY' } };
    },

    async labels(token, input = {}) {
      if (input.name) {
        if (labelCatalog.some((l) => l.name.toLowerCase() === input.name.toLowerCase()))
          throw Object.assign(Error('Duplicate'), { status: 409 });
        labelCatalog.push({ id: require('node:crypto').randomUUID(), ...input });
      }
      return labelCatalog;
    },
    async cardLabels(token, ids) {
      return ids
        .filter((id) => records.has('ordensServico/' + id))
        .map((id) => cardLabelRows.get(id) || { id, version: 0, labelIds: [] });
    },
    async assignLabels(token, input) {
      const row = cardLabelRows.get(input.id) || { version: 0 };
      if (row.version !== input.version) throw Object.assign(Error('Conflict'), { status: 409 });
      const result = { ...input, version: row.version + 1 };
      cardLabelRows.set(input.id, result);
      return result;
    },
    async decision(token, hotel) {
      const stock = records.get('estoqueBookSantos/singleton')?.data.itens || [],
        alerts = stock.filter((i) => Number(i.quantidade) <= Number(i.minimo ?? 0));
      return {
        generatedAt: new Date().toISOString(),
        referenceDate: '2026-10-29',
        hotel: hotel || null,
        permissions: { stock: true, inspections: true },
        services: {
          total: 150,
          open: 150,
          overdue: 12,
          today: 4,
          urgent: 2,
          unassigned: 3,
          withoutDeadline: 1,
        },
        byHotel: [{ hotel: hotel || 'Be Urban', open: 150, overdue: 12, urgent: 2 }],
        byAssignee: [
          { id: master.id, name: master.nome, assignee: master.login, open: 150, overdue: 12 },
        ],
        byPhase: [{ phase: 'Novo', count: 150 }],
        queue: [],
        inspections: {
          units: 126,
          missing: 125,
          overdue: 1,
          next30: 0,
          items: [{ hotel: 'Be Urban', apartment: '214', last_date: null, next_due: null }],
        },
        stock: {
          global: true,
          alerts: alerts.length,
          unconfigured: stock.filter((i) => i.minimo == null).length,
          items: alerts.map((i) => ({
            id: i.id,
            name: i.nome,
            quantity: i.quantidade,
            minimum: i.minimo ?? null,
          })),
        },
      };
    },
    async processes(token, kind, offset, filters = {}) {
      let rows = [...processRows.values()].filter(
        (p) =>
          p.kind === kind &&
          (!filters.phase || p.phase === filters.phase) &&
          (!filters.assignee || p.data.responsavel === filters.assignee) &&
          (!filters.hotel || p.hotel === filters.hotel) &&
          (!filters.search || p.data.titulo.includes(filters.search)),
      );
      const counts = {};
      rows.forEach((r) => (counts[r.phase] = (counts[r.phase] || 0) + 1));
      return { rows: rows.slice(offset, offset + 50), total: rows.length, counts };
    },
    async servicePage(token, offset, filters = {}) {
      let rows = [...records.entries()]
        .filter(([k]) => k.startsWith('ordensServico/'))
        .map(([, r]) => ({
          ...r,
          phase: Processes.servicePhase({
            ...r,
            phase: flowMetas.get('ordensServico:' + r.id)?.phase,
          }),
        }));
      // Mesmos filtros do book_service_page: busca no título e no apartamento, condomínio,
      // responsável e prazo (vencidos não contam os finalizados e recusados).
      const today = new Date().toISOString().slice(0, 10),
        search = String(filters.search || '').toLowerCase(),
        assignee = users.find((u) => u.id === filters.assignee)?.login,
        monday = new Date(today + 'T12:00:00Z');
      monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
      const weekStart = monday.toISOString().slice(0, 10),
        weekEnd = new Date(monday.getTime() + 7 * 86400000).toISOString().slice(0, 10);
      rows = rows.filter(
        (r) =>
          (!filters.phase || r.phase === filters.phase) &&
          (!search ||
            String(r.data.titulo || '')
              .toLowerCase()
              .includes(search) ||
            String(r.data.apartamento || '')
              .toLowerCase()
              .includes(search)) &&
          (!filters.hotel || r.data.hotel === filters.hotel) &&
          (!filters.assignee || r.data.responsavelLogin === assignee) &&
          (!filters.period ||
            filters.period === 'all' ||
            (filters.period === 'late' &&
              r.data.vencimento &&
              r.data.vencimento < today &&
              !['Resolvido', 'Recusa proprietário'].includes(r.phase)) ||
            (filters.period === 'today' && r.data.vencimento === today) ||
            (filters.period === 'week' &&
              r.data.vencimento >= weekStart &&
              r.data.vencimento < weekEnd)) &&
          (!filters.label || cardLabelRows.get(r.id)?.labelIds.includes(filters.label)) &&
          (!filters.urgency ||
            (filters.urgency === 'unknown'
              ? r.data.importacao?.parcial ||
                !['Normal', 'Alta', 'Urgente'].includes(r.data.prioridade)
              : !r.data.importacao?.parcial && r.data.prioridade === filters.urgency)),
      );
      rows.sort((a, b) => String(b.id).localeCompare(String(a.id)));
      const counts = {};
      rows.forEach((r) => (counts[r.phase] = (counts[r.phase] || 0) + 1));
      return { rows: rows.slice(offset, offset + 50), total: rows.length, counts };
    },
    async saveProcess(token, input) {
      const previous = processRows.get(input.id);
      if ((previous?.version || 0) !== input.version) throw Error('Conflito de processo');
      const row = {
        ...input,
        owner_id: identity(token).id,
        version: input.version + 1,
        created_at: previous?.created_at || new Date().toISOString(),
        service_id: previous?.service_id,
        stock_receipt: previous?.stock_receipt,
      };
      processRows.set(input.id, row);
      flowRows.push({
        id: String(flowRows.length + 1),
        source: 'process',
        record_id: row.id,
        actor_id: identity(token).id,
        actor_name: identity(token).nome,
        action: 'Atualizado',
        body: '',
        current: { phase: row.phase },
        created_at: new Date().toISOString(),
      });
    },
    // Quadros da migração 46 (chamados, vistorias, quebras e feedbacks), como no banco.
    async boardPage(token, process, offset, filters) {
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(
        new Date(),
      );
      const comments = (source, id) =>
        flowRows.filter(
          (e) => e.source === source && e.record_id === String(id) && e.action === 'Comentário',
        ).length;
      let rows = [];
      if (process === 'chamados')
        rows = [...records.entries()]
          .filter(([k]) => k.startsWith('chamados/'))
          .map(([, r]) => {
            const card = [...records.entries()].find(
              ([k, o]) => k.startsWith('ordensServico/') && String(o.data.chamadoId) === r.id,
            )?.[1];
            return {
              id: r.id,
              hotel: r.data.hotel,
              apartment: r.data.apartamento,
              phase:
                r.data.status === 'Fechado'
                  ? 'Fechado'
                  : card
                    ? 'Virou card'
                    : r.data.fase === 'Em análise'
                      ? 'Em análise'
                      : 'Novo',
              urgency: r.data.prioridade || null,
              due: null,
              cardId: card?.id || null,
              version: r.version,
              comments: comments('chamados', r.id),
              data: r.data,
              title: r.data.assunto,
            };
          });
      if (process === 'vistorias') {
        const linked = new Set([...inspectionTasks.values()].map((t) => t.inspection_id));
        rows = [
          ...[...inspectionTasks.values()].map((t) => ({
            id: t.id,
            kind: 'tarefa',
            source: 'inspectionTasks',
            hotel: t.hotel,
            apartment: t.apartment,
            phase: t.phase,
            title: t.titulo,
            tipo: t.tipo,
            due: t.prazo,
            responsavel: t.responsavel,
            inspectionId: t.inspection_id,
            urgency: t.phase === 'Concluído' ? null : t.prazo <= today ? 'Urgente' : 'Normal',
            version: t.version,
            comments: comments('inspectionTasks', t.id),
            data: { ...t, registro: records.get('vistorias/' + t.inspection_id)?.data || null },
          })),
          ...[...records.entries()]
            .filter(([k, r]) => k.startsWith('vistorias/') && !linked.has(r.id))
            .map(([, r]) => ({
              id: r.id,
              kind: 'registro',
              source: 'vistorias',
              hotel: r.data.hotel,
              apartment: String(r.data.apartamento),
              phase: 'Concluído',
              title: 'Vistoria ' + String(r.data.tipo || 'registrada').toLowerCase(),
              tipo: r.data.tipo,
              due: r.data.data,
              responsavel: r.data.responsavel,
              inspectionId: r.id,
              urgency: null,
              version: r.version,
              comments: comments('vistorias', r.id),
              data: r.data,
            })),
        ];
      }
      if (process === 'danos')
        rows = [...processRows.values()]
          .filter((r) => r.kind === 'danos')
          .map((r) => ({
            ...r,
            urgency: r.data.prioridade,
            due: r.data.prazo || null,
            comments: comments('process', r.id),
            title: r.data.titulo,
          }));
      if (process === 'feedbacks')
        rows = [...feedbackRows.values()].map((f) => {
          const meta = flowMetas.get('feedbacks:' + f.id);
          return {
            id: f.id,
            hotel: f.hotel,
            apartment: f.data.apartamento,
            phase: meta?.phase || 'Feedback',
            urgency: { Crítico: 'Urgente', Razoável: 'Alta', Irrelevante: 'Normal' }[f.data.grau],
            due: null,
            category: f.data.categoria || null,
            channel: f.data.origem || null,
            serviceId: f.service_id || null,
            version: f.version,
            meta: meta?.data || null,
            metaVersion: meta?.version || 0,
            createdAt: f.created_at || new Date().toISOString(),
            comments: comments('feedbacks', f.id),
            data: f.data,
            title: f.data.assunto,
          };
        });
      const q = (filters.search || '').toLowerCase();
      rows = rows.filter(
        (r) =>
          (!q ||
            String(r.title || '')
              .toLowerCase()
              .includes(q) ||
            String(r.apartment || '').includes(q)) &&
          (!filters.phase || r.phase === filters.phase) &&
          (!filters.urgency || filters.urgency.includes(r.urgency)) &&
          (!filters.late ||
            (r.due && r.due < today && !['Concluído', 'Arquivado', 'Fechado'].includes(r.phase))),
      );
      rows.sort((a, b) => String(b.id).localeCompare(String(a.id)));
      return { rows: rows.slice(offset, offset + 50), total: rows.length };
    },
    async saveInspectionTask(token, input) {
      const previous = inspectionTasks.get(input.id);
      if ((previous?.version || 0) !== input.version) throw Error('Conflito de vistoria');
      const row = {
        ...(previous || { phase: 'Caixa de entrada', inspection_id: null }),
        id: input.id,
        hotel: input.data.hotel,
        apartment: input.data.apartamento,
        titulo: input.data.titulo,
        tipo: input.data.tipo,
        prazo: input.data.prazo,
        responsavel: input.data.responsavel,
        observacoes: input.data.observacoes,
        version: input.version + 1,
      };
      inspectionTasks.set(input.id, row);
      return row;
    },
    async moveInspectionTask(token, input) {
      const row = inspectionTasks.get(input.id);
      if (!row || row.version !== input.version) throw Error('Conflito de vistoria');
      if (row.phase === 'Concluído') throw Error('Vistoria concluída não volta de fase.');
      if (input.phase === 'Concluído' && !records.get('vistorias/' + input.inspection))
        throw Object.assign(Error('Preencha o checklist da vistoria para concluir.'), {
          status: 400,
        });
      Object.assign(row, {
        phase: input.phase,
        inspection_id: input.phase === 'Concluído' ? input.inspection : null,
        version: row.version + 1,
      });
      return row;
    },
    async flowDetails(token, source, id, before) {
      const row =
        source === 'process'
          ? processRows.get(id)
          : source === 'feedbacks'
            ? feedbackRows.get(id)
            : source === 'inspectionTasks'
              ? inspectionTasks.get(id)
              : records.get(source + '/' + id);
      if (!row) throw Error('Registro não encontrado');
      return {
        record: row,
        recordVersion: row.version,
        meta: flowMetas.get(source + ':' + id) || null,
        events: flowRows
          .filter(
            (e) =>
              e.source === source &&
              e.record_id === id &&
              (!before || Number(e.id) < Number(before)),
          )
          .reverse()
          .slice(0, 51)
          // Como book_flow_details da migração 47: apagado sai sem texto e com "apagado": true.
          .map((e) =>
            e.deleted_at
              ? { ...e, body: '', previous: null, current: null, apagado: true }
              : { ...e, apagado: false },
          ),
      };
    },
    // Como book_flow_comment_delete (migração 47): autor ou mestre; importado só o mestre.
    async flowCommentDelete(token, id) {
      const e = flowRows.find((r) => r.id === String(id));
      if (!e || e.action !== 'Comentário') throw Error('Comentário indisponível.');
      if (e.deleted_at) throw Error('Este comentário já foi apagado.');
      const who = identity(token);
      if (!who.mestre && (e.current?.importacao || e.actor_id !== who.id))
        throw Error('Só quem escreveu o comentário (ou o mestre) pode apagá-lo.');
      e.deleted_at = new Date().toISOString();
    },
    async saveFlow(token, input) {
      const key = input.source + ':' + input.id,
        previous = flowMetas.get(key),
        row =
          input.source === 'feedbacks'
            ? feedbackRows.get(input.id)
            : records.get(input.source + '/' + input.id);
      if ((previous?.version || 0) !== input.version || row.version !== input.recordVersion)
        throw Error('Conflito de acompanhamento');
      flowMetas.set(key, {
        source: input.source,
        record_id: input.id,
        version: input.version + 1,
        phase: input.phase,
        data: input.data,
      });
      if (
        input.source === 'ordensServico' &&
        row.data.status === 'Aberta' &&
        input.phase === 'Em andamento'
      ) {
        row.data.status = 'Em andamento';
        row.version++;
      }
      flowRows.push({
        id: String(flowRows.length + 1),
        source: input.source,
        record_id: input.id,
        actor_name: identity(token).nome,
        action: 'Acompanhamento atualizado',
        current: { phase: input.phase },
        created_at: new Date().toISOString(),
      });
    },
    async flowComment(token, input) {
      flowRows.push({
        id: String(flowRows.length + 1),
        source: input.source,
        record_id: input.id,
        actor_id: identity(token).id,
        actor_name: identity(token).nome,
        action: 'Comentário',
        body: input.body,
        created_at: new Date().toISOString(),
      });
    },
    // Painéis (pacote P4): mesmo formato de book_panel_snapshot, a partir dos cards do teste.
    async panel(token, process, days, mine) {
      const today = new Date();
      const monday = new Date(today);
      monday.setDate(today.getDate() - ((today.getDay() + 6) % 7) - 49);
      const weeks = Array.from({ length: 8 }, (_, i) => {
        const d = new Date(monday);
        d.setDate(monday.getDate() + i * 7);
        return { start: d.toISOString().slice(0, 10), created: 2 + (i % 3), done: 1 + (i % 4) };
      });
      const fixed = (pairs) =>
        pairs.map(([label, count]) => ({
          label,
          count,
          cost: process === 'os' ? count * 120 : null,
        }));
      return {
        process,
        referenceDate: today.toISOString().slice(0, 10),
        period: days,
        mine,
        cost: process === 'os',
        total: 15,
        open: 8,
        overdue: ['os', 'danos'].includes(process) ? 1 : null,
        weeks,
        avgDays: 3.4,
        avgDaysPrev: 4,
        byPhase: fixed([
          ['Novo', 5],
          ['Em andamento', 3],
          ['Resolvido', 7],
        ]),
        byHotel: fixed([
          ['Be Urban', 4],
          ['Unique Residence', 3],
          ['Lume Alto da Boa Vista', 1],
        ]),
        byUrgency: fixed([
          ['Alta', 2],
          ['Baixa', 6],
        ]),
        byPayer:
          process === 'os'
            ? [
                { label: 'Proprietário', count: 3, cost: 5955 },
                { label: 'Airbnb', count: 1, cost: 1290 },
              ]
            : null,
      };
    },
    async dashboards(token, process) {
      return dashboardRows.filter((d) => d.process === process && !d.removed);
    },
    async addDashboard(token, input) {
      const row = {
        id: '00000000-0000-4000-8000-' + String(dashboardRows.length + 1).padStart(12, '0'),
        ...input,
        createdBy: identity(token).nome,
        createdAt: new Date().toISOString(),
      };
      dashboardRows.push(row);
      return row;
    },
    async removeDashboard(token, id) {
      const row = dashboardRows.find((d) => d.id === id);
      if (row) row.removed = true;
    },
    async activity(token, filters) {
      const items = [...records.entries()]
        .filter(([k]) => k.startsWith('ordensServico/') || k.startsWith('vistorias/'))
        .map(([k, r]) => ({
          kind: k.startsWith('vistorias/') ? 'inspections' : 'created',
          id: r.id,
          hotel: r.data.hotel,
          apartment: r.data.apartamento,
          title: r.data.titulo || 'Vistoria #' + r.id,
          event_day: filters.end,
          detail: '',
        }));
      return {
        referenceDate: filters.end,
        start: filters.start,
        end: filters.end,
        metrics: {
          created: items.filter((r) => r.kind === 'created').length,
          inspections: items.filter((r) => r.kind === 'inspections').length,
        },
        series: [],
        items,
      };
    },
    async scheduleCard(token, input) {
      const row = records.get('ordensServico/' + input.id);
      if (!row || row.version !== input.version) throw Error('O card mudou');
      row.data.vencimento = input.due;
      row.version++;
      if (input.comment)
        await this.flowComment(token, {
          source: 'ordensServico',
          id: input.id,
          body: input.comment,
        });
    },
    async processService(token, input) {
      const p =
        input.source === 'process'
          ? processRows.get(input.id)
          : records.get('vistorias/' + input.id);
      if (p.service_id) return p.service_id;
      p.service_id = input.recordId;
      const d = p.data;
      records.set('ordensServico/' + input.recordId, {
        id: input.recordId,
        version: 1,
        owner_id: identity(token).id,
        data: {
          id: input.recordId,
          hotel: p.hotel || d.hotel,
          apartamento: p.apartment || d.apartamento,
          titulo: d.titulo || 'Serviço da vistoria',
          descricao: d.observacoes || 'Pendências',
          status: 'Aberta',
          anexos: d.anexos || d.fotos || [],
        },
      });
      return input.recordId;
    },
    async receivePurchase(token, input) {
      const p = processRows.get(input.id);
      if (p.stock_receipt) return;
      p.stock_receipt = { quantity: input.quantity, material_id: input.materialId };
      p.phase = 'Recebida';
      p.version++;
      const s = records.get('estoqueBookSantos/singleton');
      s.data.itens.find((i) => i.id === input.materialId).quantidade += input.quantity;
      s.version++;
    },
    async notifications() {
      return notificationState;
    },
    // Chat dos chamados (migração 35): mesmo formato de book_ticket_chats, filtrado como no banco.
    async ticketChats(token) {
      const me = identity(token);
      return [...records.values()]
        .filter(
          (row) =>
            row.data &&
            row.data.criadaPorLogin !== undefined &&
            String(row.data.id) === String(row.id),
        )
        .filter((row) => me.funcao !== 'cliente' || row.owner_id === me.id)
        .map((row) => {
          const list = (ticketChatRows.get(String(row.id)) || []).filter(
            (m) => me.funcao !== 'cliente' || !m.nota,
          );
          return {
            id: ticketUuid(row.id),
            chamadoId: String(row.id),
            assunto: row.data.assunto,
            clienteNome: row.data.criadaPor,
            clienteLogin: row.data.criadaPorLogin,
            fechado: row.data.status === 'Fechado',
            atualizadaEm: list.at(-1)?.criadaEm || null,
            mensagens: list.map((m) => ({ ...m, minha: m.autorId === me.id })),
          };
        })
        .filter((c) => c.mensagens.length || me.funcao === 'cliente');
    },
    async sendTicketChat(token, input) {
      const me = identity(token);
      const list = ticketChatRows.get(String(input.chamadoId)) || [];
      if (input.tipo === 'nota' && me.funcao === 'cliente') throw Error('Nota só da equipe');
      list.push({
        id: input.id,
        autorId: me.id,
        autorTipo: me.funcao === 'cliente' ? 'cliente' : 'admin',
        autorNome: me.nome,
        tipo: input.tipo === 'nota' ? 'nota' : 'texto',
        texto: input.texto,
        criadaEm: new Date(Date.now() + list.length).toISOString(),
        editadaEm: null,
        apagada: false,
        respostaA: input.respostaA || null,
        nota: input.tipo === 'nota',
        lidoAdmin: me.funcao !== 'cliente',
        lidoCliente: me.funcao === 'cliente',
      });
      ticketChatRows.set(String(input.chamadoId), list);
    },
    // Editar e apagar (migração 31): só o autor; editar até 1 minuto.
    async editTicketChat(token, input) {
      const me = identity(token);
      const m = [...ticketChatRows.values()].flat().find((x) => x.id === input.id);
      if (!m || m.autorId !== me.id || Date.now() - Date.parse(m.criadaEm) > 60000)
        throw Object.assign(Error('Prazo de edição encerrado.'), { status: 403 });
      m.texto = input.texto;
      m.editadaEm = new Date().toISOString();
    },
    async deleteTicketChat(token, input) {
      const me = identity(token);
      const m = [...ticketChatRows.values()].flat().find((x) => x.id === input.id);
      if (!m || m.autorId !== me.id)
        throw Object.assign(Error('Somente o autor apaga a própria mensagem.'), { status: 403 });
      m.texto = 'Mensagem apagada.';
      m.apagada = true;
    },
    async ticketPeople(token, ticket) {
      return {
        participants: ticketParticipants.get(ticket) || [],
        people: users.filter((u) => u.funcao === 'adm').map((u) => ({ id: u.id, nome: u.nome })),
        sectors: [{ id: '99999999-9999-4999-8999-999999999999', name: 'Manutenção' }],
      };
    },
    async inviteTicketChat(token, input) {
      const me = identity(token);
      const list = ticketParticipants.get(input.ticket) || [];
      list.push({
        user_id: input.usuario,
        sector_id: input.setor,
        added_by: me.id,
        added_at: new Date().toISOString(),
      });
      ticketParticipants.set(input.ticket, list);
      const chamadoId = [...records.values()].find((r) => ticketUuid(r.id) === input.ticket)?.id;
      const msgs = ticketChatRows.get(String(chamadoId)) || [];
      msgs.push({
        id: crypto.randomUUID(),
        autorId: me.id,
        autorTipo: 'admin',
        autorNome: me.nome,
        tipo: 'sistema',
        texto: `${me.nome} chamou ${input.setor ? 'setor Manutenção' : users.find((u) => u.id === input.usuario)?.nome} para a conversa.`,
        criadaEm: new Date().toISOString(),
        editadaEm: null,
        apagada: false,
        respostaA: null,
        nota: true,
        lidoAdmin: true,
        lidoCliente: true,
      });
      ticketChatRows.set(String(chamadoId), msgs);
      return { ticket: input.ticket, added: true };
    },
    async readTicketChat(token, input) {
      const me = identity(token);
      for (const m of ticketChatRows.get(String(input.chamadoId)) || [])
        if (m.criadaEm <= input.seen)
          m[me.funcao === 'cliente' ? 'lidoCliente' : 'lidoAdmin'] = true;
    },
    // Chat, parte 2 (migração 40): lista com anexo, favorito e etiquetas, arquivos na pasta
    // book-chat, remover participante, etiquetas e a conversa da equipe. Mesmas regras do banco.
    async chatThreads(token) {
      const me = identity(token);
      return (await provider.ticketChats(token)).map((c) => ({
        ...c,
        etiquetas:
          me.funcao === 'adm'
            ? (chatTicketTags.get(c.id) || [])
                .map((id) => chatTagCatalog.find((t) => t.id === id))
                .sort((a, b) => a.nome.localeCompare(b.nome))
            : [],
        mensagens: c.mensagens.map((m) => ({
          ...m,
          anexo: m.apagada ? null : m.anexo || null,
          favorita: chatFavorites.has(me.id + ':' + m.id),
        })),
      }));
    },
    async ticketThread(token, chamadoId) {
      return { id: ticketUuid(chamadoId) };
    },
    async uploadChatFile(token, filename, bytes, type) {
      if (!filename.startsWith(identity(token).id + '/')) throw Error('Pasta de outra pessoa');
      chatFiles.set(filename, { bytes: Buffer.from(bytes), type });
    },
    async removeChatFiles(token, paths) {
      paths.forEach((p) => chatFiles.delete(p));
    },
    async chatFile(token, filename) {
      const file = chatFiles.get(filename);
      if (!file)
        throw Object.assign(Error('Anexo indisponível ou sem permissão de acesso.'), {
          status: 404,
        });
      return new Response(file.bytes, { headers: { 'content-type': file.type } });
    },
    async sendTicketFile(token, input) {
      const me = identity(token);
      const list = ticketChatRows.get(String(input.chamadoId)) || [];
      if (!chatFiles.has(input.file.caminho)) throw Error('Anexo inexistente');
      list.push({
        id: input.id,
        autorId: me.id,
        autorTipo: me.funcao === 'cliente' ? 'cliente' : 'admin',
        autorNome: me.nome,
        tipo: input.kind,
        texto: input.texto || input.file.nome,
        anexo: input.file,
        criadaEm: new Date(Date.now() + list.length).toISOString(),
        editadaEm: null,
        apagada: false,
        respostaA: input.respostaA || null,
        nota: false,
        lidoAdmin: me.funcao !== 'cliente',
        lidoCliente: me.funcao === 'cliente',
      });
      ticketChatRows.set(String(input.chamadoId), list);
    },
    async removeTicketParticipant(token, input) {
      const me = identity(token);
      const list = ticketParticipants.get(input.ticket) || [];
      const index = list.findIndex(
        (p) =>
          (input.usuario && p.user_id === input.usuario) ||
          (input.setor && p.sector_id === input.setor),
      );
      if (index < 0) return { removed: false };
      const [removed] = list.splice(index, 1);
      const chamadoId = [...records.values()].find((r) => ticketUuid(r.id) === input.ticket)?.id;
      const msgs = ticketChatRows.get(String(chamadoId)) || [];
      msgs.push({
        id: crypto.randomUUID(),
        autorId: me.id,
        autorTipo: 'admin',
        autorNome: me.nome,
        tipo: 'sistema',
        texto: `${me.nome} removeu ${removed.sector_id ? 'setor Manutenção' : users.find((u) => u.id === removed.user_id)?.nome} da conversa.`,
        criadaEm: new Date().toISOString(),
        editadaEm: null,
        apagada: false,
        respostaA: null,
        nota: true,
        lidoAdmin: true,
        lidoCliente: true,
      });
      return { removed: true };
    },
    async favoriteChat(token, input) {
      const key = identity(token).id + ':' + input.id;
      if (input.favorita) chatFavorites.add(key);
      else chatFavorites.delete(key);
      return { origem: input.origem, id: input.id, favorita: input.favorita };
    },
    async chatTags(token, input = {}) {
      if (input.nome) {
        if (chatTagCatalog.some((t) => t.nome.toLowerCase() === input.nome.toLowerCase()))
          throw Object.assign(Error('Já existe uma etiqueta com esse nome.'), { status: 400 });
        chatTagCatalog.push({ id: crypto.randomUUID(), nome: input.nome, cor: input.cor });
      }
      return [...chatTagCatalog].sort((a, b) => a.nome.localeCompare(b.nome));
    },
    async tagChat(token, input) {
      const list = new Set(chatTicketTags.get(input.ticket) || []);
      if (input.marcada) list.add(input.etiqueta);
      else list.delete(input.etiqueta);
      chatTicketTags.set(input.ticket, [...list]);
      return [...list];
    },
    async teamChat(token, meId) {
      const seen = teamReads.get(meId) || null;
      return {
        vistoEm: seen,
        mensagens: teamRows.map((m) => ({
          ...m,
          anexo: m.apagada ? null : m.anexo || null,
          minha: m.autorId === meId,
          favorita: chatFavorites.has(meId + ':' + m.id),
          lida: [...teamReads].some(([id, at]) => id !== m.autorId && at >= m.criadaEm),
          naoLida: m.autorId !== meId && (!seen || m.criadaEm > seen),
        })),
      };
    },
    async sendTeamChat(token, input) {
      const me = identity(token);
      if (input.file && !chatFiles.has(input.file.caminho)) throw Error('Anexo inexistente');
      teamRows.push({
        id: input.id,
        autorId: me.id,
        autorTipo: 'admin',
        autorNome: me.nome,
        tipo: input.kind || input.tipo || 'texto',
        texto: input.texto || input.file?.nome,
        anexo: input.file || null,
        criadaEm: new Date(Date.now() + teamRows.length).toISOString(),
        editadaEm: null,
        apagada: false,
        respostaA: input.respostaA || null,
        alvoNome: null,
      });
    },
    async editTeamChat(token, input) {
      const m = teamRows.find((x) => x.id === input.id && x.autorId === identity(token).id);
      if (!m) throw Object.assign(Error('Somente o autor edita.'), { status: 403 });
      m.texto = input.texto;
      m.editadaEm = new Date().toISOString();
    },
    async deleteTeamChat(token, input) {
      const m = teamRows.find((x) => x.id === input.id && x.autorId === identity(token).id);
      if (!m) throw Object.assign(Error('Somente o autor apaga.'), { status: 403 });
      m.texto = 'Mensagem apagada.';
      m.apagada = true;
    },
    async readTeamChat(token, input) {
      teamReads.set(identity(token).id, input.seen);
    },
    async supportRead() {},
    // Números do Início (GET /api/home).
    async counts() {
      const rows = [...records.entries()].filter(([key]) => key.startsWith('chamados/'));
      return {
        chamados: rows.length,
        abertos: rows.filter(([, r]) => (r.data.status || 'Aberto') === 'Aberto').length,
        fechados: rows.filter(([, r]) => r.data.status === 'Fechado').length,
        ordensServico: [...records.keys()].filter((key) => key.startsWith('ordensServico/')).length,
      };
    },
    async record(token, collection, id) {
      return records.get(collection + '/' + id) || null;
    },
    async feedbackSummary() {
      const rows = [...feedbackRows.values()];
      return {
        total: rows.length,
        done: rows.filter((r) => flowMetas.get('feedbacks:' + r.id)?.phase === 'Concluído').length,
      };
    },
    async supportSummary() {
      const rows = [...supportRows.values()];
      return {
        total: rows.length,
        open: rows.filter((r) => r.status === 'Aberto').length,
        closed: rows.filter((r) => r.status === 'Fechado').length,
      };
    },
    async reminders(token) {
      return [...reminderRows.values()].filter((r) => r.owner_id === identity(token).id);
    },
    async saveReminder(token, input) {
      const previous = reminderRows.get(input.id);
      if ((previous?.version || 0) !== input.version) throw Error('Conflito de lembrete');
      reminderRows.set(input.id, {
        note_id: input.id,
        owner_id: identity(token).id,
        due_at: input.due,
        repeat: input.repeat,
        enabled: input.enabled,
        version: input.version + 1,
      });
    },
    async dueReminders() {
      const rows = dueReminderQueue;
      dueReminderQueue = [];
      return rows;
    },
    async ackReminder() {},
    async feedbacks(token, offset = 0, grade) {
      return [...feedbackRows.values()]
        .filter((f) => !grade || f.data.grau === grade)
        .slice(offset, offset + 51);
    },
    async saveFeedback(token, input) {
      const previous = feedbackRows.get(input.id);
      if ((previous?.version || 0) !== input.version) throw Error('Conflito de feedback');
      feedbackRows.set(input.id, {
        ...input,
        hotel: input.data.hotel,
        version: input.version + 1,
        service_id: previous?.service_id,
      });
    },
    async feedbackService(token, input) {
      const f = feedbackRows.get(input.id);
      if (f.service_id) return f.service_id;
      if (f.version !== input.version) throw Error('Conflito');
      f.service_id = input.recordId;
      f.version++;
      records.set('ordensServico/' + input.recordId, {
        id: input.recordId,
        owner_id: identity(token).id,
        version: 1,
        data: {
          id: input.recordId,
          hotel: f.hotel,
          apartamento: f.data.apartamento,
          titulo: f.data.assunto,
          descricao: f.data.observacoes,
          status: 'Aberta',
          prioridade: 'Normal',
          anexos: f.data.anexos,
          feedbackId: f.id,
        },
      });
      return input.recordId;
    },
    async evaluations() {
      return [...evaluationRows].reverse();
    },
    async sendEvaluation(token, input) {
      if (!evaluationRows.some((m) => m.id === input.id))
        evaluationRows.push({
          id: input.id,
          author_id: identity(token).id,
          author_name: identity(token).nome,
          target_name: users.find((u) => u.id === input.target)?.nome,
          body: input.body,
          created_at: new Date().toISOString(),
        });
    },
    async notes(token) {
      return [...noteRows.values()].filter((row) => row.owner_id === identity(token).id);
    },
    async saveNote(token, input) {
      const old = noteRows.get(input.id);
      if ((old?.version || 0) !== input.version) throw Error('Conflito de nota');
      if (input.remove) noteRows.delete(input.id);
      else
        noteRows.set(input.id, {
          ...input,
          owner_id: identity(token).id,
          version: input.version + 1,
        });
    },
    async support(token, id, offset = 0, status) {
      const rows = [...supportRows.values()].filter(
        (row) =>
          (identity(token).mestre || row.owner_id === identity(token).id) &&
          (!id || row.id === id) &&
          (!status || row.status === status),
      );
      return rows.slice(offset, offset + 51);
    },
    async sendSupport(token, input) {
      let row = supportRows.get(input.id);
      if ((row?.version || 0) !== input.version) throw Error('Conflito de suporte');
      if (!row) {
        row = {
          id: input.id,
          subject: input.subject,
          status: 'Aberto',
          owner_id: identity(token).id,
          owner_name: identity(token).nome,
          version: 0,
          book_support_messages: [],
        };
        supportRows.set(input.id, row);
      }
      row.version++;
      if (input.status) row.status = input.status;
      if (input.body)
        row.book_support_messages.push({
          id: crypto.randomUUID(),
          author_id: identity(token).id,
          author_name: identity(token).nome,
          master: identity(token).mestre,
          body: input.body,
          created_at: new Date().toISOString(),
        });
    },
    async editOrder(token, input) {
      const row = records.get('ordensServico/' + input.id);
      if (row.version !== input.version) throw Object.assign(Error('Conflito'), { status: 409 });
      row.data = { ...row.data, ...input.document };
      row.version++;
      return structuredClone(row);
    },
    async reopenOrder(token, input) {
      const row = records.get('ordensServico/' + input.id);
      if (row.version !== input.version) throw Error('Conflito');
      row.data = { ...row.data, status: 'Em andamento', motivoReabertura: input.reason };
      row.version++;
    },
    canCreateUsers: true,
    async login(email) {
      return {
        access_token:
          email === client.login
            ? 'client-token'
            : email === 'pessoa@example.com'
              ? 'limited-token'
              : 'mock-token',
      };
    },
    async profile(token) {
      return identity(token);
    },
    async access() {
      return [{ hotel: 'Be Urban' }, { hotel: 'Lume Alto da Boa Vista' }];
    },
    async backup(token, selected) {
      return {
        exported_at: new Date().toISOString(),
        schema_version: 9,
        records: [...records.entries()]
          .filter(([key]) => selected.includes(key.split('/')[0]))
          .map(([, row]) => row),
        profiles: selected.includes('cadastros') ? users : [],
        access: [],
        apartments: [],
        audit: [],
        user_audit: [],
      };
    },
    async logout() {},
    async users() {
      return [...users, client];
    },
    async managedUsers() {
      return users;
    },
    // Equipe (P7): setores como no banco real (Rafael e André no Administrativo, Liliana na
    // Supervisão) e a pausa de conta da migração 45.
    async sectors() {
      return {
        sectors: sectorRows.map((s) => ({
          ...s,
          members: s.members.map((id) => {
            const p = sectorPeople.find((person) => person.id === id);
            return { id, nome: p.nome, funcao: p.funcao, mestre: false, paused: !!p.paused };
          }),
        })),
        people: sectorPeople,
        condominiums: ['Lume Alto da Boa Vista', 'Unique Residence', 'Unlimited'],
      };
    },
    async saveSector(token, input) {
      sectorWrites.push(input);
      if (input.id) {
        const s = sectorRows.find((row) => row.id === input.id);
        if (s.version !== input.version)
          throw Object.assign(Error('Setor alterado por outra pessoa.'), { status: 409 });
        Object.assign(s, { name: input.nome, version: s.version + 1 });
        if (input.hotels) s.hotels = [...input.hotels].sort();
        return s;
      }
      const id = '9' + String(sectorRows.length).padStart(7, '0') + '-0000-4000-8000-000000000000';
      const s = {
        id,
        name: input.nome,
        kind: input.kind,
        hotel: input.kind === 'governanca' ? input.hotels[0] : null,
        hotels: input.kind === 'governanca' ? [] : input.hotels,
        version: 1,
        members: [],
      };
      sectorRows.push(s);
      return s;
    },
    async sectorMember(token, input) {
      sectorWrites.push(input);
      const s = sectorRows.find((row) => row.id === input.sector);
      s.members = input.member
        ? [...new Set([...s.members, input.user])]
        : s.members.filter((id) => id !== input.user);
      return { changed: true };
    },
    async pauseUser(token, input) {
      sectorWrites.push(input);
      const user = users.find((row) => row.id === input.id);
      if (user.version !== input.version)
        throw Object.assign(Error('Usuário alterado por outra pessoa.'), { status: 409 });
      user.paused_at = input.paused ? new Date().toISOString() : null;
      user.version++;
      return { id: user.id, version: user.version, paused_at: user.paused_at, changed: true };
    },
    async finance(token, payer, cursor, start, end) {
      const records = financeRows.filter((row) => !start || (row.date >= start && row.date < end));
      const sum = (list) => (list.reduce((n, r) => n + centsOf(r.total), 0) / 100).toFixed(2);
      const groups = [...new Set(records.map((row) => row.payer))].map((name) => {
        const rows = records.filter((row) => row.payer === name);
        return {
          payer: name,
          count: rows.length,
          total: sum(rows),
          finalized: sum(rows.filter((r) => r.status === 'Finalizada')),
          pending: sum(rows.filter((r) => r.status !== 'Finalizada')),
        };
      });
      return {
        groups,
        records: payer ? records.filter((row) => row.payer === payer) : records,
        next: null,
      };
    },
    // Migração 042 simulada: cards, serviço, material e total por quem paga, com a linha Total.
    async financePayers(token, start, end) {
      const records = financeRows.filter((row) => !start || (row.date >= start && row.date < end));
      const money = (list, key) => (list.reduce((n, r) => n + centsOf(r[key]), 0) / 100).toFixed(2);
      const summary = (rows) => ({
        cards: rows.length,
        service: money(rows, 'service'),
        material: money(rows, 'material'),
        total: money(rows, 'total'),
        finalized: money(
          rows.filter((r) => r.status === 'Finalizada'),
          'total',
        ),
      });
      return {
        payers: [...new Set(records.map((row) => row.payer))].map((name) => ({
          payer: name,
          ...summary(records.filter((row) => row.payer === name)),
        })),
        total: summary(records),
      };
    },
    async record(token, collection, id) {
      const row = records.get(collection + '/' + id);
      return row ? { ...row, hotel: row.data.hotel } : null;
    },
    async canFinalize() {
      return finalizeAllowed;
    },
    async ownerLimit(token, hotel, apartment) {
      return ownerLimits.get(hotel + '/' + apartment) ?? null;
    },
    async ownerState(token, id) {
      return { approval: ownerApprovals.get(id) || null, advance: ownerAdvances.get(id) || null };
    },
    async ownerApprovalMark(token, input) {
      const previous = ownerApprovals.get(input.id);
      if ((previous?.version || 0) !== input.version)
        throw Object.assign(new Error('Aprovação alterada por outra pessoa.'), { status: 409 });
      if (!uploaded.has(input.fileRef.slice('/api/files/'.length)))
        throw Object.assign(new Error('Anexe o print.'), { status: 400 });
      ownerApprovals.set(input.id, {
        record_id: input.id,
        approved_amount: input.amount,
        attachment: { dados: input.fileRef, nome: input.fileName },
        approved_by_name: identity(token).nome,
        approved_at: new Date().toISOString(),
        version: (previous?.version || 0) + 1,
      });
    },
    async ownerAdvanceSave(token, input) {
      const previous = ownerAdvances.get(input.id),
        now = new Date().toISOString(),
        name = identity(token).nome;
      const refuse = (message, status = 400) => {
        throw Object.assign(new Error(message), { status });
      };
      if ((previous?.version || 0) !== input.version)
        refuse('Adiantamento alterado por outra pessoa.', 409);
      if (!previous || previous.status === 'cancelado') {
        if (input.status !== 'a_cobrar') refuse('Registre primeiro o adiantamento (a cobrar).');
        const doc = records.get('ordensServico/' + input.id).data;
        if (doc.fechamento?.responsavelPagamento !== 'Proprietário')
          refuse('Adiantamento só em serviço pago pelo proprietário.');
        if (centsOf(input.amount) > ownerCost(doc))
          refuse('O valor a cobrar não pode passar do custo do card.');
        ownerAdvances.set(input.id, {
          record_id: input.id,
          amount: input.amount,
          status: 'a_cobrar',
          advanced_by_name: name,
          advanced_at: now,
          version: (previous?.version || 0) + 1,
        });
        return;
      }
      const next = { ...previous, version: previous.version + 1 };
      if (previous.status === 'a_cobrar' && input.status === 'a_cobrar') next.amount = input.amount;
      else if (previous.status === 'a_cobrar' && input.status === 'cobrado')
        Object.assign(next, { status: 'cobrado', charged_by_name: name, charged_at: now });
      else if (previous.status === 'cobrado' && input.status === 'recebido')
        Object.assign(next, { status: 'recebido', received_by_name: name, received_at: now });
      else refuse('Siga a ordem: a cobrar, cobrado, recebido.');
      ownerAdvances.set(input.id, next);
    },
    async ownerAdvanceCancel(token, input) {
      const previous = ownerAdvances.get(input.id);
      if (!previous || previous.version !== input.version || previous.status === 'recebido')
        throw Object.assign(new Error('Adiantamento não pode ser cancelado.'), { status: 400 });
      ownerAdvances.set(input.id, {
        ...previous,
        status: 'cancelado',
        cancelled_by_name: identity(token).nome,
        cancelled_at: new Date().toISOString(),
        cancel_reason: input.reason,
        version: previous.version + 1,
      });
    },
    async saveUser(token, input) {
      writes++;
      if (input.id)
        Object.assign(
          users.find((user) => user.id === input.id),
          {
            nome: input.nome,
            funcao: input.funcao,
            tabs: input.tabs,
            version: 2,
            book_hotel_access: input.hotels.map((hotel) => ({ hotel })),
          },
        );
      else
        users.push({
          id: '55555555-5555-4555-8555-555555555555',
          nome: input.nome,
          login: input.login,
          funcao: input.funcao,
          version: 1,
          mestre: false,
          book_hotel_access: input.hotels.map((hotel) => ({ hotel })),
        });
    },
    async apartmentInfo(token, input) {
      const key = input.hotel + '/' + input.apartment,
        old = apartmentInfoRows.get(key) || {
          hotel: input.hotel,
          apartment: input.apartment,
          version: 0,
          fields: {},
        };
      if (input.fields) {
        if (old.version !== input.version) throw Object.assign(Error('Conflito'), { status: 409 });
        const next = { ...old, fields: input.fields, version: old.version + 1 };
        apartmentInfoRows.set(key, next);
        return next;
      }
      return old;
    },
    async removeCatalog(token, input) {
      if (input.apartment) removedUnits.add(input.hotel + '/' + input.apartment);
      else removedHotels.add(input.hotel);
      return { removed: true };
    },
    async inspectionCoverage(token) {
      const today = new Date().toISOString().slice(0, 10),
        apartments = await provider.apartments(token),
        rows = apartments.map((a) => {
          const last =
              [...records.values()]
                .filter(
                  (r) =>
                    r.data.hotel === a.hotel &&
                    r.data.apartamento === a.apartment &&
                    r.data.checklist,
                )
                .map((r) => r.data.data)
                .sort()
                .at(-1) || null,
            due = Processes.nextInspection(last);
          return {
            ...a,
            last_date: last,
            due_date: due,
            status: !last ? 'missing' : due < today ? 'overdue' : 'current',
          };
        }),
        counts = { total: rows.length, missing: 0, overdue: 0, current: 0 };
      rows.forEach((r) => counts[r.status]++);
      return { referenceDate: today, rows, counts };
    },
    async condominiums(token) {
      return [...Catalog.hotels, ...addedCatalog.keys()]
        .filter((h) => !removedHotels.has(h))
        .filter((h) => identity(token).mestre || ['Be Urban', 'Lume Alto da Boa Vista'].includes(h))
        .map((name) => ({ name }));
    },
    async saveCatalog(token, input) {
      if (input.kind === 'condominium') {
        if (Catalog.hotels.includes(input.hotel) || addedCatalog.has(input.hotel))
          throw Object.assign(Error('Condomínio já cadastrado'), { status: 409 });
        addedCatalog.set(input.hotel, []);
      }
      const existing = addedCatalog.get(input.hotel) || [];
      if (
        input.apartments.some(
          (a) => existing.includes(a) || (Catalog.apartments[input.hotel] || []).includes(a),
        )
      )
        throw Object.assign(Error('Apartamento já cadastrado'), { status: 409 });
      addedCatalog.set(input.hotel, [...existing, ...input.apartments]);
      for (const a of input.apartments)
        catalogTimes.set(input.hotel + '/' + a, new Date().toISOString());
      return { hotel: input.hotel, created: input.apartments.length };
    },
    async apartments(token) {
      return [...new Set([...Catalog.hotels, ...addedCatalog.keys()])]
        .filter((h) => !removedHotels.has(h))
        .filter((h) => identity(token).mestre || ['Be Urban', 'Lume Alto da Boa Vista'].includes(h))
        .flatMap((hotel) =>
          [...(Catalog.apartments[hotel] || []), ...(addedCatalog.get(hotel) || [])]
            .filter((apartment) => !removedUnits.has(hotel + '/' + apartment))
            .map((apartment) => ({ hotel, apartment })),
        );
    },
    // Pacote P6 (Bases, migração 44): resumo da tabela Condomínios e campos do apartamento,
    // calculados a partir dos mesmos dados simulados (catálogo, cards e vistorias).
    async condominiumSummary(token) {
      const visible = (await provider.condominiums(token)).map((r) => r.name),
        apartments = await provider.apartments(token),
        coverage = await provider.inspectionCoverage(token);
      return {
        cards: true,
        inspections: true,
        rows: visible.map((hotel) => ({
          hotel,
          apartments: apartments.filter((a) => a.hotel === hotel).length,
          openCards: [...records.entries()].filter(
            ([key, row]) =>
              key.startsWith('ordensServico/') &&
              row.data.hotel === hotel &&
              !['Finalizada', 'Recusada'].includes(row.data.status),
          ).length,
          overdueInspections: coverage.rows.filter(
            (r) => r.hotel === hotel && r.status === 'overdue',
          ).length,
        })),
      };
    },
    async apartmentProfiles(token) {
      return (await provider.apartments(token)).map(
        (a) =>
          apartmentProfileRows.get(a.hotel + '/' + a.apartment) || {
            ...a,
            block: null,
            bedrooms: null,
            guests: null,
            pet: null,
            lock: null,
            createdAt: catalogTimes.get(a.hotel + '/' + a.apartment) || null,
            version: 0,
          },
      );
    },
    async registerApartment(token, input) {
      const existing = [
        ...(Catalog.apartments[input.hotel] || []),
        ...(addedCatalog.get(input.hotel) || []),
      ];
      if (existing.includes(input.apartment))
        throw Object.assign(Error('Esse apartamento já está cadastrado.'), { status: 409 });
      addedCatalog.set(input.hotel, [...(addedCatalog.get(input.hotel) || []), input.apartment]);
      const row = {
        ...input,
        createdAt: new Date().toISOString(),
        version: 0,
      };
      apartmentProfileRows.set(input.hotel + '/' + input.apartment, row);
      return row;
    },
    async saveApartmentProfile(token, input) {
      const key = input.hotel + '/' + input.apartment,
        old = (await provider.apartmentProfiles(token)).find(
          (r) => r.hotel === input.hotel && r.apartment === input.apartment,
        );
      if (!old) throw Object.assign(Error('Apartamento indisponível.'), { status: 400 });
      if (old.version !== input.version)
        throw Object.assign(Error('Apartamento alterado por outra pessoa.'), { status: 409 });
      const row = { ...old, ...input, version: old.version + 1 };
      apartmentProfileRows.set(key, row);
      return row;
    },
    async records(token, collection) {
      return {
        rows: [...records.entries()]
          .filter(
            ([key, row]) =>
              key.startsWith(collection + '/') &&
              (identity(token).mestre || row.owner_id === client.id),
          )
          .map(([, row]) => row),
        next: null,
      };
    },
    async commit(token, changes) {
      // Simula o banco recusando a troca de fase (ex.: regra de finalização ou de aprovação).
      if (refuseCardCommit && changes.some((change) => change.id === refuseCardCommit)) {
        refuseCardCommit = null;
        throw Object.assign(new Error('Recusado pelo servidor no teste'), { status: 422 });
      }
      // Gatilho da migração 033 simulado: quem finaliza e custo acima do limite sem aprovação.
      for (const change of changes) {
        if (change.collection !== 'ordensServico') continue;
        const old = records.get('ordensServico/' + change.id)?.data,
          doc = change.data,
          moved = old?.status !== doc.status,
          limit = ownerLimits.get(doc.hotel + '/' + doc.apartamento);
        if (doc.status === 'Finalizada' && moved && !finalizeAllowed)
          throw Object.assign(
            new Error('Somente assistentes administrativos e supervisão finalizam cards.'),
            { status: 403 },
          );
        if (
          ['Em andamento', 'Finalizada'].includes(doc.status) &&
          old?.status !== 'Finalizada' &&
          limit != null &&
          (moved || ownerCost(doc) > ownerCost(old)) &&
          ownerCost(doc) > centsOf(limit) &&
          !(centsOf(ownerApprovals.get(change.id)?.approved_amount) >= ownerCost(doc))
        )
          throw Object.assign(
            new Error(
              'Custo acima do limite do proprietário: marque a aprovação antes de avançar.',
            ),
            { status: 400 },
          );
      }
      for (const change of changes) {
        const key = change.collection + '/' + change.id,
          old = records.get(key);
        if ((old?.version || 0) !== change.version)
          throw Object.assign(new Error('Conflito de versão'), { status: 409 });
        records.set(key, {
          id: change.id,
          owner_id: old?.owner_id || identity(token).id,
          version: change.version + 1,
          data: change.data,
        });
      }
    },
    async upload(token, name, bytes, type) {
      uploaded.set(name, { bytes, type });
    },
    async removeFiles(token, names) {
      names.forEach((name) => uploaded.delete(name));
    },
    async file(token, name) {
      const file = uploaded.get(name);
      if (!file) throw Error('Arquivo inexistente');
      return new Response(file.bytes, { headers: { 'Content-Type': file.type } });
    },
  };
  const server = createSupabaseApp(provider, {
    recoveryEnabled: true,
    aiGenerate: async (raw) =>
      raw.messages.at(-1).content.includes('Abra um card de teste pela IA')
        ? {
            calls: [
              {
                id: 'prepare-card',
                name: 'preparar_acao',
                args: {
                  operation: 'criar_card',
                  id: '',
                  data_json: JSON.stringify({
                    hotel: 'Be Urban',
                    apartamento: '214',
                    titulo: 'Card criado pela IA',
                    descricao: 'Reparo descrito pelo usuário',
                    prioridade: 'Normal',
                  }),
                },
              },
            ],
            state: {},
          }
        : { answer: 'Resposta de IA simulada para teste.' },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'book-browser-'));
  const child = spawn(
    chrome,
    [
      '--headless=new',
      // Começa sempre no tema claro, sem herdar o modo escuro do Windows.
      '--blink-settings=preferredColorScheme=1',
      '--disable-gpu',
      '--no-sandbox',
      '--no-first-run',
      '--no-default-browser-check',
      // Microfone simulado e áudio sem gesto: grava e toca o áudio do chat no teste.
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { windowsHide: true, stdio: 'ignore' },
  );
  let socket;
  try {
    let port;
    for (let i = 0; i < 100; i++) {
      try {
        port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)[0];
        break;
      } catch {
        await delay(100);
      }
    }
    if (!port) throw new Error('Chrome não iniciou a depuração.');
    const target = await (
      await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(base)}`, {
        method: 'PUT',
        signal: AbortSignal.timeout(10000),
      })
    ).json();
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await Promise.race([
      once(socket, 'open'),
      delay(10000).then(() => {
        throw new Error('Chrome não abriu a sessão de teste.');
      }),
    ]);
    let sequence = 0;
    const pending = new Map();
    const errors = [];
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const handler = pending.get(message.id);
        if (handler) {
          pending.delete(message.id);
          message.error
            ? handler.reject(new Error(message.error.message))
            : handler.resolve(message.result);
        }
      }
      if (message.method === 'Runtime.exceptionThrown')
        errors.push(
          message.params.exceptionDetails.exception?.description ||
            message.params.exceptionDetails.text,
        );
    });
    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++sequence;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`Chrome excedeu o prazo: ${method}`));
        }, 10000);
        pending.set(id, {
          resolve: (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        });
        socket.send(JSON.stringify({ id, method, params }));
      });
    await send('Runtime.enable');
    await send('Log.enable');
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error')
        errors.push(message.params.args.map((arg) => arg.description || arg.value).join(' '));
      if (
        message.method === 'Log.entryAdded' &&
        message.params.entry.source === 'security' &&
        message.params.entry.level === 'error'
      )
        errors.push(message.params.entry.text);
    });
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source:
        'window.SpeechRecognition=class{start(){window.__testDictation=this;}stop(){this.onend?.();}abort(){this.onend?.();}};',
    });
    const dialogs = [];
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Page.javascriptDialogOpening') {
        dialogs.push(message.params.message);
        send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
      }
    });
    const evaluate = async (expression) => {
      const result = await send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails)
        throw new Error(expression.slice(0, 300) + '\n' + JSON.stringify(result.exceptionDetails));
      return result.result.value;
    };
    const tap = async (selector) => {
      const point = await evaluate(
        '(() => {const b=document.querySelector(' +
          JSON.stringify(selector) +
          ');b.scrollIntoView({block:"center",behavior:"instant"});const r=b.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;if(!r.width||!r.height||!b.contains(document.elementFromPoint(x,y)))throw Error(JSON.stringify({rect:r.toJSON(),hit:document.elementFromPoint(x,y)?.outerHTML.slice(0,300)})+" Controle inacessivel: "+' +
          JSON.stringify(selector) +
          ');return {x,y};})()',
      );
      await send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        ...point,
        button: 'left',
        clickCount: 1,
      });
      await send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        ...point,
        button: 'left',
        clickCount: 1,
      });
    };
    const wait = async (expression) => {
      for (let i = 0; i < 100; i++) {
        if (await evaluate(expression)) return;
        await delay(100);
      }
      const state = await evaluate(
        'JSON.stringify({url:location.href,ready:document.readyState,text:document.body?.innerText.slice(0,1200)})',
      );
      throw new Error(
        `Tempo excedido: ${expression}\n${state}${errors.length ? '\nErros da página: ' + errors.slice(-3).join(' | ') : ''}`,
      );
    };
    const visualResults = [];
    const capture = async (name) => {
      const original = await evaluate('document.documentElement.dataset.theme');
      for (const theme of ['light', 'dark']) {
        if ((await evaluate('document.documentElement.dataset.theme')) !== theme)
          await evaluate(
            "(()=>{const t=document.getElementById('themeToggle');if(t)t.click();else document.documentElement.dataset.theme=document.documentElement.dataset.theme==='dark'?'light':'dark';})()",
          );
        await evaluate(
          'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
        );
        // Espera as transições de cor da troca de tema terminarem; medir no meio
        // delas mistura a cor nova do texto com o fundo antigo.
        await evaluate(
          'Promise.race([Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{}))),new Promise(r=>setTimeout(r,1000))])',
        );
        const audit = {
          state: name,
          ...(await evaluate('(' + auditVisualState.toString() + ')()')),
        };
        visualResults.push(audit);
        if (audit.contrast.length || audit.clipped.length || audit.images.length)
          console.log(
            JSON.stringify({
              event: 'visual_issue',
              state: name,
              theme,
              contrast: audit.contrast.length,
              clipped: audit.clipped.length,
              images: audit.images.length,
            }),
          );
        if (process.env.BOOK_PREVIEW_DIR) {
          const folder = path.resolve(process.env.BOOK_PREVIEW_DIR);
          fs.mkdirSync(folder, { recursive: true });
          const screenshot = await send('Page.captureScreenshot', {
            format: 'png',
            captureBeyondViewport: false,
          });
          fs.writeFileSync(
            path.join(folder, name + '-' + theme + '.png'),
            Buffer.from(screenshot.data, 'base64'),
          );
          fs.writeFileSync(
            path.join(folder, 'visual-report.json'),
            JSON.stringify(visualResults, null, 2),
          );
        }
      }
      if ((await evaluate('document.documentElement.dataset.theme')) !== original)
        await evaluate(
          "(()=>{const t=document.getElementById('themeToggle');if(t)t.click();else document.documentElement.dataset.theme=document.documentElement.dataset.theme==='dark'?'light':'dark';})()",
        );
    };
    const contrastAudit = () =>
      evaluate(`(() => {
      const rgb=s=>(s.match(/[\\d.]+/g)||[]).map(Number);
      const luminance=c=>c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
      const bg=e=>{for(let n=e;n;n=n.parentElement){const c=rgb(getComputedStyle(n).backgroundColor);if(c.length===3||c[3]===1)return c;}return rgb(getComputedStyle(document.documentElement).backgroundColor);};
      const failures=[];
      for(const e of document.body.querySelectorAll('*')){
        if(!e.getClientRects().length||e.closest('[hidden],svg')||e.disabled||getComputedStyle(e).visibility==='hidden'||!Array.from(e.childNodes).some(n=>n.nodeType===3&&n.textContent.trim()))continue;
        const s=getComputedStyle(e);if(Number(s.opacity)<1)continue;
        const c=rgb(s.color),b=bg(e);if(c.length<3||b.length<3||c[3]!=null&&c[3]!==1)continue;
        const l=[luminance(c),luminance(b)].sort((a,b)=>a-b),ratio=(l[1]+.05)/(l[0]+.05),required=parseFloat(s.fontSize)>=24||parseFloat(s.fontSize)>=18.66&&Number(s.fontWeight)>=700?3:4.5;
        if(ratio+.02<required)failures.push({element:e.id||e.className||e.tagName,text:e.textContent.trim().slice(0,55),ratio:Number(ratio.toFixed(2)),color:s.color,background:b});
      }
      return failures.slice(0,25);
    })()`);
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await wait("location.origin === '" + base + "' && document.readyState === 'complete'");
    await capture('login-desktop');
    // Notebook com janela baixa: o login cabe sem rolagem e nada fica por cima de nada.
    // Login em duas etapas (protótipo): e-mail e Continuar; depois a senha, com o e-mail e Trocar.
    await evaluate(
      "(()=>{const f=document.querySelector('.login-box form');if(f.dataset.step!=='email'||!document.querySelector('.lg-senha').hidden||document.querySelector('.login-box button[type=submit]').textContent.trim()!=='Continuar'||document.getElementById('lgTitulo').textContent!=='Boas-vindas ao BOOK TASK')throw Error('Login sem a etapa do e-mail');if(document.getElementById('login').autocomplete!=='username'||document.getElementById('senha').autocomplete!=='current-password')throw Error('Login sem autocomplete');})()",
    );
    const loginTop = () =>
      evaluate("Math.round(document.getElementById('lgTitulo').getBoundingClientRect().top)");
    for (const step of ['email', 'senha'])
      for (const [width, height] of [
        [1440, 1000],
        [1280, 560],
        [1366, 657],
        [1024, 600],
      ]) {
        await send('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        if (step === 'senha' && width === 1440) {
          const before = await loginTop();
          await evaluate(
            "document.getElementById('login').value='private@example.com';document.querySelector('.login-box form').requestSubmit()",
          );
          await wait(
            "document.querySelector('.login-box form').dataset.step==='senha' && document.activeElement.id==='senha' && document.getElementById('lgEmail').textContent==='private@example.com' && document.getElementById('lgTitulo').textContent==='Digite sua senha' && !document.querySelector('.lg-step').hidden && document.querySelector('.login-box button[type=submit]').textContent.trim()==='Entrar' && !document.querySelector('.account-recovery').hidden",
          );
          // Sem pulo: o título fica no mesmo lugar ao passar para a senha.
          const after = await loginTop();
          if (Math.abs(after - before) > 1)
            throw Error('Login pulou ao trocar de etapa: ' + before + ' -> ' + after);
          await evaluate(
            "(()=>{const e=document.getElementById('login');if(!document.querySelector('.login-box form').contains(e)||!e.closest('.lg-oculto')||e.closest('.lg-email').getBoundingClientRect().width>1||e.tabIndex!==-1)throw Error('E-mail fora do formulário ou visível na etapa da senha');})()",
          );
          await capture('login-senha');
        }
        await evaluate(
          "(()=>{const d=document.documentElement;if(d.scrollHeight>innerHeight+1||d.scrollWidth>innerWidth+1)throw Error('Login com rolagem em " +
            width +
            'x' +
            height +
            ": '+d.scrollWidth+'x'+d.scrollHeight);const r=document.querySelector('.account-recovery').getBoundingClientRect(),f=document.querySelector('.legal-footer').getBoundingClientRect();if(r.bottom>f.top)throw Error('Esqueci minha senha por cima do rodape');})()",
        );
      }
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await evaluate(
      "document.querySelector('.account-recovery').click();const fields=document.querySelectorAll('.account-dialog input');fields[0].value='recover@example.com';document.querySelector('.account-dialog form button').click()",
    );
    await wait(
      "document.querySelector('.account-dialog [role=status]').textContent.includes('instru')",
    );
    await evaluate(
      "const resetFields=document.querySelectorAll('.account-dialog input');resetFields[1].value='123456';resetFields[2].value='new-password12';document.querySelector('.account-dialog form').requestSubmit()",
    );
    await wait(
      "document.querySelector('.account-dialog [role=status]').textContent.includes('Senha atualizada')",
    );
    await capture('recuperacao-senha');
    await evaluate("document.querySelector('.account-dialog > button').click()");
    for (const width of [320, 360, 390]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 844,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await evaluate(
        "if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Login excede largura');document.getElementById('senha').value='private-test';document.querySelector('.password-reveal').click();if(document.getElementById('senha').type!=='text')throw Error('Senha nao visivel');document.querySelector('.password-reveal').click();document.getElementById('senha').value=''",
      );
      await tap('#senha');
      await send('Input.insertText', { text: 'input-test' });
      await evaluate(
        "if(document.activeElement.id!=='senha'||document.getElementById('senha').value!=='input-test')throw Error('Campo de senha obstruido');document.getElementById('senha').value=''",
      );
      await capture('login-mobile-' + width);
    }
    // Trocar volta para o e-mail.
    await evaluate("document.getElementById('trocarEmail').click()");
    await wait(
      "document.querySelector('.login-box form').dataset.step==='email' && document.activeElement.id==='login' && document.querySelector('.lg-senha').hidden",
    );
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await wait(
      "!document.getElementById('themeToggle') && document.querySelector('.brand-logo').naturalWidth===256 && document.querySelector('.lg-brand').textContent.trim()==='BOOK TASK' ",
    );
    // Sem botão no login: o tema salvo no sistema vale aqui também, inclusive depois de recarregar.
    await evaluate("localStorage.setItem('book:theme','dark')");
    await send('Page.reload');
    await wait(
      "document.readyState==='complete' && document.documentElement.dataset.theme==='dark' && !document.getElementById('themeToggle')",
    );
    await capture('login-night');
    await evaluate("localStorage.setItem('book:theme','light')");
    await send('Page.reload');
    await wait(
      "document.readyState==='complete' && document.documentElement.dataset.theme==='light' && !document.getElementById('themeToggle')",
    );
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source:
        "Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Armazenamento bloqueado','SecurityError');}});",
    });
    await evaluate(
      "fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({login:'master@example.com',senha:'senha'})}).then(r=>{if(!r.ok)throw Error('login');})",
    );
    await send('Page.navigate', { url: base + '/adm/admin.html' });
    await wait("typeof mostrarAba === 'function' && !document.body.hidden");
    await evaluate(
      "document.fonts.load('16px Inter').then(()=>document.fonts.ready).then(()=>{if(![...document.fonts].some(f=>f.family.replace(/\"/g,'')==='Inter'&&f.status==='loaded'))throw Error('Fonte Inter não carregou')})",
    );
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
    });
    await evaluate(
      "mostrarAba('chamados');mostrarAba('os');if(!document.getElementById('visaoOS').getAnimations().some(a=>a.id==='book-tab-enter'))throw Error('Transição da aba ausente')",
    );
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    await evaluate(
      "mostrarAba('chamados');mostrarAba('os');if(document.getElementById('visaoOS').getAnimations().some(a=>a.id==='book-tab-enter'))throw Error('Movimento reduzido ignorado')",
    );
    await evaluate(
      "mostrarAba('os');document.querySelector('[data-pq-create=\"os\"]').focus();abrirFormularioOS()",
    );
    await wait(
      "document.getElementById('osModal').getAttribute('aria-modal')==='true' && document.activeElement.tagName==='BUTTON'",
    );
    await capture('formulario-card');
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
      modifiers: 8,
    });
    await evaluate(
      "if(!document.getElementById('osModal').contains(document.activeElement))throw Error('Tab escapou do modal')",
    );
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Escape',
      code: 'Escape',
      windowsVirtualKeyCode: 27,
    });
    await wait(
      "document.getElementById('osModal').style.display==='none' && document.activeElement===document.querySelector('[data-pq-create=\"os\"]')",
    );
    await evaluate("mostrarAba('chamados')");
    await wait(
      "!!document.querySelector('#quadroChamados .kb-card[data-id=\"101\"]') && !document.querySelector('.legal-footer') && document.querySelectorAll('#layoutAccount .layout-account-legal a').length===6",
    );
    await evaluate(
      `(async()=>{const row=document.querySelector('#quadroChamados .kb-card');await BookStore.refresh();await BookProcessos.motor('chamados').carregar();if(row!==document.querySelector('#quadroChamados .kb-card'))throw Error('Uma resposta idêntica reconstruiu o quadro');})()`,
    );
    await capture('painel-desktop');
    await evaluate('BookAccount.security()');
    await wait("document.querySelector('.account-dialog button')?.textContent.includes('Ativar')");
    await capture('seguranca-conta');
    await evaluate("document.querySelector('.account-dialog button').click()");
    await evaluate(
      "[...document.querySelectorAll('.account-dialog button')].find(b=>b.textContent.includes('Gerar chave')).click()",
    );
    await wait("document.querySelector('.account-secret').textContent==='SIMULATED-KEY'");
    await capture('configurar-autenticador');
    await evaluate(
      "[...document.querySelectorAll('.account-dialog button')].find(b=>b.textContent==='Cancelar').click()",
    );
    await wait("!document.querySelector('.account-dialog[open]')");
    // ===== Casca igual ao protótipo (artifacts/sistema): trilho de 72 px, topo por tela e cartões =====
    const press = async (key, code, windowsVirtualKeyCode, modifiers = 0, text) => {
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key,
        code,
        windowsVirtualKeyCode,
        modifiers,
        ...(text ? { text } : {}),
      });
      await send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key,
        code,
        windowsVirtualKeyCode,
        modifiers,
      });
    };
    // Trilho: logo, Início, Chat, Bases, Financeiro, traço, Equipe, Ajustes; tema e Sair no pé.
    await evaluate(`(() => {
      const rail=document.querySelector('.casca-rail');
      if(!rail||Math.round(rail.getBoundingClientRect().width)!==72)throw Error('Trilho de 72 px ausente');
      if(rail.getAttribute('role')!=='navigation'||rail.getAttribute('aria-label')!=='Menu principal')throw Error('Trilho sem papel de navegação');
      const labels=[...rail.querySelectorAll('.casca-item')].filter(n=>n.getClientRects().length).map(n=>n.querySelector('.nl').textContent.trim()).join();
      if(labels!=='Início,Chat,Bases,Financeiro,Equipe,Ajustes,Escuro,Sair')throw Error('Trilho diferente do protótipo: '+labels);
      if(!rail.querySelector('svg.casca-logo')||!rail.querySelector('hr.casca-sep'))throw Error('Logo ou traço do trilho');
      if(!rail.contains(document.getElementById('themeToggle'))||!rail.querySelector('[data-on-click="sair()"]'))throw Error('Tema e Sair fora do pé do trilho');
      if(document.querySelector('body > nav.casca-registry').getClientRects().length)throw Error('Menu antigo visível');
      if(document.querySelector('.nav-group,.layout-breadcrumb,.layout-menu-toggle,.mobile-more-tools'))throw Error('Peças da casca antiga');
      const shown=[...document.querySelectorAll('body > header > *')].filter(n=>n.getClientRects().length).map(n=>n.className).join();
      if(shown!=='casca-top-main,layout-account-button')throw Error('Topo diferente: '+shown);
      const sync=document.querySelector('body > .sync-toolbar');if(!sync||sync.getClientRects().length)throw Error('Barra de sincronização à vista sem problema');
      const data=[...document.querySelectorAll('#layoutAccount .layout-account-data button')].map(b=>b.textContent.trim());if(!data.includes('Atualizar dados')||!data.includes('Exportar dados antigos'))throw Error('Ações da sincronização fora do menu da conta: '+data);
      if(document.querySelector('.sync-tools'))throw Error('Opções antigas da sincronização');const menu=document.getElementById('layoutAccount');menu.showPopover();const wide=menu.scrollWidth>menu.clientWidth+1;menu.hidePopover();if(wide)throw Error('Menu da conta com rolagem lateral');
      if(Math.round(document.querySelector('body > header').getBoundingClientRect().height)!==56)throw Error('Topo sem 56 px');
    })()`);
    // Erro de gravação ou atualização: a barra volta como aviso flutuante e fica até dar certo.
    await evaluate(
      "(()=>{const st=document.querySelector('body > .sync-toolbar [role=status]');st.dataset.state='error';st.textContent='Falha de teste';})()",
    );
    await wait(
      "(()=>{const b=document.querySelector('body > .sync-toolbar');const r=b.getBoundingClientRect();return b.getClientRects().length&&getComputedStyle(b).position==='fixed'&&r.right<=innerWidth&&r.bottom<=innerHeight&&b.textContent.includes('Falha de teste')&&!!b.querySelector('.casca-sync-retry')&&!b.closest('header')})()",
    );
    await capture('sync-erro');
    await evaluate(
      "(()=>{const st=document.querySelector('body > .sync-toolbar [role=status]');st.dataset.state='ok';st.textContent='Atualizado';})()",
    );
    await wait("!document.querySelector('body > .sync-toolbar').getClientRects().length");
    // Início: Processos e Bases de dados, com os números da rota GET /api/home.
    await evaluate("location.hash='#inicio'");
    await wait(
      "!document.getElementById('visaoInicio').hidden && !!document.querySelector('[data-count=\"os\"]') && !document.querySelector('[data-count][data-state]')",
    );
    const home = await evaluate("BookAPI.request('/api/home')");
    await evaluate(`(() => {
      const home=${JSON.stringify(home)};
      const heads=[...document.querySelectorAll('#visaoInicio h2')].map(h=>h.textContent).join();
      if(heads!=='Processos,Bases de dados,Gestão')throw Error('Seções do Início: '+heads);
      const titles=[...document.querySelectorAll('#visaoInicio .casca-tile b')].map(b=>b.textContent).join();
      if(titles!=='Solicitação de serviço,Chamados,Vistorias,Quebras,Feedbacks,Condomínios,Onboarding,Estoque,Painel do gestor')throw Error('Cartões do Início: '+titles);
      const has=(tab,...parts)=>{const t=document.querySelector('[data-count="'+tab+'"]').textContent;for(const p of parts)if(!t.includes(p))throw Error('Número do cartão '+tab+': "'+t+'" sem "'+p+'"');};
      has('os',home.services.open+' abert',...(home.services.overdue?[home.services.overdue+' vencid']:[]));
      has('chamados',home.tickets.open+' abert');
      has('vistorias',home.inspections.current+' em dia');
      has('danos',home.damages.open+' abert');
      has('feedbacks',home.feedbacks.open+' abert');
      has('condominios','17 condomínios · 126 aptos');
      has('onboarding','Cadastrar apartamento');
      has('estoque',home.stock.alerts?home.stock.alerts+' para repor':'Nada para repor');
      if(home.tickets.open!==1||home.unavailable.length)throw Error('Rota do Início: '+JSON.stringify(home));
      if(document.querySelector('.casca-rail [aria-current="page"]').dataset.casca!=='inicio')throw Error('Início apagado no trilho');
      if(document.querySelector('header .casca-title').textContent!=='Início')throw Error('Título do topo do Início');
      if(!document.querySelector('#visaoInicio .casca-tile[data-tab="dashboard"]')||document.querySelector('header .casca-tools a'))throw Error('Painel do gestor fora do cartão do Início');
    })()`);
    // Os números do cartão são os da rota: outra resposta muda o cartão.
    await evaluate(`(async () => {
      const original=BookAPI.request;
      BookAPI.request=async (url,...rest)=>url==='/api/home'?{...(await original.call(BookAPI,url,...rest)),services:{open:41,overdue:7}}:original.call(BookAPI,url,...rest);
      try{await BookHubs.load(true);}finally{BookAPI.request=original;}
      const t=document.querySelector('[data-count="os"]');
      if(t.textContent!=='41 abertos · 7 vencidos'||t.querySelector('em').textContent!=='7 vencidos')throw Error('Cartão não usa a rota: '+t.textContent);
      await BookHubs.load(true);
    })()`);
    await capture('casca-inicio');
    // Teclado: Tab anda pelo trilho com foco visível; Enter abre a tela; o item ativo tem aria-current.
    await evaluate('document.querySelector(\'.casca-rail [data-casca="chat"]\').focus()');
    await press('Tab', 'Tab', 9);
    await evaluate(
      "(()=>{const a=document.activeElement;if(a.dataset.casca!=='bases')throw Error('Tab no trilho: '+a.outerHTML.slice(0,80));if(!a.matches(':focus-visible')||getComputedStyle(a).outlineStyle==='none')throw Error('Foco invisível no trilho');})()",
    );
    await press('Enter', 'Enter', 13, 0, '\r');
    await wait(
      "!document.getElementById('visaoBases').hidden && location.hash==='#bases' && document.querySelector('.casca-rail [aria-current=\"page\"]').dataset.casca==='bases'",
    );
    await evaluate(
      "(()=>{const titles=[...document.querySelectorAll('#visaoBases .casca-tile b')].map(b=>b.textContent).join();if(titles!=='Condomínios,Onboarding,Estoque')throw Error('Bases: '+titles);if(document.querySelector('header .casca-title').textContent!=='Bases de dados'||document.querySelector('header .casca-back'))throw Error('Topo de Bases');document.querySelector('#visaoBases .casca-tile[data-tab=\"estoque\"]').focus();})()",
    );
    await capture('casca-bases');
    await press('Enter', 'Enter', 13, 0, '\r');
    await wait("!document.getElementById('visaoEstoque').hidden && location.hash==='#estoque'");
    await evaluate(
      "(()=>{const back=document.querySelector('header .casca-back');if(!back||back.getAttribute('href')!=='#bases'||document.querySelector('header .casca-title').textContent!=='Estoque')throw Error('Topo do Estoque sem voltar');if(document.querySelector('.casca-rail [aria-current=\"page\"]').dataset.casca!=='bases')throw Error('Bases apagado no Estoque');back.click();})()",
    );
    await wait("!document.getElementById('visaoBases').hidden");
    // Equipe e Ajustes: cartões que levam às abas reais (Setores aparece quando a aba existir).
    await evaluate("location.hash='#equipe'");
    await wait(
      "!document.getElementById('visaoEquipe').hidden && !document.querySelector('#visaoEquipe [data-count][data-state]') && !!document.querySelector('#visaoEquipe [data-count=\"usuarios\"]')",
    );
    await evaluate(
      `(()=>{const titles=[...document.querySelectorAll('#visaoEquipe .casca-tile b')].map(b=>b.textContent).join();if(titles!=='Avaliações,Usuários,Setores')throw Error('Equipe: '+titles);if(!document.querySelector('[data-count="usuarios"]').textContent.startsWith(${home.users.count}+' usuário'))throw Error('Número de usuários');if(document.querySelector('header .casca-back')?.getAttribute('href')!=='#mais')throw Error('Voltar da Equipe');})()`,
    );
    await capture('casca-equipe');
    await evaluate("location.hash='#ajustes'");
    await wait(
      "!document.getElementById('visaoAjustes').hidden && !!document.querySelector('#visaoAjustes [data-count=\"backup\"]')",
    );
    await evaluate(
      "(()=>{const titles=[...document.querySelectorAll('#visaoAjustes .casca-tile b')].map(b=>b.textContent).join();if(titles!=='Suporte,Backup,Painéis')throw Error('Ajustes: '+titles);if(document.querySelector('#visaoAjustes .casca-legal h2')?.textContent!=='Privacidade e termos'||document.querySelectorAll('#visaoAjustes .casca-legal-links a').length!==6)throw Error('Ajustes sem Privacidade e termos');document.querySelector('#visaoAjustes .casca-tile[data-tab=\"suporte\"]').click();})()",
    );
    await wait("!document.getElementById('visaoSuporte').hidden && location.hash==='#suporte'");
    await evaluate("location.hash='#ajustes'");
    await wait("!document.getElementById('visaoAjustes').hidden");
    await capture('casca-ajustes');
    // Cartão Painéis de Ajustes (P4): abre os painéis por processo numa janela.
    await evaluate("document.querySelector('#visaoAjustes [data-paineis]').click()");
    await wait(
      "document.getElementById('paineisDialog')?.open && document.querySelectorAll('#paineisDialog .gx-kpi').length===4",
    );
    await capture('paineis-ajustes');
    await evaluate("document.querySelector('#paineisDialog .gx-head .gx-x').click()");
    await wait("!document.getElementById('paineisDialog').open");
    // Processos: o título vira o seletor de processo, como no protótipo.
    await evaluate("location.hash='#cards'");
    await wait(
      "!document.getElementById('visaoOS').hidden && !!document.querySelector('.casca-pipesel')",
    );
    await tap('.casca-pipesel');
    await wait(
      "!document.getElementById('cascaPipeMenu').hidden && document.activeElement===document.querySelector('#cascaPipeMenu a')",
    );
    await evaluate(
      "(()=>{const names=[...document.querySelectorAll('#cascaPipeMenu a')].map(a=>a.textContent).join();if(names!=='Solicitação de serviço,Chamados,Vistorias,Quebras,Feedbacks')throw Error('Seletor de processo: '+names);})()",
    );
    await capture('casca-seletor-processo');
    // A foto troca o tema por clique e fecha o menu; abre de novo para testar o Esc.
    await tap('.casca-pipesel');
    await press('Escape', 'Escape', 27);
    await wait(
      "document.getElementById('cascaPipeMenu').hidden && document.activeElement===document.querySelector('.casca-pipesel')",
    );
    await tap('.casca-pipesel');
    await tap('#cascaPipeMenu a[href="#quebras"]');
    await wait(
      "!document.getElementById('visaoDanos').hidden && document.querySelector('header .casca-title').textContent==='Quebras'",
    );
    // Endereço que não existe: página 404 do protótipo, sem o topo, com volta ao Início.
    await evaluate("location.hash='#nao-existe'");
    await wait(
      "!document.getElementById('visaoErro').hidden && document.querySelector('#visaoErro .code').textContent==='Erro 404'",
    );
    await evaluate(
      "if(document.querySelector('body > header').getClientRects().length||document.querySelector('#visaoErro a').getAttribute('href')!=='#inicio')throw Error('Página 404 dentro da casca')",
    );
    await capture('casca-404');
    // Sessão que cai com o painel aberto: tela "Sessão expirada" com Entrar.
    await evaluate("dispatchEvent(new Event('book:session-expired'))");
    await wait(
      "!document.getElementById('visaoErro').hidden && document.querySelector('#visaoErro .code').textContent==='Sessão expirada' && document.querySelector('#visaoErro a').getAttribute('href')==='/login.html'",
    );
    await capture('casca-sessao-expirada');
    await evaluate("location.hash='#inicio'");
    await wait("!document.getElementById('visaoInicio').hidden");
    // Avisos do protótipo: nova versão (comparando /health com a versão carregada) e sem internet.
    await evaluate(`(async () => {
      const original=window.fetch;
      window.fetch=async (url,...rest)=>String(url).includes('/health')?new Response(JSON.stringify({status:'ok',version:'nova-versao'}),{headers:{'Content-Type':'application/json'}}):original(url,...rest);
      try{await BookNavigation.showUpdate();}finally{window.fetch=original;}
    })()`);
    await wait(
      "document.getElementById('cascaToast').classList.contains('show') && document.getElementById('cascaToast').textContent.includes('Nova versão disponível') && document.getElementById('cascaToast').textContent.includes('Atualizar agora')",
    );
    await capture('aviso-nova-versao');
    await evaluate(
      "[...document.querySelectorAll('#cascaToast button')].find(b=>b.textContent==='Depois').click();if(!document.getElementById('cascaToast').hidden)throw Error('Depois não fechou o aviso')",
    );
    await evaluate("dispatchEvent(new Event('offline'))");
    await wait(
      "document.getElementById('cascaToast').classList.contains('offline') && document.getElementById('cascaToast').textContent.includes('Sem internet')",
    );
    await capture('aviso-sem-internet');
    await evaluate(
      "dispatchEvent(new Event('online'));if(!document.getElementById('cascaToast').hidden)throw Error('Aviso de internet não sumiu')",
    );
    // Notebook com janela baixa: o trilho cabe e o Início não rola de lado.
    for (const [width, height] of [
      [1366, 657],
      [1280, 560],
    ]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await evaluate(
        `(()=>{const rail=document.querySelector('.casca-rail');if(rail.scrollHeight>rail.clientHeight+1)throw Error('Trilho não cabe em ${width}x${height}');if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Rolagem lateral em ${width}x${height}');for(const n of document.querySelectorAll('.casca-rail .nl, header .casca-title, .casca-tile b, .casca-tile .cnt'))if(n.getClientRects().length&&n.scrollWidth>n.clientWidth+1)throw Error('Texto cortado em ${width}x${height}: '+n.textContent);})()`,
      );
      await capture('casca-inicio-' + width + 'x' + height);
    }
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    // Busca de telas (Ctrl K) e menu da conta (Avisos, IA, Suporte, Notas, Segurança): decisão R16.
    await evaluate("mostrarAba('chamados')");
    await press('k', 'KeyK', 75, 2);
    await wait(
      "document.querySelector('.layout-command').open && document.activeElement===document.querySelector('.layout-command input')",
    );
    await evaluate(
      "document.querySelector('.layout-command input').value='estoque';document.querySelector('.layout-command input').dispatchEvent(new Event('input'));if(document.querySelectorAll('.layout-command-results button').length!==1)throw Error('Busca de telas não filtrou');document.querySelector('.layout-command-results button').click();if(document.getElementById('visaoEstoque').hidden||document.querySelector('.layout-command').open)throw Error('Busca não navegou');mostrarAba('chamados')",
    );
    await evaluate(
      "for(const s of ['#notificationsToggle','[data-workspace-target=\"aiDialog\"]','[data-workspace-target=\"supportDialog\"]','[data-workspace-target=\"notesDialog\"]','.layout-search-button'])if(!document.querySelector('#layoutAccount '+s))throw Error('Fora do menu da conta: '+s);if([...document.querySelectorAll('#layoutAccount button')].filter(b=>b.textContent.includes('Segurança da conta')).length!==1)throw Error('Segurança da conta fora do menu')",
    );
    await tap('.layout-account-button');
    await wait(
      "document.getElementById('layoutAccount').matches(':popover-open') && document.getElementById('layoutAccount').contains(document.activeElement)",
    );
    await capture('menu-conta-desktop');
    await press('Escape', 'Escape', 27);
    await wait(
      "!document.getElementById('layoutAccount').matches(':popover-open') && document.activeElement===document.querySelector('.layout-account-button')",
    );
    await tap('.layout-account-button');
    await tap('#layoutAccount .layout-search-button');
    await wait(
      "document.querySelector('.layout-command').open && !document.getElementById('layoutAccount').matches(':popover-open')",
    );
    await evaluate("document.querySelector('.layout-command').close()");
    await evaluate(
      "if(['Reservas','Projetos','Compras'].some(name=>document.getElementById('aba'+name))||document.getElementById('onboardingHistory')||document.getElementById('routine-onboarding')||document.getElementById('flowPurchase'))throw Error('Abas ou ações removidas continuam presentes')",
    );
    // Todas as abas abrem pelo endereço do protótipo; o trilho acende o grupo e o topo mostra o nome.
    const tabs = await evaluate(
      `(async () => {const result=[];const lit={chamados:'inicio',os:'inicio',vistorias:'inicio',danos:'inicio',feedbacks:'inicio',dashboard:'inicio',chat:'chat',condominios:'bases',onboarding:'bases',estoque:'bases',financeiro:'financeiro',usuarios:'equipe',avaliacoes:'equipe',suporte:'ajustes',backup:'ajustes'};for(const tab of ['chamados','chat','os','vistorias','condominios','estoque','financeiro','dashboard','usuarios','backup','suporte','feedbacks','avaliacoes','onboarding','danos']){mostrarAba('inicio');location.hash='#'+BookNavigation.hash(tab);await new Promise(r=>setTimeout(r,30));const id=tab==='os'?'OS':tab[0].toUpperCase()+tab.slice(1);if(document.getElementById('visao'+id).hidden)throw Error(tab);if(document.querySelector('.casca-rail [aria-current="page"]')?.dataset.casca!==lit[tab])throw Error('Trilho em '+tab);if(document.querySelector('header .casca-title').textContent!==BookNavigation.titles[tab])throw Error('Topo em '+tab);result.push(tab);}return result;})()`,
    );
    for (const tab of tabs) {
      await evaluate(`mostrarAba(${JSON.stringify(tab)})`);
      await capture('aba-' + tab);
    }
    await evaluate("document.getElementById('themeToggle').click()");
    const darkContrast = [];
    for (const tab of tabs) {
      await evaluate(
        `mostrarAba(${JSON.stringify(tab)});if(document.documentElement.dataset.theme!=='dark'||getComputedStyle(document.body).backgroundColor!==getComputedStyle(document.documentElement).backgroundColor)throw Error('Tema noturno ausente')`,
      );
      const issues = await contrastAudit();
      if (issues.length) darkContrast.push({ tab, issues });
    }
    if (darkContrast.length) throw Error('Contraste noturno: ' + JSON.stringify(darkContrast));
    await evaluate("mostrarAba('dashboard');BookDecision.load(true)");
    await capture('dashboard-night');
    await evaluate(
      "document.getElementById('decisionLegacyCharts').open=true;atualizarDashboard()",
    );
    await capture('dashboard-graficos');
    await evaluate("document.getElementById('decisionLegacyCharts').open=false");
    await evaluate("document.getElementById('themeToggle').click()");
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    // Celular: menu de baixo do protótipo (Início, Chat, Bases, Mais), sem trilho.
    await evaluate("mostrarAba('inicio')");
    await evaluate(
      "(()=>{if(document.querySelector('.casca-rail').getClientRects().length)throw Error('Trilho no celular');const links=[...document.querySelectorAll('.casca-bottom a')];if(links.map(a=>a.dataset.mobileTab).join()!=='home,chat,bases,more'||links.map(a=>a.querySelector('.casca-bottom-label').textContent).join()!=='Início,Chat,Bases,Mais')throw Error('Menu de baixo diferente do protótipo');if(document.querySelector('.casca-bottom [aria-current=\"page\"]').dataset.casca!=='inicio')throw Error('Início apagado no celular');if(!document.querySelector('.layout-account-button').getClientRects().length)throw Error('Menu da conta sumiu no celular');})()",
    );
    await tap('.casca-bottom [data-mobile-tab="more"]');
    await wait(
      "!document.getElementById('visaoMais').hidden && document.querySelector('.casca-bottom [aria-current=\"page\"]').dataset.casca==='mais'",
    );
    await evaluate(
      "(()=>{const rows=[...document.querySelectorAll('#visaoMais .casca-hubrow b')].map(b=>b.textContent).join();if(rows!=='Financeiro,Equipe,Ajustes,Modo escuro,Sair')throw Error('Mais diferente do protótipo: '+rows);})()",
    );
    await capture('mais-mobile');
    await tap('#visaoMais .casca-theme-row');
    await evaluate(
      "if(document.documentElement.dataset.theme!=='dark'||document.querySelector('#visaoMais .casca-theme-row b').textContent!=='Modo claro')throw Error('Tema pelo Mais')",
    );
    await tap('#visaoMais .casca-theme-row');
    await evaluate(
      "if(document.documentElement.dataset.theme!=='light')throw Error('Tema pelo Mais (volta)')",
    );
    await tap('#visaoMais a[href="#equipe"]');
    await wait(
      "!document.getElementById('visaoEquipe').hidden && document.querySelector('.casca-bottom [aria-current=\"page\"]').dataset.casca==='mais' && document.querySelector('header .casca-back').getAttribute('href')==='#mais'",
    );
    await tap('.casca-bottom [data-mobile-tab="chat"]');
    await wait(
      "!document.getElementById('visaoChat').hidden && document.querySelector('.casca-bottom [data-mobile-tab=\"chat\"]').getAttribute('aria-current')==='page'",
    );
    await tap('.casca-bottom [data-mobile-tab="bases"]');
    await wait(
      "!document.getElementById('visaoBases').hidden && document.querySelector('.casca-bottom [data-mobile-tab=\"bases\"]').getAttribute('aria-current')==='page'",
    );
    await capture('bases-mobile');
    await tap('#visaoBases .casca-tile[data-tab="condominios"]');
    await wait(
      "!document.getElementById('visaoCondominios').hidden && document.querySelector('.casca-bottom [data-mobile-tab=\"bases\"]').getAttribute('aria-current')==='page'",
    );
    // Menu da conta no celular: o mesmo avatar do topo (Avisos, IA, Suporte, Notas, Segurança).
    await tap('.layout-account-button');
    await wait("document.getElementById('layoutAccount').matches(':popover-open')");
    await capture('minha-conta-mobile');
    await tap('#layoutAccount [data-workspace-target="aiDialog"]');
    await wait("document.getElementById('aiDialog').open");
    await evaluate("document.querySelector('#aiDialog .workspace-heading button').click()");
    // Topo, cartões e menu de baixo nas larguras de celular: sem rolagem lateral e sem texto cortado.
    for (const width of [320, 360, 390, 430]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 800,
        deviceScaleFactor: 1,
        mobile: true,
      });
      for (const screen of ['inicio', 'bases', 'mais', 'os', 'chamados']) {
        await evaluate(
          `mostrarAba('${screen}');(()=>{if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Rolagem lateral em ${width}px (${screen})');if(Math.round(document.querySelector('body > header').getBoundingClientRect().height)>53)throw Error('Topo do celular maior que o protótipo em ${width}px (${screen})');for(const node of document.querySelectorAll('body > header *, .casca-bottom a:not([hidden]), .casca-tile b, .casca-tile .cnt, .casca-hubrow b')){if(!node.getClientRects().length||node.closest('#layoutAccount, .casca-pmenu, .sync-tools'))continue;const r=node.getBoundingClientRect();if(r.width&&(r.left<-1||r.right>innerWidth+1))throw Error('Fora da tela em ${width}px (${screen}): '+node.className);if(!node.children.length&&getComputedStyle(node).clipPath==='none'&&node.scrollWidth>node.clientWidth+1)throw Error('Texto cortado em ${width}px (${screen}): '+node.textContent.trim())}})()`,
        );
        if (screen === 'inicio') await capture('casca-mobile-' + width);
      }
    }
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    for (const tab of tabs) {
      await evaluate(`mostrarAba(${JSON.stringify(tab)})`);
      await evaluate(
        `if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Rolagem horizontal na aba ${tab}');`,
      );
      await capture('aba-' + tab + '-mobile');
    }
    await evaluate("mostrarAba('condominios')");
    await capture('condominios-mobile');
    await wait(
      "document.querySelectorAll('#condominiosTabela tbody tr').length===BookCatalog.hotels.length",
    );
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await evaluate("mostrarAba('dashboard')");
    await wait(
      "document.getElementById('decisionStatus').textContent.includes('Totais de todos') && document.querySelector('#decisionContent .card p').textContent==='150'",
    );
    await evaluate(
      "if(document.getElementById('decisionLegacyCharts').open)throw Error('Gráficos antigos devem ficar complementares');document.getElementById('decisionHotel').value='Be Urban';document.getElementById('decisionHotel').dispatchEvent(new Event('change'))",
    );
    await wait("document.getElementById('decisionContent').getAttribute('aria-busy')==='false'");
    await capture('sad-desktop');
    await wait("document.getElementById('activityContent').querySelectorAll('.card').length===7");
    await evaluate(
      "document.getElementById('activityGroup').value='month';document.getElementById('activityUrgency').value='Urgente';document.querySelector('.activity-filters').requestSubmit()",
    );
    await wait("document.getElementById('activityContent').getAttribute('aria-busy')==='false'");
    await capture('analise-periodo');
    await evaluate(
      "for(const input of document.querySelectorAll('.activity-filters input,.activity-filters select')){const a=input.getBoundingClientRect(),b=input.closest('label').getBoundingClientRect();if(a.right>b.right+1||a.left<b.left-1)throw Error('Filtro ultrapassa seu espaço: '+input.id)}",
    );
    // Painéis (P4): a barra fica no topo do Painel do gestor; "Painel da equipe" mostra os quatro
    // números e os gráficos com "Ver em tabela"; o montador acrescenta e remove gráficos.
    await evaluate(
      "(()=>{const s=[...document.querySelectorAll('#paineisHost select')];if(s.length!==3)throw Error('Barra dos painéis: '+s.length);const v=s[2];v.value='equipe';v.dispatchEvent(new Event('change'))})()",
    );
    await wait(
      "document.querySelectorAll('#paineisHost .gx-kpi').length===4 && document.querySelectorAll('#paineisHost .gx-card').length===4 && document.getElementById('visaoDashboard').dataset.painel==='equipe'",
    );
    await evaluate(
      "(()=>{const k=[...document.querySelectorAll('#paineisHost .gx-kpi small')].map(n=>n.textContent).join('|');if(k!=='Abertos agora|Vencidos|Finalizados nas últimas 4 semanas|Tempo médio até finalizar')throw Error('Números: '+k);const t=[...document.querySelectorAll('#paineisHost .gx-card h2 span:first-child')].map(n=>n.textContent).join('|');if(t!=='Por fase|Abertos e finalizados por semana|Cards abertos por condomínio|Custo por quem paga')throw Error('Gráficos: '+t);if(document.querySelectorAll('#paineisHost .gx-table').length!==4)throw Error('Ver em tabela');if(document.querySelector('#visaoDashboard .decision-panel').getClientRects().length)throw Error('Conteúdo do gestor aparece no painel da equipe');})()",
    );
    await capture('paineis-desktop');
    await evaluate("document.querySelector('#paineisHost [data-gx-add]').click()");
    await wait("!!document.querySelector('.gx-builder[open]')");
    await evaluate(
      "(()=>{const f=document.querySelector('.gx-builder form');f.querySelector('[data-gt=hbar]').click();f.g.value='urgencia';f.g.dispatchEvent(new Event('change'));if(f.t.placeholder!=='Cards por urgência')throw Error('Título automático: '+f.t.placeholder);f.requestSubmit()})()",
    );
    await wait(
      "!document.querySelector('.gx-builder') && document.querySelectorAll('#paineisHost .gx-card').length===5 && !!document.querySelector('#paineisHost [data-gx-rm]')",
    );
    for (const [width, height] of [
      [1366, 657],
      [1280, 560],
      [320, 700],
      [430, 900],
    ]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: width < 760,
      });
      await evaluate(
        `(()=>{const d=document.documentElement;if(d.scrollWidth>d.clientWidth+1)throw Error('Painéis com rolagem lateral em ${width}px: '+d.scrollWidth);for(const c of document.querySelectorAll('#paineisHost .gx-card')){const r=c.getBoundingClientRect();if(r.right>innerWidth+1)throw Error('Gráfico fora da tela em ${width}px')}})()`,
      );
      if (width === 320) await capture('paineis-mobile');
    }
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await evaluate(
      "(()=>{const b=document.querySelector('#paineisHost [data-gx-rm]');window.__confirm=window.confirm;window.confirm=()=>true;b.click();})()",
    );
    await wait(
      "document.querySelectorAll('#paineisHost .gx-card').length===4 && (window.confirm=window.__confirm,true)",
    );
    if (dashboardRows.filter((d) => !d.removed).length) throw Error('Gráfico não foi removido');
    await evaluate(
      "(()=>{const v=document.querySelectorAll('#paineisHost select')[2];v.value='gestor';v.dispatchEvent(new Event('change'))})()",
    );
    await wait(
      "document.getElementById('visaoDashboard').dataset.painel==='gestor' && document.querySelector('#visaoDashboard .decision-panel').getClientRects().length>0",
    );
    await evaluate(
      "[...document.querySelectorAll('#decisionContent button')].find(b=>b.textContent==='Ver serviços vencidos').click()",
    );
    // O atalho do painel abre o quadro único da aba Cards já filtrado (não existe mais o segundo quadro).
    await wait(
      "!document.getElementById('visaoOS').hidden && document.getElementById('filtroPrazoOS').value==='late' && document.getElementById('filtroCondominioOS').value==='Be Urban' && !document.getElementById('filtrosOS').hidden && !quadroOS.carregando && quadroOS.carregado",
    );
    await evaluate("BookRoutine.openServices({},'board')");
    await wait(
      "document.getElementById('filtroPrazoOS').value==='all' && !quadroOS.carregando && quadroOS.carregado",
    );
    // Add records after the initial list loaded: status must query the server, not cached rows.
    for (const [id, status] of [
      ['903001', 'Finalizada'],
      ['903002', 'Recusada'],
    ])
      records.set('ordensServico/' + id, {
        id,
        version: 1,
        owner_id: master.id,
        data: {
          id,
          hotel: 'Be Urban',
          apartamento: '214',
          titulo: 'Filtro remoto ' + status,
          status,
          prioridade: 'Normal',
        },
      });
    // O status filtra no servidor: só a coluna escolhida é buscada e as outras ficam marcadas.
    for (const status of ['Finalizada', 'Recusada', 'Aberta', 'Em andamento', '']) {
      await evaluate(
        `document.getElementById('filtroStatusOS').value=${JSON.stringify(status)};document.getElementById('filtroStatusOS').dispatchEvent(new Event('change',{bubbles:true}))`,
      );
      await wait(
        `!quadroOS.carregando && [...document.querySelectorAll('#listaOS .kb-phase')].every(c=>(c.querySelector('.kb-empty')?.textContent==='Fora do filtro de status.')===(${JSON.stringify(status)}!=='' && c.dataset.fase!==${JSON.stringify(status)}))`,
      );
      if (['Finalizada', 'Recusada'].includes(status))
        await wait(
          `document.querySelector('#listaOS .kb-phase[data-fase=${JSON.stringify(status)}]').textContent.includes(${JSON.stringify('Filtro remoto ' + status)})`,
        );
    }
    records.delete('ordensServico/903001');
    records.delete('ordensServico/903002');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await evaluate(
      "mostrarAba('dashboard');if(document.documentElement.scrollWidth>document.documentElement.clientWidth+1)throw Error('SAD excede largura do celular')",
    );
    await capture('sad-mobile');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await evaluate('BookWorkspace.openNotes()');
    await evaluate(
      "document.getElementById('noteTitle').value='Primeira nota';document.getElementById('noteBody').value='Assunto separado';document.getElementById('notesForm').requestSubmit()",
    );
    await wait("document.querySelector('#notesDialog .workspace-status').textContent==='Salvo.'");
    await wait("!document.getElementById('noteReminder').hidden");
    await evaluate(
      "document.getElementById('reminderEnabled').checked=true;document.getElementById('reminderRepeat').value='daily';document.getElementById('reminderSave').click()",
    );
    await wait("document.getElementById('reminderStatus').textContent==='Lembrete salvo.'");
    if (reminderRows.size !== 1 || [...reminderRows.values()][0].repeat !== 'daily')
      throw Error('Lembrete diário não foi salvo');
    await evaluate(
      "document.getElementById('noteNew').click();document.getElementById('noteTitle').value='Outra nota';document.getElementById('noteBody').value='Outro assunto';document.getElementById('notesForm').requestSubmit()",
    );
    await wait("document.querySelectorAll('#notesList button').length===2");
    await evaluate(`(() => {
      const panel=document.getElementById('notesDialog'),bounds=panel.getBoundingClientRect();
      if(panel.matches(':modal'))throw Error('Painel lateral bloqueia o site');
      if(Math.abs(bounds.right-document.documentElement.clientWidth)>1||bounds.width>440)throw Error('Painel não está ancorado à direita');
      document.getElementById('abaCondominios').click();
      if(document.getElementById('visaoCondominios').hidden)throw Error('Site inacessível com painel aberto');
      document.getElementById('noteBody').value='Rascunho lateral';document.getElementById('noteBody').dispatchEvent(new Event('input',{bubbles:true}));
      panel.querySelector('[data-workspace-target="aiDialog"]').click();
      if(panel.open||!document.getElementById('aiDialog').open)throw Error('Troca de painel falhou');
      document.getElementById('aiKey').value='chave-temporaria';
      document.querySelector('#aiDialog [data-workspace-target="notesDialog"]').click();
      if(document.getElementById('aiKey').value)throw Error('Chave permaneceu ao trocar de painel');
    })()`);
    await wait(
      "document.getElementById('noteBody').value==='Rascunho lateral' && document.querySelector('#notesDialog .workspace-status').textContent==='Alterações não salvas.'",
    );
    await evaluate(
      "document.getElementById('noteBody').value='Outro assunto';document.getElementById('notesForm').requestSubmit()",
    );
    await wait("document.querySelector('#notesDialog .workspace-status').textContent==='Salvo.'");
    await capture('notas-desktop');
    await evaluate(
      "document.getElementById('notesDialog').querySelector('.workspace-heading button').click();BookWorkspace.openNotes()",
    );
    await wait("document.querySelectorAll('#notesList button').length===2");
    await evaluate(
      "document.getElementById('notesDialog').querySelector('.workspace-heading button').click();BookWorkspace.openSupport()",
    );
    await evaluate(
      "document.getElementById('supportSubject').value='Problema no sistema';document.getElementById('supportBody').value='Preciso de ajuda';document.getElementById('supportForm').requestSubmit()",
    );
    await wait(
      "document.querySelectorAll('#supportThread .mensagem-chat').length===1 && document.getElementById('supportDialog').getAttribute('aria-busy')!=='true'",
    );
    await evaluate(
      "document.getElementById('supportBody').value='Resposta do mestre';document.getElementById('supportForm').requestSubmit()",
    );
    await wait(
      "document.querySelectorAll('#supportThread .mensagem-chat').length===2 && document.getElementById('supportDialog').getAttribute('aria-busy')!=='true'",
    );
    await capture('suporte-desktop');
    await evaluate("mostrarAba('suporte')");
    await wait(
      "document.getElementById('supportOpen').textContent==='1' && !!document.querySelector('#masterSupportList select') && document.getElementById('masterSupportList').getAttribute('aria-busy')!=='true'",
    );
    // Suporte em tabela (T1 a T3): Assunto, Quem abriu, Aberto em e Situação (Em análise/Resolvido).
    await evaluate(
      "(()=>{const h=[...document.querySelectorAll('#masterSupportList th')].map(n=>n.textContent).join('|');if(h!=='Assunto|Quem abriu|Aberto em|Situação')throw Error('Tabela do suporte: '+h);const o=[...document.querySelector('#masterSupportList select').options].map(n=>n.textContent).join('|');if(o!=='Em análise|Resolvido')throw Error('Situação: '+o);if(!document.getElementById('supportNewTicket'))throw Error('Abrir chamado')})()",
    );
    await capture('suporte-tabela');
    await evaluate(
      "const supportStatus=document.querySelector('#masterSupportList select');supportStatus.value='Fechado';supportStatus.dispatchEvent(new Event('change'))",
    );
    await wait(
      "document.getElementById('supportClosed').textContent==='1' && document.getElementById('supportOpen').textContent==='0'",
    );
    await evaluate(
      "const reopenedStatus=document.querySelector('#masterSupportList select');reopenedStatus.value='Aberto';reopenedStatus.dispatchEvent(new Event('change'))",
    );
    await wait(
      "document.getElementById('supportOpen').textContent==='1' && document.getElementById('supportClosed').textContent==='0'",
    );
    await evaluate(
      "document.getElementById('supportDialog').querySelector('.workspace-heading button').click();document.querySelector('.workspace-actions button').click();document.getElementById('aiKey').value='chave-de-teste-nao-real';document.getElementById('aiPrompt').value='Ajuda para organizar uma vistoria';document.getElementById('aiForm').requestSubmit()",
    );
    await wait(
      "document.getElementById('aiThread').textContent.includes('Resposta de IA simulada')",
    );
    await capture('ia-desktop');
    await evaluate("document.getElementById('themeToggle').click()");
    const aiContrast = await contrastAudit();
    if (aiContrast.length) throw Error('Contraste no painel de IA: ' + JSON.stringify(aiContrast));
    await capture('ia-night');
    await evaluate("document.getElementById('themeToggle').click()");
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await evaluate(
      "if(document.getElementById('aiDialog').scrollWidth>document.getElementById('aiDialog').clientWidth+1)throw Error('IA excedeu largura do celular')",
    );
    await capture('ia-mobile');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await evaluate(
      "document.getElementById('aiDialog').querySelector('.workspace-heading button').click();if(document.getElementById('aiKey').value)throw Error('Chave de IA permaneceu na tela após fechar');",
    );
    await capture('condominios-desktop');
    // Feedback novo pelo formulário do quadro (Resumo, Condomínio, Apartamento, Tipo, Canal e Grau).
    await evaluate(
      "(()=>{mostrarAba('feedbacks');document.querySelector('[data-pq-create=\"feedbacks\"]').click();const f=document.querySelector('#pqFolha form');f.elements.t.value='Feedback do hóspede';f.elements.c.value='Be Urban';f.elements.c.dispatchEvent(new Event('change'));if(f.elements.a.options.length!==7)throw Error('Apartamentos do feedback');f.elements.a.value='214';f.elements.k.value='Reclamação';f.elements.o.value='Airbnb';f.elements.g.value='Crítico';f.elements.b.value='Verificar manutenção'})()",
    );
    await capture('feedback-novo');
    await evaluate(
      "(()=>{const t=new DataTransfer();t.items.add(new File([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0))],'foto.png',{type:'image/png'}));const f=document.querySelector('#pqFolha form');f.elements.f.files=t.files;f.requestSubmit();})()",
    );
    await wait(
      "!document.getElementById('pqFolha').open && document.getElementById('quadroFeedbacks').textContent.includes('Feedback do hóspede')",
    );
    if ([...feedbackRows.values()][0]?.data.categoria !== 'Reclamação')
      throw Error('Categoria do feedback não foi gravada');
    // Card de serviço a partir do card aberto do feedback.
    await evaluate(
      "[...document.querySelectorAll('#quadroFeedbacks [data-kb-open]')].find(b=>b.textContent==='Feedback do hóspede').click()",
    );
    await wait(
      "document.getElementById('pqCard')?.open && !!document.querySelector('#pqCard .pq-cmts .pq-muted')",
    );
    await evaluate(
      "[...document.querySelectorAll('#pqCard [data-pq-acao]')].find(b=>b.textContent==='Abrir card de serviço').click()",
    );
    await wait(
      "!document.getElementById('pqCard').open && document.getElementById('osDetalhesModal').style.display==='block'",
    );
    await evaluate("document.getElementById('osDetalhesModal').style.display='none'");
    const feedbackRow = [...feedbackRows.values()][0];
    if (!feedbackRow?.service_id || !feedbackRow.data.anexos[0].dados.startsWith('/api/files/'))
      throw Error('Feedback não vinculou foto e card');
    await capture('feedbacks-desktop');
    await evaluate(
      "mostrarAba('avaliacoes');document.getElementById('evaluationBody').value='Parabéns pela vistoria <img src=x onerror=alert(1)>';document.getElementById('evaluationForm').requestSubmit()",
    );
    await wait(
      "document.getElementById('evaluationThread').textContent.includes('Parabéns pela vistoria')",
    );
    await evaluate(
      "if(document.querySelector('#evaluationThread img'))throw Error('Comentário executou HTML')",
    );
    // Avaliações (A1 a A3): Mural da equipe e Planos de desenvolvimento lado a lado.
    await evaluate(
      "(()=>{const t=[...document.querySelectorAll('#visaoAvaliacoes .pn-panel > h2')].map(n=>n.textContent).join('|');if(t!=='Mural da equipe|Planos de desenvolvimento')throw Error('Avaliações: '+t);if(!document.querySelector('#evaluationThread .pn-av'))throw Error('Mural sem iniciais');if(!document.querySelector('#evaluationPlans .routine-team-plans'))throw Error('Quadro dos planos fora do painel')})()",
    );
    await capture('avaliacoes-desktop');
    notificationState = {
      chat: {
        count: 2,
        latest: { id: 'mock-chat-1', body: 'Nova mensagem do cliente', ticket: '101' },
      },
      support: { count: 1, latest: { id: 'mock-support-1', body: 'Novo chamado de suporte' } },
    };
    const reminder = [...reminderRows.values()][0];
    dueReminderQueue = [{ id: reminder.note_id, due: reminder.due_at, title: 'Lembrete de teste' }];
    await evaluate('BookNotifications.refresh()');
    await wait(
      "document.getElementById('notificationsList').textContent.includes('Lembrete de teste')",
    );
    await evaluate(
      "if(document.querySelector('.workspace-actions [data-workspace-target=\"supportDialog\"] .workspace-badge').textContent!=='1')throw Error('Badge do suporte');if(document.getElementById('chatBadge').textContent!=='2')throw Error('Badge do chat');document.getElementById('notificationsToggle').click()",
    );
    await capture('notificacoes-desktop');
    await evaluate("document.getElementById('notificationsClose').click()");
    notificationState = { chat: { count: 0 }, support: { count: 0 } };
    // Quebra nova pelo formulário do quadro: sem foto é recusada; com foto entra em Comunicação.
    await evaluate(
      "(()=>{mostrarAba('danos');document.querySelector('[data-pq-create=\"danos\"]').click();const f=document.querySelector('#pqFolha form');f.elements.t.value='Rotina danos';f.elements.q.value='1';f.elements.c.value='Be Urban';f.elements.c.dispatchEvent(new Event('change'));f.elements.a.value='214';f.elements.o.value='Vistoria';f.requestSubmit()})()",
    );
    await evaluate(
      "if(!document.getElementById('pqFolha').open||!document.querySelector('#pqFolha [data-f=\"f\"] .pq-err').textContent.includes('foto'))throw Error('Quebra sem foto foi aceita')",
    );
    await evaluate(
      "(()=>{const t=new DataTransfer();t.items.add(new File([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0))],'foto.png',{type:'image/png'}));const f=document.querySelector('#pqFolha form');f.elements.f.files=t.files;f.requestSubmit();})()",
    );
    await wait(
      "!document.getElementById('pqFolha').open && document.getElementById('quadroDanos').textContent.includes('Rotina danos · 1 un.')",
    );
    const routineCases = [
      ['desempenho', { funcionario: master.id, inicio: '2026-10-01', fim: '2026-10-28' }],
    ];
    // Quebra nova exige foto: confere o aviso, tenta salvar sem foto (deve ser recusado) e anexa um PNG.
    const damagePhotoStep =
      "if(!document.getElementById('processFilesHint').textContent.includes('Obrigatório'))throw Error('Aviso de foto obrigatória');" +
      "document.getElementById('processForm').requestSubmit();" +
      "if(!document.getElementById('processDialog').open||!document.getElementById('processStatus').textContent.includes('foto do item danificado'))throw Error('Quebra sem foto foi aceita');" +
      "const t=new DataTransfer();t.items.add(new File([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0))],'quebra.png',{type:'image/png'}));" +
      "document.getElementById('processFiles').files=t.files;document.getElementById('processFiles').dispatchEvent(new Event('change'));";
    for (const [kind, fields] of routineCases) {
      await evaluate(
        `(() => {mostrarAba(${JSON.stringify(kind === 'desempenho' ? 'avaliacoes' : kind)});${kind === 'desempenho' ? "document.querySelector('.routine-team-plans').open=true;" : ''}document.querySelector('#routine-${kind} .routine-actions .acao-principal').click();document.getElementById('processName').value=${JSON.stringify('Rotina ' + kind)};document.getElementById('processHotel').value='Be Urban';document.getElementById('processHotel').dispatchEvent(new Event('change'));document.getElementById('processApartment').value='214';document.getElementById('processDue').value='2026-11-10';document.getElementById('processAssignee').value=${JSON.stringify(master.id)};for(const [key,value]of Object.entries(${JSON.stringify(fields)}))document.getElementById('process-field-'+key).value=value;${kind === 'danos' ? damagePhotoStep : ''}document.getElementById('processForm').requestSubmit();})()`,
      );
      await wait(
        `!document.getElementById('processDialog').open && document.getElementById('processDialog').getAttribute('aria-busy')==='false' && document.getElementById('routine-${kind}-area').textContent.includes('Rotina ${kind}')`,
      );
    }
    if (processRows.size !== 2) throw Error('Novos processos não foram persistidos');
    await evaluate("mostrarAba('os');BookRoutine.openServices({})");
    await wait(
      "!quadroOS.carregando && document.getElementById('listaOS').textContent.includes('Feedback do hóspede')",
    );
    await evaluate(
      "[...document.querySelectorAll('#listaOS [data-kb-open]')].find(b=>b.textContent==='Feedback do hóspede').click()",
    );
    const originalEditTitle = await evaluate(
      "document.querySelector('#osDetalhes h2').textContent",
    );
    for (const title of [
      'Card corrigido uma vez',
      'Card corrigido duas vezes',
      originalEditTitle,
    ]) {
      await evaluate("document.getElementById('botaoEditarOS').click()");
      await wait("document.getElementById('editarCardDialog').open");
      await evaluate(
        `document.querySelector('#editarCardDialog [name=titulo]').value=${JSON.stringify(title)};document.querySelector('#editarCardDialog form').requestSubmit()`,
      );
      await wait(
        `!document.getElementById('editarCardDialog').open && document.querySelector('#osDetalhes h2').textContent===${JSON.stringify(title)}`,
      );
    }
    await evaluate("BookLabels.open(document.getElementById('fechamentoIdOS').value)");
    await wait("document.getElementById('labelsDialog').getAttribute('aria-busy')==='false'");
    await evaluate(
      "document.getElementById('labelName').value='Retorno proprietario';document.getElementById('labelColor').value='purple';document.getElementById('labelCreate').requestSubmit()",
    );
    await wait(
      "document.querySelector('#labelsChoices input') && document.getElementById('labelsDialog').getAttribute('aria-busy')==='false'",
    );
    await evaluate(
      "document.querySelector('#labelsChoices input').click();document.getElementById('labelsActions').lastElementChild.click()",
    );
    await wait(
      "!document.getElementById('labelsDialog').open && document.querySelector('#osDetalhes .label-chip')?.textContent==='Retorno proprietario'",
    );
    // Etiqueta e urgência filtram no servidor, no mesmo quadro.
    await evaluate(
      "document.getElementById('osDetalhesModal').style.display='none';const select=document.getElementById('filtroEtiquetaOS');select.value=select.options[1].value;select.dispatchEvent(new Event('change',{bubbles:true}))",
    );
    await wait(
      "!quadroOS.carregando && document.querySelectorAll('#listaOS [data-kb-open]').length===1 && document.querySelector('#listaOS .label-chip')?.textContent==='Retorno proprietario' && document.querySelector('#filtrosOSBotao .kb-badge')?.textContent==='1'",
    );
    await evaluate(
      "(() => {const select=document.getElementById('filtroUrgenciaOS');select.value='invalid';select.value='unknown';select.dispatchEvent(new Event('change',{bubbles:true}));})()",
    );
    await wait(
      "!quadroOS.carregando && document.getElementById('resumoListaOS').textContent==='Nenhum card encontrado com esses filtros.' && !document.querySelector('#listaOS [data-kb-open]')",
    );
    await evaluate(
      "(() => {const select=document.getElementById('filtroUrgenciaOS');select.value='';select.dispatchEvent(new Event('change',{bubbles:true}));})()",
    );
    await wait(
      "!quadroOS.carregando && document.querySelectorAll('#listaOS [data-kb-open]').length===1",
    );
    await evaluate(
      "(() => {const select=document.getElementById('filtroEtiquetaOS');select.value='';select.dispatchEvent(new Event('change',{bubbles:true}));})()",
    );
    await evaluate("BookRoutine.openServices({},'board')");
    const damage = [...processRows.values()].find((r) => r.kind === 'danos');
    await evaluate(`BookRoutine.openFlow('process',${JSON.stringify(damage.id)})`);
    await wait("document.getElementById('flowDialog').open");
    await wait("document.querySelector('#flowCommentBody + .dictation-button')");
    await evaluate("document.querySelector('#flowCommentBody + .dictation-button').click()");
    await wait("window.__testDictation?.lang==='pt-BR'");
    if (!dialogs.at(-1)?.startsWith('Para ditar, permita o microfone.'))
      throw Error('Aviso de privacidade do ditado ausente');
    dialogs.pop();
    await evaluate(
      "window.__testDictation.onresult({resultIndex:0,results:[Object.assign([{transcript:'Comentario por voz'}],{isFinal:true})]})",
    );
    await wait(
      "document.getElementById('flowCommentBody').value==='Comentario por voz' && document.getElementById('flowDialog').open",
    );
    await evaluate("document.querySelector('#flowCommentBody + .dictation-button').click()");
    await evaluate(
      "document.getElementById('flowCommentBody').value='Comentário da rotina <img src=x>';document.getElementById('flowComment').requestSubmit()",
    );
    await wait(
      "document.getElementById('flowHistory').textContent.includes('Comentário da rotina')",
    );
    await evaluate(
      "if(document.querySelector('#flowHistory img'))throw Error('Comentário de rotina executou HTML');document.getElementById('flowClose').click();mostrarAba('os')",
    );
    await wait(
      "!quadroOS.carregando && document.getElementById('listaOS').textContent.includes('Feedback do hóspede')",
    );
    await evaluate(
      "const columns=[...document.querySelectorAll('#listaOS .kb-ph h3')].map(h=>h.textContent);if(JSON.stringify(columns)!==JSON.stringify(['Novo','Andamento','Recusado','Finalizado']))throw Error('Colunas incorretas: '+columns)",
    );
    await capture('servicos-quadro-desktop');
    const linkedService = feedbackRow.service_id;
    await evaluate(
      "[...document.querySelectorAll('#listaOS .kb-card')].find(c=>c.textContent.includes('Feedback do hóspede')).querySelector('.kb-open').click()",
    );
    await wait(
      "document.getElementById('osDetalhesModal').style.display==='block' && document.getElementById('osDetalhes').textContent.includes('Feedback do hóspede')",
    );
    await capture('detalhes-card');
    // Migração 47 no card aberto: Apagar comentário (confirmação e linha do tempo recarregada) e as
    // caixas da Conferência gravadas no acompanhamento.
    const deleteDialogs = dialogs.length;
    await evaluate(`(async()=>{
      const pause=()=>new Promise(r=>setTimeout(r,50));
      const host=()=>document.getElementById('cardActivity');
      for(let i=0;i<100&&!host()?.querySelector('form');i++)await pause();
      const form=host().querySelector('form');form.querySelector('textarea').value='Comentário para apagar';await form.onsubmit({preventDefault(){}});
      const alvo=()=>[...host().querySelectorAll('.routine-event')].find(n=>n.textContent.includes('Comentário para apagar'));
      const botao=[...(alvo()?.querySelectorAll('button')||[])].find(b=>b.textContent==='Apagar');
      if(!botao||botao.getAttribute('aria-label')!=='Apagar comentário de Mestre')throw Error('Botão Apagar ausente no comentário');
      botao.click();
      for(let i=0;i<100&&alvo();i++)await pause();
      if(alvo())throw Error('Comentário não foi apagado');
      const apagado=[...host().querySelectorAll('.routine-event')].find(n=>n.querySelector('.workspace-hint')?.textContent==='Comentário apagado');
      if(!apagado||apagado.querySelector('button'))throw Error('Comentário apagado sem texto discreto ou com botão');
      const caixa=document.getElementById('osConferencia');
      if(!caixa||caixa.querySelector('h3').textContent!=='Conferência')throw Error('Conferência ausente no card');
      const rotulos=[...caixa.querySelectorAll('label')].map(l=>l.textContent);
      if(JSON.stringify(rotulos)!==JSON.stringify(['Serviço aprovado','Fotos anexadas','Fotos enviadas ao proprietário','Financeiro ciente']))throw Error('Rótulos da conferência: '+rotulos);
      const marca=caixa.querySelector('[data-conferencia="servicoAprovado"]');
      for(let i=0;i<100&&marca.disabled;i++)await pause();
      marca.checked=true;marca.dispatchEvent(new Event('change'));
      for(let i=0;i<100&&caixa.querySelector('[role=status]').textContent!=='Conferência salva.';i++)await pause();
      if(caixa.querySelector('[role=status]').textContent!=='Conferência salva.')throw Error('Conferência não salvou: '+caixa.querySelector('[role=status]').textContent);
      const id=document.getElementById('fechamentoIdOS').value;
      const lido=await BookAPI.request('/api/processes/flow?source=ordensServico&id='+id);
      if(lido.meta?.data?.servicoAprovado!==true||lido.meta.data.financeiroCiente!==false)throw Error('Conferência gravada errada');
    })()`);
    if (!dialogs.slice(deleteDialogs).some((m) => m.startsWith('Apagar este comentário?')))
      throw Error('Confirmação de apagar comentário ausente');
    dialogs.splice(deleteDialogs);
    await evaluate(
      "if(document.getElementById('flowDialog').open||document.getElementById('processDialog').open)throw Error('Agenda abriu formulário diferente');if(JSON.stringify([...document.getElementById('osDetalheStatus').options].map(o=>o.text))!==JSON.stringify(['Novo','Andamento','Recusado','Finalizado']))throw Error('Status diferentes no card normal');document.getElementById('botaoFinalizarOS').click();if(document.getElementById('fechamentoModal').style.display!=='block')throw Error('Agenda sem fechamento normal');document.getElementById('fechamentoModal').style.display='none'",
    );
    await evaluate(
      `(async()=>{abrirOS(${JSON.stringify(linkedService)});const old=window.prompt;window.prompt=()=> 'Serviço recusado pelo responsável';try{await alterarStatusOS(${JSON.stringify(linkedService)},'Recusada');}finally{window.prompt=old;}document.getElementById('osDetalhesModal').style.display='none';})()`,
    );
    await wait(
      "!quadroOS.carregando && document.querySelector('#listaOS .kb-phase[data-fase=\"Recusada\"]').textContent.includes('Feedback do hóspede')",
    );
    await evaluate(
      `(async()=>{await alterarStatusOS(${JSON.stringify(linkedService)},'Em andamento');document.querySelector('[data-pq-create="os"]').click();if(document.getElementById('osModal').style.display!=='block'||document.querySelectorAll('#formOS').length!==1)throw Error('Criar pela agenda não reutilizou o formulário');document.getElementById('osModal').style.display='none';})()`,
    );
    await wait(
      "!quadroOS.carregando && document.querySelector('#listaOS .kb-phase[data-fase=\"Em andamento\"]').textContent.includes('Feedback do hóspede')",
    );
    const catalogCheck = await evaluate(`(() => {
      mostrarAba('os');abrirFormularioOS();
      const hotel=document.getElementById('osHotel'),ap=document.getElementById('osApartamento');
      if(!ap.disabled)throw Error('Apartamento deve aguardar condomínio');
      for(const name of BookCatalog.hotels){
        hotel.value=name;hotel.dispatchEvent(new Event('change'));
        const actual=[...ap.options].filter(o=>o.value).map(o=>o.value);
        if(JSON.stringify(actual)!==JSON.stringify(BookCatalog.apartments[name]))throw Error('Apartamentos: '+name);
        ap.value=actual[0];
      }
      hotel.value='';hotel.dispatchEvent(new Event('change'));if(ap.value||!ap.disabled)throw Error('Seleção antiga mantida');
      abrirFormularioOS(101);if(hotel.value!=='Be Urban'||ap.value!=='214')throw Error('Card pelo chamado');
      abrirFormularioOS('','Lume Alto da Boa Vista','194A');if(ap.value!=='194A')throw Error('Card pela vistoria');
      document.getElementById('osModal').style.display='none';
      return {condominiums:BookCatalog.hotels.length,apartments:Object.values(BookCatalog.apartments).flat().length};
    })()`);
    // ---- Pacote P6 (Bases): Condomínios em tabela, "+ Condomínio", leitura, Editar e apartamento.
    const basesSize = (width, height, mobile = false) =>
      send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    // Sem rolagem lateral, sem texto cortado e nada fora da tela (tela e janela lateral).
    const basesLayout = (label) =>
      evaluate(`(()=>{
        const w=innerWidth;
        if(document.documentElement.scrollWidth>w+1)throw Error('Rolagem lateral em ${label}: '+document.documentElement.scrollWidth);
        const sel=['main .bs-tela:not([hidden]) .bs-topo > *','main .bs-tela:not([hidden]) .bs-tbl th','main .bs-tela:not([hidden]) .bs-tbl td','main .bs-tela:not([hidden]) .bs-rw .t b','main .bs-tela:not([hidden]) .bs-f > label','main .bs-tela:not([hidden]) .bs-btn','main .bs-tela:not([hidden]) .bs-panel','#bsSheet[open] .bs-dh h2','#bsSheet[open] dt','#bsSheet[open] dd','#bsSheet[open] .bs-btn','#bsSheet[open] .bs-f > label','#bsSheet[open] .bs-in'];
        for(const n of document.querySelectorAll(sel.join(','))){
          if(!n.getClientRects().length)continue;
          const r=n.getBoundingClientRect();
          if(getComputedStyle(n).display!=='inline'&&n.scrollWidth>n.clientWidth+1)throw Error('Texto cortado em ${label}: '+n.textContent.trim().slice(0,60));
          if(r.width&&(r.left<-1||r.right>w+1))throw Error('Fora da tela em ${label}: '+n.textContent.trim().slice(0,60));
        }
        if(document.querySelector('main .bs-tela:not([hidden]) .dictation-button, #bsSheet[open] .dictation-button'))throw Error('Botão de ditado nos campos das bases em ${label}');
        const s=document.getElementById('bsSheet');
        if(s?.open){const r=s.getBoundingClientRect();const c=document.documentElement.clientWidth;if((Math.abs(r.right-w)>1&&Math.abs(r.right-c)>1)||r.width>Math.min(440,w)+1)throw Error('Janela lateral fora do lugar em ${label}: '+r.right+'/'+w+'/'+c+' largura '+r.width);}
      })()`);
    const sheetFill = (values) =>
      evaluate(
        `(()=>{const f=document.querySelector('#bsSheetBody form');const v=${JSON.stringify(values)};for(const [k,x] of Object.entries(v)){const e=f.elements[k];if(e.type==='checkbox')e.checked=x;else e.value=x;e.dispatchEvent(new Event('input',{bubbles:true}));}f.requestSubmit();})()`,
      );
    await basesSize(1440, 1000);
    await evaluate("mostrarAba('condominios')");
    await wait(
      "document.querySelectorAll('#condominiosTabela tbody tr').length===BookCatalog.hotels.length && !document.getElementById('condominiosStatus').textContent",
    );
    const basesSummary = await evaluate("BookAPI.request('/api/bases/condominiums')");
    await evaluate(`(()=>{
      const heads=[...document.querySelectorAll('#condominiosTabela thead th')].map(t=>t.textContent).join('|');
      if(heads!=='Condomínio|Apartamentos|Cards abertos|Vistorias vencidas')throw Error('Colunas: '+heads);
      const linhas=[...document.querySelectorAll('#condominiosTabela tbody tr')];
      for(const r of ${JSON.stringify(basesSummary.rows)}){
        const tr=linhas.find(l=>l.dataset.key===r.hotel);if(!tr)throw Error('Linha ausente: '+r.hotel);
        const c=[...tr.cells].map(td=>td.textContent.trim()).join('|');
        if(c!==[r.hotel,r.apartments,r.openCards,r.overdueInspections].join('|'))throw Error('Linha '+r.hotel+': '+c);
        if(BookStore.apartments(r.hotel).length!==r.apartments)throw Error('Apartamentos divergem: '+r.hotel);
      }
      if(document.getElementById('condominiosNovo').hidden)throw Error('+ Condomínio escondido para o mestre');
    })()`);
    // Vencidas em vermelho e "—" sem acesso: resumo trocado só nesta conferência.
    await evaluate(`(async()=>{
      const original=BookAPI.request;
      BookAPI.request=async(url,...rest)=>url==='/api/bases/condominiums'?{cards:false,inspections:true,rows:[{hotel:'Be Urban',apartments:6,openCards:null,overdueInspections:2}]}:original(url,...rest);
      try{
        await BookCondominios.carregar();
        const tr=document.querySelector('#condominiosTabela tbody tr');
        if(tr.cells[2].textContent.trim()!=='—'||tr.cells[3].querySelector('.bs-lb.red')?.textContent!=='2')throw Error('Vencidas em vermelho ou vazio sem acesso');
      }finally{BookAPI.request=original;}
      await BookCondominios.carregar();
    })()`);
    await wait(
      "document.querySelectorAll('#condominiosTabela tbody tr').length===BookCatalog.hotels.length",
    );
    for (const [width, height] of [
      [1440, 1000],
      [1366, 657],
      [1280, 560],
    ]) {
      await basesSize(width, height);
      await basesLayout('Condomínios ' + width + 'x' + height);
      await capture('condominios-' + width + 'x' + height);
    }
    await basesSize(1440, 1000);
    await evaluate("document.getElementById('condominiosNovo').click()");
    await wait(
      "document.getElementById('bsSheet')?.open && document.getElementById('bsSheetTitle').textContent==='Novo condomínio'",
    );
    await basesLayout('Novo condomínio');
    await capture('condominios-criar');
    await sheetFill({ n: 'EMBARE' });
    await wait(
      "document.querySelector('#bsSheetBody [data-f=\"n\"] .bs-erro')?.textContent==='Esse condomínio já existe'",
    );
    await sheetFill({ n: 'Condomínio Teste Novo', a: '101, 194a' });
    await wait(
      "!document.getElementById('bsSheet').open && BookStore.apartments('Condomínio Teste Novo').length===2 && [...document.querySelectorAll('#condominiosTabela tbody tr')].some(tr=>tr.dataset.key==='Condomínio Teste Novo') && document.getElementById('bsToast').textContent.includes('Condomínio criado')",
    );
    await evaluate(
      "[...document.querySelectorAll('#condominiosTabela tbody tr')].find(tr=>tr.dataset.key==='Condomínio Teste Novo').click()",
    );
    await wait(
      "document.getElementById('bsSheetTitle').textContent==='Condomínio Teste Novo' && document.querySelectorAll('#bsCondoUnits .bs-rw').length===2",
    );
    await basesLayout('Leitura do condomínio');
    await capture('condominios-abrir');
    await evaluate("document.querySelector('#bsSheetBody [data-bs-edit]').click()");
    await wait("document.querySelector('#bsSheetBody form [name=n]')?.disabled");
    await basesLayout('Editar condomínio');
    await capture('condominios-editar');
    await sheetFill({ a: '101' });
    await wait(
      "document.querySelector('#bsSheetBody [data-f=\"a\"] .bs-erro')?.textContent==='Um dos apartamentos já está cadastrado'",
    );
    await sheetFill({ a: '102' });
    await wait(
      "BookStore.apartments('Condomínio Teste Novo').length===3 && document.querySelectorAll('#bsCondoUnits .bs-rw').length===3",
    );
    await evaluate(
      "BookBases.closeSheet();if(!document.getElementById('usuarioCondomínio Teste Novo'))throw Error('Cadastro ausente nas permissões');selecionarHotelVistoria('Condomínio Teste Novo');if(document.querySelectorAll('#areaVistorias .apartamentos-vistoria button').length!==3)throw Error('Vistorias sem novo catálogo');abrirFormularioOS('','Condomínio Teste Novo','194A');if(document.getElementById('osApartamento').value!=='194A')throw Error('Card sem apartamento novo');document.getElementById('osModal').style.display='none';mostrarAba('condominios');BookCondominios.abrir('Condomínio Teste Novo')",
    );
    await wait("document.querySelectorAll('#bsCondoUnits .bs-rw').length===3");
    await evaluate(
      "[...document.querySelectorAll('#bsCondoUnits .bs-rw')].find(r=>r.dataset.apt==='101').click()",
    );
    await wait(
      "document.getElementById('bsSheetTitle').textContent==='Condomínio Teste Novo · 101'",
    );
    await evaluate(
      "(()=>{const t=document.getElementById('bsSheetBody').textContent;for(const s of ['Bloco','Quartos','Hóspedes','Aceita pet','Fechadura eletrônica','Cadastrado em','Ativo'])if(!t.includes(s))throw Error('Falta '+s);if(/senha/i.test(t))throw Error('Senha na leitura do apartamento');})()",
    );
    await basesLayout('Leitura do apartamento');
    await capture('condominios-apartamento');
    await evaluate("document.querySelector('#bsSheetBody [data-bs-info]').click()");
    await wait("document.querySelector('#apartmentInfoDialog form')");
    await evaluate(
      "(() => {if(!document.querySelector('.apartment-info-state')?.textContent.includes('Nenhuma informação'))throw Error('Estado vazio ausente');const form=document.querySelector('#apartmentInfoDialog form');if(!form.elements.lockPassword.readOnly||form.elements.lockPassword.type!=='password'||getComputedStyle(form.elements.accessNotes).display!=='none')throw Error('Senha exposta');[...form.querySelectorAll('button')].find(b=>b.textContent==='Editar informações').click();form.elements.lockPassword.value='000123';form.elements.wifiName.value='Rede simulada';form.requestSubmit();})()",
    );
    await wait(
      "document.getElementById('apartmentInfoDialog').textContent.includes('Informações salvas.')",
    );
    await capture('apartamento-informacoes');
    await evaluate("document.getElementById('apartmentInfoDialog').close()");
    await wait("!document.querySelector('#apartmentInfoDialog input')");
    await evaluate("BookProperty.openInfo('Condomínio Teste Novo','101')");
    await wait(
      "document.querySelector('#apartmentInfoDialog [name=lockPassword]')?.value==='000123'",
    );
    await evaluate("document.getElementById('apartmentInfoDialog').close()");
    // Editar o apartamento: bloco, quartos, hóspedes, pet e fechadura (só sim ou não).
    await wait(
      "document.getElementById('bsSheet').open && document.querySelector('#bsSheetBody [data-bs-edit]')",
    );
    await evaluate("document.querySelector('#bsSheetBody [data-bs-edit]').click()");
    await wait("document.querySelector('#bsSheetBody form [name=b]')");
    await evaluate(
      "(()=>{const f=document.querySelector('#bsSheetBody form');if(!f.elements.a.disabled)throw Error('Número do apartamento editável');if(f.querySelector('input[type=password]')||/senha/i.test(f.textContent))throw Error('Campo de senha no apartamento');})()",
    );
    await basesLayout('Editar apartamento');
    await capture('condominios-apartamento-editar');
    await sheetFill({ b: 'b', q: '3', h: '6', pet: true, lock: false });
    await wait(
      "document.getElementById('bsSheetTitle').textContent==='Condomínio Teste Novo · Bloco B · 101' && !document.querySelector('#bsSheetBody form')",
    );
    await evaluate(
      "(()=>{const kv=Object.fromEntries([...document.querySelectorAll('#bsSheetBody dt')].map(d=>[d.textContent,d.nextElementSibling.textContent]));if(kv.Bloco!=='B'||kv.Quartos!=='3'||kv['Hóspedes']!=='6'||kv['Aceita pet']!=='Sim'||kv['Fechadura eletrônica']!=='Não')throw Error('Apartamento não salvou: '+JSON.stringify(kv));})()",
    );
    // Remover da operação (apartamento 102), com confirmação.
    await evaluate(
      "BookBases.openApartment('Condomínio Teste Novo','102');document.querySelector('#bsSheetBody [data-bs-remove]').click()",
    );
    await wait(
      "BookStore.apartments('Condomínio Teste Novo').length===2 && !document.getElementById('bsSheet').open",
    );
    if (!dialogs.at(-1)?.startsWith('Remover ')) throw Error('Confirmacao de remocao ausente');
    dialogs.pop();
    // Onboarding: Cadastrar apartamento e Últimos cadastrados.
    await evaluate("mostrarAba('onboarding')");
    await wait(
      "document.getElementById('onbForm') && !document.getElementById('onbStatus').textContent",
    );
    await evaluate(
      "(()=>{const t=[...document.querySelectorAll('#visaoOnboarding .bs-panel h3')].map(h=>h.textContent).join('|');if(t!=='Cadastrar apartamento|Últimos cadastrados')throw Error('Painéis: '+t);const labels=[...document.querySelectorAll('#onbForm label')].map(l=>l.textContent.replace(/\\s+/g,' ').trim()).join('|');if(labels!=='Condomínio|Número|Bloco opcional|Quartos|Hóspedes|Aceita pet|Fechadura eletrônica')throw Error('Campos: '+labels);if(document.querySelector('#onbForm input[type=password]'))throw Error('Senha no Onboarding');})()",
    );
    for (const [width, height] of [
      [1440, 1000],
      [1366, 657],
      [1280, 560],
    ]) {
      await basesSize(width, height);
      await basesLayout('Onboarding ' + width + 'x' + height);
      await capture('onboarding-' + width + 'x' + height);
    }
    await basesSize(1440, 1000);
    await evaluate(
      "(()=>{const f=document.getElementById('onbForm');f.elements.c.value='Condomínio Teste Novo';f.elements.c.dispatchEvent(new Event('change'));f.elements.n.value='101';f.requestSubmit();})()",
    );
    await wait(
      "document.querySelector('#onbForm [data-f=\"n\"] .bs-erro')?.textContent==='Esse apartamento já está cadastrado'",
    );
    await evaluate(
      "(()=>{const f=document.getElementById('onbForm');f.elements.n.value='1410';f.elements.n.dispatchEvent(new Event('input',{bubbles:true}));f.requestSubmit();})()",
    );
    await wait(
      "BookStore.apartments('Condomínio Teste Novo').includes('1410') && document.querySelector('#onbLista .bs-rw b')?.textContent==='Condomínio Teste Novo · 1410' && document.querySelector('#onbLista .bs-rw small')?.textContent==='hoje' && document.getElementById('onbForm').elements.n.value===''",
    );
    await evaluate("document.querySelector('#onbLista .bs-rw').click()");
    await wait(
      "document.getElementById('bsSheetTitle').textContent==='Condomínio Teste Novo · 1410'",
    );
    await evaluate(
      "(()=>{const kv=Object.fromEntries([...document.querySelectorAll('#bsSheetBody dt')].map(d=>[d.textContent,d.nextElementSibling.textContent]));if(kv.Quartos!=='2'||kv['Hóspedes']!=='4'||kv['Aceita pet']!=='Sim'||kv['Fechadura eletrônica']!=='Não'||kv['Cadastrado em']!==new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date()))throw Error('Cadastro do Onboarding: '+JSON.stringify(kv));})()",
    );
    await basesLayout('Leitura do Onboarding');
    await capture('onboarding-abrir');
    await evaluate("BookBases.closeSheet();mostrarAba('vistorias');BookProperty.openOverview()");
    await wait("document.querySelector('#inspectionOverviewTable tbody tr')");
    await evaluate(
      "document.getElementById('inspectionOverviewHotel').value='Condomínio Teste Novo';document.getElementById('inspectionOverviewHotel').dispatchEvent(new Event('change'))",
    );
    await wait("document.querySelectorAll('#inspectionOverviewTable tbody tr').length===3");
    await capture('vistorias-visao-geral');
    await evaluate(
      "document.getElementById('inspectionOverviewDialog').close();selecionarHotelVistoria('Condomínio Teste Novo')",
    );
    await wait("document.querySelectorAll('#areaVistorias .inspection-unit-late').length===3");
    await evaluate(
      "if(document.querySelector('#visaoVistorias .inspection-badge'))throw Error('Contador de vistoria deve estar removido')",
    );
    dialogs.pop();
    // Remover o condomínio inteiro da operação, pelo Editar do condomínio.
    await evaluate("mostrarAba('condominios');BookCondominios.editar('Condomínio Teste Novo')");
    await wait("document.querySelector('#bsSheetBody [data-bs-remove]')");
    await evaluate("document.querySelector('#bsSheetBody [data-bs-remove]').click()");
    await wait(
      "!BookCatalog.hotels.includes('Condomínio Teste Novo') && !document.getElementById('bsSheet').open",
    );
    if (!dialogs.at(-1)?.startsWith('Remover ')) throw Error('Confirmacao de remocao ausente');
    dialogs.pop();
    await evaluate(`(async()=>{
      mostrarAba('os');abrirFormularioOS('','Be Urban','214');
      document.getElementById('osTitulo').value='Card de teste';document.getElementById('osDescricao').value='Teste de fluxo';
      document.getElementById('osResponsavel').value='master@example.com';
      document.getElementById('osPrioridade').value='Urgente';
      await salvarOS({preventDefault(){}});
      const order=JSON.parse(BookStore.getItem('ordensServico'))[0];if(!order||order.apartamento!=='214')throw Error('Salvar card');
      window.testOrderId=order.id;
      await alterarStatusOS(order.id,'Em andamento');abrirOS(order.id);
      const schedule=document.querySelector('#cardActivity details form');if(!schedule)throw Error('Remarcação ausente');schedule.querySelector('input').value='2099-01-01';schedule.querySelector('textarea').value='Aguardando disponibilidade do apartamento';const originalRefresh=BookStore.refresh;BookStore.refresh=async()=>{};try{await schedule.onsubmit({preventDefault(){}});}finally{BookStore.refresh=originalRefresh;}
      const updated=JSON.parse(BookStore.getItem('ordensServico')).find(r=>r.id===order.id);if(updated.vencimento!=='2099-01-01'||!document.querySelector('#osDetalhes .deadline-future'))throw Error('Prazo do card não foi atualizado');
      const activity=await BookAPI.request('/api/processes/flow?source=ordensServico&id='+order.id);if(!activity.events.some(e=>e.body==='Aguardando disponibilidade do apartamento'))throw Error('Comentário da remarcação não foi preservado');
      abrirFechamentoOS(order.id);
      document.getElementById('fechamentoTerceiro').value='Não';document.getElementById('fechamentoTipoMaterial').value='Nenhum';atualizarCamposMaterial();
      document.getElementById('fechamentoValorServico').value='12.34';document.getElementById('fechamentoResponsavelPagamento').value='Book Santos';
      document.getElementById('fechamentoExecutadoPor').value='master@example.com';document.getElementById('fechamentoExecutor').value='Manutenção interna';atualizarCustoTotal();
      document.getElementById('fechamentoData').value='2026-11-02';
      await salvarRascunhoFechamentoOS();
      let savedOrder=JSON.parse(BookStore.getItem('ordensServico')).find(r=>r.id===order.id);if(savedOrder.vencimento!=='2026-11-02'||savedOrder.fechamento.data!=='2026-11-02'||!document.getElementById('osDetalhes').textContent.includes('02/11/2026'))throw Error('Salvar informações não sincronizou fechamento e vencimento');
      abrirFechamentoOS(order.id);document.getElementById('fechamentoData').value='2026-11-03';await salvarFechamentoOS({preventDefault(){}});
      savedOrder=JSON.parse(BookStore.getItem('ordensServico')).find(r=>r.id===order.id);if(savedOrder.vencimento!=='2026-11-03'||savedOrder.fechamento.data!=='2026-11-03'||!document.querySelector('#osDetalhes .deadline-done'))throw Error('Finalizar não sincronizou fechamento e vencimento');
      const saved=JSON.parse(BookStore.getItem('ordensServico'))[0];if(saved.status!=='Finalizada'||saved.fechamento.custoTotal!==12.34)throw Error('Finalizar card');
      const originalPrompt=window.prompt;window.prompt=()=> 'Corrigir os dados de teste';
      try{await alterarStatusOS(order.id,'Em andamento');}finally{window.prompt=originalPrompt;}
      const reopened=JSON.parse(BookStore.getItem('ordensServico'))[0];if(reopened.status!=='Em andamento'||reopened.fechamento.custoTotal!==12.34)throw Error('Reabrir card preservando fechamento');
      abrirOS(order.id);abrirFechamentoOS(order.id);await salvarFechamentoOS({preventDefault(){}});
      document.getElementById('osDetalhesModal').style.display='none';
      mostrarAba('vistorias');selecionarHotelVistoria('Lume Alto da Boa Vista');selecionarApartamentoVistoria('194A');await abrirFormularioVistoria();
      const inspectors=document.getElementById('vistoriaResponsavel');
      if(inspectors.tagName!=='SELECT'||!inspectors.querySelector('option[value="master@example.com"]')||[...inspectors.options].some(option=>option.value==='cliente@example.com'))throw Error('Lista de administradores da vistoria');
      inspectors.value='master@example.com';document.getElementById('vistoriaTipo').value='Completa';renderizarChecklistVistoria();
      if(!document.querySelector('select[data-grupo="Banheiro"][data-item="Secador de cabelo"]')||!document.querySelector('select[data-grupo="Sacada"][data-item="Rede de proteção"]'))throw Error('Checklist completo de banheiro e sacada');
      document.getElementById('vistoriaTipo').value='Simplificada';renderizarChecklistVistoria();
      if(document.querySelectorAll('#gruposVistoria select').length!==21||!document.querySelector('select[data-grupo="Eletrônicos"][data-item="Secador de cabelo"]')||document.querySelector('select[data-grupo="Sacada"]'))throw Error('Checklist simplificado igual ao do Pipefy');
      const canvas=document.createElement('canvas');canvas.width=2;canvas.height=2;const photo=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      const selection=new DataTransfer();selection.items.add(new File([photo],'remover.png',{type:'image/png'}));selection.items.add(new File([photo],'vistoria.png',{type:'image/png'}));document.getElementById('vistoriaFotos').files=selection.files;
      document.getElementById('vistoriaFotos').dispatchEvent(new Event('change'));
      const fileList=document.getElementById('vistoriaFotos').closest('label').nextElementSibling;
      if(fileList.querySelectorAll('.attachment-row').length!==2)throw Error('Lista de arquivos selecionados');
      fileList.querySelector('.attachment-remove').click();
      if(document.getElementById('vistoriaFotos').files.length!==1||document.getElementById('vistoriaFotos').files[0].name!=='vistoria.png'||fileList.querySelectorAll('.attachment-row').length!==1)throw Error('Remover arquivo antes do envio');
      document.querySelectorAll('#gruposVistoria select').forEach(s=>s.value='Em ordem');
      const originalRequest=BookAPI.request;let release;
      BookAPI.request=async (...args)=>{if(args[0]==='/api/data'&&args[1]?.method==='POST')await new Promise(resolve=>{release=resolve;});return originalRequest(...args);};
      const saving=salvarVistoria({preventDefault(){}});
      try {
        for(let i=0;i<200&&!release;i++)await new Promise(resolve=>setTimeout(resolve,10));
        if(!release||fileList.dataset.sending!=='true'||fileList.querySelector('progress').hidden||!fileList.querySelector('button').disabled)throw Error('Indicador de envio de anexos');
      } finally { if(release)release(); BookAPI.request=originalRequest; }
      await saving;
      const inspection=JSON.parse(BookStore.getItem('vistorias'))[0];if(inspection.fotos.length!==1||inspection.fotos[0].nome!=='vistoria.png'||inspection.tipo!=='Simplificada'||inspection.checklist['Eletrônicos']?.['Secador de cabelo']!=='Em ordem'||inspection.checklist.Sacada||inspection.responsavel!=='Mestre'||inspection.responsavelLogin!=='master@example.com'||inspection.apartamento!=='194A'||!inspection.fotos[0].dados.startsWith('/api/files/'))throw Error('Salvar vistoria com foto, ambientes e administrador');
      mostrarAba('dashboard');atualizarDashboard();
    })()`);

    await evaluate(
      "mostrarAba('vistorias');selecionarHotelVistoria('Lume Alto da Boa Vista');selecionarApartamentoVistoria('194A');BookProperty.refreshInspections()",
    );
    await wait(
      "document.querySelector('#detalheApartamentoVistoria .inspection-last-date')?.textContent.includes(BookPeriods.today().split('-').reverse().join('/'))",
    );
    await wait(
      "document.querySelector('#detalheApartamentoVistoria .inspection-next-date')?.textContent.includes(BookProcesses.nextInspection(BookPeriods.today()).split('-').reverse().join('/'))",
    );
    await capture('apartamento-ultima-proxima');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await capture('apartamento-ultima-proxima-mobile');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    // ---- Pacote P6 (Bases): Estoque em tabela, "+ Material", leitura, Editar e Apagar.
    const stockRows = () =>
      evaluate(
        "[...document.querySelectorAll('#estoqueTabela tbody tr')].map(tr=>[...tr.cells].map(td=>td.textContent.replace(/\\u00a0/g,' ').trim()).join('|'))",
      );
    await evaluate("mostrarAba('estoque')");
    await wait("document.querySelector('#estoqueTabela .bs-vazio')");
    await evaluate("document.getElementById('estoqueNovo').click()");
    await wait("document.getElementById('bsSheetTitle')?.textContent==='Novo material'");
    await evaluate(
      "(()=>{const l=[...document.querySelectorAll('#bsSheetBody form .bs-f > label')].map(l=>l.textContent.replace(/\\s+/g,' ').trim()).join('|');if(l!=='Material|Quantidade|Mínimo|Preço opcional')throw Error('Campos do material: '+l);})()",
    );
    await basesLayout('Novo material');
    await capture('estoque-criar');
    await evaluate("document.querySelector('#bsSheetBody form').requestSubmit()");
    await wait("document.querySelectorAll('#bsSheetBody .bs-ruim').length===3");
    await sheetFill({ n: 'Lâmpada LED 9W', q: '3', m: '10', p: '12,90' });
    await wait(
      "!document.getElementById('bsSheet').open && JSON.parse(BookStore.getItem('estoqueBookSantos')).itens.length===1 && !BookStore.pending",
    );
    await evaluate(
      "(()=>{const i=JSON.parse(BookStore.getItem('estoqueBookSantos')).itens[0];if(i.nome!=='Lâmpada LED 9W'||i.quantidade!==3||i.minimo!==10||Number(i.valor)!==12.9)throw Error('Material salvo: '+JSON.stringify(i));})()",
    );
    await evaluate("document.getElementById('estoqueNovo').click()");
    await wait("document.getElementById('bsSheetTitle')?.textContent==='Novo material'");
    await sheetFill({ n: 'Copo de vidro', q: '24', m: '12', p: '8' });
    await wait(
      "!document.getElementById('bsSheet').open && JSON.parse(BookStore.getItem('estoqueBookSantos')).itens.length===2 && !BookStore.pending",
    );
    let stock = await stockRows();
    if (
      JSON.stringify(stock) !==
      JSON.stringify(['Copo de vidro|24|12|R$ 8,00|OK', 'Lâmpada LED 9W|3|10|R$ 12,90|Repor'])
    )
      throw Error('Tabela do estoque: ' + JSON.stringify(stock));
    await evaluate(
      "(()=>{const h=[...document.querySelectorAll('#estoqueTabela thead th')].map(t=>t.textContent).join('|');if(h!=='Material|Quantidade|Mínimo|Preço|Situação')throw Error('Colunas: '+h);if(document.querySelector('#visaoEstoque [data-on-click^=\"adicionarColuna\"]')||/\\+ Coluna/.test(document.getElementById('visaoEstoque').textContent))throw Error('+ Coluna continua na tela');})()",
    );
    for (const [width, height] of [
      [1440, 1000],
      [1366, 657],
      [1280, 560],
    ]) {
      await basesSize(width, height);
      await basesLayout('Estoque ' + width + 'x' + height);
      await capture('estoque-' + width + 'x' + height);
    }
    await basesSize(1440, 1000);
    await evaluate(
      "[...document.querySelectorAll('#estoqueTabela tbody tr')].find(tr=>tr.cells[0].textContent==='Lâmpada LED 9W').click()",
    );
    await wait("document.getElementById('bsSheetTitle').textContent==='Lâmpada LED 9W'");
    await basesLayout('Leitura do material');
    await capture('estoque-abrir');
    await evaluate("document.querySelector('#bsSheetBody [data-bs-edit]').click()");
    await wait("document.querySelector('#bsSheetBody form [name=q]')");
    await capture('estoque-editar');
    // Regra atual (decisão R17): repor quando a quantidade é menor ou igual ao mínimo.
    await sheetFill({ q: '10' });
    await wait("!document.querySelector('#bsSheetBody form') && !BookStore.pending");
    stock = await stockRows();
    if (!stock.includes('Lâmpada LED 9W|10|10|R$ 12,90|Repor'))
      throw Error('Igual ao mínimo deve pedir reposição: ' + JSON.stringify(stock));
    await evaluate("document.querySelector('#bsSheetBody [data-bs-edit]').click()");
    await wait("document.querySelector('#bsSheetBody form [name=q]')");
    await sheetFill({ q: '11' });
    await wait("!document.querySelector('#bsSheetBody form') && !BookStore.pending");
    stock = await stockRows();
    if (!stock.includes('Lâmpada LED 9W|11|10|R$ 12,90|OK'))
      throw Error('Acima do mínimo deve ficar OK: ' + JSON.stringify(stock));
    // Apagar material pelo Editar, com confirmação.
    await evaluate(
      "BookBases.closeSheet();[...document.querySelectorAll('#estoqueTabela tbody tr')].find(tr=>tr.cells[0].textContent==='Copo de vidro').click();document.querySelector('#bsSheetBody [data-bs-edit]').click();document.querySelector('#bsSheetBody [data-bs-remove]').click()",
    );
    await wait(
      "JSON.parse(BookStore.getItem('estoqueBookSantos')).itens.length===1 && !document.getElementById('bsSheet').open && !BookStore.pending",
    );
    if (dialogs.pop() !== 'Apagar este material do estoque?')
      throw Error('Confirmação de apagar material ausente');
    // Celular: tabela vira cartões, janela lateral ocupa a tela, sem rolagem lateral.
    for (const width of [320, 360, 390, 430]) {
      await basesSize(width, 800, true);
      for (const tela of ['condominios', 'onboarding', 'estoque']) {
        await evaluate(`mostrarAba('${tela}')`);
        if (tela === 'condominios')
          await wait(
            "document.querySelectorAll('#condominiosTabela tbody tr').length===BookCatalog.hotels.length",
          );
        if (tela === 'onboarding') await wait("document.getElementById('onbForm')");
        await basesLayout(tela + ' ' + width + 'px');
        if (width === 320 || width === 390) await capture(tela + '-mobile-' + width);
      }
      await evaluate(
        "mostrarAba('condominios');[...document.querySelectorAll('#condominiosTabela tbody tr')].find(tr=>tr.dataset.key==='Be Urban').click()",
      );
      await wait("document.querySelectorAll('#bsCondoUnits .bs-rw').length===6");
      await basesLayout('Leitura do condomínio ' + width + 'px');
      if (width === 320 || width === 390) await capture('condominios-abrir-mobile-' + width);
      await evaluate("document.getElementById('condominiosNovo').click()");
      await wait("document.getElementById('bsSheetTitle').textContent==='Novo condomínio'");
      await basesLayout('Novo condomínio ' + width + 'px');
      if (width === 390) await capture('condominios-criar-mobile-' + width);
      await evaluate(
        "BookBases.closeSheet();mostrarAba('estoque');document.querySelector('#estoqueTabela tbody tr').click();document.querySelector('#bsSheetBody [data-bs-edit]').click()",
      );
      await wait("document.querySelector('#bsSheetBody form [name=q]')");
      await basesLayout('Editar material ' + width + 'px');
      if (width === 390) await capture('estoque-editar-mobile-' + width);
      await evaluate('BookBases.closeSheet()');
    }
    await basesSize(1440, 1000);
    await evaluate('BookFinance.load()');
    await evaluate("mostrarAba('os')");
    await wait('!quadroOS.carregando && quadroOS.carregado');
    await capture('cards-finalizados');
    await evaluate('abrirOS(window.testOrderId)');
    await wait("!!document.querySelector('#cardActivity form textarea')");
    await evaluate(
      "document.querySelector('#cardActivity form textarea').value='Comentário no card <img src=x>';document.querySelector('#cardActivity form').requestSubmit()",
    );
    await wait(
      "document.getElementById('cardActivity').textContent.includes('Comentário no card <img src=x>') && !document.querySelector('#cardActivity button[type=submit]').disabled",
    );
    await evaluate(
      "if(document.querySelector('#cardActivity img'))throw Error('Comentário executou HTML');document.querySelector('#cardActivity form textarea').value='Segunda informação preservada';document.querySelector('#cardActivity form').requestSubmit()",
    );
    await wait(
      "document.getElementById('cardActivity').textContent.includes('Segunda informação preservada') && document.getElementById('cardActivity').textContent.includes('Comentário no card <img src=x>')",
    );
    await capture('card-comentarios');
    // Etapa 3: quadro por fase e card aberto em janela central. Confere pelo teclado, em janela
    // baixa de notebook (onde o teste antigo de 1440x1000 não via nada) e nas larguras de celular.
    await evaluate(
      "document.getElementById('osDetalhesModal').style.display='none';mostrarAba('os')",
    );
    await wait(
      "!quadroOS.carregando && document.querySelectorAll('#listaOS .kb-phase').length===4 && [...document.querySelectorAll('#listaOS .kb-open')].some(b=>b.textContent==='Card de teste')",
    );
    await evaluate(`(() => {
      const names=[...document.querySelectorAll('#listaOS .kb-ph h3')].map(h=>h.textContent);
      if(JSON.stringify(names)!==JSON.stringify(['Novo','Andamento','Recusado','Finalizado']))throw Error('Fases do quadro: '+names);
      for(const col of document.querySelectorAll('#listaOS .kb-phase')){
        const cards=col.querySelectorAll('.kb-card');
        if(Number(col.querySelector('.kb-ph span').textContent)!==cards.length)throw Error('Contador da fase '+col.dataset.fase);
        if(getComputedStyle(col.querySelector('.kb-ph')).borderBottomWidth!=='3px')throw Error('Faixa de cor da fase');
        for(const card of cards)if(card.dataset.status!==col.dataset.fase)throw Error('Card na fase errada');
      }
      const card=[...document.querySelectorAll('#listaOS .kb-card')].find(c=>c.textContent.includes('Card de teste'));
      if(!card.querySelector('.kb-apt').textContent.includes('Be Urban')||!card.querySelector('.kb-av')||!card.querySelector('.kb-urg')||getComputedStyle(card).borderLeftWidth!=='4px')throw Error('Cartão fora do padrão do protótipo');
      if(!card.querySelector('.kb-move select'))throw Error('Mudança de fase pelo cartão sumiu');
      if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Quadro com rolagem lateral');
    })()`);
    await capture('quadro-cards');
    // Quadro único: sem o segundo quadro, busca no servidor, Lista/Agenda e arrastar entre fases
    // com as mesmas regras do seletor de status (motivo, fluxo de finalizar, reabertura e recusa).
    const cardIn = (id, status) =>
      `!arrastoOS && !quadroOS.carregando && !quadroOS.otimista && !!document.querySelector('#listaOS .kb-phase[data-fase="${status}"] .kb-card[data-id="${id}"]')`;
    const dragCard = async (id, status, release = true) => {
      const from = await evaluate(
        `(()=>{const c=document.querySelector('#listaOS .kb-card[data-id="${id}"]');c.scrollIntoView({block:'center'});const r=c.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+18};})()`,
      );
      const to = await evaluate(
        `(()=>{const r=document.querySelector('#listaOS .kb-phase[data-fase="${status}"]').getBoundingClientRect();return {x:r.left+r.width/2,y:Math.min(r.top+70,innerHeight-80)};})()`,
      );
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...from });
      await send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        ...from,
        button: 'left',
        buttons: 1,
        clickCount: 1,
      });
      for (let i = 1; i <= 10; i++) {
        await send('Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x: from.x + ((to.x - from.x) * i) / 10,
          y: from.y + ((to.y - from.y) * i) / 10,
          button: 'left',
          buttons: 1,
        });
        await delay(16);
      }
      if (release)
        await send('Input.dispatchMouseEvent', {
          type: 'mouseReleased',
          ...to,
          button: 'left',
          buttons: 0,
          clickCount: 1,
        });
      return to;
    };
    // A troca de tema da foto tem transições quando o movimento está liberado; a foto sai sem elas.
    const captureStill = async (name) => {
      await send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });
      await capture(name);
      await send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
      });
    };
    // Equipe (P7): Usuários e Setores em tabela, como no protótipo, com o painel lateral,
    // pausa de conta, criar setor, condomínios e pôr ou tirar pessoas.
    const equipeTelas = async () => {
      const size = (width, height, mobile = false) =>
        send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
      const rowsText = (host) =>
        `[...document.querySelectorAll('${host} tbody tr')].map(r=>[...r.cells].map(c=>c.textContent.replace(/\\s+/g,' ').trim()).join('|'))`;
      const noOverflow = (host, label) =>
        evaluate(
          `(()=>{if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Rolagem lateral em ${label} '+innerWidth);for(const n of document.querySelectorAll('${host} .eq-topo > *, ${host} td, ${host} th')){if(n.scrollWidth>n.clientWidth+1&&getComputedStyle(n).display!=='flex')throw Error('Texto cortado em ${label}: '+n.textContent)}for(const n of document.querySelectorAll('${host} td')){const r=n.getBoundingClientRect();if(r.width&&(r.left<-1||r.right>innerWidth+1))throw Error('Fora da tela em ${label} '+innerWidth)}})()`,
        );
      const popDialog = (start) => {
        const text = dialogs.pop();
        if (!text || !text.startsWith(start))
          throw Error('Confirmação esperada: ' + start + ' / ' + text);
      };
      await size(1440, 1000);
      // ---------- Usuários ----------
      await evaluate("mostrarAba('usuarios')");
      await wait("document.querySelectorAll('#listaUsuarios tbody tr').length === 2");
      await evaluate(`(()=>{
        const heads=[...document.querySelectorAll('#listaUsuarios thead th')].map(t=>t.textContent).join('|');
        if(heads!=='Nome|Perfil|Condomínios|Telas|Situação')throw Error('Colunas: '+heads);
        const rows=${rowsText('#listaUsuarios')};
        if(rows[0]!=='Mestre|Mestre|Todos|12|Ativo')throw Error('Mestre: '+rows[0]);
        if(rows[1]!=='Pessoa teste|Administrador|Unique Residence|Vistorias|Ativo')throw Error('Pessoa: '+rows[1]);
      })()`);
      for (const [width, height] of [
        [1440, 1000],
        [1366, 657],
        [1280, 560],
      ]) {
        await size(width, height);
        await noOverflow('#visaoUsuarios', 'usuários');
        await capture('usuarios-' + width + 'x' + height);
      }
      await size(1440, 1000);
      // Clicar na linha: leitura, depois pausar e reativar.
      await evaluate("document.querySelectorAll('#listaUsuarios tbody tr')[1].click()");
      await wait(
        "document.querySelector('dialog.eq-drawer')?.open && document.getElementById('eqTitle').textContent==='Pessoa teste' && document.querySelector('.eq-kv').textContent.includes('pessoa@example.com')",
      );
      await capture('usuarios-leitura');
      await evaluate("document.getElementById('usuarioPausar').click()");
      await wait(
        "document.getElementById('eqLbls').textContent==='Pausado' && document.querySelectorAll('#listaUsuarios tbody tr')[1].cells[4].textContent==='Pausado'",
      );
      popDialog('Pausar a conta de Pessoa teste?');
      if (!users[1].paused_at) throw Error('Pausa não chegou ao servidor');
      await capture('usuarios-pausado');
      await evaluate("document.getElementById('usuarioPausar').click()");
      await wait("document.getElementById('eqLbls').textContent==='Ativo'");
      popDialog('Reativar a conta de Pessoa teste?');
      if (users[1].paused_at) throw Error('Reativação não chegou ao servidor');
      // Editar abre o formulário real (agora como painel lateral).
      await evaluate("document.getElementById('usuarioEditar').click()");
      await wait(
        "!document.querySelector('dialog.eq-drawer').open && document.getElementById('usuarioModal').style.display==='block' && document.getElementById('usuarioTitulo').textContent==='Editar usuário e permissões'",
      );
      await capture('usuarios-editar');
      await evaluate('BookUsers.close()');
      // O mestre é conta protegida: sem Editar nem Pausar.
      await evaluate("document.querySelectorAll('#listaUsuarios tbody tr')[0].click()");
      await wait(
        "document.querySelector('dialog.eq-drawer').open && document.getElementById('eqLbls').textContent==='Conta protegida' && !document.getElementById('usuarioPausar')",
      );
      await evaluate('BookTeamSheet.close()');
      // ---------- Setores ----------
      await evaluate("document.getElementById('abaSetores').click()");
      await wait(
        "!document.getElementById('visaoSetores').hidden && document.querySelectorAll('#listaSetores tbody tr').length === 5",
      );
      await evaluate(`(()=>{
        // Na casca nova, Setores fica dentro de Equipe: o item Equipe do trilho fica aceso.
        if(!document.querySelector('[data-casca="equipe"][aria-current="page"]'))throw Error('Trilho não marca Equipe em Setores');
        const heads=[...document.querySelectorAll('#listaSetores thead th')].map(t=>t.textContent).join('|');
        if(heads!=='Setor|Tipo|Contas|Condomínios')throw Error('Colunas: '+heads);
        const rows=${rowsText('#listaSetores')};
        const want=['Administrativo|Equipe|RafaelAndré|Todos','Supervisão|Equipe|Liliana|Todos','Manutenção|Equipe|Ninguém ainda|Lume Alto da Boa Vista, Unique Residence, Unlimited','Governança Unlimited|Terceiro|Governança Unlimited|Unlimited','Central de reservas|Terceiro|Central de reservas · pausada|Todos'];
        if(JSON.stringify(rows)!==JSON.stringify(want))throw Error('Setores: '+JSON.stringify(rows));
        if(!document.querySelector('#visaoSetores .eq-nota svg'))throw Error('Ícone do aviso');
      })()`);
      for (const [width, height] of [
        [1440, 1000],
        [1366, 657],
        [1280, 560],
      ]) {
        await size(width, height);
        await noOverflow('#visaoSetores', 'setores');
        await capture('setores-' + width + 'x' + height);
      }
      await size(1440, 1000);
      // "+ Setor": o formulário curto do protótipo, com as conferências dele.
      await evaluate("document.getElementById('novoSetor').click()");
      await wait(
        "document.querySelector('dialog.eq-drawer').open && document.getElementById('eqTitle').textContent==='Novo setor' && document.activeElement===document.querySelector('#setorNovoForm input')",
      );
      await capture('setores-novo');
      const submitNew = (name, tipo, condo) =>
        evaluate(
          `(()=>{const f=document.getElementById('setorNovoForm');f.n.value=${JSON.stringify(name)};f.t.value=${JSON.stringify(tipo)};f.c.value=${JSON.stringify(condo)};f.requestSubmit();return f.querySelector('.eq-err').textContent})()`,
        );
      if ((await submitNew('', 'equipe', '')) !== 'Dê um nome ao setor') throw Error('Nome vazio');
      if ((await submitNew('administrativo', 'equipe', '')) !== 'Já existe um setor com esse nome')
        throw Error('Nome repetido');
      if (!(await submitNew('Governança Lume', 'terceiro', '')).startsWith('Setor de terceiro'))
        throw Error('Terceiro sem condomínio');
      const before = sectorWrites.length;
      await submitNew('Governança Lume', 'terceiro', 'Lume Alto da Boa Vista');
      await wait(
        "!document.querySelector('dialog.eq-drawer').open && document.querySelectorAll('#listaSetores tbody tr').length === 6 && document.getElementById('setoresStatus').textContent.includes('Governança Lume')",
      );
      const created = sectorWrites[before];
      if (
        sectorWrites.length !== before + 1 ||
        created.kind !== 'governanca' ||
        created.version !== 0 ||
        JSON.stringify(created.hotels) !== '["Lume Alto da Boa Vista"]'
      )
        throw Error('Criação do setor: ' + JSON.stringify(created));
      // Abrir Manutenção: tirar um condomínio, pôr e tirar uma pessoa.
      await evaluate(
        "[...document.querySelectorAll('#listaSetores tbody tr')].find(r=>r.textContent.startsWith('Manutenção')).click()",
      );
      await wait(
        "document.querySelector('dialog.eq-drawer').open && document.getElementById('eqTitle').textContent==='Manutenção' && document.querySelectorAll('.eq-condos input:checked').length===3",
      );
      await capture('setores-detalhe');
      await evaluate(
        "document.querySelector('.eq-condos input[value=\"Unique Residence\"]').click();document.getElementById('setorForm').requestSubmit()",
      );
      await wait("document.getElementById('setorErro')?.textContent==='Setor salvo.'");
      const savedSector = sectorWrites.at(-1);
      if (
        savedSector.version !== 1 ||
        JSON.stringify(savedSector.hotels) !== '["Lume Alto da Boa Vista","Unlimited"]'
      )
        throw Error('Condomínios do setor: ' + JSON.stringify(savedSector));
      await evaluate(
        "const s=document.getElementById('setorPessoa');s.value=[...s.options].find(o=>o.textContent.startsWith('André')).value;document.getElementById('setorPor').click()",
      );
      await wait(
        "document.getElementById('setorErro')?.textContent==='Conta posta no setor.' && document.querySelector('.eq-membros').textContent.includes('André')",
      );
      if (!sectorRows.find((s) => s.name === 'Manutenção').members.includes(sectorPeople[1].id))
        throw Error('Pessoa não entrou no setor');
      await capture('setores-detalhe-membro');
      await evaluate("document.querySelector('.eq-tirar').click()");
      await wait("document.getElementById('setorErro')?.textContent==='Conta tirada do setor.'");
      popDialog('Tirar André do setor Manutenção?');
      if (sectorRows.find((s) => s.name === 'Manutenção').members.length)
        throw Error('Pessoa não saiu do setor');
      // Governança: um login só, sem lista para pôr outra conta.
      await evaluate(
        "BookTeamSheet.close();[...document.querySelectorAll('#listaSetores tbody tr')].find(r=>r.textContent.startsWith('Governança Unlimited')).click()",
      );
      await wait(
        "document.getElementById('eqTitle').textContent==='Governança Unlimited' && !document.getElementById('setorPessoa') && document.querySelector('.eq-membros').textContent.includes('único login') && !document.querySelector('.eq-condos')",
      );
      await evaluate('BookTeamSheet.close()');
      // ---------- celular ----------
      for (const width of [320, 390, 430]) {
        await size(width, 800, true);
        for (const [tab, host] of [
          ['usuarios', '#visaoUsuarios'],
          ['setores', '#visaoSetores'],
        ]) {
          await evaluate(`mostrarAba('${tab}')`);
          await wait(`document.querySelectorAll('${host} tbody tr').length > 0`);
          await noOverflow(host, tab);
          if (width !== 430) await capture(tab + '-mobile-' + width);
        }
      }
      await size(390, 844, true);
      await evaluate(
        "[...document.querySelectorAll('#listaSetores tbody tr')].find(r=>r.textContent.startsWith('Administrativo')).click()",
      );
      await wait("document.querySelector('dialog.eq-drawer').open");
      await evaluate(
        "(()=>{const d=document.querySelector('dialog.eq-drawer');if(d.scrollWidth>d.clientWidth+1||d.getBoundingClientRect().width>innerWidth+1)throw Error('Painel excedeu a largura do celular')})()",
      );
      await capture('setores-detalhe-mobile');
      await evaluate('BookTeamSheet.close()');
      await size(1440, 1000);
    };
    const quadroUnicoEArrastar = async () => {
      await evaluate(
        "(()=>{mostrarAba('os');if(document.getElementById('routine-services')||[...document.querySelectorAll('#visaoOS button')].some(b=>/Quadro e agenda|Voltar à lista/.test(b.textContent)))throw Error('O segundo quadro ainda existe');if(document.querySelectorAll('#visaoOS .kb-board').length!==1)throw Error('Deve haver um quadro só');})()",
      );
      // Cards criados direto no servidor: só aparecem se a busca for mesmo ao servidor.
      for (const [id, titulo, status] of [
        ['903101', 'Arrastar teste', 'Aberta'],
        ['903102', 'Arrastar finalizado', 'Finalizada'],
      ])
        records.set('ordensServico/' + id, {
          id,
          version: 1,
          owner_id: master.id,
          data: {
            id,
            hotel: 'Be Urban',
            apartamento: '214',
            titulo,
            descricao: 'Card do teste de arrastar',
            status,
            prioridade: 'Alta',
            vencimento: '2099-01-01',
            ...(status === 'Finalizada'
              ? { fechamento: { data: '2026-11-01', custoTotal: 1 } }
              : {}),
          },
        });
      await evaluate(
        "document.getElementById('filtroApartamento').value='Arrastar';BookRoutine.filterServicesFromList()",
      );
      await wait(
        '!quadroOS.carregando && document.querySelectorAll(\'#listaOS .kb-card\').length===2 && !!document.querySelector(\'#listaOS .kb-phase[data-fase="Aberta"] .kb-card[data-id="903101"]\') && !!document.querySelector(\'#listaOS .kb-phase[data-fase="Finalizada"] .kb-card[data-id="903102"]\')',
      );
      await evaluate(
        "if(!document.querySelector('#listaOS .kb-phase[data-fase=\"Aberta\"] > .kb-add'))throw Error('Criar card no topo da primeira coluna');if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Rolagem lateral no quadro')",
      );
      // Notebook com janela baixa: as quatro fases cabem sem rolagem lateral e sem texto cortado.
      for (const [width, height] of [
        [1366, 657],
        [1280, 560],
      ]) {
        await send('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await evaluate(
          `(()=>{if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Rolagem lateral no quadro em ${width}x${height}');for(const c of document.querySelectorAll('#listaOS .kb-phase')){const r=c.getBoundingClientRect();if(r.left<0||r.right>innerWidth+1)throw Error('Fase fora da tela em ${width}x${height}: '+c.dataset.fase);}for(const n of document.querySelectorAll('header .pq-tools button,#listaOS .kb-ph h3,#listaOS .kb-add'))if(n.scrollWidth>n.clientWidth+1)throw Error('Texto cortado em ${width}x${height}: '+n.textContent.trim());})()`,
        );
        await capture('quadro-' + width + 'x' + height);
      }
      await send('Emulation.setDeviceMetricsOverride', {
        width: 1440,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      // Agenda: mesma busca, em ordem de prazo e agrupada por dia.
      await evaluate('document.querySelector(\'#visaoOS [data-kb-view="agenda"]\').click()');
      await wait(
        "!quadroOS.carregando && document.querySelectorAll('#listaOS .kb-table tbody tr[data-id]').length===2 && document.querySelector('#listaOS .kb-day')?.textContent.startsWith('01/01/2099')",
      );
      await capture('quadro-agenda');
      await send('Emulation.setDeviceMetricsOverride', {
        width: 320,
        height: 800,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await evaluate(
        "if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Rolagem lateral na agenda em 320px')",
      );
      await capture('quadro-agenda-mobile-320');
      await send('Emulation.setDeviceMetricsOverride', {
        width: 1440,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });

      await evaluate('document.querySelector(\'#visaoOS [data-kb-view="board"]\').click()');
      await wait(cardIn('903101', 'Aberta'));
      await send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
      });
      // Novo para Andamento: muda a fase no servidor.
      await dragCard('903101', 'Em andamento');
      await wait(cardIn('903101', 'Em andamento'));
      if (records.get('ordensServico/903101').data.status !== 'Em andamento')
        throw Error('Arrastar para Andamento não gravou');
      await captureStill('arrastar-andamento');
      // Para Finalizado: abre o mesmo fluxo de finalizar; cancelar devolve o card.
      await dragCard('903101', 'Finalizada');
      await wait(
        "document.getElementById('fechamentoModal').style.display==='block' && document.getElementById('fechamentoIdOS').value==='903101' && !arrastoOS",
      );
      await captureStill('arrastar-finalizar');
      await evaluate("document.querySelector('#fechamentoModal .fechar').click()");
      await wait(cardIn('903101', 'Em andamento'));
      if (records.get('ordensServico/903101').data.status !== 'Em andamento')
        throw Error('Cancelar o fechamento mudou o card');
      // Para Recusado: pede o motivo; cancelar devolve, informar grava.
      await evaluate(
        "window.__promptOriginal=window.prompt;window.__promptMsg='';window.prompt=(m)=>{window.__promptMsg=m;return null;}",
      );
      await dragCard('903101', 'Recusada');
      await wait("window.__promptMsg.startsWith('Motivo da recusa')");
      await wait(cardIn('903101', 'Em andamento'));
      await evaluate(
        "window.prompt=(m)=>{window.__promptMsg=m;return 'Proprietário recusou no teste';}",
      );
      await dragCard('903101', 'Recusada');
      await wait(cardIn('903101', 'Recusada'));
      await evaluate('window.prompt=window.__promptOriginal');
      const refused = records.get('ordensServico/903101').data;
      if (refused.status !== 'Recusada' || refused.motivoRecusa !== 'Proprietário recusou no teste')
        throw Error('Arrastar para Recusado não gravou o motivo');
      // Servidor recusou: o card volta e o erro aparece.
      refuseCardCommit = '903101';
      const before = dialogs.length;
      await dragCard('903101', 'Aberta');
      await wait(cardIn('903101', 'Recusada'));
      if (!dialogs.slice(before).some((m) => m.includes('Recusado pelo servidor no teste')))
        throw Error('Erro do servidor não apareceu');
      dialogs.splice(before);
      if (records.get('ordensServico/903101').data.status !== 'Recusada')
        throw Error('Card recusado pelo servidor mudou de fase');
      // Finalizado só sai para Andamento (reabertura): as outras colunas ficam indisponíveis.
      await dragCard('903102', 'Aberta', false);
      await wait(
        "!!arrastoOS && document.querySelector('#listaOS .kb-phase[data-fase=\"Aberta\"]').classList.contains('kb-off') && document.querySelector('#listaOS .kb-phase[data-fase=\"Recusada\"]').classList.contains('kb-off') && !document.querySelector('#listaOS .kb-phase[data-fase=\"Em andamento\"]').classList.contains('kb-off') && document.querySelector('#listaOS .kb-phase[data-fase=\"Aberta\"] .kb-deny')?.textContent.includes('Reabra o card como Andamento') && document.getElementById('avisoQuadroOS').textContent.includes('Reabra')",
      );
      await captureStill('arrastar-bloqueado');
      await send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: 10,
        y: 10,
        button: 'left',
        buttons: 0,
        clickCount: 1,
      });
      await wait(cardIn('903102', 'Finalizada'));
      if (records.get('ordensServico/903102').data.status !== 'Finalizada')
        throw Error('Coluna indisponível aceitou o card');
      // Sair de Finalizado para Andamento segue a reabertura (pede o motivo).
      await evaluate(
        "window.__promptOriginal=window.prompt;window.__promptMsg='';window.prompt=(m)=>{window.__promptMsg=m;return null;}",
      );
      await dragCard('903102', 'Em andamento');
      await wait("window.__promptMsg.startsWith('Motivo da reabertura')");
      await wait(cardIn('903102', 'Finalizada'));
      await evaluate('window.prompt=window.__promptOriginal');
      await send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });
      records.delete('ordensServico/903101');
      records.delete('ordensServico/903102');
      await evaluate(
        "document.getElementById('filtroApartamento').value='';BookRoutine.filterServicesFromList()",
      );
      await wait(
        '!quadroOS.carregando && !document.querySelector(\'#listaOS .kb-card[data-id^="9031"]\')',
      );
    };
    // Proprietário no card (migrações 033, 036 e 038): acima do limite o card não avança e a tela
    // explica; marcada a aprovação com o print, avança. Adiantamento: a cobrar, cobrado, recebido e
    // cancelado (com motivo, liberando um novo). Finalizado indisponível para quem não finaliza.
    const proprietarioNoCard = async () => {
      const ownerCard = (id, titulo, cost) =>
        records.set('ordensServico/' + id, {
          id,
          version: 1,
          owner_id: master.id,
          data: {
            id,
            hotel: 'Be Urban',
            apartamento: '214',
            titulo,
            descricao: 'Card do teste do proprietário',
            status: 'Aberta',
            prioridade: 'Alta',
            vencimento: '2099-01-01',
            fechamento: {
              responsavelPagamento: 'Proprietário',
              valorServico: cost,
              valorMaterial: '0.00',
              custoTotal: cost,
            },
          },
        });
      ownerCard('903201', 'Dono aprova chuveiro', '150.00');
      ownerCard('903202', 'Dono adiantamento', '80.00');
      ownerLimits.set('Be Urban/214', '100.00');
      await evaluate(
        "document.getElementById('filtroApartamento').value='Dono';BookRoutine.filterServicesFromList()",
      );
      await wait(cardIn('903201', 'Aberta'));
      await wait(cardIn('903202', 'Aberta'));
      const openOwner = async (id, state) => {
        await evaluate(`incluirOS(linhaOS('${id}'));abrirOS('${id}')`);
        await wait(
          `document.getElementById('osDetalhesModal').style.display==='block' && !!document.querySelector('#osProprietario[data-id="${id}"] ${state}')`,
        );
      };
      const closeCard = async () => {
        await evaluate("document.querySelector('#osDetalhesModal .fechar').click()");
        await wait("document.getElementById('osDetalhesModal').style.display==='none'");
      };
      const ownerClick = (action) =>
        evaluate(`document.querySelector('#osProprietario [data-dono="${action}"]').click()`);
      const ownerSubmit = (field, value) =>
        evaluate(
          `(()=>{const f=document.querySelector('#osProprietario [data-dono-form] form');f.elements.${field}.value=${JSON.stringify(value)};f.requestSubmit();})()`,
        );
      // 1. Sem aprovação: arrastar para Andamento não grava, o card volta e o aviso explica.
      await send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
      });
      await dragCard('903201', 'Em andamento');
      await wait(
        "document.getElementById('donoAviso')?.open && document.getElementById('donoAvisoTexto').textContent.includes('passa do limite do proprietário') && document.getElementById('avisoQuadroOS').textContent.includes('Aprovado pelo proprietário')",
      );
      await wait(cardIn('903201', 'Aberta'));
      if (records.get('ordensServico/903201').data.status !== 'Aberta')
        throw Error('Card acima do limite avançou sem aprovação');
      await captureStill('aprovacao-pendente-aviso');
      await evaluate("document.querySelector('#donoAviso [data-abrir]').click()");
      await wait(
        '!document.getElementById(\'donoAviso\').open && !!document.querySelector(\'#osProprietario[data-id="903201"] [data-dono-aprovacao="pendente"]\')',
      );
      await captureStill('card-aprovacao-pendente');
      // 2. Marcar "Aprovado pelo proprietário" com o print (vai para o Storage antes da função).
      await ownerClick('aprovar');
      await evaluate(
        "(()=>{const f=document.querySelector('#osProprietario [data-dono-form] form');const dt=new DataTransfer();dt.items.add(new File([new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13])],'print-whatsapp.png',{type:'image/png'}));f.elements.print.files=dt.files;f.elements.valor.value='150.00';f.requestSubmit();})()",
      );
      await wait(
        "!!document.querySelector('#osProprietario [data-dono-aprovacao=\"aprovado\"]') && document.querySelector('#osProprietario').textContent.includes('print-whatsapp.png')",
      );
      const approval = ownerApprovals.get('903201');
      if (
        !approval ||
        approval.approved_amount !== '150.00' ||
        !approval.attachment.dados.startsWith(`/api/files/${master.id}/Be Urban/`) ||
        !uploaded.has(approval.attachment.dados.slice('/api/files/'.length))
      )
        throw Error('Aprovação do proprietário não gravou o print');
      for (const [width, height] of [
        [1440, 1000],
        [1366, 657],
        [1280, 560],
      ]) {
        await send('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await evaluate(
          `(()=>{const b=document.getElementById('osProprietario');if(b.scrollWidth>b.clientWidth+1)throw Error('Bloco do proprietário cortado em ${width}px');if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Rolagem lateral em ${width}px')})()`,
        );
        await captureStill('card-aprovado-' + width + 'x' + height);
      }
      for (const width of [320, 390]) {
        await send('Emulation.setDeviceMetricsOverride', {
          width,
          height: 800,
          deviceScaleFactor: 1,
          mobile: true,
        });
        await evaluate(
          `(()=>{const b=document.getElementById('osProprietario');b.scrollIntoView({block:'start'});const r=b.getBoundingClientRect();if(r.left<-1||r.right>innerWidth+1||b.scrollWidth>b.clientWidth+1)throw Error('Bloco do proprietário fora da tela em ${width}px')})()`,
        );
        await captureStill('card-aprovado-mobile-' + width);
      }
      await send('Emulation.setDeviceMetricsOverride', {
        width: 1440,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await closeCard();
      // 3. Com a aprovação, o mesmo arrastar libera o card para Andamento.
      await dragCard('903201', 'Em andamento');
      await wait(cardIn('903201', 'Em andamento'));
      if (records.get('ordensServico/903201').data.status !== 'Em andamento')
        throw Error('Aprovação marcada não liberou o card');
      // 4. Adiantamento: a cobrar, cobrado e recebido (recebido não muda mais).
      await openOwner('903201', '[data-dono-adiantamento="nenhum"]');
      await ownerClick('adiantar');
      await ownerSubmit('valor', '120.00');
      await wait(
        '!!document.querySelector(\'#osProprietario [data-dono-adiantamento="a_cobrar"]\')',
      );
      await captureStill('adiantamento-a-cobrar');
      await ownerClick('cobrado');
      await wait(
        '!!document.querySelector(\'#osProprietario [data-dono-adiantamento="cobrado"]\')',
      );
      await ownerClick('recebido');
      await wait(
        '!!document.querySelector(\'#osProprietario [data-dono-adiantamento="recebido"]\') && !document.querySelector(\'#osProprietario [data-dono="cancelar"]\')',
      );
      const advance = ownerAdvances.get('903201');
      if (advance.status !== 'recebido' || advance.amount !== '120.00' || advance.version !== 3)
        throw Error('Adiantamento não seguiu a cobrar, cobrado e recebido');
      await captureStill('adiantamento-recebido');
      await closeCard();
      // 5. Cancelado com motivo: deixa registrar um novo adiantamento.
      await openOwner('903202', '[data-dono-adiantamento="nenhum"]');
      await ownerClick('adiantar');
      await ownerSubmit('valor', '80.00');
      await wait(
        '!!document.querySelector(\'#osProprietario [data-dono-adiantamento="a_cobrar"]\')',
      );
      await ownerClick('cobrado');
      await wait(
        '!!document.querySelector(\'#osProprietario [data-dono-adiantamento="cobrado"]\')',
      );
      await ownerClick('cancelar');
      await ownerSubmit('motivo', 'Lançado no card errado');
      await wait(
        "!!document.querySelector('#osProprietario [data-dono-adiantamento=\"cancelado\"]') && document.getElementById('osProprietario').textContent.includes('Lançado no card errado') && !!document.querySelector('#osProprietario [data-dono=\"adiantar\"]')",
      );
      await captureStill('adiantamento-cancelado');
      await ownerClick('adiantar');
      await ownerSubmit('valor', '60.00');
      await wait(
        '!!document.querySelector(\'#osProprietario [data-dono-adiantamento="a_cobrar"]\')',
      );
      if (ownerAdvances.get('903202').amount !== '60.00')
        throw Error('Novo adiantamento depois do cancelado não gravou');
      await closeCard();
      // 6. Quem não está no Administrativo nem na Supervisão: Finalizado indisponível.
      finalizeAllowed = false;
      await evaluate('BookOwner.carregarPermissao(true)');
      await wait(
        'BookOwner.podeFinalizar()===false && !!document.querySelector(\'[data-kb-status="903202"] option[value="Finalizada"][disabled]\')',
      );
      await dragCard('903202', 'Finalizada', false);
      await wait(
        "!!arrastoOS && document.querySelector('#listaOS .kb-phase[data-fase=\"Finalizada\"]').classList.contains('kb-off') && document.querySelector('#listaOS .kb-phase[data-fase=\"Finalizada\"] .kb-deny')?.textContent.includes('Somente assistentes administrativos e supervisão')",
      );
      await captureStill('finalizado-indisponivel');
      await send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: 10,
        y: 10,
        button: 'left',
        buttons: 0,
        clickCount: 1,
      });
      await wait(cardIn('903202', 'Aberta'));
      await openOwner('903202', '[data-dono-adiantamento]');
      await wait(
        "document.getElementById('botaoFinalizarOS').textContent==='Preencher informações do serviço'",
      );
      await closeCard();
      finalizeAllowed = true;
      await evaluate('BookOwner.carregarPermissao(true)');
      await wait('BookOwner.podeFinalizar()===true');
      await send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });
      for (const id of ['903201', '903202']) {
        records.delete('ordensServico/' + id);
        ownerApprovals.delete(id);
        ownerAdvances.delete(id);
      }
      ownerLimits.clear();
      await evaluate(
        "document.getElementById('filtroApartamento').value='';BookRoutine.filterServicesFromList()",
      );
      await wait(
        '!quadroOS.carregando && !document.querySelector(\'#listaOS .kb-card[data-id^="9032"]\')',
      );
    };
    const openCardByKeyboard = async () => {
      await evaluate(
        "(()=>{const b=[...document.querySelectorAll('#listaOS .kb-open')].find(b=>b.textContent==='Card de teste');window.__cardFocusId=b.dataset.focusId;b.focus();})()",
      );
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'Enter',
        code: 'Enter',
        windowsVirtualKeyCode: 13,
        text: '\r',
      });
      await send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Enter',
        code: 'Enter',
        windowsVirtualKeyCode: 13,
      });
      await wait(
        "document.getElementById('osDetalhesModal').style.display==='block' && document.getElementById('osDetalhesModal').contains(document.activeElement) && document.getElementById('osDetalhesTitulo').textContent==='Card de teste' && !!document.querySelector('#cardActivity form textarea')",
      );
    };
    const closeCardByKeyboard = async () => {
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'Escape',
        code: 'Escape',
        windowsVirtualKeyCode: 27,
      });
      await wait(
        "document.getElementById('osDetalhesModal').style.display==='none' && document.activeElement?.dataset.focusId===window.__cardFocusId",
      );
    };
    await openCardByKeyboard();
    await evaluate(
      "if(document.getElementById('osDetalhesModal').getAttribute('aria-labelledby')!=='osDetalhesTitulo'||document.querySelector('#osDetalhesModal .fechar').getAttribute('aria-label')!=='Fechar janela')throw Error('Janela sem nome acessível')",
    );
    for (const shift of [8, 0]) {
      await evaluate(
        shift
          ? "document.querySelector('#osDetalhesModal .fechar').focus()"
          : "[...document.querySelectorAll('#osDetalhesModal button,#osDetalhesModal select,#osDetalhesModal textarea,#osDetalhesModal input,#osDetalhesModal summary,#osDetalhesModal a[href]')].filter(e=>e.getClientRects().length&&!e.disabled).at(-1).focus()",
      );
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'Tab',
        code: 'Tab',
        windowsVirtualKeyCode: 9,
        modifiers: shift,
      });
      await evaluate(
        "if(!document.getElementById('osDetalhesModal').contains(document.activeElement))throw Error('Tab escapou do card aberto')",
      );
    }
    await closeCardByKeyboard();
    // A janela cabe na tela (ou rola por dentro) e nada fica por cima do que se usa nela.
    const cardWindowFits = (label) => `(() => {
      const modal=document.getElementById('osDetalhesModal'),win=modal.querySelector('.card-window').getBoundingClientRect();
      if(win.top<-0.5||win.left<-0.5||win.bottom>innerHeight+0.5||win.right>innerWidth+0.5)throw Error('Card aberto fora da tela em ${label}: '+JSON.stringify(win));
      for(const col of modal.querySelectorAll('.cm-l,.cm-r')){const r=col.getBoundingClientRect();if(r.bottom>win.bottom+0.5||r.right>win.right+0.5)throw Error('Coluna passa da janela em ${label}');if(col.scrollWidth>col.clientWidth+1)throw Error('Rolagem lateral dentro do card em ${label}');}
      const page=document.scrollingElement.scrollTop;
      for(const sel of ['#osDetalhesTitulo','#osDetalhesModal .fechar','#osDetalheStatus','#osAcoes .acao-principal:not([hidden])','#botaoEditarOS','#orderRoutineButton','#osDetalhesCampos .card-label-section button','#cardActivity textarea']){
        const e=modal.querySelector(sel);if(!e)throw Error('Falta no card aberto: '+sel);
        e.scrollIntoView({block:'center',inline:'nearest'});
        const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+Math.min(r.height/2,20),hit=document.elementFromPoint(x,y);
        if(!r.width||!r.height||y<0||y>innerHeight||!e.contains(hit))throw Error('Coberto em ${label}: '+sel+' por '+(hit?.id||hit?.className||hit?.tagName));
      }
      if(document.scrollingElement.scrollTop!==page)throw Error('A página rolou junto com o card em ${label}');
    })()`;
    for (const [width, height] of [
      [1366, 657],
      [1280, 560],
    ]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await openCardByKeyboard();
      await evaluate(cardWindowFits(width + 'x' + height));
      await evaluate(
        "document.querySelectorAll('#osDetalhesModal .cm-l,#osDetalhesModal .cm-r').forEach(c=>c.scrollTop=0)",
      );
      await capture('card-aberto-' + width + 'x' + height);
      await closeCardByKeyboard();
    }
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await openCardByKeyboard();
    await evaluate(cardWindowFits('1440x1000'));
    await evaluate(
      "document.querySelectorAll('#osDetalhesModal .cm-l,#osDetalhesModal .cm-r').forEach(c=>c.scrollTop=0)",
    );
    await capture('card-aberto-desktop');
    await closeCardByKeyboard();
    // Celular: abas de fase no topo, uma fase por tela, card aberto em tela cheia.
    for (const width of [320, 360, 390, 430]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 800,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await evaluate(`(() => {mostrarAba('os');
        if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Rolagem lateral no quadro em ${width}px');
        const tabs=[...document.querySelectorAll('#listaOS .kb-tabs button')];
        if(tabs.length!==4||tabs.some(t=>!t.getClientRects().length))throw Error('Abas de fase ausentes em ${width}px');
        for(const t of tabs){const r=t.getBoundingClientRect();if(r.left<-1||r.right>innerWidth+1)throw Error('Aba fora da tela em ${width}px');for(const n of [t,...t.children])if(n.scrollWidth>n.clientWidth+1)throw Error('Texto cortado na aba em ${width}px: '+t.textContent);}
        const board=document.querySelector('#listaOS .kb-board');
        for(const col of board.children)if(Math.abs(col.getBoundingClientRect().width-board.clientWidth)>1)throw Error('Fase não ocupa a largura em ${width}px');
      })()`);
      await tap('#listaOS .kb-tabs button[data-fase="Finalizada"]');
      await wait(
        "(()=>{const b=document.querySelector('#listaOS .kb-board');return Math.abs(b.scrollLeft-3*b.clientWidth)<2 && document.querySelector('#listaOS .kb-tabs button[data-fase=\"Finalizada\"]').getAttribute('aria-current')==='true';})()",
      );
      if (width === 320 || width === 390) await capture('quadro-cards-mobile-' + width);
      await tap('#listaOS .kb-phase[data-fase="Finalizada"] .kb-open');
      await wait(
        "document.getElementById('osDetalhesModal').style.display==='block' && !!document.querySelector('#cardActivity form textarea')",
      );
      await evaluate(`(() => {
        const win=document.querySelector('#osDetalhesModal > .card-window'),r=win.getBoundingClientRect();
        if(Math.abs(r.left)>1||Math.abs(r.top)>1||Math.abs(r.width-innerWidth)>1||Math.abs(r.height-innerHeight)>1)throw Error('Card aberto não ocupa a tela em ${width}px: '+JSON.stringify(r));
        if(win.scrollWidth>win.clientWidth+1||document.documentElement.scrollWidth>innerWidth+1)throw Error('Rolagem lateral no card em ${width}px');
        const side=win.querySelector('.cm-r').getBoundingClientRect(),main=win.querySelector('.cm-l').getBoundingClientRect();
        if(side.top>main.top)throw Error('Resumo e ações deveriam vir antes dos campos em ${width}px');
        for(const n of win.querySelectorAll('h2,h3,p,label,button,li'))if(n.getClientRects().length&&getComputedStyle(n).overflowX!=='visible'&&n.scrollWidth>n.clientWidth+2)throw Error('Texto cortado no card em ${width}px: '+n.textContent.trim().slice(0,40));
      })()`);
      if (width === 320 || width === 390) await capture('card-aberto-mobile-' + width);
      await tap('#osDetalhesModal .fechar');
      await wait("document.getElementById('osDetalhesModal').style.display==='none'");
      await evaluate("document.querySelector('#listaOS .kb-tabs button').click()");
    }
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    // Chamados, Vistorias, Quebras e Feedbacks no mesmo quadro (P2 e P3): fases, criar, arrastar,
    // card aberto com etapas e comentário com Enter, mover pelo card, busca, filtro, Lista, Painéis,
    // e os tamanhos de notebook e de celular.
    const processosNoQuadro = async () => {
      const HOST = {
        chamados: 'quadroChamados',
        vistorias: 'quadroVistorias',
        danos: 'quadroDanos',
        feedbacks: 'quadroFeedbacks',
      };
      const FASES = {
        chamados: ['Novo', 'Em análise', 'Virou card', 'Fechado'],
        vistorias: ['Caixa de entrada', 'Fazendo', 'Concluído'],
        danos: ['Comunicação', 'Aguardando', 'Reposição', 'Arquivado'],
        feedbacks: ['Feedback', 'Em andamento', 'Concluído'],
      };
      const TITULO = {
        chamados: 'Chamados',
        vistorias: 'Vistorias',
        danos: 'Quebras',
        feedbacks: 'Feedbacks',
      };
      const motor = (p) => `BookProcessos.motor(${JSON.stringify(p)})`;
      const pronto = (p) =>
        `!!${motor(p)} && ${motor(p)}.estado.carregado && !${motor(p)}.estado.carregando && !${motor(p)}.arrasto() && !${motor(p)}.estado.otimista`;
      const cartaoNa = (p, titulo, fase) =>
        `${pronto(p)} && [...document.querySelectorAll('#${HOST[p]} .kb-phase[data-fase=${JSON.stringify(fase)}] .kb-open')].some(b=>b.textContent===${JSON.stringify(titulo)})`;
      const arrastar = async (p, titulo, fase) => {
        const from = await evaluate(
          `(()=>{const c=[...document.querySelectorAll('#${HOST[p]} .kb-card')].find(c=>c.querySelector('.kb-open').textContent===${JSON.stringify(titulo)});c.scrollIntoView({block:'center'});const r=c.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+18};})()`,
        );
        const to = await evaluate(
          `(()=>{const r=document.querySelector('#${HOST[p]} .kb-phase[data-fase=${JSON.stringify(fase)}]').getBoundingClientRect();return {x:r.left+r.width/2,y:Math.min(r.top+70,innerHeight-80)};})()`,
        );
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...from });
        await send('Input.dispatchMouseEvent', {
          type: 'mousePressed',
          ...from,
          button: 'left',
          buttons: 1,
          clickCount: 1,
        });
        for (let i = 1; i <= 10; i++) {
          await send('Input.dispatchMouseEvent', {
            type: 'mouseMoved',
            x: from.x + ((to.x - from.x) * i) / 10,
            y: from.y + ((to.y - from.y) * i) / 10,
            button: 'left',
            buttons: 1,
          });
          await delay(16);
        }
        await send('Input.dispatchMouseEvent', {
          type: 'mouseReleased',
          ...to,
          button: 'left',
          buttons: 0,
          clickCount: 1,
        });
      };
      const abrirCartao = async (p, titulo) => {
        await evaluate(
          `[...document.querySelectorAll('#${HOST[p]} [data-kb-open]')].find(b=>b.textContent===${JSON.stringify(titulo)}).click()`,
        );
        await wait(
          "document.getElementById('pqCard')?.open && !!document.querySelector('#pqCard .pq-cmts') && !document.querySelector('#pqCard .pq-cmts').textContent.includes('Carregando')",
        );
      };
      const etapas = (p, atual) =>
        `(()=>{const e=[...document.querySelectorAll('#pqCard .pq-stp button')].map(b=>b.textContent);if(JSON.stringify(e)!==${JSON.stringify(JSON.stringify(FASES[p]))})throw Error('Etapas do card: '+e);if(document.querySelector('#pqCard .pq-stp li.cur button').textContent!==${JSON.stringify(atual)})throw Error('Etapa atual');if(!document.querySelector('#pqCard .pq-crumb').textContent.startsWith(${JSON.stringify(TITULO[p])}))throw Error('Caminho do card');})()`;
      // Enter envia; Shift+Enter não envia (quebra a linha).
      const comentar = async (source, texto) => {
        const antes = flowRows.length;
        await evaluate(
          `(()=>{const t=document.querySelector('#pqCard .pq-ta');t.value=${JSON.stringify(texto)};t.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',shiftKey:true,bubbles:true,cancelable:true}));if(t.value!==${JSON.stringify(texto)})throw Error('Shift+Enter enviou');t.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));})()`,
        );
        await wait(
          `document.querySelector('#pqCard .pq-cmts').textContent.includes(${JSON.stringify(texto)}) && document.querySelector('#pqCard .pq-ta').value===''`,
        );
        const novo = flowRows.slice(antes).find((e) => e.action === 'Comentário');
        if (novo?.source !== source || novo.body !== texto)
          throw Error('Comentário não gravou em ' + source);
      };
      const fecharCartao = async () => {
        await evaluate("document.querySelector('#pqCard [data-pq-close]').click()");
        await wait("!document.getElementById('pqCard').open");
      };
      const formulario = (p, valores) =>
        `(()=>{document.querySelector('header [data-pq-create=${JSON.stringify(p)}]').click();const f=document.querySelector('#pqFolha form');for(const [k,v] of Object.entries(${JSON.stringify(valores)})){f.elements[k].value=v;f.elements[k].dispatchEvent(new Event('change'));}})()`;

      for (const p of Object.keys(FASES)) {
        await evaluate(`mostrarAba(${JSON.stringify(p)})`);
        await wait(pronto(p));
        await evaluate(
          `(()=>{const n=[...document.querySelectorAll('#${HOST[p]} .kb-ph h3')].map(h=>h.textContent);if(JSON.stringify(n)!==${JSON.stringify(JSON.stringify(FASES[p]))})throw Error('Fases de ${p}: '+n);if(document.querySelector('header .casca-title').textContent!==${JSON.stringify(TITULO[p])})throw Error('Título do topo');for(const v of ['Kanban','Lista','Painéis'])if(![...document.querySelectorAll('header .pq-views button')].some(b=>b.textContent===v))throw Error('Visão '+v);if(!document.querySelector('header .pq-search input')||!document.querySelector('header .pq-filter'))throw Error('Busca e filtro no topo');if(!document.querySelector('#${HOST[p]} .kb-phase:first-child > .kb-add'))throw Error('Criar na primeira fase');if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Rolagem lateral');})()`,
        );
      }

      // Chamados: criar (O que aconteceu, Condomínio, Apartamento, Categoria, Urgência).
      await evaluate("mostrarAba('chamados')");
      await wait(pronto('chamados'));
      await evaluate(
        formulario('chamados', {
          t: 'Chuveiro sem água quente',
          c: 'Be Urban',
          a: '214',
          k: 'Hidráulica',
          u: 'Urgente',
        }),
      );
      await capture('chamado-novo');
      await evaluate("document.querySelector('#pqFolha form').requestSubmit()");
      await wait(cartaoNa('chamados', 'Chuveiro sem água quente', 'Novo'));
      const chamadoNovo = [...records.values()].find(
        (r) => r.data.assunto === 'Chuveiro sem água quente',
      );
      if (
        chamadoNovo?.data.prioridade !== 'Urgente' ||
        chamadoNovo.data.status !== 'Aberto' ||
        chamadoNovo.data.categoria !== 'Hidráulica'
      )
        throw Error('Chamado novo gravado errado');
      await capture('chamados-quadro');
      // Arrastar: Novo para Em análise grava a fase; Virou card abre o card de serviço.
      await arrastar('chamados', 'Chuveiro sem água quente', 'Em análise');
      await wait(cartaoNa('chamados', 'Chuveiro sem água quente', 'Em análise'));
      if (records.get('chamados/' + chamadoNovo.id).data.fase !== 'Em análise')
        throw Error('Arrastar chamado não gravou a fase');
      await wait(cartaoNa('chamados', 'Torneira', 'Novo'));
      await arrastar('chamados', 'Torneira', 'Virou card');
      await wait(
        "document.getElementById('osModal').style.display==='block' && document.getElementById('osChamado').value==='101'",
      );
      await evaluate("document.getElementById('osModal').style.display='none'");
      await wait(cartaoNa('chamados', 'Torneira', 'Novo'));
      // Card aberto: etapas, comentário e Fechar sem card.
      await abrirCartao('chamados', 'Chuveiro sem água quente');
      await evaluate(etapas('chamados', 'Em análise'));
      await comentar('chamados', 'Vou ver amanhã cedo');
      await capture('chamado-aberto');
      await evaluate(
        "[...document.querySelectorAll('#pqCard .pq-mvother')].find(b=>b.textContent==='Fechar sem card').click()",
      );
      await wait(
        "!document.getElementById('pqCard').open && " +
          cartaoNa('chamados', 'Chuveiro sem água quente', 'Fechado'),
      );
      if (records.get('chamados/' + chamadoNovo.id).data.status !== 'Fechado')
        throw Error('Fechar sem card não gravou');
      await evaluate(
        `if(!document.querySelector('#quadroChamados .kb-card[data-id="${chamadoNovo.id}"] .kb-cmts'))throw Error('Contador de comentários no cartão')`,
      );
      // Busca, Filtrar (Urgência Alta) e Limpar.
      await evaluate(
        "(()=>{const i=document.querySelector('header .pq-search input');i.value='Torneira';i.dispatchEvent(new Event('input',{bubbles:true}));})()",
      );
      await wait(
        `${pronto('chamados')} && document.querySelectorAll('#quadroChamados .kb-card').length===1 && !!document.querySelector('#quadroChamados .kb-card[data-id="101"]')`,
      );
      await evaluate(
        "(()=>{const i=document.querySelector('header .pq-search input');i.value='';i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('header .pq-filter').click();})()",
      );
      await wait('!!document.querySelector(\'.pq-pop [data-u="Alta"]\')');
      await evaluate(
        "document.querySelector('.pq-pop [data-u=\"Alta\"]').click();document.querySelector('.pq-pop [data-pq-fapply]').click()",
      );
      await wait(
        `${pronto('chamados')} && document.querySelector('header .pq-filter .kb-badge')?.textContent==='1' && !document.querySelector('#quadroChamados .kb-card[data-id="101"]') && !!document.querySelector('#quadroChamados .kb-card[data-id="${chamadoNovo.id}"]')`,
      );
      await evaluate("document.querySelector('header .pq-filter').click()");
      await capture('chamados-filtro');
      await evaluate(
        "if(!document.querySelector('.pq-pop'))document.querySelector('header .pq-filter').click();document.querySelector('.pq-pop [data-pq-fclear]').click()",
      );
      await wait(
        `${pronto('chamados')} && !document.querySelector('header .pq-filter .kb-badge') && !!document.querySelector('#quadroChamados .kb-card[data-id="101"]')`,
      );
      // Lista e Painéis do processo.
      await evaluate(
        "[...document.querySelectorAll('header .pq-views button')].find(b=>b.textContent==='Lista').click()",
      );
      await wait(
        `${pronto('chamados')} && document.querySelectorAll('#quadroChamados .kb-table tbody tr').length>=2`,
      );
      await capture('chamados-lista');
      await evaluate(
        "[...document.querySelectorAll('header .pq-views button')].find(b=>b.textContent==='Painéis').click()",
      );
      await wait(
        `${pronto('chamados')} && document.querySelectorAll('#quadroChamados .pq-hb').length===4`,
      );
      await capture('chamados-paineis');
      await evaluate(
        "[...document.querySelectorAll('header .pq-views button')].find(b=>b.textContent==='Kanban').click()",
      );
      await wait(`${pronto('chamados')} && !!document.querySelector('#quadroChamados .kb-board')`);

      // Vistorias: tarefa com prazo; concluir pede o checklist do real (93 itens na completa).
      await evaluate("mostrarAba('vistorias')");
      await wait(pronto('vistorias'));
      await evaluate(
        formulario('vistorias', {
          t: 'Vistoria trimestral',
          c: 'Lume Alto da Boa Vista',
          a: '194A',
          r: 'Manutenção',
        }),
      );
      await evaluate(
        "if(!/^\\d{4}-\\d\\d-\\d\\d$/.test(document.querySelector('#pqFolha form').elements.d.value))throw Error('Prazo padrão da vistoria')",
      );
      await capture('vistoria-nova');
      await evaluate("document.querySelector('#pqFolha form').requestSubmit()");
      await wait(cartaoNa('vistorias', 'Vistoria trimestral', 'Caixa de entrada'));
      const tarefa = [...inspectionTasks.values()][0];
      if (tarefa?.tipo !== 'Completa' || tarefa.responsavel !== 'Manutenção')
        throw Error('Vistoria nova gravada errada');
      await capture('vistorias-quadro');
      await arrastar('vistorias', 'Vistoria trimestral', 'Fazendo');
      await wait(cartaoNa('vistorias', 'Vistoria trimestral', 'Fazendo'));
      if (inspectionTasks.get(tarefa.id).phase !== 'Fazendo')
        throw Error('Arrastar vistoria não gravou');
      await abrirCartao('vistorias', 'Vistoria trimestral');
      await evaluate(etapas('vistorias', 'Fazendo'));
      await evaluate(
        "if(!document.querySelector('#pqCard [data-pq-checklist]').textContent.includes('93 itens'))throw Error('Checklist do real')",
      );
      await comentar('inspectionTasks', 'Levar escada');
      await capture('vistoria-aberta');
      await evaluate("document.querySelector('#pqCard [data-pq-main]').click()");
      await wait(
        "!document.getElementById('pqCard').open && document.getElementById('vistoriaModal').style.display==='block' && document.querySelectorAll('#gruposVistoria select').length===93 && document.getElementById('vistoriaLocal').textContent.includes('194A')",
      );
      await evaluate(
        "(()=>{for(const s of document.querySelectorAll('#gruposVistoria select'))s.value='Em ordem';const r=document.getElementById('vistoriaResponsavel');r.value=r.options[1].value;document.getElementById('formVistoria').requestSubmit();})()",
      );
      await wait(cartaoNa('vistorias', 'Vistoria trimestral', 'Concluído'));
      if (
        inspectionTasks.get(tarefa.id).phase !== 'Concluído' ||
        !records.get('vistorias/' + inspectionTasks.get(tarefa.id).inspection_id)
      )
        throw Error('Vistoria não concluiu com o checklist');

      // Quebras: arrastar, editar no card (valor e cobrança) e mover pelo botão.
      await evaluate("mostrarAba('danos')");
      await wait(cartaoNa('danos', 'Rotina danos · 1 un.', 'Comunicação'));
      await capture('quebras-quadro');
      const quebra = [...processRows.values()].find((r) => r.kind === 'danos');
      await arrastar('danos', 'Rotina danos · 1 un.', 'Aguardando');
      await wait(cartaoNa('danos', 'Rotina danos · 1 un.', 'Aguardando'));
      if (processRows.get(quebra.id).phase !== 'Aguardando')
        throw Error('Arrastar quebra não gravou');
      await abrirCartao('danos', 'Rotina danos · 1 un.');
      await evaluate(etapas('danos', 'Aguardando'));
      await comentar('process', 'Cobrar do hóspede');
      await evaluate(
        "(()=>{const c=document.getElementById('pqCard');c.querySelector('[name=valor]').value='48,00';c.querySelector('[name=cobranca]').value='Pago';[...c.querySelectorAll('[data-pq-acao]')].find(b=>b.textContent==='Salvar alterações').click();})()",
      );
      await wait(
        "document.getElementById('pqCard').open && document.querySelector('#pqCard [name=cobranca]')?.value==='Pago'",
      );
      if (
        processRows.get(quebra.id).data.valor !== '48.00' ||
        processRows.get(quebra.id).data.cobranca !== 'Pago'
      )
        throw Error('Edição da quebra não gravou');
      await capture('quebra-aberta');
      await evaluate("document.querySelector('#pqCard [data-pq-main]').click()");
      await wait(
        "!document.getElementById('pqCard').open && " +
          cartaoNa('danos', 'Rotina danos · 1 un.', 'Reposição'),
      );

      // Feedbacks: arrastar e concluir só com resposta ao cliente e quem resolveu.
      await evaluate("mostrarAba('feedbacks')");
      await wait(cartaoNa('feedbacks', 'Feedback do hóspede', 'Feedback'));
      await capture('feedbacks-quadro');
      const feedback = [...feedbackRows.values()][0];
      await arrastar('feedbacks', 'Feedback do hóspede', 'Em andamento');
      await wait(cartaoNa('feedbacks', 'Feedback do hóspede', 'Em andamento'));
      if (flowMetas.get('feedbacks:' + feedback.id)?.phase !== 'Em andamento')
        throw Error('Arrastar feedback não gravou');
      await abrirCartao('feedbacks', 'Feedback do hóspede');
      await evaluate(etapas('feedbacks', 'Em andamento'));
      await evaluate(
        "if(document.querySelector('#pqCard [name=categoria]').value!=='Reclamação'||document.querySelector('#pqCard [name=origem]').value!=='Airbnb'||document.querySelector('#pqCard [name=grau]').value!=='Crítico')throw Error('Categoria, origem e grau no card')",
      );
      await comentar('feedbacks', 'Ligar para o hóspede');
      await evaluate("document.querySelector('#pqCard [data-pq-main]').click()");
      await wait(
        "document.querySelector('#pqCard .pq-mvnote')?.textContent==='Preencha os campos obrigatórios para finalizar.' && document.querySelector('#pqCard [data-cf=respostaCliente]').classList.contains('pq-bad')",
      );
      await capture('feedback-obrigatorios');
      await evaluate(
        `(()=>{const c=document.getElementById('pqCard');c.querySelector('[name=respostaCliente]').value='Trocamos o filtro do ar.';c.querySelector('[name=resolvidoPor]').value=${JSON.stringify(master.id)};c.querySelector('[data-pq-main]').click();})()`,
      );
      await wait(
        "!document.getElementById('pqCard').open && " +
          cartaoNa('feedbacks', 'Feedback do hóspede', 'Concluído'),
      );
      const meta = flowMetas.get('feedbacks:' + feedback.id);
      if (meta.phase !== 'Concluído' || meta.data.respostaCliente !== 'Trocamos o filtro do ar.')
        throw Error('Concluir feedback não gravou a resposta');

      // Notebook com janela baixa: as fases cabem sem rolagem lateral e sem texto cortado.
      for (const [width, height] of [
        [1366, 657],
        [1280, 560],
      ]) {
        await send('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        for (const p of Object.keys(FASES)) {
          await evaluate(`mostrarAba(${JSON.stringify(p)})`);
          await wait(pronto(p));
          await evaluate(
            `(()=>{if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Rolagem lateral em ${p} ${width}x${height}');for(const c of document.querySelectorAll('#${HOST[p]} .kb-phase')){const r=c.getBoundingClientRect();if(r.left<0||r.right>innerWidth+1)throw Error('Fase fora da tela em ${p} ${width}x${height}: '+c.dataset.fase);}for(const n of document.querySelectorAll('header .pq-tools button,#${HOST[p]} .kb-ph h3,#${HOST[p]} .kb-add'))if(n.scrollWidth>n.clientWidth+1)throw Error('Texto cortado em ${width}x${height}: '+n.textContent.trim());})()`,
          );
        }
        await capture('processos-' + width + 'x' + height);
        await abrirCartao('feedbacks', 'Feedback do hóspede');
        await evaluate(
          "(()=>{const r=document.querySelector('#pqCard .pq-sheet').getBoundingClientRect();if(r.left<0||r.right>innerWidth+1)throw Error('Card aberto fora da tela')})()",
        );
        await capture('processo-aberto-' + width + 'x' + height);
        await fecharCartao();
      }
      // Celular (320 a 430): uma fase por tela, abas com contador, sem rolagem lateral; card
      // aberto e formulário na tela inteira; lupa e filtro como ícones no topo.
      for (const width of [320, 360, 390, 430]) {
        await send('Emulation.setDeviceMetricsOverride', {
          width,
          height: 800,
          deviceScaleFactor: 1,
          mobile: true,
        });
        for (const p of Object.keys(FASES)) {
          await evaluate(`mostrarAba(${JSON.stringify(p)})`);
          await wait(pronto(p));
          await evaluate(
            `(()=>{if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Rolagem lateral em ${p} ${width}px');if(document.querySelectorAll('#${HOST[p]} .kb-tabs button').length!==${FASES[p].length})throw Error('Abas de fase no celular');const l=document.querySelector('header .pq-lupa');if(!l||l.getBoundingClientRect().width<36)throw Error('Lupa no topo do celular');const h=document.querySelector('header').getBoundingClientRect();if(h.right>innerWidth+1)throw Error('Topo cortado em ${width}px');})()`,
          );
          if (width === 390) await capture(p + '-celular-390');
        }
        if (width === 320 || width === 390) {
          await evaluate("mostrarAba('chamados')");
          await wait(pronto('chamados'));
          await evaluate("document.querySelector('header .pq-lupa').click()");
          await wait(
            "getComputedStyle(document.querySelector('header .pq-search')).display!=='none'",
          );
          await capture('chamados-busca-celular-' + width);
          await evaluate("document.querySelector('header .pq-search-close').click()");
          await evaluate(
            "document.querySelector('#quadroChamados .kb-tabs button:nth-child(4)').click()",
          );
          await wait(
            "document.querySelector('#quadroChamados .kb-tabs button:nth-child(4)').classList.contains('on')",
          );
          await abrirCartao('chamados', 'Chuveiro sem água quente');
          await evaluate(
            "(()=>{const r=document.querySelector('#pqCard .pq-sheet').getBoundingClientRect();if(r.width>innerWidth+1||document.querySelector('#pqCard .pq-sheet').scrollWidth>innerWidth+1)throw Error('Card aberto largo no celular')})()",
          );
          await capture('chamado-aberto-celular-' + width);
          await fecharCartao();
          await evaluate(formulario('chamados', {}));
          await wait("document.getElementById('pqFolha').open");
          await capture('formulario-celular-' + width);
          await evaluate("document.querySelector('#pqFolha [data-pq-close]').click()");
          await wait("!document.getElementById('pqFolha').open");
        }
      }
      await send('Emulation.setDeviceMetricsOverride', {
        width: 1440,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
    };
    await quadroUnicoEArrastar();
    await processosNoQuadro();
    await evaluate("mostrarAba('os')");
    await wait('!quadroOS.carregando && quadroOS.carregado');
    await proprietarioNoCard();
    await evaluate('abrirOS(window.testOrderId)');
    await wait("!!document.querySelector('#cardActivity form textarea')");
    await evaluate(
      "document.getElementById('osDetalhesModal').style.display='none';abrirFechamentoOS(window.testOrderId)",
    );
    await capture('formulario-fechamento');
    await evaluate(
      "document.getElementById('fechamentoModal').style.display='none';mostrarAba('vistorias');selecionarHotelVistoria('Lume Alto da Boa Vista');selecionarApartamentoVistoria('194A');document.querySelectorAll('.vistoria-registro').forEach(node=>node.open=true)",
    );
    await capture('vistorias-resumo');
    await evaluate('abrirFormularioVistoria()');
    await capture('formulario-vistoria');
    await evaluate("fecharVistoriaModal();mostrarAba('usuarios')");
    await evaluate('BookUsers.open()');
    await capture('formulario-usuario');
    await evaluate('BookUsers.close()');
    const inspected = [...records.entries()].find(([k]) => k.startsWith('vistorias/'))[1];
    await evaluate("mostrarAba('dashboard');BookActivity.load(true)");
    await wait(
      "document.getElementById('activityContent').getAttribute('aria-busy')==='false' && document.querySelectorAll('#activityContent .card').length===7",
    );
    await evaluate("document.querySelector('#activityContent .card button').click()");
    await wait(
      "document.getElementById('activityRecordsDialog').open && !!document.querySelector('#activityDetails table button')",
    );
    await capture('registros-visao-geral');
    await evaluate(
      `(() => {const b=[...document.querySelectorAll('#activityDetails table button')].find(b=>b.textContent==='Card de teste');if(!b)throw Error('Card ausente no indicador');b.click();})()`,
    );
    await wait(
      "!document.getElementById('activityRecordsDialog').open && document.getElementById('osDetalhesModal').style.display==='block' && document.getElementById('osDetalhes').textContent.includes('Card de teste')",
    );
    await evaluate(
      "document.getElementById('osDetalhesModal').style.display='none';[...document.querySelectorAll('#activityContent .card')].find(c=>c.textContent.includes('Vistorias feitas')).querySelector('button').click()",
    );
    await wait(
      "document.getElementById('activityRecordsDialog').open && !!document.querySelector('#activityDetails table button')",
    );
    await evaluate("document.querySelector('#activityDetails table button').click()");
    await wait(
      `!document.getElementById('activityRecordsDialog').open && !document.getElementById('visaoVistorias').hidden && [...document.querySelectorAll('.vistoria-registro')].some(n=>n.open && n.dataset.vistoriaId===${JSON.stringify(inspected.id)})`,
    );
    await evaluate(
      "mostrarAba('dashboard');[...document.querySelectorAll('#activityContent .card')].find(c=>c.textContent.includes('Cards fechados')).querySelector('button').click()",
    );
    await wait(
      "document.getElementById('activityRecordsDialog').open && document.getElementById('activityDetails').textContent.includes('Nenhum registro neste filtro')",
    );
    await evaluate(
      "document.querySelector('#activityRecordsDialog button').click();mostrarAba('usuarios')",
    );
    await evaluate(`BookRoutine.openFlow('vistorias',${JSON.stringify(inspected.id)})`);
    await wait("document.getElementById('flowDialog').open");
    await evaluate("document.getElementById('flowService').click()");
    await wait(
      "document.getElementById('flowStatus').textContent.includes('vinculado') && document.getElementById('flowDialog').getAttribute('aria-busy')==='false'",
    );
    if (dialogs.pop() !== 'Criar ou consultar o serviço vinculado a esta vistoria?')
      throw Error('Confirmação do serviço da vistoria não exibida');
    if (!inspected.service_id) throw Error('Vistoria não vinculou serviço');
    await evaluate("document.getElementById('flowClose').click()");
    await evaluate(
      "document.getElementById('fechamentoValorServico').value='0.10';document.getElementById('fechamentoValorMaterial').value='0.20';atualizarCustoTotal();if(document.getElementById('fechamentoCustoTotal').value!=='0.30')throw Error('money sum');",
    );
    // Financeiro do protótipo: tabela por quem paga (Cards, Serviço, Material, Total e a linha
    // Total), seletor de período e de mês no topo e, ao clicar em quem paga, os cards dele.
    const finFoot =
      "document.querySelector('#financeiroTabela tfoot td:nth-child(2)')?.textContent";
    const finRef = (kind, value, label) =>
      evaluate(
        `(()=>{const p=document.getElementById('financeiroPeriodo');p.value=${JSON.stringify(kind)};p.dispatchEvent(new Event('change'));const s=document.getElementById('financeiroRef');if(${JSON.stringify(value)}){if(![...s.options].some(o=>o.value===${JSON.stringify(value)}))s.append(new Option(${JSON.stringify(label)},${JSON.stringify(value)}));s.value=${JSON.stringify(value)};s.dispatchEvent(new Event('change'));}})()`,
      );
    const finReady = (cards) =>
      wait(
        `!document.getElementById('financeiroTabela').hasAttribute('aria-busy') && ${finFoot}===${JSON.stringify(String(cards))}`,
      );
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await evaluate("mostrarAba('financeiro')");
    await finRef('all');
    await finReady(3);
    await evaluate(`(()=>{
      const text=(r)=>[...r.cells].map(c=>c.textContent.replace(/\\s+/g,' ').trim()).join('|');
      const heads=[...document.querySelectorAll('#financeiroTabela thead th')].map(t=>t.textContent).join('|');
      if(heads!=='Quem paga|Cards|Serviço|Material|Total')throw Error('Colunas: '+heads);
      const rows=[...document.querySelectorAll('#financeiroTabela tbody tr')];
      const names=rows.map(r=>r.dataset.payer).join('|');
      if(names!=='Proprietário|Hóspede|Book Santos|Airbnb|Governança')throw Error('Ordem: '+names);
      const row=(p)=>text(rows.find(r=>r.dataset.payer===p));
      if(row('Proprietário')!=='Proprietário|1|R$ 180,00|R$ 95,40|R$ 275,40')throw Error('Linha: '+row('Proprietário'));
      if(row('Hóspede')!=='Hóspede|0|R$ 0,00|R$ 0,00|R$ 0,00')throw Error('Linha: '+row('Hóspede'));
      if(row('Book Santos')!=='Book Santos|1|R$ 0,10|R$ 0,20|R$ 0,30')throw Error('Linha: '+row('Book Santos'));
      const total=text(document.querySelector('#financeiroTabela tfoot tr'));
      if(total!=='Total|3|R$ 182,60|R$ 95,60|R$ 278,20')throw Error('Total: '+total);
      if(!rows.every(r=>r.querySelector('.fin-pi img, .fin-pi svg')))throw Error('Ícone de quem paga');
    })()`);
    // Mês: outubro tem o conserto e o chuveiro; setembro só a limpeza; o ano tem os três.
    await finRef('mes', '2026-10-01', 'Outubro 2026');
    await finReady(2);
    for (const [width, height] of [
      [1440, 1000],
      [1366, 657],
      [1280, 560],
    ]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await evaluate(
        `(()=>{if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Rolagem lateral no financeiro em ${width}px');for(const n of document.querySelectorAll('#visaoFinanceiro .fin-topo > *, #financeiroTabela td, #financeiroTabela th')){if(n.scrollWidth>n.clientWidth+1)throw Error('Texto cortado no financeiro em ${width}px: '+n.textContent)}})()`,
      );
      await capture('financeiro-' + width + 'x' + height);
    }
    await evaluate(
      "[...document.querySelectorAll('#financeiroTabela [data-pagador]')].find(b=>b.dataset.pagador==='Book Santos').click()",
    );
    await wait(
      "!document.getElementById('financeiroDetalhe').hidden && document.querySelectorAll('.financeiro-card').length === 1 && document.getElementById('financeiroLista').textContent.includes('Conserto') && document.getElementById('financeiroDetalheTitulo').textContent.includes('Outubro 2026')",
    );
    await capture('financeiro-detalhe-pagador');
    await finRef('mes', '2026-09-01', 'Setembro 2026');
    await finReady(1);
    await wait(
      "document.querySelectorAll('.financeiro-card').length === 0 && document.getElementById('financeiroLista').textContent.includes('Nenhum card')",
    );
    await finRef('ano', '2026-01-01', '2026');
    await finReady(3);
    await wait("document.querySelectorAll('.financeiro-card').length === 1");
    await evaluate("document.getElementById('financeiroFecharDetalhe').click()");
    await wait("document.getElementById('financeiroDetalhe').hidden");
    for (const width of [320, 390, 430]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 800,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await evaluate(
        `(()=>{if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Rolagem lateral no financeiro em ${width}px');for(const n of document.querySelectorAll('#financeiroTabela td')){const r=n.getBoundingClientRect();if(r.width&&(r.left<-1||r.right>innerWidth+1))throw Error('Fora da tela no financeiro em ${width}px')}})()`,
      );
      if (width !== 430) await capture('financeiro-mobile-' + width);
    }
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await evaluate(
      "document.getElementById('fechamentoValorMaterial').value='12.34';renderizarMateriaisOS([]);if(document.getElementById('fechamentoValorMaterial').value!=='12.34')throw Error('manual material erased');document.getElementById('materiaisOS').dataset.hadMaterials='true';atualizarMateriaisOS();if(document.getElementById('fechamentoValorMaterial').value!=='0.00')throw Error('material reset');",
    );
    await evaluate(
      "mostrarAba('condominios');BookCondominios.abrir('Unlimited');BookBases.closeSheet();document.getElementById('abaEstoque').click();if(document.getElementById('visaoEstoque').hidden)throw Error('navigation');",
    );
    await evaluate('BookUsers.load()');
    await evaluate(
      "BookUsers.open();document.getElementById('usuarioNome').value='Pessoa teste';document.getElementById('usuarioEmail').value='pessoa@example.com';document.getElementById('usuarioSenha').value='senha-inicial-longa';document.getElementById('usuarioUnlimited').checked=true;BookUsers.save({preventDefault(){}})",
    );
    if (users.length !== 2 || writes !== 1)
      throw new Error('Cadastro não confirmado pelo servidor.');
    await evaluate(
      "BookUsers.open('55555555-5555-4555-8555-555555555555');document.getElementById('usuarioFuncao').value='adm';document.getElementById('usuarioFuncao').dispatchEvent(new Event('change'));if(document.getElementById('usuarioAbas').hidden)throw Error('Abas não apareceram para adm');document.querySelectorAll('#usuarioAbas input').forEach(input=>input.checked=input.value==='vistorias');document.getElementById('usuarioUnlimited').checked=false;document.getElementById('usuarioUnique Residence').checked=true;BookUsers.save({preventDefault(){}})",
    );
    if (
      writes !== 2 ||
      users[1].funcao !== 'adm' ||
      users[1].book_hotel_access[0].hotel !== 'Unique Residence'
    )
      throw new Error('Edição de permissões falhou.');
    await equipeTelas();
    await evaluate(`(() => {
      function folder(name){const files=new Map(),folders=new Map();return {name,files,folders,async getDirectoryHandle(name,opts={}){if(!folders.has(name)){if(!opts.create)throw Error('Pasta ausente');folders.set(name,folder(name));}return folders.get(name);},async getFileHandle(name,opts={}){if(!opts.create&&!files.has(name))throw Error('Arquivo ausente');return {async createWritable(){return {async write(bytes){files.set(name,bytes);},async close(){},async abort(){}};},async getFile(){return new File([files.get(name)],name);}};}};}
      window.testHD=folder('HD-EXTERNO');window.showDirectoryPicker=async()=>window.testHD;
      document.getElementById('abaBackup').click();document.getElementById('backupIniciar').click();
    })()`);
    await wait(
      "document.getElementById('backupStatus').textContent.startsWith('Backup concluído e conferido')",
    );
    await evaluate(
      `(() => {const saved=[...window.testHD.folders.values()][0];if(!saved.files.has('dados.json')||!saved.folders.has('anexos'))throw Error('Cópia incompleta');window.showDirectoryPicker=async()=>saved;document.getElementById('backupVerificar').click();})()`,
    );
    await wait("document.getElementById('backupStatus').textContent.startsWith('Backup íntegro')");
    // Backup simplificado (K1 a K4): 4 itens, como no protótipo, e o último backup com registros.
    await evaluate(
      "(()=>{const l=[...document.querySelectorAll('#backupOpcoes label')].map(n=>n.textContent.trim()).join('|');if(l!=='Cadastros|Cards|Vistorias|Anexos')throw Error('Itens do backup: '+l);const u=document.getElementById('backupUltimo').textContent;if(!/às \\d{2}:\\d{2} · \\d+ registros?$/.test(u))throw Error('Último backup: '+u);if(document.getElementById('backupUltimoSelo').textContent!=='OK')throw Error('Selo do backup')})()",
    );
    await capture('backup-desktop');
    await evaluate(
      "document.querySelector('.workspace-actions button').click();document.getElementById('aiKey').value='chave-nao-real-para-teste';document.getElementById('aiPrompt').value='Abra um card de teste pela IA no Be Urban 214';document.getElementById('aiForm').requestSubmit()",
    );
    await wait(
      "document.querySelectorAll('#aiActions .ai-action-confirm').length===1 && document.getElementById('aiDialog').getAttribute('aria-busy')==='false'",
    );
    if ([...records.values()].some((row) => row.data.titulo === 'Card criado pela IA'))
      throw Error('IA gravou antes da confirmação');
    await capture('ia-acao-desktop');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await evaluate(
      "if(document.getElementById('aiDialog').scrollWidth>document.getElementById('aiDialog').clientWidth+1)throw Error('Revisão da ação excedeu a largura do celular')",
    );
    await capture('ia-acao-mobile');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await evaluate("document.querySelector('#aiActions .ai-action-confirm').click()");
    await wait(
      "document.getElementById('aiActions').textContent.includes('execução confirmada') && document.getElementById('aiDialog').getAttribute('aria-busy')==='false'",
    );
    if (
      [...records.values()].filter((row) => row.data.titulo === 'Card criado pela IA').length !== 1
    )
      throw Error('Confirmação não criou exatamente um card');
    await evaluate(
      "document.getElementById('aiDialog').querySelector('.workspace-heading button').click()",
    );
    const partialHistory = {
      id: '8000000000099999',
      version: 1,
      owner_id: master.id,
      hotel: null,
      data: {
        id: '8000000000099999',
        hotel: 'Condomínio a conferir',
        apartamento: 'A conferir',
        titulo: 'Histórico parcial de teste',
        descricao: 'Dados da origem preservados',
        status: 'Em andamento',
        anexos: [],
        importacao: {
          parcial: true,
          faseOriginal: 'Pendente Fornecedor',
          criadorOriginal: 'Equipe da origem',
          criadoEmLocal: '2024-01-02T10:00:00',
        },
      },
    };
    records.set('ordensServico/' + partialHistory.id, partialHistory);
    await evaluate(
      `BookStore.includeRecord('ordensServico',${JSON.stringify(partialHistory)});mostrarAba('os');abrirOS('${partialHistory.id}')`,
    );
    await wait("document.getElementById('cardActivity').textContent.includes('Histórico parcial')");
    await evaluate(
      "if(!document.getElementById('osDetalheStatus').disabled||!document.getElementById('botaoFinalizarOS').hidden||!document.getElementById('botaoReabrirOS').hidden||document.querySelector('#cardActivity details form')||!document.getElementById('osDetalhes').textContent.includes('Não informada'))throw Error('Histórico parcial tratado como card operacional')",
    );
    await capture('historico-parcial');
    partialHistory.data.hotel = 'Unique Residence';
    partialHistory.hotel = 'Unique Residence';
    partialHistory.data.apartamento = '1001';
    partialHistory.data.importacao.condominioPeloTitulo = 'Unique Residence';
    partialHistory.version++;
    await evaluate(
      `BookStore.includeRecord('ordensServico',${JSON.stringify(partialHistory)});abrirOS('${partialHistory.id}')`,
    );
    await wait(
      "document.getElementById('cardActivity').textContent.includes('imóvel identificado pelo título') && document.getElementById('osDetalhes').textContent.includes('Unique Residence')",
    );
    await capture('historico-unique');
    await evaluate("document.getElementById('osDetalhesModal').style.display='none'");
    records.delete('ordensServico/' + partialHistory.id);
    await evaluate("BookAPI.request('/api/logout',{method:'POST',body:'{}'})");
    await send('Page.navigate', { url: base + '/login.html' });
    await wait("typeof entrar === 'function'");
    await evaluate(
      "document.getElementById('login').value='cliente@example.com';document.getElementById('senha').value='senha';document.querySelector('form').requestSubmit()",
    );
    await wait(
      "location.pathname === '/cliente/cliente.html' && typeof abrirChamado === 'function'",
    );
    await capture('cliente-desktop');
    // No computador nada pode ficar por cima do conteúdo do portal (o menu do celular já ficou).
    await evaluate(
      "(()=>{const b=document.querySelector('body > nav.mobile-bottom');if(b&&b.getClientRects().length)throw Error('Menu do celular aparece no computador');for(const el of document.querySelectorAll('main h2, main label, main button')){const r=el.getBoundingClientRect();if(!r.width||!r.height)continue;const hit=document.elementFromPoint(r.left+2,r.top+r.height/2);if(hit&&!el.contains(hit)&&!hit.contains(el)&&hit.closest('body > nav, body > header'))throw Error('Conteúdo do portal coberto: '+el.textContent.trim().slice(0,40));}})()",
    );
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await evaluate(
      "if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Rolagem horizontal no cliente');",
    );
    await capture('cliente-mobile');
    await tap('.client-quick-actions button');
    await wait("document.body.dataset.clientView==='form'");
    await capture('cliente-formulario-mobile');
    await tap('.mobile-bottom [data-mobile-tab="tickets"]');
    await wait("document.body.dataset.clientView==='tickets'");
    await capture('cliente-chamados-mobile');
    await tap('.mobile-bottom [data-mobile-tab="chat"]');
    await wait("!document.getElementById('chatCliente').hidden");
    await capture('cliente-chat-mobile');
    await evaluate('alternarChatCliente()');
    await tap('.mobile-bottom [data-mobile-tab="home"]');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const ticketId = await evaluate(`(async()=>{
      const hotels=[...document.getElementById('hotel').options].filter(o=>o.value).map(o=>o.value);
      if(hotels.join('|')!=='Be Urban|Lume Alto da Boa Vista')throw Error('Permissões do cliente');
      const hotel=document.getElementById('hotel');hotel.value='Be Urban';hotel.dispatchEvent(new Event('change'));
      if(document.getElementById('apartamento').options.length!==7)throw Error('Apartamentos do cliente');
      document.getElementById('apartamento').value='214';document.getElementById('assunto').value='Chamado pelo cliente';document.getElementById('descricao').value='Teste completo de chamado com foto';
      document.getElementById('categoria').selectedIndex=1;
      const canvas=document.createElement('canvas');canvas.width=2;canvas.height=2;const photo=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      const selection=new DataTransfer();selection.items.add(new File([photo],'chamado.png',{type:'image/png'}));document.getElementById('arquivo').files=selection.files;mostrarArquivo();
      await abrirChamado({preventDefault(){}});
      const ticket=JSON.parse(BookStore.getItem('chamados')).find(c=>c.assunto==='Chamado pelo cliente');if(!ticket||!ticket.anexoData.startsWith('/api/files/'))throw Error('Chamado do cliente não salvo');
      alternarChatCliente();document.getElementById('chamadoChat').value=String(ticket.id);selecionarConversaCliente();document.getElementById('textoCliente').value='Mensagem do cliente';
      await enviarMensagemCliente({preventDefault(){}});
      if(!document.getElementById('mensagensCliente').textContent.includes('Mensagem do cliente'))throw Error('Enviar chat cliente');
      if((await fetch('/api/finance')).status!==403)throw Error('Financeiro acessível pelo cliente');
      if((await fetch('/api/backup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({selected:['chamados']})})).status!==403)throw Error('Backup acessível pelo cliente');
      return ticket.id;
    })()`);
    await capture('chat-cliente-com-mensagem');
    await evaluate(
      "BookAPI.request('/api/login',{method:'POST',body:JSON.stringify({login:'master@example.com',senha:'senha'})})",
    );
    await send('Page.navigate', { url: base + '/adm/admin.html' });
    await wait("typeof mostrarAba === 'function' && !document.body.hidden");
    await evaluate(
      `(async()=>{mostrarAba('chat');await abrirConversaChat('cliente@example.com',${JSON.stringify(String(ticketId))});document.getElementById('textoAdmin').value='Resposta do administrador';await enviarMensagemAdmin({preventDefault(){}});if(!document.getElementById('mensagensAdmin').textContent.includes('Resposta do administrador'))throw Error('Resposta do chat');abrirChamado(${ticketId});document.getElementById('modal').style.display='none';})()`,
    );
    await capture('chat-admin-com-mensagem');
    // Chat (etapa 4): página sem rolagem, lista e conversa rolando por dentro, rodapé de envio
    // visível e sem nada por cima; no celular, acima do menu de baixo.
    const pressKey = async (key, code, keyCode, text) => {
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key,
        code,
        windowsVirtualKeyCode: keyCode,
        ...(text ? { text } : {}),
      });
      await send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key,
        code,
        windowsVirtualKeyCode: keyCode,
      });
    };
    const checkChatLayout = (label) =>
      evaluate(`(()=>{
        const d=document.documentElement;
        if(d.scrollHeight>innerHeight+1||d.scrollWidth>innerWidth+1)throw Error('Página do chat rola em ${label}: '+d.scrollWidth+'x'+d.scrollHeight);
        if(document.scrollingElement.scrollTop>0)throw Error('Página do chat desceu em ${label}');
        for(const sel of ['#textoAdmin','#enviarAdmin']){
          const e=document.querySelector(sel),r=e.getBoundingClientRect();
          if(!r.width||!r.height||r.top<-0.5||r.left<-0.5||r.bottom>innerHeight+0.5||r.right>innerWidth+0.5)throw Error('Rodapé de envio fora da tela em ${label}: '+sel+' '+JSON.stringify(r));
          for(const [x,y] of [[r.left+10,r.top+r.height/2],[r.right-10,r.top+r.height/2],[r.left+r.width/2,r.top+4],[r.left+r.width/2,r.bottom-4]]){const hit=document.elementFromPoint(x,y);if(!hit||!e.contains(hit))throw Error('Rodapé de envio coberto em ${label}: '+sel+' por '+(hit?.id||String(hit?.className?.baseVal??hit?.className??'')||hit?.tagName));}
        }
        const menu=document.querySelector('body > nav.mobile-bottom');
        if(menu&&menu.getClientRects().length&&document.getElementById('chatCompositor').getBoundingClientRect().bottom>menu.getBoundingClientRect().top+0.5)throw Error('Rodapé de envio atrás do menu de baixo em ${label}');
        for(const sel of ['#listaConversasChat','#mensagensAdmin'])if(!['auto','scroll'].includes(getComputedStyle(document.querySelector(sel)).overflowY))throw Error('Sem rolagem interna em ${label}: '+sel);
        for(const n of document.querySelectorAll('#visaoChat *')){if(!n.getClientRects().length||n.closest('.sr-only')||n.matches('input,textarea'))continue;const s=getComputedStyle(n);if(['hidden','clip'].includes(s.overflowX)&&n.scrollWidth>n.clientWidth+2&&!n.matches('.feed,.cl-list,.iscroll,.cl-groups,.cx,.info,.th,.cl,.chips'))throw Error('Texto cortado no chat em ${label}: '+n.className+' '+n.textContent.trim().slice(0,40));}
      })()`);
    // Mensagens suficientes para a conversa rolar por dentro.
    await evaluate(
      `(async()=>{for(let i=1;i<=14;i++)await BookStore.sendChat(${JSON.stringify(String(ticketId))},'Linha de teste '+i+' com texto para ocupar a conversa');mostrarConversasChat();const f=document.getElementById('mensagensAdmin');if(f.scrollHeight<=f.clientHeight)throw Error('Conversa não rola por dentro');if(Math.abs(f.scrollTop+f.clientHeight-f.scrollHeight)>2)throw Error('Conversa não abriu no fim');})()`,
    );
    for (const [width, height] of [
      [1440, 1000],
      [1366, 657],
      [1280, 560],
    ]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await evaluate('mostrarConversasChat()');
      await checkChatLayout(width + 'x' + height);
      if (width === 1366) await capture('chat-admin-1366x657');
      if (width === 1280) await capture('chat-admin-1280x560');
    }
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    // Lista de conversas pelo teclado: foco na conversa, Enter abre, foco continua visível.
    await evaluate(
      "conversaSelecionada='';chamadoSelecionado='';document.getElementById('chatCx').classList.remove('open');mostrarConversasChat();if(!document.getElementById('textoAdmin').disabled)throw Error('Campo de mensagem ativo sem conversa');document.querySelector('#listaConversasChat .cv').focus();",
    );
    await pressKey('Enter', 'Enter', 13, '\r');
    await wait(
      "!document.getElementById('textoAdmin').disabled && document.querySelector('#listaConversasChat .cv.on')?.getAttribute('aria-current')==='true' && document.querySelector('#cabecalhoConversaChat .t b')?.textContent==='Chamado pelo cliente'",
    );
    await evaluate(
      "(()=>{const a=document.activeElement;if(!a.matches('#listaConversasChat .cv'))throw Error('Foco saiu da lista ao abrir a conversa');if(getComputedStyle(a).outlineStyle==='none')throw Error('Foco da lista sem contorno visível');if(!document.querySelector('label[for=textoAdmin]')?.textContent.trim())throw Error('Campo de mensagem sem rótulo')})()",
    );
    // Nota interna: só a equipe vê; Enter envia e Shift+Enter não envia.
    await tap('#chatCompositor [data-chat-modo="nota"]');
    await evaluate(
      "(()=>{const c=document.getElementById('textoAdmin');if(!document.getElementById('chatCompositor').classList.contains('notemode'))throw Error('Modo nota');c.focus();c.value='Nota da equipe';})()",
    );
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
      modifiers: 8,
    });
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
      modifiers: 8,
    });
    await evaluate(
      "if(document.querySelector('#mensagensAdmin .mg.note'))throw Error('Shift+Enter enviou a nota')",
    );
    await pressKey('Enter', 'Enter', 13, '\r');
    await wait(
      "!!document.querySelector('#mensagensAdmin .mg.note .nlabel') && document.getElementById('textoAdmin').value===''",
    );
    // Responder à mensagem do cliente.
    await tap('#chatCompositor [data-chat-modo="texto"]');
    await evaluate(
      "(()=>{const m=[...document.querySelectorAll('#mensagensAdmin .mg:not(.me)')].at(-1);m.querySelector('[data-acao-msg=responder]').click();if(document.getElementById('chatBarra').hidden)throw Error('Barra de resposta');const c=document.getElementById('textoAdmin');c.value='Respondendo ao cliente';})()",
    );
    await pressKey('Enter', 'Enter', 13, '\r');
    await wait(
      "[...document.querySelectorAll('#mensagensAdmin .mg.me .quote')].some(q=>q.textContent.includes('Mensagem do cliente')) && document.getElementById('chatBarra').hidden",
    );
    // Editar (até 1 minuto) e apagar a própria mensagem.
    await evaluate(
      "(()=>{const m=[...document.querySelectorAll('#mensagensAdmin .mg.me')].at(-1);m.querySelector('[data-acao-msg=editar]').click();const c=document.getElementById('textoAdmin');if(c.value!=='Respondendo ao cliente')throw Error('Edição sem o texto');c.value='Resposta corrigida';})()",
    );
    await pressKey('Enter', 'Enter', 13, '\r');
    await wait(
      "[...document.querySelectorAll('#mensagensAdmin .mg.me')].at(-1).textContent.includes('Resposta corrigida') && [...document.querySelectorAll('#mensagensAdmin .mg.me')].at(-1).querySelector('.meta').textContent.includes('editada')",
    );
    await evaluate(
      "window.__confirm=window.confirm;window.confirm=()=>true;[...document.querySelectorAll('#mensagensAdmin .mg.me')].at(-1).querySelector('[data-acao-msg=apagar]').click();",
    );
    await wait(
      "[...document.querySelectorAll('#mensagensAdmin .mg')].at(-1).classList.contains('deleted')",
    );
    await evaluate('window.confirm=window.__confirm');
    // Chamar alguém: a pessoa entra nos participantes e a conversa registra o aviso.
    await wait("!!document.querySelector('#chatInfo .pts')");
    await tap('#cabecalhoConversaChat [data-chat-acao="chamar"]');
    await wait(
      "document.getElementById('chatChamarDialog').open && !!document.querySelector('#chatChamarLista .callp')",
    );
    await capture('chat-chamar');
    await tap('#chatChamarLista .callp');
    await wait(
      "!document.getElementById('chatChamarDialog').open && document.querySelectorAll('#chatInfo .pt').length===2 && !!document.querySelector('#mensagensAdmin .sys')",
    );
    await capture('chat-admin-funcoes');
    // Detalhes abre e fecha; fundo da conversa muda e fica guardado.
    await tap('#cabecalhoConversaChat [data-chat-acao="detalhes"]');
    await wait("document.getElementById('chatCx').classList.contains('noinfo')");
    await tap('#cabecalhoConversaChat [data-chat-acao="detalhes"]');
    await wait("!document.getElementById('chatCx').classList.contains('noinfo')");
    await tap('#chatInfo [data-fundo="liso"]');
    await wait(
      "document.getElementById('chatCx').classList.contains('wp-liso') && document.querySelector('#chatInfo [data-fundo=liso]').getAttribute('aria-pressed')==='true'",
    );
    await tap('#chatInfo [data-fundo="padrao"]');
    // Finalizar deixa a conversa só para leitura; Reabrir devolve o rodapé de envio.
    await tap('#cabecalhoConversaChat [data-chat-acao="finalizar"]');
    await wait(
      "!document.getElementById('chatFechado').hidden && document.getElementById('textoAdmin').disabled && !document.querySelector('#mensagensAdmin .acts')",
    );
    await capture('chat-admin-finalizado');
    await tap('#chatFechadoReabrir');
    await wait(
      "document.getElementById('chatFechado').hidden && !document.getElementById('textoAdmin').disabled",
    );
    // Chat, parte 2: anexos (foto, vídeo, PDF, planilha), câmera, áudio gravado, abas dos
    // Detalhes, favoritos, etiquetas, remover participante e o grupo Equipe.
    await tap('#chatAnexar');
    await wait(
      "!document.getElementById('chatMenuAnexo').hidden && document.querySelectorAll('#chatMenuAnexo [data-anexo]').length===4 && document.getElementById('chatAnexar').getAttribute('aria-expanded')==='true'",
    );
    await capture('chat-anexar-menu');
    // Cada opção abre o seletor certo, sem deixar campo de arquivo na página.
    await evaluate(
      "window.__escolhas=[];window.__clickOriginal=HTMLInputElement.prototype.click;HTMLInputElement.prototype.click=function(){if(this.type==='file')window.__escolhas.push([this.accept,this.multiple,this.getAttribute('capture'),this.isConnected]);else return window.__clickOriginal.call(this)};",
    );
    for (const opcao of ['documento', 'midia', 'planilha', 'camera']) {
      if (opcao !== 'documento') await tap('#chatAnexar');
      await tap(`#chatMenuAnexo [data-anexo="${opcao}"]`);
    }
    await evaluate(
      `(()=>{HTMLInputElement.prototype.click=window.__clickOriginal;const e=window.__escolhas;if(e.length!==4)throw Error('Seletores de arquivo: '+JSON.stringify(e));if(e[0][0]!=='application/pdf,.pdf'||!e[1][0].includes('video/mp4')||!e[2][0].includes('.xlsx')||e[3][0]!=='image/*'||e[3][2]!=='environment'||e[3][1])throw Error('Tipos dos seletores: '+JSON.stringify(e));if(e.some(x=>x[3]))throw Error('Campo de arquivo ficou na página');if(!document.getElementById('chatMenuAnexo').hidden)throw Error('Menu de anexo não fechou');})()`,
    );
    // Envio de foto (PNG de verdade), vídeo, PDF e planilha: o servidor confere o tipo real.
    await evaluate(`(async()=>{
      const canvas=document.createElement('canvas');canvas.width=64;canvas.height=48;const g=canvas.getContext('2d');g.fillStyle='#1e7a45';g.fillRect(0,0,64,48);g.fillStyle='#fff';g.fillRect(8,8,20,20);
      const png=await new Promise(r=>canvas.toBlob(r,'image/png'));
      const enviados=[
        await enviarArquivoChat(new File([png],'foto do chuveiro.png',{type:'image/png'})),
        await enviarArquivoChat(new File([new Uint8Array([0,0,0,24,102,116,121,112,109,112,52,50,0,0,0,0])],'video.mp4',{type:'video/mp4'})),
        await enviarArquivoChat(new File(['%PDF-1.4\\n1 0 obj<<>>endobj\\n%%EOF'],'Orçamento chuveiro.pdf',{type:'application/pdf'})),
        await enviarArquivoChat(new File(['PK\\u0003\\u0004....[Content_Types].xml....xl/workbook.xml'],'Materiais novembro.xlsx',{type:''})),
      ];
      if(enviados.some(x=>!x))throw Error('Anexo não enviado: '+JSON.stringify(enviados)+' '+document.getElementById('avisoChat').textContent);
      // Tipo trocado (texto com nome de foto) é recusado pelo servidor e avisado na tela.
      if(await enviarArquivoChat(new File(['<html>'],'falsa.png',{type:'image/png'})))throw Error('Foto falsa aceita');
      if(!/não corresponde/.test(document.getElementById('avisoChat').textContent))throw Error('Aviso do tipo falso: '+document.getElementById('avisoChat').textContent);
    })()`);
    await wait(
      "(()=>{const img=document.querySelector('#mensagensAdmin .media.img img');return img&&img.complete&&img.naturalWidth===64&&!!document.querySelector('#mensagensAdmin .media.vid video')&&document.querySelectorAll('#mensagensAdmin a.file').length===2})()",
    );
    await evaluate(`(async()=>{
      const pdf=[...document.querySelectorAll('#mensagensAdmin a.file')].find(a=>a.textContent.includes('Orçamento'));
      const xls=[...document.querySelectorAll('#mensagensAdmin a.file')].find(a=>a.textContent.includes('Materiais'));
      if(!pdf||pdf.target!=='_blank'||pdf.hasAttribute('download')||!pdf.querySelector('.fi.pdf')||!/PDF/.test(pdf.textContent))throw Error('Cartão do PDF');
      if(!xls||xls.getAttribute('download')!=='Materiais novembro.xlsx'||!xls.querySelector('.fi.xls')||!/Planilha/.test(xls.textContent))throw Error('Cartão da planilha');
      const foto=await fetch(document.querySelector('#mensagensAdmin .media.img img').src);
      if(foto.status!==200||foto.headers.get('content-type')!=='image/png'||!/sandbox/.test(foto.headers.get('content-security-policy')))throw Error('Download da foto');
      const planilha=await fetch(xls.href);
      if(!/^attachment/.test(planilha.headers.get('content-disposition')||''))throw Error('Planilha deveria só baixar');
      if((await fetch('/api/chats/arquivo/..%2F..%2Fsegredo')).status!==400)throw Error('Caminho inválido aceito');
      const prev=[...document.querySelectorAll('#listaConversasChat .cv.on small .txt')].map(x=>x.textContent).join();
      if(!prev.includes('Materiais novembro.xlsx'))throw Error('Prévia do último anexo: '+prev);
    })()`);
    await capture('chat-anexos');
    // Áudio: com o campo vazio o botão vira microfone; grava, mostra o tempo e envia.
    await evaluate(
      "(()=>{const b=document.getElementById('enviarAdmin');if(document.getElementById('textoAdmin').value)throw Error('Campo deveria estar vazio');if(b.getAttribute('aria-label')!=='Gravar áudio'||b.querySelector('[data-icon]')?.dataset.icon!=='mic'||b.classList.contains('send'))throw Error('Botão do microfone');})()",
    );
    await tap('#enviarAdmin');
    await wait(
      "!document.getElementById('chatGravando').hidden && document.getElementById('chatLinha').hidden",
    );
    await delay(1300);
    await evaluate(
      "if(document.getElementById('chatGravandoTempo').textContent==='0:00')throw Error('Tempo da gravação parado')",
    );
    await capture('chat-gravando-audio');
    await tap('#chatEnviarAudio');
    await wait(
      "(()=>{const a=[...document.querySelectorAll('#mensagensAdmin .mg .audio')].at(-1);return !!a&&!!a.querySelector('audio[src^=\"/api/chats/arquivo/\"]')&&document.getElementById('chatGravando').hidden&&!document.getElementById('chatLinha').hidden})()",
    );
    // Cancelar a gravação não envia nada.
    const audios = await evaluate("document.querySelectorAll('#mensagensAdmin .audio').length");
    await tap('#enviarAdmin');
    await wait("!document.getElementById('chatGravando').hidden");
    await tap('#chatGravando [data-chat-acao="cancelarGravacao"]');
    await wait("document.getElementById('chatGravando').hidden");
    await delay(400);
    if ((await evaluate("document.querySelectorAll('#mensagensAdmin .audio').length")) !== audios)
      throw Error('Gravação cancelada foi enviada');
    // Tocar o áudio gravado: o botão vira pausa.
    await evaluate(
      "[...document.querySelectorAll('#mensagensAdmin .audio [data-tocar]')].at(-1).click()",
    );
    await wait(
      "[...document.querySelectorAll('#mensagensAdmin .audio [data-tocar]')].at(-1).getAttribute('aria-label')==='Pausar áudio'",
    );
    await evaluate(
      "[...document.querySelectorAll('#mensagensAdmin .audio [data-tocar]')].at(-1).click()",
    );
    await wait(
      "[...document.querySelectorAll('#mensagensAdmin .audio [data-tocar]')].at(-1).getAttribute('aria-label')==='Ouvir áudio'",
    );
    const audioGravado = [...chatFiles.values()].find((f) => f.type.startsWith('audio/'));
    if (!audioGravado || audioGravado.type !== 'audio/webm' || audioGravado.bytes.length < 100)
      throw Error('Áudio gravado não chegou como WebM');
    // Em nota interna não há anexo nem áudio (a 31 não aceita arquivo em nota).
    await tap('#chatCompositor [data-chat-modo="nota"]');
    await evaluate(
      "(()=>{if(!document.getElementById('chatAnexar').disabled)throw Error('Anexo em nota');const b=document.getElementById('enviarAdmin');if(b.getAttribute('aria-label')==='Gravar áudio')throw Error('Áudio em nota')})()",
    );
    await tap('#chatCompositor [data-chat-modo="texto"]');
    // Detalhes: abas Mídia (foto e vídeo), Anexos (PDF e planilha) e Favoritos.
    await wait(
      "(()=>{const t=[...document.querySelectorAll('#chatInfo .itabs [data-aba-info]')].map(b=>b.textContent).join('|');return t==='Mídia2|Anexos2|Favoritos0'&&document.querySelectorAll('#chatInfo .thumbs .thumb').length===2&&!!document.querySelector('#chatInfo .thumb img')})()",
    );
    await tap('#chatInfo [data-aba-info="anexos"]');
    await wait(
      "document.querySelectorAll('#chatInfo .ifiles .file').length===2 && document.querySelector('#chatInfo [data-aba-info=anexos]').getAttribute('aria-selected')==='true'",
    );
    await capture('chat-detalhes-anexos');
    // Favoritar: estrela na mensagem, marca na bolha e lista na aba Favoritos (só a própria pessoa).
    await evaluate(
      "[...document.querySelectorAll('#mensagensAdmin .mg:not(.me)')].at(-1).querySelector('[data-acao-msg=favoritar]').click()",
    );
    await wait(
      "[...document.querySelectorAll('#mensagensAdmin .mg:not(.me)')].at(-1).querySelector('.meta .fav-on') && [...document.querySelectorAll('#mensagensAdmin .mg:not(.me)')].at(-1).querySelector('[data-acao-msg=favoritar]').getAttribute('aria-pressed')==='true'",
    );
    await tap('#chatInfo [data-aba-info="favoritos"]');
    await wait(
      "document.querySelectorAll('#chatInfo .ifavs .ifav').length===1 && document.querySelector('#chatInfo .ifav').textContent.includes('Mensagem do cliente')",
    );
    await capture('chat-detalhes-favoritos');
    await tap('#chatInfo .ifav');
    await wait("!!document.querySelector('#mensagensAdmin .mg.flash')");
    await evaluate(
      "[...document.querySelectorAll('#mensagensAdmin .mg:not(.me)')].at(-1).querySelector('[data-acao-msg=favoritar]').click()",
    );
    await wait("document.querySelectorAll('#chatInfo .ifavs .ifav').length===0");
    await tap('#chatInfo [data-aba-info="midia"]');
    // Etiquetas: menu do protótipo (buscar, criar com cor, marcar e desmarcar).
    await tap('#cabecalhoConversaChat [data-tag]');
    await wait("!!document.querySelector('.chat-tgm #chatTgBusca')");
    await evaluate(
      "(()=>{const i=document.getElementById('chatTgBusca');i.value='Urgente';i.dispatchEvent(new Event('input',{bubbles:true}));})()",
    );
    await wait("!!document.querySelector('.chat-tgm [data-tg-criar]')");
    await tap('.chat-tgm [data-tg-cor="o"]');
    await wait(
      "document.querySelector('.chat-tgm [data-tg-cor=o]').getAttribute('aria-pressed')==='true'",
    );
    await capture('chat-etiquetas-criar');
    await tap('.chat-tgm [data-tg-criar]');
    await wait(
      "document.querySelector('#cabecalhoConversaChat [data-tag] .tgc')?.textContent==='1' && !!document.querySelector('#listaConversasChat .cv.on .tags .tg.o') && !!document.querySelector('#chatInfo .itags .tg.o') && document.querySelector('.chat-tgm .ti2')?.getAttribute('aria-selected')==='true'",
    );
    await capture('chat-etiquetas');
    await tap('.chat-tgm .ti2');
    await wait("!document.querySelector('#cabecalhoConversaChat [data-tag] .tgc')");
    await tap('.chat-tgm .ti2');
    await wait(
      "document.querySelector('#cabecalhoConversaChat [data-tag] .tgc')?.textContent==='1'",
    );
    await pressKey('Escape', 'Escape', 27);
    await wait("!document.querySelector('.chat-tgm')");
    // Busca da lista também acha pela etiqueta.
    await evaluate(
      "(()=>{const b=document.getElementById('buscaConversaChat');b.value='urgente';b.dispatchEvent(new Event('input'));if(!document.querySelector('#listaConversasChat .cv.on'))throw Error('Busca por etiqueta');b.value='';b.dispatchEvent(new Event('input'));})()",
    );
    // Remover participante: some dos Detalhes e a conversa registra o aviso.
    await wait(
      "document.querySelectorAll('#chatInfo .pt').length===2 && !!document.querySelector('#chatInfo .pt-x')",
    );
    await tap('#chatInfo .pt-x');
    await wait(
      "document.querySelectorAll('#chatInfo .pt').length===1 && [...document.querySelectorAll('#mensagensAdmin .sys')].some(s=>s.textContent.includes('removeu'))",
    );
    // Telas de computador com anexos e etiquetas: sem rolagem da página e rodapé visível.
    for (const [width, height] of [
      [1366, 657],
      [1280, 560],
      [1440, 1000],
    ]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await evaluate('mostrarConversasChat()');
      await checkChatLayout('anexos ' + width + 'x' + height);
      if (width !== 1440) await capture(`chat-anexos-${width}x${height}`);
    }
    // Grupo Equipe: a conversa da equipe entra na lista, com quem escreveu e leitura.
    teamRows.push({
      id: crypto.randomUUID(),
      autorId: users[1]?.id || '33333333-3333-4333-8333-333333333333',
      autorTipo: 'admin',
      autorNome: users[1]?.nome || 'Supervisão',
      tipo: 'texto',
      texto: 'Conferir os materiais até sexta, por favor.',
      criadaEm: new Date(Date.now() - 60000).toISOString(),
      editadaEm: null,
      apagada: false,
      respostaA: null,
      alvoNome: null,
    });
    await evaluate('carregarEquipeChat()');
    await wait(
      "document.querySelector('#gruposChat [data-grupo=equipe] em')?.textContent==='1' && document.getElementById('chatBadge').textContent!=='0'",
    );
    await tap('#gruposChat [data-grupo="equipe"]');
    await wait("!!document.querySelector('#listaConversasChat .cv[data-chave=equipe].unread')");
    await tap('#listaConversasChat .cv[data-chave="equipe"]');
    await wait(
      "document.querySelector('#cabecalhoConversaChat .t b')?.textContent==='Equipe' && !!document.querySelector('#mensagensAdmin .mg:not(.me) .who2') && !document.querySelector('#listaConversasChat .cv[data-chave=equipe].unread') && !document.querySelector('#cabecalhoConversaChat [data-chat-acao=chamar]')",
    );
    if (!teamReads.get(master.id)) throw Error('Leitura da equipe não gravada');
    await evaluate(
      "(()=>{const c=document.getElementById('textoAdmin');c.focus();c.value='Separei a resistência no estoque.';c.dispatchEvent(new Event('input'));})()",
    );
    await pressKey('Enter', 'Enter', 13, '\r');
    await wait(
      "[...document.querySelectorAll('#mensagensAdmin .mg.me')].at(-1)?.textContent.includes('Separei a resistência') && document.getElementById('textoAdmin').value===''",
    );
    await evaluate(
      `(async()=>{if(!await enviarArquivoChat(new File(['%PDF-1.4\\n%%EOF'],'Escala da equipe.pdf',{type:'application/pdf'})))throw Error('Anexo na equipe: '+document.getElementById('avisoChat').textContent)})()`,
    );
    await wait(
      "[...document.querySelectorAll('#mensagensAdmin .mg.me')].at(-1)?.querySelector('a.file')?.textContent.includes('Escala da equipe')",
    );
    if (!teamRows.at(-1).anexo?.caminho.includes('/equipe/'))
      throw Error('Anexo da equipe fora da pasta equipe');
    await capture('chat-equipe');
    await tap('#gruposChat [data-grupo="abertos"]');
    await evaluate(`abrirConversaChat('cliente@example.com',${JSON.stringify(String(ticketId))})`);
    await wait(
      "document.querySelector('#cabecalhoConversaChat .t b')?.textContent==='Chamado pelo cliente'",
    );
    // Celular: lista, conversa com voltar e Detalhes em tela cheia.
    for (const width of [320, 360, 390, 430]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: width === 320 ? 568 : 844,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await evaluate(
        "document.getElementById('chatCx').classList.add('open');mostrarConversasChat();window.scrollTo(0,0)",
      );
      await checkChatLayout('celular ' + width);
      // Gravando áudio no celular pequeno: rodapé de gravação inteiro na tela e sem nada por cima.
      if (width === 320) {
        await tap('#enviarAdmin');
        await wait("!document.getElementById('chatGravando').hidden");
        await evaluate(
          "(()=>{for(const sel of ['#chatEnviarAudio','#chatGravando [data-chat-acao=cancelarGravacao]','#chatGravandoTempo']){const r=document.querySelector(sel).getBoundingClientRect();if(!r.width||r.left<0||r.right>innerWidth+0.5||r.bottom>innerHeight+0.5)throw Error('Gravação fora da tela: '+sel);const h=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);if(!document.querySelector(sel).contains(h))throw Error('Gravação coberta: '+sel)}if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Gravação rola de lado')})()",
        );
        await capture('chat-gravando-mobile-320');
        await tap('#chatGravando [data-chat-acao="cancelarGravacao"]');
        await wait("document.getElementById('chatGravando').hidden");
      }
      if (width === 390) {
        await capture('chat-conversa-mobile');
        await tap('#cabecalhoConversaChat [data-chat-acao="detalhes"]');
        await wait(
          "(()=>{const r=document.getElementById('chatInfo').getBoundingClientRect();return r.top<=0.5&&r.height>=innerHeight-1&&r.width>=innerWidth-1})()",
        );
        await capture('chat-detalhes-mobile');
        await tap('#chatInfo [data-chat-acao="fecharDetalhes"]');
        await wait("!document.getElementById('chatCx').classList.contains('showinfo')");
        await tap('#cabecalhoConversaChat [data-chat-acao="voltar"]');
        await wait(
          "!document.getElementById('chatCx').classList.contains('open') && document.querySelector('#chatCx .cl').getClientRects().length>0",
        );
        await capture('chat-lista-mobile');
        await tap('#listaConversasChat .cv');
        await wait(
          "document.getElementById('chatCx').classList.contains('open') && !document.getElementById('textoAdmin').disabled",
        );
      }
    }
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await evaluate(
      "BookAPI.request('/api/login',{method:'POST',body:JSON.stringify({login:'cliente@example.com',senha:'senha'})})",
    );
    await send('Page.navigate', { url: base + '/cliente/cliente.html' });
    await wait(
      "typeof abrirChamado === 'function' && location.pathname === '/cliente/cliente.html'",
    );
    await evaluate(
      `(async()=>{alternarChatCliente();document.getElementById('chamadoChat').value=${JSON.stringify(String(ticketId))};await renderizarConversaCliente();if(!document.getElementById('mensagensCliente').textContent.includes('Resposta do administrador'))throw Error('Cliente não recebeu resposta');})()`,
    );
    await evaluate('sair()');
    await wait(
      "location.pathname === '/login.html' && typeof BookAPI !== 'undefined' && document.readyState === 'complete'",
    );
    if (users[1].tabs.join('|') !== 'vistorias') throw Error('Permissões por aba não foram salvas');
    await evaluate(
      "BookAPI.request('/api/login',{method:'POST',body:JSON.stringify({login:'pessoa@example.com',senha:'senha'})})",
    );
    await send('Page.navigate', { url: base + '/adm/admin.html' });
    await wait("typeof mostrarAba === 'function' && !document.body.hidden");
    await evaluate(
      "if(!document.getElementById('abaFinanceiro').hidden||!document.getElementById('abaOS').hidden||document.getElementById('abaVistorias').hidden||document.getElementById('visaoInicio').hidden)throw Error('Permissões por aba na interface');mostrarAba('financeiro');if(!document.getElementById('visaoFinanceiro').hidden)throw Error('Aba negada abriu');",
    );
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    // Quem só tem Vistorias: sem Chat e sem Bases no celular; o Mais não mostra o que não pode abrir.
    await evaluate(
      "if(!document.querySelector('.casca-bottom [data-mobile-tab=\"chat\"]').hidden||!document.querySelector('.casca-bottom [data-mobile-tab=\"bases\"]').hidden)throw Error('Atalho sem permissao')",
    );
    await tap('.casca-bottom [data-mobile-tab="more"]');
    await wait("!document.getElementById('visaoMais').hidden");
    await evaluate(
      "(()=>{const rows=[...document.querySelectorAll('#visaoMais .casca-hubrow b')].map(b=>b.textContent).join();if(rows!=='Modo escuro,Sair')throw Error('Mais com tela sem permissão: '+rows);})()",
    );
    await capture('permissoes-mobile');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    // No computador: o trilho só mostra o que a pessoa pode abrir; o Início só o cartão liberado,
    // e a rota do Início não traz número de aba sem permissão.
    await evaluate("location.hash='#inicio'");
    await wait(
      "!document.getElementById('visaoInicio').hidden && !document.querySelector('#visaoInicio [data-count][data-state]')",
    );
    const limitedHome = await evaluate("BookAPI.request('/api/home')");
    if (
      Object.keys(limitedHome).sort().join() !== 'inspections,referenceDate,unavailable' ||
      limitedHome.unavailable.length
    )
      throw Error('Rota do Início com número sem permissão: ' + JSON.stringify(limitedHome));
    await evaluate(
      "(()=>{const labels=[...document.querySelectorAll('.casca-rail .casca-item')].filter(n=>n.getClientRects().length).map(n=>n.querySelector('.nl').textContent.trim()).join();if(labels!=='Início,Escuro,Sair')throw Error('Trilho com item sem permissão: '+labels);if(document.querySelector('.casca-rail .casca-sep').getClientRects().length)throw Error('Traço sem itens');const titles=[...document.querySelectorAll('#visaoInicio .casca-tile b')].map(b=>b.textContent).join();if(titles!=='Vistorias'||document.querySelectorAll('#visaoInicio h2').length!==1)throw Error('Início com cartão sem permissão: '+titles);if(document.querySelector('#visaoInicio .casca-tile[data-tab=\"dashboard\"]'))throw Error('Painel do gestor sem permissão');})()",
    );
    await capture('permissoes-inicio');
    await evaluate("location.hash='#financeiro'");
    await evaluate(
      "new Promise(r=>setTimeout(r,50)).then(()=>{if(!document.getElementById('visaoFinanceiro').hidden||location.hash==='#financeiro')throw Error('Endereço abriu tela sem permissão');})",
    );
    await evaluate(
      "(()=>{document.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true}));const names=[...document.querySelectorAll('.layout-command-results button')].map(b=>b.textContent).join();document.querySelector('.layout-command').close();if(names!=='Início,Vistorias')throw Error('Busca mostra tela sem permissão: '+names);})()",
    );
    await evaluate('BookWorkspace.openNotes()');
    await wait("document.getElementById('notesList').textContent.includes('Nenhuma nota')");
    await evaluate(
      "document.getElementById('notesDialog').querySelector('.workspace-heading button').click();BookWorkspace.openSupport()",
    );
    await wait("document.getElementById('supportList').textContent.includes('Nenhum chamado')");
    await evaluate(
      "document.getElementById('supportSubject').value='Ajuda do administrador';document.getElementById('supportBody').value='Não consigo acessar uma aba';document.getElementById('supportForm').requestSubmit()",
    );
    await wait("document.querySelectorAll('#supportThread .mensagem-chat').length===1");
    await evaluate(
      "document.getElementById('supportDialog').querySelector('.workspace-heading button').click();sair()",
    );
    await wait("location.pathname === '/login.html'");
    await send('Page.navigate', { url: base + '/legal/lgpd' });
    await wait("document.readyState==='complete' && !!document.getElementById('privacyRequest')");
    await evaluate(`(() => {
      window.requestText='';const original=URL.createObjectURL;
      URL.createObjectURL=function(blob){blob.text().then(text=>window.requestText=text);return original.call(this,blob);};
      HTMLAnchorElement.prototype.click=function(){};
      document.getElementById('privacyName').value='Pessoa de teste';document.getElementById('privacyEmail').value='pessoa@example.com';
      document.getElementById('privacyRequest').requestSubmit();
    })()`);
    await wait(
      "window.requestText.includes('Pessoa de teste') && document.getElementById('privacyStatus').textContent.includes('Nenhuma solicitação foi enviada')",
    );
    await capture('lgpd-desktop');
    await evaluate(
      "if(document.getElementById('themeToggle'))throw Error('Botão de tema nos documentos');document.documentElement.dataset.theme=document.documentElement.dataset.theme==='dark'?'light':'dark'",
    );
    const legalContrast = await contrastAudit();
    if (legalContrast.length)
      throw Error('Contraste nos documentos: ' + JSON.stringify(legalContrast));
    await capture('lgpd-night');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await evaluate(
      "if(document.documentElement.scrollWidth>document.documentElement.clientWidth+1)throw Error('Documento legal excedeu largura do celular')",
    );
    await capture('lgpd-mobile');
    for (const page of ['privacidade', 'termos', 'cookies', 'reembolso', 'empresa']) {
      await send('Page.navigate', { url: base + '/legal/' + page });
      await wait(
        "document.readyState==='complete' && !!document.querySelector('.lp-nav [aria-current=page]')",
      );
      await capture('legal-' + page);
    }
    if (errors.length) throw new Error(errors.join('; '));
    const visualFailures = visualResults.filter(
      (r) => r.contrast.length || r.clipped.length || r.images.length,
    );
    if (process.env.BOOK_PREVIEW_DIR)
      fs.writeFileSync(
        path.join(path.resolve(process.env.BOOK_PREVIEW_DIR), 'visual-report.json'),
        JSON.stringify(visualResults, null, 2),
      );
    if (visualFailures.length) {
      const unique = new Map();
      for (const r of visualFailures)
        for (const kind of ['contrast', 'clipped', 'images'])
          for (const issue of r[kind]) {
            const key = r.theme + kind + JSON.stringify(issue);
            if (!unique.has(key))
              unique.set(key, {
                state: r.state,
                theme: r.theme,
                width: r.width,
                kind,
                ...(typeof issue === 'object' ? issue : { source: issue }),
              });
          }
      throw Error(
        'Revisão visual: ' +
          JSON.stringify({ states: visualResults.length, issues: [...unique.values()] }),
      );
    }
    if (dialogs.length) throw new Error('Alertas inesperados: ' + dialogs.join('; '));
    console.log(
      JSON.stringify({
        browser: 'Chrome headless',
        tabs,
        catalogCheck,
        created: 1,
        permissionsUpdated: 1,
        tabPermissions: true,
        privateNotes: true,
        masterSupport: true,
        supportStatusCounters: true,
        dailyReminder: true,
        chatSupportNotifications: true,
        feedbackWithPhotoAndService: true,
        teamEvaluations: true,
        aiChat: 'simulated',
        aiCardWithConfirmation: true,
        cardReopening: true,
        cardLifecycle: true,
        inspectionWithPhoto: true,
        inventorySaved: true,
        clientTicketWithPhoto: true,
        chatBothDirections: true,
        clientPermissions: true,
        backupAndVerification: true,
        responsiveWidths: [320, 360, 390, 430, 1440],
        cardBoardByPhase: true,
        singleCardBoard: true,
        processBoards: ['chamados', 'vistorias', 'danos', 'feedbacks'],
        dragBetweenPhases: true,
        ownerApprovalAndAdvance: true,
        financeByPayer: true,
        teamUsersAndSectors: true,
        basesP6: ['condominios', 'onboarding', 'estoque'],
        cardWindowLowLaptop: ['1366x657', '1280x560'],
        cardWindowKeyboard: true,
        chatNoPageScroll: ['1440x1000', '1366x657', '1280x560', 320, 360, 390, 430],
        chatComposerVisible: true,
        chatListKeyboard: true,
        chatFunctions: ['nota', 'responder', 'editar', 'apagar', 'chamar', 'finalizar', 'fundo'],
        chatFunctions2: [
          'anexar-menu',
          'foto',
          'video',
          'pdf',
          'planilha',
          'tipo-real',
          'camera',
          'audio-gravar-enviar-cancelar-tocar',
          'midia-anexos-favoritos',
          'favoritar',
          'etiquetas',
          'remover-participante',
          'grupo-equipe',
        ],
        interFont: true,
        mobileBottomNavigation: true,
        mobileMoreMenu: true,
        cascaRailAndTop: true,
        homeNumbersFromRoute: true,
        cascaPermissions: true,
        cascaErrorPages: true,
        cascaNotices: true,
        mobileClientHome: true,
        externalDisk: 'simulated',
        logout: true,
        uncaughtErrors: 0,
      }),
    );
  } finally {
    socket?.close();
    child.kill();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await delay(500);
    if (path.dirname(path.resolve(profile)) === path.resolve(os.tmpdir()))
      try {
        fs.rmSync(profile, { recursive: true, force: true });
      } catch {
        /* Browser cleanup can finish after process exit. */
      }
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
