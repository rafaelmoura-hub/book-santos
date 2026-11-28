// Resumo do Início e das telas de cartões (Bases, Equipe, Ajustes): os números de cada cartão,
// numa chamada só. Cada número só é consultado se quem pede tem a aba dele; sem a aba, o número
// não vem na resposta. As consultas são as mesmas das abas, com o token de quem pede (RLS do banco).
const Periods = require('../../assets/periods');
const { canTab } = require('../permissions');
const { visibleHotels } = require('../catalog-management');
const { fail } = require('../app/http');

// Fases que encerram o processo: não contam como "abertos".
const CLOSED_SERVICES = ['Resolvido', 'Recusa proprietário'];
const CLOSED_DAMAGES = ['Arquivado'];

const openFrom = (page, closed) =>
  Math.max(
    0,
    Number(page?.total || 0) -
      closed.reduce((sum, phase) => sum + Number(page?.counts?.[phase] || 0), 0),
  );

// Mesma regra do painel e do estoque: repor quando a quantidade for menor ou igual ao mínimo.
function stockAlerts(record) {
  const items = Array.isArray(record?.data?.itens) ? record.data.itens : [];
  return items.filter((item) => {
    const quantity = typeof item?.quantidade === 'number' ? item.quantidade : null;
    const minimum = typeof item?.minimo === 'number' ? item.minimo : 0;
    return quantity !== null && quantity <= minimum;
  }).length;
}

async function homeSummary(provider, token, user) {
  const can = (tab) => canTab(user, tab);
  const jobs = {};
  if (can('os'))
    jobs.services = async () => {
      const [all, late] = await Promise.all([
        provider.servicePage(token, 0, {}),
        provider.servicePage(token, 0, { period: 'late' }),
      ]);
      return { open: openFrom(all, CLOSED_SERVICES), overdue: Number(late?.total || 0) };
    };
  if (can('chamados'))
    jobs.tickets = async () => ({ open: Number((await provider.counts(token))?.abertos || 0) });
  if (can('vistorias'))
    jobs.inspections = async () => {
      const counts = (await provider.inspectionCoverage(token))?.counts || {};
      return {
        total: Number(counts.total || 0),
        current: Number(counts.current || 0),
        overdue: Number(counts.overdue || 0),
        missing: Number(counts.missing || 0),
      };
    };
  if (can('danos'))
    jobs.damages = async () => {
      const [all, late] = await Promise.all([
        provider.processes(token, 'danos', 0, {}),
        provider.processes(token, 'danos', 0, { period: 'late' }),
      ]);
      return { open: openFrom(all, CLOSED_DAMAGES), overdue: Number(late?.total || 0) };
    };
  if (can('feedbacks'))
    jobs.feedbacks = async () => {
      const counts = await provider.feedbackSummary(token);
      return { open: Math.max(0, Number(counts?.total || 0) - Number(counts?.done || 0)) };
    };
  if (can('condominios'))
    jobs.properties = async () => {
      const [hotels, apartments] = await Promise.all([
        visibleHotels(provider, token, user),
        provider.apartments(token),
      ]);
      const name = (hotel) => (hotel === 'Unique' ? 'Unique Residence' : hotel);
      return {
        hotels: hotels.length,
        apartments: (apartments || []).filter((row) => hotels.includes(name(row.hotel))).length,
      };
    };
  if (can('estoque'))
    jobs.stock = async () => ({
      alerts: stockAlerts(await provider.record(token, 'estoqueBookSantos', 'singleton')),
    });
  if (user.mestre) {
    jobs.users = async () => ({ count: (await provider.managedUsers(token))?.length || 0 });
    jobs.support = async () => ({
      open: Number((await provider.supportSummary(token))?.open || 0),
    });
  }
  const names = Object.keys(jobs);
  const results = await Promise.allSettled(names.map((name) => jobs[name]()));
  const summary = { unavailable: [] };
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') summary[names[index]] = result.value;
    else summary.unavailable.push(names[index]);
  });
  return summary;
}

async function handleHome({ app, req, route, user, session, read, json }) {
  if (route !== '/api/home') return false;
  if (req.method !== 'GET') throw fail(405, 'Método inválido.');
  if (user.funcao !== 'adm') throw fail(403, 'Somente administradores.');
  const today = Periods.today();
  return json(200, {
    referenceDate: today,
    ...(await read('home', () => homeSummary(app.provider, session.accessToken, user))),
  });
}

module.exports = { handleHome, homeSummary, stockAlerts };
