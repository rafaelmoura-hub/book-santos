// Chat dos chamados (cliente ou governança com a equipe): lista, envio e leitura nas tabelas do
// chat (migração 35). Quem vê o quê é decidido no banco; aqui só a forma do pedido é conferida.
const { canTab } = require('../permissions');
const { uuid } = require('../workspace');
const { fail, readBody } = require('../app/http');

const ROUTES = ['/api/chats', '/api/chats/send', '/api/chats/read'];
const canChat = (user) => user.funcao === 'cliente' || canTab(user, 'chat');

async function handleChats({ app, req, route, user, session, quota, json }) {
  if (!ROUTES.includes(route)) return false;
  if (!canChat(user)) throw fail(403, 'Sem acesso ao chat.');
  const { provider } = app;
  if (route === '/api/chats') {
    if (req.method !== 'GET') throw fail(405, 'Método inválido.');
    return json(200, await provider.ticketChats(session.accessToken));
  }
  if (req.method !== 'POST') throw fail(405, 'Método inválido.');
  quota('chats:' + user.id, 60, 'Aguarde antes de enviar novamente.');
  const input = await readBody(req);
  const chamadoId = input?.chamadoId;
  if (typeof chamadoId !== 'string' || !/^\d{1,16}$/.test(chamadoId))
    throw fail(400, 'Chamado inválido.');
  if (route === '/api/chats/send') {
    if (
      !uuid(input.id) ||
      typeof input.texto !== 'string' ||
      !input.texto.trim() ||
      input.texto.length > 2000
    )
      throw fail(400, 'Escreva uma mensagem de até 2000 caracteres.');
    await provider.sendTicketChat(session.accessToken, {
      id: input.id,
      chamadoId,
      texto: input.texto.trim(),
    });
    return json(200, { ok: true });
  }
  if (typeof input.seen !== 'string' || !Number.isFinite(Date.parse(input.seen)))
    throw fail(400, 'Leitura inválida.');
  await provider.readTicketChat(session.accessToken, { chamadoId, seen: input.seen });
  return json(200, { ok: true });
}

module.exports = { handleChats };
