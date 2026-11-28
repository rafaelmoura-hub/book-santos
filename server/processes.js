const { definitions, flowPhases, date } = require('../assets/processes');
const { uuid } = require('./workspace');
const Money = require('../assets/money');
const fail = (m) => Object.assign(new Error(m), { status: 400 });
const DAMAGE_PHOTO_MESSAGE = 'Anexe pelo menos uma foto do item danificado para abrir a quebra.';
// Etapa de conferência do card (migração 47): marcações sim/não, só guardadas; não exigem nada.
const CONFERENCE_KEYS = [
  'servicoAprovado',
  'fotosAnexadas',
  'fotosAoProprietario',
  'financeiroCiente',
];
// Na criação os anexos chegam como data URL; o conteúdo é conferido depois em storeAttachments.
const isNewImage = (a) => /^data:image\/(?:jpeg|png|webp|gif);base64,/.test(a.dados);
function validateProcess(input) {
  if (
    !input ||
    !uuid(input.id) ||
    !Number.isSafeInteger(input.version) ||
    input.version < 0 ||
    !Object.hasOwn(definitions, input.kind) ||
    !input.data ||
    Array.isArray(input.data) ||
    typeof input.data !== 'object'
  )
    throw fail('Processo inválido.');
  const def = definitions[input.kind],
    d = input.data;
  if (
    typeof d.titulo !== 'string' ||
    !d.titulo.trim() ||
    d.titulo.length > 160 ||
    typeof d.observacoes !== 'string' ||
    d.observacoes.length > 8000 ||
    !def.phases.includes(input.phase) ||
    !['Normal', 'Alta', 'Urgente'].includes(d.prioridade) ||
    (d.responsavel !== null && !uuid(d.responsavel)) ||
    (d.prazo && !date(d.prazo)) ||
    !Array.isArray(d.anexos) ||
    d.anexos.length > 20 ||
    d.anexos.some(
      (a) => !a || typeof a.nome !== 'string' || a.nome.length > 200 || typeof a.dados !== 'string',
    )
  )
    throw fail('Preencha título, etapa, prazo e responsável válidos.');
  const data = {
    titulo: d.titulo.trim(),
    observacoes: d.observacoes,
    prioridade: d.prioridade,
    responsavel: d.responsavel,
    prazo: d.prazo || '',
    anexos: d.anexos.map((a) => ({ nome: a.nome, dados: a.dados })),
    checks: {},
  };
  if (
    !d.checks ||
    typeof d.checks !== 'object' ||
    Array.isArray(d.checks) ||
    Object.entries(d.checks).some(([k, v]) => !def.checks.includes(k) || typeof v !== 'boolean')
  )
    throw fail('Checklist inválido.');
  data.checks = d.checks;
  for (const field of def.fields) {
    let value = d[field.key] ?? '';
    if (
      typeof value !== 'string' ||
      value.length > (field.type === 'textarea' ? 4000 : 200) ||
      (field.required && !value.trim())
    )
      throw fail('Informe ' + field.label + '.');
    if (value) {
      if (
        (field.type === 'date' && !date(value)) ||
        (field.type === 'number' &&
          (!Number.isFinite(Number(value)) || Number(value) <= 0 || Number(value) > 10000)) ||
        (field.type === 'user' && !uuid(value)) ||
        (field.type === 'select' && !field.options.includes(value))
      )
        throw fail('Valor inválido: ' + field.label);
      if (field.type === 'money') {
        try {
          value = Money.parse(value);
        } catch {
          throw fail('Valor monetário inválido: ' + field.label);
        }
      }
    }
    data[field.key] = value;
  }
  // Quebra nova (versão 0) exige foto do item, como o campo obrigatório "Registros do item
  // danificado" do Pipefy. Registros antigos sem foto continuam editáveis.
  if (input.kind === 'danos' && input.version === 0 && !data.anexos.some(isNewImage))
    throw fail(DAMAGE_PHOTO_MESSAGE);
  if (input.kind === 'reservas' && data.checkout <= data.checkin)
    throw fail('O check-out deve ser posterior ao check-in.');
  if (
    (input.kind === 'desempenho' && data.fim < data.inicio) ||
    (input.kind === 'projetos' && data.inicio && data.conclusao && data.conclusao < data.inicio)
  )
    throw fail('O fim do período deve ser posterior ao início.');
  return {
    id: input.id,
    version: input.version,
    kind: input.kind,
    phase: input.phase,
    hotel: input.hotel || null,
    apartment: input.apartment || null,
    data,
  };
}
function validateFlow(input) {
  if (
    !input ||
    !Object.hasOwn(flowPhases, input.source) ||
    !(input.source === 'feedbacks'
      ? uuid(input.id)
      : typeof input.id === 'string' && /^\d{1,16}$/.test(input.id)) ||
    !Number.isSafeInteger(input.version) ||
    input.version < 0 ||
    !Number.isSafeInteger(input.recordVersion) ||
    input.recordVersion < 1 ||
    !flowPhases[input.source].includes(input.phase)
  )
    throw fail('Etapa ou versão inválida.');
  const d = input.data;
  if (
    !d ||
    typeof d !== 'object' ||
    Array.isArray(d) ||
    Object.keys(d).some(
      (k) =>
        ![
          'origem',
          'prestador',
          'motivo',
          'respostaCliente',
          'resolvidoPor',
          'responsavel',
          'prazo',
          'proprietarioAvisado',
          'centralAvisada',
          'anuncioAtualizado',
          'protocoloAtualizado',
          ...CONFERENCE_KEYS,
        ].includes(k),
    )
  )
    throw fail('Dados de acompanhamento inválidos.');
  for (const [k, v] of Object.entries(d))
    if (
      [
        'proprietarioAvisado',
        'centralAvisada',
        'anuncioAtualizado',
        'protocoloAtualizado',
        ...CONFERENCE_KEYS,
      ].includes(k)
        ? typeof v !== 'boolean'
        : typeof v !== 'string' || v.length > 2000
    )
      throw fail('Campo de acompanhamento inválido.');
  if ((d.responsavel && !uuid(d.responsavel)) || (d.prazo && !date(d.prazo)))
    throw fail('Responsável ou prazo inválido.');
  return {
    source: input.source,
    id: input.id,
    version: input.version,
    recordVersion: input.recordVersion,
    phase: input.phase,
    data: d,
  };
}
/* Quadros dos processos (migração 46): filtros comuns e vistoria como tarefa com prazo. */
const BOARD_PROCESSES = {
  chamados: { tab: 'chamados', phases: ['Novo', 'Em análise', 'Virou card', 'Fechado'] },
  vistorias: { tab: 'vistorias', phases: ['Caixa de entrada', 'Fazendo', 'Concluído'] },
  danos: { tab: 'danos', phases: definitions.danos.phases },
  feedbacks: { tab: 'feedbacks', phases: flowPhases.feedbacks },
};
function validateBoardFilters(process, raw) {
  let filters;
  try {
    filters = typeof raw === 'string' || raw == null ? JSON.parse(raw || '{}') : raw;
  } catch {
    throw fail('Filtros inválidos.');
  }
  const board = Object.hasOwn(BOARD_PROCESSES, process) ? BOARD_PROCESSES[process] : null;
  if (
    !board ||
    !filters ||
    typeof filters !== 'object' ||
    Array.isArray(filters) ||
    Object.keys(filters).some(
      (k) => !['search', 'phase', 'hotel', 'urgency', 'late'].includes(k),
    ) ||
    (filters.search !== undefined &&
      (typeof filters.search !== 'string' || filters.search.length > 200)) ||
    (filters.phase !== undefined &&
      filters.phase !== '' &&
      !board.phases.includes(filters.phase)) ||
    (filters.hotel !== undefined &&
      (typeof filters.hotel !== 'string' || filters.hotel.length > 120)) ||
    (filters.late !== undefined && typeof filters.late !== 'boolean') ||
    (filters.urgency !== undefined &&
      (!Array.isArray(filters.urgency) ||
        filters.urgency.length > 3 ||
        filters.urgency.some((u) => !['Normal', 'Alta', 'Urgente'].includes(u))))
  )
    throw fail('Filtros inválidos.');
  const clean = {};
  if (filters.search?.trim()) clean.search = filters.search.trim();
  if (filters.phase) clean.phase = filters.phase;
  if (filters.hotel) clean.hotel = filters.hotel;
  if (filters.urgency?.length) clean.urgency = [...new Set(filters.urgency)];
  if (filters.late) clean.late = true;
  return clean;
}
const INSPECTION_KEYS = [
  'titulo',
  'tipo',
  'hotel',
  'apartamento',
  'prazo',
  'responsavel',
  'observacoes',
];
const INSPECTION_RESPONSIBLE = ['Administrativo', 'Manutenção'];
function validateInspectionTask(input) {
  const d = input?.data;
  if (
    !input ||
    !uuid(input.id) ||
    !Number.isSafeInteger(input.version) ||
    input.version < 0 ||
    !d ||
    typeof d !== 'object' ||
    Array.isArray(d) ||
    Object.keys(d).some((k) => !INSPECTION_KEYS.includes(k)) ||
    Object.values(d).some((v) => typeof v !== 'string')
  )
    throw fail('Vistoria inválida.');
  if (
    !d.titulo?.trim() ||
    d.titulo.length > 120 ||
    !['Completa', 'Simplificada'].includes(d.tipo) ||
    !d.hotel ||
    d.hotel.length > 120 ||
    !d.apartamento ||
    d.apartamento.length > 16 ||
    !date(d.prazo) ||
    !INSPECTION_RESPONSIBLE.includes(d.responsavel) ||
    (d.observacoes || '').length > 4000
  )
    throw fail('Preencha tipo, apartamento, prazo e responsável da vistoria.');
  return {
    id: input.id,
    version: input.version,
    data: {
      titulo: d.titulo.trim(),
      tipo: d.tipo,
      hotel: d.hotel,
      apartamento: d.apartamento,
      prazo: d.prazo,
      responsavel: d.responsavel,
      observacoes: d.observacoes || '',
    },
  };
}
function validateInspectionMove(input) {
  if (
    !input ||
    !uuid(input.id) ||
    !Number.isSafeInteger(input.version) ||
    input.version < 1 ||
    !BOARD_PROCESSES.vistorias.phases.includes(input.phase) ||
    (input.inspection != null &&
      (typeof input.inspection !== 'string' || !/^\d{1,16}$/.test(input.inspection)))
  )
    throw fail('Fase de vistoria inválida.');
  return {
    id: input.id,
    version: input.version,
    phase: input.phase,
    inspection: input.inspection || null,
  };
}
module.exports = {
  validateProcess,
  validateFlow,
  validateBoardFilters,
  validateInspectionTask,
  validateInspectionMove,
  BOARD_PROCESSES,
  INSPECTION_RESPONSIBLE,
  DAMAGE_PHOTO_MESSAGE,
  CONFERENCE_KEYS,
};
