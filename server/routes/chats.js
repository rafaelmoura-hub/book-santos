// Chat dos chamados (cliente ou governança com a equipe): lista, envio, leitura, edição, exclusão
// e "chamar alguém" nas tabelas do chat (migrações 31 e 35). Parte 2 (migração 40): anexos,
// remover participante, favoritos, etiquetas e a conversa da equipe. Quem vê e quem pode o quê é
// decidido no banco; aqui só a forma do pedido e o TIPO REAL de cada arquivo são conferidos.
const { randomUUID } = require('node:crypto');
const { canTab } = require('../permissions');
const { uuid } = require('../workspace');
const { boundedBytes } = require('../security');
const { CHAT_FILE_LIMIT, chatFile, chatFilePath, servedType } = require('../chat-files');
const { fail, readBody } = require('../app/http');

const ROUTES = [
  '/api/chats',
  '/api/chats/send',
  '/api/chats/file',
  '/api/chats/read',
  '/api/chats/edit',
  '/api/chats/delete',
  '/api/chats/people',
  '/api/chats/invite',
  '/api/chats/remove',
  '/api/chats/favorite',
  '/api/chats/tags',
  '/api/chats/tag',
  '/api/chats/equipe',
  '/api/chats/equipe/send',
  '/api/chats/equipe/file',
  '/api/chats/equipe/read',
  '/api/chats/equipe/edit',
  '/api/chats/equipe/delete',
];
const FILE_PREFIX = '/api/chats/arquivo/';
// Nota interna, participantes, "chamar", remover e etiquetas são só da equipe (o banco também recusa).
const STAFF_ONLY = [
  '/api/chats/people',
  '/api/chats/invite',
  '/api/chats/remove',
  '/api/chats/tags',
  '/api/chats/tag',
];
const canChat = (user) => user.funcao === 'cliente' || canTab(user, 'chat');
const textOk = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= 2000;
const captionOk = (value) =>
  value === undefined || value === null || (typeof value === 'string' && value.length <= 2000);
const replyOk = (value) => value === undefined || value === null || uuid(value);
// Corpo JSON com o arquivo em base64: 25 MB viram cerca de 33,4 MB.
const FILE_BODY_LIMIT = Math.ceil(CHAT_FILE_LIMIT / 3) * 4 + 64 * 1024;

// Envia o arquivo para a pasta da conversa e grava a mensagem; se a mensagem não for aceita, o
// arquivo enviado é apagado (a política da 31 só deixa apagar arquivo que nenhuma mensagem usa).
async function sendWithFile({ provider, token, user, folder, input, requestId, post }) {
  const file = chatFile(input.arquivo);
  const filename = `${user.id}/${folder}/${randomUUID()}`;
  await provider.uploadChatFile(token, filename, file.bytes, file.type);
  try {
    await post({
      kind: file.kind,
      file: {
        caminho: filename,
        nome: file.name,
        tipo: file.type,
        tamanho: file.bytes.length,
        ...(file.duration !== undefined ? { duracao: file.duration } : {}),
      },
    });
  } catch (error) {
    await provider
      .removeChatFiles(token, [filename])
      .catch(() =>
        console.error(JSON.stringify({ event: 'chat_attachment_cleanup_pending', requestId })),
      );
    throw error;
  }
}

async function serveChatFile({ app, req, res, route, session }) {
  if (!['GET', 'HEAD'].includes(req.method)) throw fail(405, 'Método inválido.');
  const filename = decodeURIComponent(route.slice(FILE_PREFIX.length));
  if (!chatFilePath(filename)) throw fail(400, 'Caminho de anexo inválido.');
  const file = await app.provider.chatFile(session.accessToken, filename);
  const bytes = await boundedBytes(file, CHAT_FILE_LIMIT);
  const type = servedType(file.headers.get('content-type'), bytes);
  // Imagem, vídeo, áudio e PDF abrem no navegador; planilha e tipo desconhecido só baixam.
  const inline = /^(image|video|audio)\/|^application\/pdf$/.test(type);
  const headers = {
    'Content-Type': type,
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'private, max-age=600',
    'Accept-Ranges': 'bytes',
    ...(inline ? {} : { 'Content-Disposition': 'attachment; filename="anexo"' }),
  };
  // Áudio e vídeo pedem pedaços (Range) para avançar e voltar.
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : bytes.length - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : bytes.length - 1;
    start = Math.max(0, start);
    end = Math.min(end, bytes.length - 1);
    if (start > end || start >= bytes.length) {
      res.writeHead(416, { 'Content-Range': `bytes */${bytes.length}` });
      res.end();
      return true;
    }
    res.writeHead(206, {
      ...headers,
      'Content-Range': `bytes ${start}-${end}/${bytes.length}`,
      'Content-Length': end - start + 1,
    });
    res.end(req.method === 'HEAD' ? undefined : bytes.subarray(start, end + 1));
    return true;
  }
  res.writeHead(200, { ...headers, 'Content-Length': bytes.length });
  res.end(req.method === 'HEAD' ? undefined : bytes);
  return true;
}

async function handleTeam({ provider, req, route, user, token, quota, json, requestId }) {
  if (user.funcao !== 'adm' || !canTab(user, 'avaliacoes'))
    throw fail(403, 'Sem acesso à conversa da equipe.');
  if (route === '/api/chats/equipe') {
    if (req.method !== 'GET') throw fail(405, 'Método inválido.');
    return json(200, await provider.teamChat(token, user.id));
  }
  if (req.method !== 'POST') throw fail(405, 'Método inválido.');
  quota('chats:' + user.id, 60, 'Aguarde antes de enviar novamente.');
  if (route === '/api/chats/equipe/file') {
    quota('chats-file:' + user.id, 20, 'Aguarde antes de enviar outro anexo.');
    const input = await readBody(req, FILE_BODY_LIMIT);
    if (!uuid(input?.id) || !captionOk(input.texto) || !replyOk(input.respostaA))
      throw fail(400, 'Anexo inválido.');
    await sendWithFile({
      provider,
      token,
      user,
      folder: 'equipe',
      input,
      requestId,
      post: (extra) =>
        provider.sendTeamChat(token, {
          id: input.id,
          texto: (input.texto || '').trim(),
          respostaA: input.respostaA || null,
          ...extra,
        }),
    });
    return json(200, { ok: true });
  }
  const input = await readBody(req);
  if (route === '/api/chats/equipe/send') {
    if (!uuid(input?.id) || !textOk(input.texto))
      throw fail(400, 'Escreva uma mensagem de até 2000 caracteres.');
    if (input.tipo !== undefined && !['texto', 'nota'].includes(input.tipo))
      throw fail(400, 'Tipo de mensagem inválido.');
    if (!replyOk(input.respostaA)) throw fail(400, 'Mensagem respondida inválida.');
    await provider.sendTeamChat(token, {
      id: input.id,
      texto: input.texto.trim(),
      tipo: input.tipo === 'nota' ? 'nota' : 'texto',
      respostaA: input.respostaA || null,
    });
    return json(200, { ok: true });
  }
  if (route === '/api/chats/equipe/edit') {
    if (!uuid(input?.id) || !textOk(input.texto))
      throw fail(400, 'Escreva uma mensagem de até 2000 caracteres.');
    await provider.editTeamChat(token, { id: input.id, texto: input.texto.trim() });
    return json(200, { ok: true });
  }
  if (route === '/api/chats/equipe/delete') {
    if (!uuid(input?.id)) throw fail(400, 'Mensagem inválida.');
    await provider.deleteTeamChat(token, { id: input.id });
    return json(200, { ok: true });
  }
  if (typeof input?.seen !== 'string' || !Number.isFinite(Date.parse(input.seen)))
    throw fail(400, 'Leitura inválida.');
  await provider.readTeamChat(token, { seen: input.seen });
  return json(200, { ok: true });
}

async function handleChats({ app, req, res, url, route, user, session, quota, json, requestId }) {
  const file = route.startsWith(FILE_PREFIX);
  if (!file && !ROUTES.includes(route)) return false;
  if (!canChat(user)) throw fail(403, 'Sem acesso ao chat.');
  // Download: o banco decide quem lê (dono do arquivo ou quem lê a mensagem que o usa).
  if (file) return serveChatFile({ app, req, res, route, session });
  if (STAFF_ONLY.includes(route) && user.funcao !== 'adm')
    throw fail(403, 'Somente a equipe chama alguém para a conversa.');
  const { provider } = app;
  const token = session.accessToken;
  if (route.startsWith('/api/chats/equipe'))
    return handleTeam({ provider, req, route, user, token, quota, json, requestId });
  if (route === '/api/chats') {
    if (req.method !== 'GET') throw fail(405, 'Método inválido.');
    return json(
      200,
      await (provider.chatThreads ? provider.chatThreads(token) : provider.ticketChats(token)),
    );
  }
  if (route === '/api/chats/people') {
    if (req.method !== 'GET') throw fail(405, 'Método inválido.');
    const ticket = url.searchParams.get('ticket');
    if (!uuid(ticket)) throw fail(400, 'Conversa inválida.');
    return json(200, await provider.ticketPeople(token, ticket));
  }
  if (route === '/api/chats/tags' && req.method === 'GET')
    return json(200, await provider.chatTags(token));
  if (req.method !== 'POST') throw fail(405, 'Método inválido.');
  quota('chats:' + user.id, 60, 'Aguarde antes de enviar novamente.');
  if (route === '/api/chats/file')
    quota('chats-file:' + user.id, 20, 'Aguarde antes de enviar outro anexo.');
  const input = await readBody(req, route === '/api/chats/file' ? FILE_BODY_LIMIT : undefined);
  if (route === '/api/chats/favorite') {
    if (!['suporte', 'equipe'].includes(input?.origem) || !uuid(input.id))
      throw fail(400, 'Mensagem inválida.');
    if (typeof input.favorita !== 'boolean') throw fail(400, 'Favorito inválido.');
    return json(
      200,
      await provider.favoriteChat(token, {
        origem: input.origem,
        id: input.id,
        favorita: input.favorita,
      }),
    );
  }
  if (route === '/api/chats/tags') {
    const nome = typeof input?.nome === 'string' ? input.nome.trim() : '';
    if (!nome || nome.length > 40 || !['n', 'o', 'g', 'b'].includes(input.cor))
      throw fail(400, 'Informe o nome (até 40 caracteres) e a cor da etiqueta.');
    return json(200, await provider.chatTags(token, { nome, cor: input.cor }));
  }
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
    await provider.sendTicketChat(token, {
      id: input.id,
      chamadoId,
      texto: input.texto.trim(),
      ...(input.tipo === 'nota' ? { tipo: 'nota' } : {}),
      ...(input.respostaA ? { respostaA: input.respostaA } : {}),
    });
    return json(200, { ok: true });
  }
  if (route === '/api/chats/file') {
    if (!uuid(input.id) || !captionOk(input.texto) || !replyOk(input.respostaA))
      throw fail(400, 'Anexo inválido.');
    // A conversa do chamado dá a pasta do arquivo (e nasce aqui, se for o primeiro envio).
    const thread = await provider.ticketThread(token, chamadoId);
    if (!uuid(thread?.id)) throw fail(502, 'Conversa indisponível. Atualize e tente novamente.');
    await sendWithFile({
      provider,
      token,
      user,
      folder: thread.id,
      input,
      requestId,
      post: (extra) =>
        provider.sendTicketFile(token, {
          id: input.id,
          chamadoId,
          texto: (input.texto || '').trim(),
          respostaA: input.respostaA || null,
          ...extra,
        }),
    });
    return json(200, { ok: true });
  }
  if (route === '/api/chats/edit') {
    if (!uuid(input.id) || !textOk(input.texto))
      throw fail(400, 'Escreva uma mensagem de até 2000 caracteres.');
    await provider.editTicketChat(token, { id: input.id, texto: input.texto.trim() });
    return json(200, { ok: true });
  }
  if (route === '/api/chats/delete') {
    if (!uuid(input.id)) throw fail(400, 'Mensagem inválida.');
    await provider.deleteTicketChat(token, { id: input.id });
    return json(200, { ok: true });
  }
  if (route === '/api/chats/invite' || route === '/api/chats/remove') {
    const usuario = input.usuario ?? null,
      setor = input.setor ?? null;
    if (!uuid(input.ticket) || (usuario === null) === (setor === null))
      throw fail(400, 'Escolha uma pessoa ou um setor.');
    if ((usuario !== null && !uuid(usuario)) || (setor !== null && !uuid(setor)))
      throw fail(400, 'Escolha uma pessoa ou um setor.');
    const target = { ticket: input.ticket, usuario, setor };
    return json(
      200,
      await (route === '/api/chats/invite'
        ? provider.inviteTicketChat(token, target)
        : provider.removeTicketParticipant(token, target)),
    );
  }
  if (route === '/api/chats/tag') {
    if (!uuid(input.ticket) || !uuid(input.etiqueta) || typeof input.marcada !== 'boolean')
      throw fail(400, 'Etiqueta inválida.');
    return json(
      200,
      await provider.tagChat(token, {
        ticket: input.ticket,
        etiqueta: input.etiqueta,
        marcada: input.marcada,
      }),
    );
  }
  if (typeof input.seen !== 'string' || !Number.isFinite(Date.parse(input.seen)))
    throw fail(400, 'Leitura inválida.');
  await provider.readTicketChat(token, { chamadoId, seen: input.seen });
  return json(200, { ok: true });
}

module.exports = { handleChats };
