// Proprietário no card (pacote P8): o que a pessoa pode fazer no card, aprovação do proprietário
// com o print e pagamento adiantado pela Book Santos. As regras valem no banco (migrações 033, 036 e
// 038); aqui só se lê o estado para a tela explicar antes de tentar e se chamam as funções do banco.
const { randomUUID } = require('node:crypto');
const Money = require('../../assets/money');
const { hotelFolder } = require('../../assets/catalog');
const { canTab } = require('../permissions');
const { fileBuffer } = require('../operations');
const { fail, readBody } = require('../app/http');

const ROUTES = [
  '/api/cards/actions',
  '/api/owner/approval',
  '/api/owner/advance',
  '/api/owner/advance/cancel',
];
const validCard = (id) => typeof id === 'string' && /^\d{1,16}$/.test(id);
const validVersion = (version, min = 0) => Number.isSafeInteger(version) && version >= min;
const cents = (value) => {
  try {
    return BigInt(Money.decimal(value ?? '0').replace('.', ''));
  } catch {
    return 0n;
  }
};
const fromCents = (value) => `${value / 100n}.${String(value % 100n).padStart(2, '0')}`;
// Mesmo custo de book_owner_card_cost (033): o maior entre o total gravado e serviço + material.
function cardCost(doc) {
  const f = doc?.fechamento || {};
  const total = cents(f.custoTotal),
    parts = cents(f.valorServico) + cents(f.valorMaterial);
  return total > parts ? total : parts;
}
function approvalView(row) {
  if (!row) return null;
  return {
    amount: fromCents(cents(row.approved_amount)),
    by: row.approved_by_name,
    at: row.approved_at,
    file: row.attachment || null,
    version: Number(row.version),
  };
}
function advanceView(row) {
  if (!row) return null;
  return {
    amount: fromCents(cents(row.amount)),
    status: row.status,
    advancedBy: row.advanced_by_name,
    advancedAt: row.advanced_at,
    chargedBy: row.charged_by_name || null,
    chargedAt: row.charged_at || null,
    receivedBy: row.received_by_name || null,
    receivedAt: row.received_at || null,
    cancelledBy: row.cancelled_by_name || null,
    cancelledAt: row.cancelled_at || null,
    reason: row.cancel_reason || null,
    version: Number(row.version),
  };
}
async function canFinalize(provider, token, user) {
  try {
    return (await provider.canFinalize(token, user)) === true;
  } catch {
    // Sem a migração dos setores (030) o banco não tem a regra: a tela não bloqueia.
    return null;
  }
}
async function cardActions(provider, token, user, id) {
  const card = await provider.record(token, 'ordensServico', id);
  if (!card) throw fail(404, 'Card indisponível ou sem acesso.');
  const doc = card.data || {};
  const cost = cardCost(doc);
  const result = {
    id,
    version: Number(card.version),
    hotel: card.hotel || doc.hotel,
    apartment: doc.apartamento || '',
    status: doc.status || 'Aberta',
    payer: doc.fechamento?.responsavelPagamento || '',
    cost: fromCents(cost),
    canFinalize: await canFinalize(provider, token, user),
    ownerRules: true,
    limit: null,
    approval: null,
    advance: null,
  };
  try {
    const [limit, state] = await Promise.all([
      provider.ownerLimit(token, result.hotel, result.apartment),
      provider.ownerState(token, id),
    ]);
    result.limit = limit === null || limit === undefined ? null : fromCents(cents(limit));
    result.approval = approvalView(state.approval);
    result.advance = advanceView(state.advance);
  } catch (error) {
    if (error.status !== 503) throw error;
    // Migrações 033 a 038 ainda não aplicadas: sem limite, aprovação nem adiantamento.
    result.ownerRules = false;
  }
  const limit = result.limit === null ? null : cents(result.limit);
  result.approved = !!result.approval && cents(result.approval.amount) >= cost;
  result.needsApproval = limit !== null && cost > limit && !result.approved;
  result.canAdvance = result.payer === 'Proprietário';
  return result;
}

async function handleOwner({ app, req, url, route, user, session, quota, json }) {
  if (!ROUTES.includes(route)) return false;
  const { provider } = app;
  const token = session.accessToken;
  if (user.funcao !== 'adm' || !canTab(user, 'os')) throw fail(403, 'Sem acesso aos cards.');
  if (route === '/api/cards/actions') {
    if (req.method !== 'GET') throw fail(405, 'Método inválido.');
    const id = url.searchParams.get('id');
    if (!id) return json(200, { canFinalize: await canFinalize(provider, token, user) });
    if (!validCard(id)) throw fail(400, 'Card inválido.');
    return json(200, await cardActions(provider, token, user, id));
  }
  if (req.method !== 'POST') throw fail(405, 'Método inválido.');
  quota('owner:' + user.id, 20, 'Aguarde antes de salvar novamente.');
  if (route === '/api/owner/approval') {
    const input = await readBody(req, 8 * 1024 * 1024);
    if (
      !input ||
      !validCard(input.id) ||
      !validVersion(input.version) ||
      typeof input.amount !== 'string' ||
      !input.file ||
      typeof input.file.nome !== 'string' ||
      !input.file.nome.trim() ||
      input.file.nome.length > 200 ||
      typeof input.file.dados !== 'string'
    )
      throw fail(400, 'Informe o valor aprovado e o print da aprovação.');
    let amount;
    try {
      amount = Money.parse(input.amount);
    } catch {
      throw fail(400, 'Informe o valor aprovado pelo proprietário.');
    }
    const file = fileBuffer(input.file.dados);
    if (!file.type.startsWith('image/') && file.type !== 'application/pdf')
      throw fail(400, 'O print deve ser uma imagem (JPG, PNG, WEBP ou GIF) ou um PDF.');
    const card = await provider.record(token, 'ordensServico', input.id);
    if (!card) throw fail(404, 'Card indisponível ou sem acesso.');
    // O print fica na pasta de quem marca, no condomínio do card (regra da 033 e da 041).
    const path = `${user.id}/${hotelFolder(card.hotel || card.data?.hotel)}/${randomUUID()}`;
    await provider.upload(token, path, file.bytes, file.type);
    try {
      await provider.ownerApprovalMark(token, {
        id: input.id,
        version: input.version,
        amount,
        fileRef: '/api/files/' + path,
        fileName: input.file.nome.trim(),
      });
    } catch (error) {
      await provider.removeFiles(token, [path]).catch(() => {});
      throw error;
    }
    return json(200, await cardActions(provider, token, user, input.id));
  }
  const input = await readBody(req, 8192);
  if (!input || !validCard(input.id)) throw fail(400, 'Card inválido.');
  if (route === '/api/owner/advance') {
    if (
      !validVersion(input.version) ||
      !['a_cobrar', 'cobrado', 'recebido'].includes(input.status) ||
      (input.amount !== undefined && input.amount !== null && typeof input.amount !== 'string')
    )
      throw fail(400, 'Adiantamento inválido.');
    let amount = null;
    if (input.amount) {
      try {
        amount = Money.parse(input.amount);
      } catch {
        throw fail(400, 'Informe o valor a cobrar do proprietário.');
      }
    }
    await provider.ownerAdvanceSave(token, { ...input, amount });
  } else {
    if (
      !validVersion(input.version, 1) ||
      typeof input.reason !== 'string' ||
      input.reason.trim().length < 3 ||
      input.reason.trim().length > 300
    )
      throw fail(400, 'Informe o motivo do cancelamento (3 a 300 caracteres).');
    await provider.ownerAdvanceCancel(token, {
      id: input.id,
      version: input.version,
      reason: input.reason.trim(),
    });
  }
  return json(200, await cardActions(provider, token, user, input.id));
}

module.exports = { handleOwner, cardCost };
