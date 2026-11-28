// Setores da equipe (pacote P7): lista, criar, renomear, condomínios e pôr ou tirar pessoas.
// Só administradores; o banco confere de novo (migrações 30 e 45) e registra a auditoria.
const { fail, readBody } = require('../app/http');

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
// Tela: Equipe ou Terceiro. Banco: setor novo de equipe é "outro"; de terceiro é a governança
// de um condomínio (os setores fixos da 30 já existem).
const KIND_OF = { equipe: 'outro', terceiro: 'governanca' };

function validSector(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw fail(400, 'Setor inválido.');
  const editing = input.id !== undefined;
  const nome = typeof input.nome === 'string' ? input.nome.trim().replace(/\s+/g, ' ') : '';
  if (nome.length < 2 || nome.length > 80) throw fail(400, 'Dê um nome ao setor (2 a 80 letras).');
  if (
    input.hotels !== undefined &&
    input.hotels !== null &&
    (!Array.isArray(input.hotels) ||
      input.hotels.length > 500 ||
      input.hotels.some((h) => typeof h !== 'string' || !h.trim() || h.length > 120) ||
      new Set(input.hotels).size !== input.hotels.length)
  )
    throw fail(400, 'Condomínios inválidos.');
  if (editing) {
    if (
      typeof input.id !== 'string' ||
      !UUID.test(input.id) ||
      !Number.isSafeInteger(input.version) ||
      input.version < 1
    )
      throw fail(400, 'Setor inválido. Atualize a lista.');
    return { id: input.id, version: input.version, nome, hotels: input.hotels ?? null };
  }
  const kind = KIND_OF[input.tipo];
  if (!kind) throw fail(400, 'Escolha o tipo do setor.');
  if (kind === 'governanca' && input.hotels?.length !== 1)
    throw fail(400, 'Setor de terceiro é de um condomínio só. Escolha o condomínio.');
  return { version: 0, nome, kind, hotels: input.hotels ?? [] };
}

async function handleSectors({ app, req, route, user, session, quota, json }) {
  if (route !== '/api/sectors' && route !== '/api/sectors/member') return false;
  const { provider } = app;
  const token = session.accessToken;
  if (user.funcao !== 'adm')
    throw fail(403, 'Somente o mestre e os administradores organizam setores.');
  if (route === '/api/sectors' && req.method === 'GET')
    return json(200, await provider.sectors(token));
  if (req.method !== 'POST') throw fail(405, 'Método não permitido.');
  quota('sectors:' + user.id, 30, 'Aguarde um minuto antes de mexer em mais setores.');
  const input = await readBody(req, 32768);
  if (route === '/api/sectors')
    return json(200, await provider.saveSector(token, validSector(input)));
  if (
    !input ||
    typeof input.sector !== 'string' ||
    !UUID.test(input.sector) ||
    typeof input.user !== 'string' ||
    !UUID.test(input.user) ||
    typeof input.member !== 'boolean'
  )
    throw fail(400, 'Escolha o setor e a pessoa.');
  return json(
    200,
    await provider.sectorMember(token, {
      sector: input.sector,
      user: input.user,
      member: input.member,
    }),
  );
}

module.exports = { handleSectors, validSector };
