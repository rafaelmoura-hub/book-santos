// Painéis por processo (pacote P4): o painel pronto de cada processo, com os números reais, e os
// gráficos que o mestre e os administradores acrescentam (R13). Só administradores; o banco
// (migração 48) confere de novo a aba do processo e os condomínios de quem pede.
const { canTab } = require('../permissions');
const { fail, readBody } = require('../app/http');

const PROCESSES = ['os', 'chamados', 'vistorias', 'danos', 'feedbacks'];
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const CHARTS = ['col', 'hbar', 'linha', 'numero'];
const MEASURES = ['cards', 'custo'];
const GROUPS = ['fase', 'condominio', 'urgencia', 'pagador', 'semana'];
const PERIODS = ['30', '90', '365'];

function validChart(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw fail(400, 'Gráfico inválido.');
  const title = typeof input.title === 'string' ? input.title.trim().replace(/\s+/g, ' ') : '';
  if (!PROCESSES.includes(input.process)) throw fail(400, 'Processo inválido.');
  if (title.length < 1 || title.length > 80) throw fail(400, 'Dê um título ao gráfico (até 80).');
  if (
    !CHARTS.includes(input.chart) ||
    !MEASURES.includes(input.measure) ||
    !GROUPS.includes(input.group) ||
    !PERIODS.includes(String(input.period))
  )
    throw fail(400, 'Gráfico inválido.');
  if ((input.measure === 'custo' || input.group === 'pagador') && input.process !== 'os')
    throw fail(400, 'Custo só existe no painel dos cards.');
  return {
    process: input.process,
    title,
    chart: input.chart,
    measure: input.measure,
    group: input.group,
    period: String(input.period),
  };
}

async function handlePaineis({ app, req, url, route, user, session, read, quota, json }) {
  if (!['/api/paineis', '/api/paineis/charts', '/api/paineis/charts/remove'].includes(route))
    return false;
  const { provider } = app;
  const token = session.accessToken;
  if (user.funcao !== 'adm') throw fail(403, 'Somente administradores.');
  if (route === '/api/paineis') {
    if (req.method !== 'GET') throw fail(405, 'Método inválido.');
    const process = url.searchParams.get('process'),
      days = Number(url.searchParams.get('days') || 30),
      mine = url.searchParams.get('mine') === '1';
    if (!PROCESSES.includes(process)) throw fail(400, 'Processo inválido.');
    if (![30, 90, 365].includes(days)) throw fail(400, 'Período inválido.');
    if (!canTab(user, process)) throw fail(403, 'Sem acesso a este processo.');
    const key = `paineis:${process}:${days}:${mine ? 1 : 0}`;
    const [panel, charts, coverage] = await Promise.all([
      read(key, () => provider.panel(token, process, days, mine)),
      read('paineis:charts:' + process, () => provider.dashboards(token, process)),
      // Vistoria não tem prazo próprio: "vencidas" é o mesmo número da aba Vistorias e do Início.
      process === 'vistorias' && !mine
        ? read('paineis:coverage', () => provider.inspectionCoverage(token)).catch(() => null)
        : null,
    ]);
    if (process === 'vistorias')
      panel.overdue = coverage?.counts ? Number(coverage.counts.overdue || 0) : null;
    return json(200, { ...panel, charts: charts || [], canBuild: true });
  }
  if (req.method !== 'POST') throw fail(405, 'Método inválido.');
  quota('paineis:' + user.id, 30, 'Aguarde um minuto antes de mexer em mais gráficos.');
  const input = await readBody(req, 8192);
  if (route === '/api/paineis/charts') {
    const chart = validChart(input);
    if (!canTab(user, chart.process)) throw fail(403, 'Sem acesso a este processo.');
    return json(200, await provider.addDashboard(token, chart));
  }
  if (!input || typeof input.id !== 'string' || !UUID.test(input.id))
    throw fail(400, 'Gráfico inválido.');
  await provider.removeDashboard(token, input.id);
  return json(200, { ok: true });
}

module.exports = { handlePaineis, validChart };
