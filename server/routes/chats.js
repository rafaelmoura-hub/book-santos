// Chat dos chamados (cliente ou governança com a equipe): lista, envio, leitura, edição, exclusão
// e "chamar alguém" nas tabelas do chat (migrações 31 e 35). Quem vê e quem pode o quê é decidido
// no banco; aqui só a forma do pedido é conferida.
const { canTab } = require('../permissions');
const { uuid } = require('../workspace');
const { fail, readBody } = require('../app/http');

const ROUTES = [
  '/api/chats',
  '/api/chats/send',
  '/api/chats/read',
  '/api/chats/edit',
  '/api/chats/delete',
  '/api/chats/people',
  '/api/chats/invite',
];
// Nota interna, participantes e "chamar" são só da equipe (o banco também recusa).
const STAFF_ONLY = ['/api/chats/people', '/api/chats/invite'];
const canChat = (user) => user.funcao === 'cliente' || canTab(user, 'chat');
const textOk = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= 2000;

async function handleChats({ app, req, url, route, user, session, quota, json }) {
  if (!ROUTES.includes(route)) return false;
  if (!canChat(user)) throw fail(403, 'Sem acesso ao chat.');
  if (STAFF_ONLY.includes(route) && user.funcao !== 'adm')
    throw fail(403, 'Somente a equipe chama alguém para a conversa.');
  const { provider } = app;
  if (route === '/api/chats') {
    if (req.method !== 'GET') throw fail(405, 'Método inválido.');
    return json(200, await provider.ticketChats(session.accessToken));
  }
  if (route === '/api/chats/people') {
    if (req.method !== 'GET') throw fail(405, 'Método inválido.');
    const ticket = url.searchParams.get('ticket');
    if (!uuid(ticket)) throw fail(400, 'Conversa inválida.');
    return json(200, await provider.ticketPeople(session.accessToken, ticket));
  }
  if (req.method !== 'POST') throw fail(405, 'Método inválido.');
  quota('chats:' + user.id, 60, 'Aguarde antes de enviar novamente.');
  const input = await readBody(req);
  const chamadoId = input?.chamadoId;
  if (typeof chamadoId !== 'string' || !/^\d{1,16}$/.test(chamadoId))
    throw fail(400, 'Chamado inválido.');
  if (route === '/api/chats/send') {
    if (!uuid(input.id) || !textOk(input.texto))
      throw fail(400, 'Escreva uma mensagem de até 2000 caracteres.');
    if (input.tipo !== undefined && !['texto', 'nota'].includes(input.tipo))
      throw fail(400, 'Tipo de mensagem inválido.');
    if (input.tipo === 'nota' && user.funcao !== 'adm')
      throw fail(403, 'Somente a equipe escreve nota interna.');
    if (input.respostaA !== undefined && input.respostaA !== null && !uuid(input.respostaA))
      throw fail(400, 'Mensagem respondida inválida.');
    await provider.sendTicketChat(session.accessToken, {
      id: input.id,
      chamadoId,
      texto: input.texto.trim(),
      ...(input.tipo === 'nota' ? { tipo: 'nota' } : {}),
      ...(input.respostaA ? { respostaA: input.respostaA } : {}),
    });
    return json(200, { ok: true });
  }
  if (route === '/api/chats/edit') {
    if (!uuid(input.id) || !textOk(input.texto))
      throw fail(400, 'Escreva uma mensagem de até 2000 caracteres.');
    await provider.editTicketChat(session.accessToken, { id: input.id, texto: input.texto.trim() });
    return json(200, { ok: true });
  }
  if (route === '/api/chats/delete') {
    if (!uuid(input.id)) throw fail(400, 'Mensagem inválida.');
    await provider.deleteTicketChat(session.accessToken, { id: input.id });
    return json(200, { ok: true });
  }
  if (route === '/api/chats/invite') {
    const usuario = input.usuario ?? null,
      setor = input.setor ?? null;
    if (!uuid(input.ticket) || (usuario === null) === (setor === null))
      throw fail(400, 'Escolha uma pessoa ou um setor.');
    if ((usuario !== null && !uuid(usuario)) || (setor !== null && !uuid(setor)))
      throw fail(400, 'Escolha uma pessoa ou um setor.');
    return json(
      200,
      await provider.inviteTicketChat(session.accessToken, {
        ticket: input.ticket,
        usuario,
        setor,
      }),
    );
  }
  if (typeof input.seen !== 'string' || !Number.isFinite(Date.parse(input.seen)))
    throw fail(400, 'Leitura inválida.');
  await provider.readTicketChat(session.accessToken, { chamadoId, seen: input.seen });
  return json(200, { ok: true });
}

module.exports = { handleChats };
