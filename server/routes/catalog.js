// Imóveis: informações de acesso, remoção, cobertura de vistorias, apartamentos, acesso,
// cadastro pelo Onboarding e o script /assets/catalog.js gerado por usuário.
const { canTab } = require('../permissions');
const { validateCatalog, visibleHotels } = require('../catalog-management');
const { fail, readBody } = require('../app/http');

const APARTMENT_FIELDS = [
  'lockPassword',
  'safePassword',
  'wifiName',
  'wifiPassword',
  'masterPassword',
  'cleaningPassword',
  'governancePassword',
  'propertyPassword',
  'adminPassword',
  'accessNotes',
];

async function handleProperty({ app, req, url, route, user, session, json }) {
  const { provider } = app;
  if (
    !['/api/apartment-info', '/api/onboarding/remove', '/api/inspections/coverage'].includes(route)
  )
    return false;
  const tab =
    route === '/api/apartment-info'
      ? 'condominios'
      : route === '/api/onboarding/remove'
        ? 'onboarding'
        : 'vistorias';
  if (user.funcao !== 'adm' || !canTab(user, tab)) throw fail(403, 'Sem acesso a esta operação.');
  if (route === '/api/inspections/coverage') {
    if (req.method !== 'GET') throw fail(405, 'Método inválido.');
    return json(200, await provider.inspectionCoverage(session.accessToken));
  }
  if (
    !['GET', 'POST'].includes(req.method) ||
    (route === '/api/onboarding/remove' && req.method !== 'POST')
  )
    throw fail(405, 'Método inválido.');
  const input =
    req.method === 'GET'
      ? {
          hotel: url.searchParams.get('hotel'),
          apartment: url.searchParams.get('apartment'),
        }
      : await readBody(req, 45000);
  if (
    typeof input.hotel !== 'string' ||
    input.hotel.length > 100 ||
    !input.hotel ||
    (input.apartment != null &&
      (typeof input.apartment !== 'string' || !/^[A-Za-z0-9 -]{1,20}$/.test(input.apartment))) ||
    (route === '/api/apartment-info' && !input.apartment)
  )
    throw fail(400, 'Imóvel inválido.');
  if (!(await visibleHotels(provider, session.accessToken, user)).includes(input.hotel))
    throw fail(403, 'Sem acesso ao condomínio.');
  if (route === '/api/onboarding/remove') {
    if (input.confirm !== input.hotel + (input.apartment ? ' / ' + input.apartment : ''))
      throw fail(400, 'Confirme o imóvel que deseja remover.');
    return json(200, await provider.removeCatalog(session.accessToken, input));
  }
  if (
    req.method === 'POST' &&
    (!Number.isSafeInteger(input.version) ||
      input.version < 0 ||
      !input.fields ||
      typeof input.fields !== 'object' ||
      Array.isArray(input.fields) ||
      Object.entries(input.fields).some(
        ([k, v]) =>
          !APARTMENT_FIELDS.includes(k) ||
          typeof v !== 'string' ||
          v.length > (k === 'accessNotes' ? 6000 : 256),
      ))
  )
    throw fail(400, 'Informações inválidas.');
  return json(
    200,
    await provider.apartmentInfo(
      session.accessToken,
      req.method === 'GET' ? { hotel: input.hotel, apartment: input.apartment } : input,
    ),
  );
}

// Pacote P6 (Bases, migração 44): campos do apartamento. Fechadura eletrônica é só sim ou não;
// senha de fechadura, Wi-Fi e CPF não entram aqui (decisão 10B).
const optionalInt = (value, min, max) =>
  value === null || (Number.isSafeInteger(value) && value >= min && value <= max);
const optionalBool = (value) => value === null || typeof value === 'boolean';
function apartmentProfile(input, { register }) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw fail(400, 'Dados inválidos.');
  const value = {
    hotel: input.hotel,
    apartment: typeof input.apartment === 'string' ? input.apartment.trim().toUpperCase() : '',
    block:
      typeof input.block === 'string' && input.block.trim()
        ? input.block.trim().replace(/\s+/g, ' ').toUpperCase()
        : null,
    bedrooms: input.bedrooms ?? null,
    guests: input.guests ?? null,
    pet: input.pet ?? null,
    lock: input.lock ?? null,
  };
  if (
    typeof value.hotel !== 'string' ||
    !value.hotel ||
    value.hotel.length > 100 ||
    !(register ? /^[A-Z0-9]{1,16}$/ : /^[A-Za-z0-9 -]{1,20}$/).test(value.apartment) ||
    (input.block != null && typeof input.block !== 'string') ||
    (value.block !== null && !/^[A-Z0-9][A-Z0-9 -]{0,9}$/.test(value.block)) ||
    !optionalInt(value.bedrooms, 0, 20) ||
    !optionalInt(value.guests, 1, 50) ||
    !optionalBool(value.pet) ||
    !optionalBool(value.lock)
  )
    throw fail(
      400,
      register
        ? 'Confira o número (só letras e números), o bloco, os quartos e os hóspedes.'
        : 'Confira o bloco, os quartos e os hóspedes.',
    );
  if (!register) {
    if (!Number.isSafeInteger(input.version) || input.version < 0)
      throw fail(400, 'Versão inválida. Abra o apartamento de novo.');
    value.version = input.version;
  }
  return value;
}
async function handleBases({ app, req, route, user, session, quota, json }) {
  const { provider } = app;
  if (!route.startsWith('/api/bases/')) return false;
  if (user.funcao !== 'adm') throw fail(403, 'Sem acesso a esta operação.');
  if (route === '/api/bases/condominiums') {
    if (req.method !== 'GET') throw fail(405, 'Método inválido.');
    if (!canTab(user, 'condominios')) throw fail(403, 'Sem acesso a Condomínios.');
    return json(200, await provider.condominiumSummary(session.accessToken));
  }
  if (route === '/api/bases/apartments') {
    if (req.method === 'GET') {
      if (!canTab(user, 'condominios') && !canTab(user, 'onboarding'))
        throw fail(403, 'Sem acesso aos apartamentos.');
      return json(200, await provider.apartmentProfiles(session.accessToken));
    }
    if (req.method !== 'POST') throw fail(405, 'Método inválido.');
    if (!canTab(user, 'onboarding')) throw fail(403, 'Sem acesso ao Onboarding.');
    const input = apartmentProfile(await readBody(req, 4096), { register: true });
    if (!(await visibleHotels(provider, session.accessToken, user)).includes(input.hotel))
      throw fail(403, 'Sem acesso ao condomínio.');
    quota('catalog:' + user.id, 20, 'Aguarde um minuto antes de cadastrar novamente.');
    return json(200, await provider.registerApartment(session.accessToken, input));
  }
  if (route === '/api/bases/apartments/profile') {
    if (req.method !== 'POST') throw fail(405, 'Método inválido.');
    if (!canTab(user, 'condominios') && !canTab(user, 'onboarding'))
      throw fail(403, 'Sem acesso aos apartamentos.');
    const input = apartmentProfile(await readBody(req, 4096), { register: false });
    if (!(await visibleHotels(provider, session.accessToken, user)).includes(input.hotel))
      throw fail(403, 'Sem acesso ao condomínio.');
    return json(200, await provider.saveApartmentProfile(session.accessToken, input));
  }
  throw fail(404, 'Rota não encontrada.');
}

async function handleCatalog(ctx) {
  const { app, req, route, user, session, quota, json } = ctx;
  const { provider } = app;
  if (await handleProperty(ctx)) return true;
  if (await handleBases(ctx)) return true;
  if (route === '/api/apartments' && req.method === 'GET')
    return json(200, await provider.apartments(session.accessToken));
  if (route === '/api/access' && req.method === 'GET')
    return json(200, await visibleHotels(provider, session.accessToken, user));
  if (route === '/api/onboarding/catalog' && req.method === 'POST') {
    if (!canTab(user, 'onboarding')) throw fail(403, 'Sem acesso ao Onboarding.');
    const input = validateCatalog(await readBody(req, 16384));
    if (
      input.kind === 'apartments' &&
      !(await visibleHotels(provider, session.accessToken, user)).includes(input.hotel)
    )
      throw fail(403, 'Sem acesso ao condomínio.');
    quota('catalog:' + user.id, 20, 'Aguarde um minuto antes de cadastrar novamente.');
    if (!provider.saveCatalog)
      throw fail(503, 'Aplique a migração 202610290016_onboarding_catalog.sql no Supabase.');
    return json(200, await provider.saveCatalog(session.accessToken, input));
  }
  return false;
}

// Fora de /api/: só chega aqui com sessão válida (arquivo protegido).
async function handleCatalogScript({ app, req, res, route, user, session }) {
  if (!(route === '/assets/catalog.js' && req.method === 'GET')) return false;
  const { provider } = app;
  const visible = await visibleHotels(provider, session.accessToken, user);
  const rows = await provider.apartments(session.accessToken);
  res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
  res.end(
    `window.BookCatalog = ${JSON.stringify({ hotels: visible, apartments: Object.fromEntries(visible.map((hotel) => [hotel, rows.filter((r) => r.hotel === hotel).map((r) => r.apartment)])) })};`,
  );
  return true;
}

module.exports = { handleCatalog, handleCatalogScript };
