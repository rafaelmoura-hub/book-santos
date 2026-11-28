let sessaoCliente = null;
try {
  sessaoCliente = JSON.parse(BookStore.getItem('usuarioLogado') || 'null');
} catch {
  /* sessão inválida */
}
if (!sessaoCliente || sessaoCliente.funcao !== 'cliente') location.href = '../login.html';

function lerChamados() {
  try {
    const items = JSON.parse(BookStore.getItem('chamados') || '[]');
    return Array.isArray(items) ? items : [];
  } catch (erro) {
    return [];
  }
}
function escaparHTML(valor) {
  return String(valor == null ? '' : valor).replace(
    /[&<>"']/g,
    (caractere) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[caractere],
  );
}
async function salvarChamados(items) {
  await BookStore.setItem('chamados', JSON.stringify(items));
}

document.getElementById('hotel').addEventListener('change', function () {
  const campo = document.getElementById('apartamento');
  campo.disabled = !this.value;
  campo.innerHTML = this.value
    ? '<option value="">Selecione o apartamento</option>' +
      BookStore.apartments(this.value)
        .map((ap) => `<option value="${escaparHTML(ap)}">${escaparHTML(ap)}</option>`)
        .join('')
    : '<option value="">Selecione primeiro o hotel</option>';
});

let arquivoPreviewUrl = null;
function mostrarArquivo() {
  if (arquivoPreviewUrl) {
    URL.revokeObjectURL(arquivoPreviewUrl);
    arquivoPreviewUrl = null;
  }
  const arquivo = document.getElementById('arquivo').files[0];
  const preview = document.getElementById('preview');
  preview.innerHTML = '';
  if (!arquivo) return;
  const url = URL.createObjectURL(arquivo);
  arquivoPreviewUrl = url;
  if (arquivo.type.startsWith('image/'))
    preview.innerHTML = `<img decoding="async" loading="lazy" src="${url}" alt="Prévia da imagem">`;
  else if (arquivo.type.startsWith('video/'))
    preview.innerHTML = `<video preload="metadata" src="${url}" controls></video>`;
}

async function abrirChamado(event) {
  event.preventDefault();
  const formulario = document.getElementById('formChamado');
  if (!formulario.reportValidity()) return;
  const arquivo = document.getElementById('arquivo').files[0];
  const mensagem = document.getElementById('mensagem');
  try {
    BookStore.validateFiles([arquivo]);
    const anexoData = await new Promise((resolve, reject) => {
      const leitor = new FileReader();
      leitor.onload = () => resolve(leitor.result);
      leitor.onerror = () => reject(new Error('Falha ao ler o arquivo.'));
      leitor.readAsDataURL(arquivo);
    });
    const items = lerChamados();
    items.push({
      id: BookStore.id(),
      hotel: document.getElementById('hotel').value,
      apartamento: document.getElementById('apartamento').value,
      assunto: document.getElementById('assunto').value.trim(),
      categoria: document.getElementById('categoria').value,
      descricao: document.getElementById('descricao').value.trim(),
      prioridade: document.getElementById('prioridade').value,
      status: 'Aberto',
      data: new Date().toLocaleString('pt-BR'),
      criadaEm: new Date().toISOString(),
      criadaPor: sessaoCliente.nome,
      criadaPorLogin: sessaoCliente.login,
      anexoNome: arquivo.name,
      anexoTipo: arquivo.type,
      anexoData,
    });
    await salvarChamados(items);
    formulario.reset();
    document.getElementById('hotel').dispatchEvent(new Event('change'));
    mostrarArquivo();
    mensagem.textContent = 'Chamado salvo no servidor.';
    mostrarChamados();
  } catch (error) {
    mensagem.textContent = error.message;
  }
}

function mostrarChamados() {
  const lista = document.getElementById('listaChamados');
  const items = lerChamados();
  const meusItems = items.filter((c) => c.criadaPorLogin === sessaoCliente.login);
  if (!meusItems.length) {
    lista.innerHTML = '<p>Nenhum chamado cadastrado.</p>';
    return;
  }
  meusItems.sort((a, b) => Number(a.status === 'Fechado') - Number(b.status === 'Fechado'));
  lista.innerHTML = meusItems
    .map(
      (c) =>
        `<article class="chamado ${c.status === 'Fechado' ? 'finalizado' : ''}"><div class="chamado-cabecalho"><strong>${escaparHTML(c.assunto || 'Chamado sem assunto')}</strong><span class="status-tag" data-state="${c.status === 'Fechado' ? 'closed' : 'open'}">${escaparHTML(c.status || 'Aberto')}</span></div><p>${escaparHTML(c.hotel)} · Apartamento ${escaparHTML(c.apartamento)}</p><details class="chamado-info"><summary>Detalhes do chamado</summary><p>Chamado #${escaparHTML(c.id)}</p><p>Categoria: ${escaparHTML(c.categoria)}</p><p>Data: ${escaparHTML(c.data)}</p></details></article>`,
    )
    .join('');
}
function sair() {
  return BookAPI.logout();
}
mostrarChamados();

// O chat vem das tabelas do chat (migração 35): o servidor só devolve as conversas dos
// chamados que esta conta abriu, sem notas internas da equipe.
let intervaloChatCliente = null,
  ultimaLeituraCliente = '';
function conversasSuporte() {
  const v = BookStore.chats();
  return Array.isArray(v) ? v : [];
}
function chamadosDoCliente() {
  return lerChamados().filter((c) => c.criadaPorLogin === sessaoCliente.login);
}
function atualizarListaChamadosChat() {
  const campo = document.getElementById('chamadoChat'),
    anterior = campo.value,
    meus = chamadosDoCliente();
  campo.innerHTML =
    '<option value="">Selecione um chamado</option>' +
    meus
      .map(
        (c) =>
          `<option value="${escaparHTML(c.id)}">#${escaparHTML(c.id)} · ${escaparHTML(c.assunto || 'Chamado')}</option>`,
      )
      .join('');
  if (meus.some((c) => String(c.id) === anterior)) campo.value = anterior;
}
function alternarChatCliente() {
  const painel = document.getElementById('chatCliente');
  painel.hidden = !painel.hidden;
  if (!painel.hidden) {
    atualizarListaChamadosChat();
    if (!intervaloChatCliente) intervaloChatCliente = setInterval(renderizarConversaCliente, 1200);
    renderizarConversaCliente();
  }
}
async function selecionarConversaCliente() {
  // A conversa é criada no envio da primeira mensagem, sem gravar uma conversa
  // vazia que poderia bloquear o envio enquanto o servidor sincroniza.
  await renderizarConversaCliente();
}
async function renderizarConversaCliente() {
  if (document.getElementById('chatCliente').hidden) return;
  const id = document.getElementById('chamadoChat').value,
    area = document.getElementById('mensagensCliente');
  if (!id) {
    area.innerHTML = '<p class="chat-vazio">Selecione um chamado para ver a conversa.</p>';
    return;
  }
  const items = conversasSuporte(),
    conv = items.find((x) => String(x.chamadoId) === id);
  const leitura = `${id}:${conv?.mensagens.at(-1)?.id}`;
  // Uma tentativa de leitura por mensagem nova: a tela redesenha a cada 1,2 s.
  if (
    leitura !== ultimaLeituraCliente &&
    conv?.mensagens.some((m) => m.autorTipo === 'admin' && !m.lidoCliente)
  ) {
    ultimaLeituraCliente = leitura;
    await BookStore.readChat(id).catch(() => {});
  }
  const msgs = conv?.mensagens || [];
  area.innerHTML = msgs.length
    ? msgs
        .map((m) => {
          // Mesmas bolhas do chat da equipe: as suas à direita, as da equipe à esquerda com o nome.
          const minha = m.autorTipo === 'cliente',
            quando = new Date(m.criadaEm);
          return `<div class="mg${minha ? ' me' : ''}"><div class="bub">${minha ? '' : `<div class="who2">${escaparHTML(m.autorNome)}</div>`}<p>${escaparHTML(m.apagada ? 'Mensagem apagada' : m.texto)}</p><div class="meta">${m.editadaEm && !m.apagada ? 'editada · ' : ''}<time datetime="${escaparHTML(m.criadaEm)}" title="${escaparHTML(quando.toLocaleString('pt-BR'))}">${escaparHTML(quando.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))}</time></div></div></div>`;
        })
        .join('')
    : '<p class="chat-vazio">Envie uma mensagem para iniciar a conversa.</p>';
  area.scrollTop = area.scrollHeight;
}
async function enviarMensagemCliente(event) {
  event.preventDefault();
  const chamadoId = document.getElementById('chamadoChat').value,
    campo = document.getElementById('textoCliente'),
    texto = campo.value.trim();
  if (!chamadoId || !texto) return;
  try {
    // A conversa nasce no primeiro envio, no banco.
    await BookStore.sendChat(chamadoId, texto);
    campo.value = '';
    renderizarConversaCliente();
  } catch (error) {
    document.getElementById('mensagensCliente').setAttribute('aria-label', error.message);
    alert(error.message);
  }
}
window.addEventListener('storage', (e) => {
  if (e.key === 'chamados') {
    atualizarListaChamadosChat();
    mostrarChamados();
  }
});

window.addEventListener('book:data', () => {
  mostrarChamados();
  atualizarListaChamadosChat();
  renderizarConversaCliente();
});
BookNotifications.init(sessaoCliente);

BookMobile.initClient();
