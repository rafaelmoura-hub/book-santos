// Financeiro (somente leitura, administradores com a aba liberada).
const Periods = require('../../assets/periods');
const { canTab } = require('../permissions');
const { validId } = require('../operations');
const { fail } = require('../app/http');

function period(url) {
  try {
    return Periods.range(url.searchParams.get('period') || 'all', url.searchParams.get('date'));
  } catch (error) {
    throw fail(400, error.message);
  }
}

async function handleFinance({ app, req, url, route, user, session, json }) {
  if (!(['/api/finance', '/api/finance/payers'].includes(route) && req.method === 'GET'))
    return false;
  if (!canTab(user, 'financeiro')) throw fail(403, 'Sem acesso ao financeiro.');
  if (user.funcao !== 'adm') throw fail(403, 'Financeiro disponível somente para administradores.');
  if (route === '/api/finance/payers') {
    // Tabela por quem paga (migração 042). Sem a 042 aplicada, cai no resumo antigo, que só tem
    // cards e total: a tela mostra serviço e material como indisponíveis.
    const { start, end } = period(url);
    try {
      return json(200, await app.provider.financePayers(session.accessToken, start, end));
    } catch (error) {
      if (error.status !== 503) throw error;
      const old = await app.provider.finance(session.accessToken, null, null, start, end);
      const payers = old.groups.map((group) => ({
        payer: group.payer,
        cards: Number(group.count),
        service: null,
        material: null,
        total: group.total,
        finalized: group.finalized,
      }));
      return json(200, { payers, total: null, partial: true });
    }
  }
  const payer = url.searchParams.get('payer');
  const cursor = url.searchParams.get('cursor');
  if ((payer && payer.length > 200) || (cursor && !validId(cursor)))
    throw fail(400, 'Consulta financeira inválida.');
  const { start, end } = period(url);
  return json(200, await app.provider.finance(session.accessToken, payer, cursor, start, end));
}

module.exports = { handleFinance };
