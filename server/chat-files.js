// Anexos do chat (pasta book-chat do Storage, migração 31): confere o TIPO REAL de cada arquivo
// pela assinatura dos primeiros bytes, não só pela extensão ou pelo tipo informado pelo navegador,
// e o tamanho (até 25 MB, o limite da pasta). As assinaturas de imagem, vídeo e PDF são as mesmas
// dos anexos dos cards (server/operations.js).
const { SIGNATURES } = require('./operations');

const fail = (status, message) => Object.assign(new Error(message), { status });
const CHAT_FILE_LIMIT = 25 * 1024 * 1024;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
// Tipo de arquivo -> tipo de mensagem, igual a public.book_chat_mime_ok (migração 31).
const CHAT_KINDS = {
  'image/jpeg': 'imagem',
  'image/png': 'imagem',
  'image/webp': 'imagem',
  'image/gif': 'imagem',
  'video/mp4': 'video',
  'video/webm': 'video',
  'application/pdf': 'pdf',
  [XLSX]: 'planilha',
  'text/csv': 'planilha',
  'audio/webm': 'audio',
  'audio/ogg': 'audio',
  'audio/mp4': 'audio',
};
const EBML = Buffer.from([26, 69, 223, 163]);
// Texto puro: sem byte nulo nem caractere de controle além de tabulação e quebra de linha.
const plainText = (bytes) => {
  const head = bytes.subarray(0, 65536);
  for (const byte of head) if (byte < 32 && byte !== 9 && byte !== 10 && byte !== 13) return false;
  return head.length > 0;
};
const CHAT_SIGNATURES = {
  ...SIGNATURES,
  // A planilha do Excel é um ZIP com a pasta "xl/" e o índice [Content_Types].xml.
  [XLSX]: (bytes) =>
    bytes.subarray(0, 4).equals(Buffer.from([80, 75, 3, 4])) &&
    bytes.includes('[Content_Types].xml') &&
    bytes.includes('xl/'),
  'text/csv': plainText,
  // Gravação do navegador: WebM (Chrome, Edge), Ogg (Firefox) e MP4 (Safari).
  'audio/webm': (bytes) =>
    bytes.subarray(0, 4).equals(EBML) && bytes.subarray(0, 64).includes('webm'),
  'audio/ogg': (bytes) => bytes.subarray(0, 4).toString() === 'OggS',
  'audio/mp4': (bytes) => bytes.subarray(4, 8).toString() === 'ftyp',
};
// Nome exibido: sem barra, sem caractere de controle, até 200 caracteres.
const cleanName = (value) =>
  String(value)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/]/g, '_')
    .trim()
    .slice(0, 200);

// arquivo = { nome, tipo, dados (base64, sem o prefixo data:), duracao? (segundos) }.
function chatFile(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw fail(400, 'Anexo inválido.');
  const type = typeof input.tipo === 'string' ? input.tipo.split(';')[0].trim().toLowerCase() : '';
  const kind = CHAT_KINDS[type];
  if (!kind)
    throw fail(
      400,
      'Formato não permitido. Use foto (JPG, PNG, WEBP, GIF), vídeo (MP4, WEBM), PDF, planilha (XLSX, CSV) ou áudio.',
    );
  const name = typeof input.nome === 'string' ? cleanName(input.nome) : '';
  if (!name) throw fail(400, 'Informe o nome do arquivo.');
  if (typeof input.dados !== 'string' || !input.dados) throw fail(400, 'Anexo vazio.');
  if (input.dados.length > Math.ceil(CHAT_FILE_LIMIT / 3) * 4)
    throw fail(413, 'Cada anexo do chat deve ter até 25 MB.');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(input.dados)) throw fail(400, 'Anexo inválido.');
  const bytes = Buffer.from(input.dados, 'base64');
  if (!bytes.length || bytes.length > CHAT_FILE_LIMIT)
    throw fail(413, 'Cada anexo do chat deve ter até 25 MB.');
  if (!CHAT_SIGNATURES[type](bytes))
    throw fail(400, 'O conteúdo do arquivo não corresponde ao formato informado.');
  let duration;
  if (input.duracao !== undefined && input.duracao !== null) {
    if (
      !['audio', 'video'].includes(kind) ||
      typeof input.duracao !== 'number' ||
      !Number.isFinite(input.duracao) ||
      input.duracao < 0 ||
      input.duracao > 3600
    )
      throw fail(400, 'Duração inválida.');
    duration = Math.round(input.duracao);
  }
  return { bytes, type, kind, name, ...(duration !== undefined ? { duration } : {}) };
}

// Caminho na pasta book-chat: <autor>/<conversa (uuid) ou "equipe">/<uuid>.
const chatFilePath = (value) =>
  typeof value === 'string' &&
  /^[a-f0-9-]{36}\/(?:[a-f0-9-]{36}|equipe)\/[a-f0-9-]{36}$/.test(value);

// Tipo devolvido no download: o gravado no Storage, só se for um dos aceitos e os bytes conferirem.
function servedType(declared, bytes) {
  const type = String(declared || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  return CHAT_KINDS[type] && CHAT_SIGNATURES[type](bytes) ? type : 'application/octet-stream';
}

module.exports = { CHAT_FILE_LIMIT, CHAT_KINDS, chatFile, chatFilePath, servedType };
