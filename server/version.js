// Versão desta publicação: o commit que o Render publicou (RENDER_GIT_COMMIT) ou, fora do Render,
// a hora em que o servidor subiu. Vai no ?v= de todos os arquivos das páginas e no /health.
const BUILD =
  String(process.env.RENDER_GIT_COMMIT || process.env.BOOK_BUILD || '')
    .replace(/[^0-9a-zA-Z]/g, '')
    .slice(0, 12) || 'dev' + Date.now().toString(36);
module.exports = { BUILD };
