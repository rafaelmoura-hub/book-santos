/* Tela de administração: chat dos chamados com os clientes (visual do protótipo aprovado,
   artifacts/sistema/chat2.part.html). As conversas vêm das tabelas do chat (migrações 31 e 35),
   uma por chamado; a lista antiga conversasSuporte fica só como histórico. Quem pode o quê
   (nota interna, editar em 1 minuto, apagar, chamar alguém, chamado fechado) é decidido no banco;
   aqui a tela só esconde o que não se aplica.
   Parte 2 (migração 40): anexos (foto, vídeo, PDF, planilha), áudio gravado no navegador, câmera,
   abas Mídia, Anexos e Favoritos nos Detalhes, remover participante, etiquetas e o grupo
   "Equipe" (a conversa da equipe, book_team_messages). Sem a 40 aplicada, a lista não traz
   "etiquetas" e a tela esconde etiquetas, favoritos e remover. */
const CHAVE_CHAT = 'conversasSuporte';
let conversaSelecionada = '';
let chamadoSelecionado = '';
let idsMensagensConhecidas = new Set();
const estadoChat = {
  grupo: 'abertos',
  soNaoLidas: false,
  busca: '',
  modo: 'texto',
  resposta: null,
  edicao: null,
  detalhes: null,
  pessoas: {},
  ultimaMensagem: '',
  // Conversa da equipe ({ vistoEm, mensagens, extra }), aba dos Detalhes, gravação e envio.
  equipe: null,
  aba: 'midia',
  gravacao: null,
  enviando: '',
};
const GRUPOS_CHAT = [
  ['aguardando', 'Aguardando resposta', 'clock'],
  ['abertos', 'Chamados abertos', 'inbox'],
  ['equipe', 'Equipe', 'users'],
  ['finalizados', 'Finalizados', 'checks'],
];
const FUNDOS_CHAT = [
  ['padrao', 'Padrão'],
  ['liso', 'Liso'],
  ['azul', 'Azul'],
];
const PRAZO_EDICAO_CHAT = 60000;
// Até 25 MB por arquivo (pasta book-chat, migração 31); o servidor confere de novo pelo conteúdo.
const LIMITE_ARQUIVO_CHAT = 25 * 1024 * 1024;
const LIMITE_AUDIO_CHAT = 10 * 60 * 1000;
const PLANILHA_CHAT = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const TIPOS_ARQUIVO_CHAT = ['imagem', 'video', 'pdf', 'planilha', 'audio'];
const ESCOLHA_ARQUIVO_CHAT = {
  documento: { accept: 'application/pdf,.pdf', multiple: true },
  midia: {
    accept: 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm',
    multiple: true,
  },
  planilha: { accept: `.xlsx,.csv,text/csv,${PLANILHA_CHAT}`, multiple: true },
  camera: { accept: 'image/*', capture: 'environment' },
};
// Tipo pela extensão quando o navegador não informa (ou informa CSV como "vnd.ms-excel").
const EXTENSOES_CHAT = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  xlsx: PLANILHA_CHAT,
  csv: 'text/csv',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
};
const ACEITOS_CHAT = new Set([...Object.values(EXTENSOES_CHAT), 'audio/webm']);
let fundoChat = 'padrao',
  listaEncolhida = false,
  timerEdicaoChat = null,
  catalogoEtiquetasChat = null,
  htmlFeedChat = '',
  htmlInfoChat = '';
try {
  fundoChat = localStorage.getItem('bt:chatbg') || 'padrao';
  listaEncolhida = localStorage.getItem('bt:chatcol') === '1';
} catch {}
if (!FUNDOS_CHAT.some(([id]) => id === fundoChat)) fundoChat = 'padrao';

const iconeChat = (nome, classe = 'book-icon') =>
  window.BookIcons ? BookIcons.svg(nome, classe).outerHTML : '';
const sessaoChat = () => (typeof sessao !== 'undefined' ? sessao : null);
const podeEquipeChat = () => {
  const s = sessaoChat();
  return !!s && s.funcao === 'adm' && (s.mestre || (s.tabs || []).includes('avaliacoes'));
};
// A conversa da equipe entra na lista como mais uma conversa, no grupo "Equipe".
function conversaEquipeChat() {
  if (!podeEquipeChat() || !estadoChat.equipe) return null;
  return {
    equipe: true,
    id: 'equipe',
    chamadoId: 'equipe',
    clienteLogin: '',
    assunto: 'Equipe',
    extra: estadoChat.equipe.extra !== false,
    mensagens: estadoChat.equipe.mensagens || [],
  };
}
function lerConversasChat() {
  const v = BookStore.chats(),
    equipe = conversaEquipeChat();
  return [...(Array.isArray(v) ? v : []), ...(equipe ? [equipe] : [])];
}
function chaveConversaChat(c) {
  return c.equipe ? 'equipe' : `${c.clienteLogin}::${c.chamadoId}`;
}
// Etiquetas, favoritos e remover dependem da migração 40 (a lista traz "etiquetas").
const extrasChat = (c) => (c?.equipe ? !!c.extra : Array.isArray(c?.etiquetas));
const origemChat = (c) => (c?.equipe ? 'equipe' : 'suporte');
const naoLidasDaConversa = (c) =>
  (c.mensagens || []).filter((m) =>
    c.equipe ? m.naoLida : m.autorTipo === 'cliente' && !m.lidoAdmin,
  ).length;
function totalNaoLidasChat() {
  return lerConversasChat().reduce((n, c) => n + naoLidasDaConversa(c), 0);
}
function atualizarBadgeChat() {
  const total = totalNaoLidasChat(),
    badge = document.getElementById('chatBadge');
  badge.hidden = !total;
  badge.textContent = total > 99 ? '99+' : String(total);
}
const conversaAtualChat = () =>
  lerConversasChat().find((x) => chaveConversaChat(x) === conversaSelecionada);
const chamadoDaConversa = (c) =>
  c && !c.equipe ? chamados().find((x) => String(x.id) === String(c.chamadoId)) : null;
// O status do próprio chamado manda (muda na hora ao finalizar ou reabrir por aqui).
const conversaFechada = (c) => {
  if (!c || c.equipe) return false;
  const chamado = chamadoDaConversa(c);
  return chamado ? chamado.status === 'Fechado' : !!c?.fechado;
};
const mensagemReal = (m) => !['nota', 'sistema'].includes(m.tipo) && !m.apagada;
const aguardandoResposta = (c) =>
  !c.equipe &&
  !conversaFechada(c) &&
  [...(c.mensagens || [])].reverse().find(mensagemReal)?.autorTipo === 'cliente';
const noGrupoChat = (c, grupo) =>
  grupo === 'equipe'
    ? !!c.equipe
    : c.equipe
      ? false
      : grupo === 'aguardando'
        ? aguardandoResposta(c)
        : grupo === 'finalizados'
          ? conversaFechada(c)
          : !conversaFechada(c);
const gruposChat = () => GRUPOS_CHAT.filter(([id]) => id !== 'equipe' || podeEquipeChat());
const iniciaisChat = (nome) =>
  String(nome || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase() || '?';
const podeAbaChat = (id) => document.getElementById(id)?.hidden === false;
function dadosConversaChat(c) {
  if (c.equipe)
    return {
      chamado: null,
      titulo: 'Equipe',
      sub: 'Conversa da equipe',
      who: 'Equipe',
      av: 'EQ',
      fechado: false,
      status: 'Equipe',
    };
  const chamado = chamadoDaConversa(c),
    who = c.clienteNome || c.clienteLogin || 'Cliente',
    fechado = conversaFechada(c);
  return {
    chamado,
    titulo: c.assunto || chamado?.assunto || `Chamado #${c.chamadoId}`,
    sub: chamado?.hotel
      ? `${chamado.hotel}${chamado.apartamento ? ' · ' + chamado.apartamento : ''}`
      : `Chamado #${c.chamadoId}`,
    who,
    av: iniciaisChat(who),
    fechado,
    status: fechado ? 'Finalizado' : chamado?.status || 'Aberto',
  };
}
const diaChat = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
function rotuloDiaChat(iso) {
  const hoje = new Date(),
    ontem = new Date(Date.now() - 86400000);
  if (diaChat(iso) === diaChat(hoje)) return 'Hoje';
  if (diaChat(iso) === diaChat(ontem)) return 'Ontem';
  return new Date(iso).toLocaleDateString('pt-BR');
}
const horaChat = (iso) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
function horaListaChat(iso) {
  if (!iso) return '';
  const rotulo = rotuloDiaChat(iso);
  return rotulo === 'Hoje'
    ? horaChat(iso)
    : rotulo === 'Ontem'
      ? 'Ontem'
      : new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}
// Lida: no chamado, pelo cliente; na equipe, por alguém além do autor.
const lidaChat = (m, c) => (c?.equipe ? !!m.lida : !!m.lidoCliente);
const podeEditarChat = (m, c = conversaAtualChat()) =>
  !!m?.minha &&
  ['texto', 'nota'].includes(m.tipo || 'texto') &&
  !m.apagada &&
  (m.tipo === 'nota' || !lidaChat(m, c)) &&
  Date.now() - new Date(m.criadaEm).getTime() <= PRAZO_EDICAO_CHAT;

/* ===== Anexos: endereço, tamanho, duração e texto curto ===== */
const ehArquivoChat = (m) => TIPOS_ARQUIVO_CHAT.includes(m?.tipo) && !m.apagada;
const urlAnexoChat = (a) =>
  '/api/chats/arquivo/' + String(a.caminho).split('/').map(encodeURIComponent).join('/');
const tamanhoChat = (n) =>
  !Number.isFinite(n)
    ? ''
    : n >= 1048576
      ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB'
      : Math.max(1, Math.round(n / 1024)) + ' KB';
const duracaoChat = (s) => {
  const t = Math.max(0, Math.round(Number(s) || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
const ondaChat = (n) =>
  Array.from({ length: n }, (_, i) =>
    Math.min(26, 8 + Math.round(Math.abs(Math.sin(i * 1.7) * 16 + Math.cos(i * 0.9) * 6))),
  );
const legendaChat = (m) => (m.texto && m.texto !== m.anexo?.nome ? m.texto : '');
function resumoMensagemChat(m) {
  if (m.apagada) return 'Mensagem apagada';
  if (m.tipo === 'imagem') return legendaChat(m) || 'Foto';
  if (m.tipo === 'video') return 'Vídeo';
  if (m.tipo === 'audio')
    return 'Áudio' + (m.anexo?.duracao != null ? ' ' + duracaoChat(m.anexo.duracao) : '');
  if (['pdf', 'planilha'].includes(m.tipo)) return m.anexo?.nome || m.texto;
  return m.texto;
}
const iconeTipoChat = {
  imagem: 'image',
  video: 'play',
  audio: 'mic',
  pdf: 'doc',
  planilha: 'sheet',
};

function htmlTagsChat(lista) {
  return (lista || [])
    .map((t) => `<span class="tg ${escapar(t.cor)}">${escapar(t.nome)}</span>`)
    .join('');
}
function htmlItemConversa(c) {
  const d = dadosConversaChat(c),
    ultima = [...(c.mensagens || [])].reverse().find((m) => m.tipo !== 'sistema'),
    naoLidas = naoLidasDaConversa(c),
    key = chaveConversaChat(c),
    on = key === conversaSelecionada,
    autor = ultima && c.equipe && !ultima.minha ? ultima.autorNome + ': ' : '',
    previa = ultima
      ? autor +
        (ultima.tipo === 'nota' && !ultima.apagada ? 'Nota: ' : '') +
        resumoMensagemChat(ultima)
      : 'Sem mensagens',
    minha = c.equipe ? ultima?.minha : ultima?.autorTipo === 'admin',
    icone = ultima && ehArquivoChat(ultima) ? iconeChat(iconeTipoChat[ultima.tipo]) : '',
    tags = htmlTagsChat(c.etiquetas);
  return `<button type="button" class="cv${on ? ' on' : ''}${naoLidas ? ' unread' : ''}" data-chave="${escapar(key)}" data-chamado="${escapar(c.chamadoId)}" data-login="${escapar(c.clienteLogin || '')}"${on ? ' aria-current="true"' : ''} title="${escapar(d.titulo)}"><span class="av" aria-hidden="true">${escapar(d.av)}</span><b>${escapar(d.titulo)}</b><time${ultima ? ` datetime="${escapar(ultima.criadaEm)}"` : ''}>${escapar(horaListaChat(ultima?.criadaEm))}</time><small>${minha && ultima.tipo !== 'nota' ? `<span class="tick">${iconeChat('checks')}</span>` : ''}${icone}<span class="txt">${escapar(previa)}</span></small>${naoLidas ? `<span class="un">${naoLidas}<span class="sr-only"> não lidas</span></span>` : '<span></span>'}${tags ? `<span class="tags">${tags}</span>` : ''}<span class="foot2"><span>${escapar(d.sub)}</span><span>${escapar(d.who)}</span></span></button>`;
}

function mostrarConversasChat() {
  const cx = document.getElementById('chatCx'),
    area = document.getElementById('listaConversasChat'),
    todas = lerConversasChat()
      .slice()
      .sort((a, b) =>
        String(b.mensagens?.at(-1)?.criadaEm || '').localeCompare(
          String(a.mensagens?.at(-1)?.criadaEm || ''),
        ),
      ),
    busca = estadoChat.busca.trim().toLowerCase();
  if (estadoChat.grupo === 'equipe' && !podeEquipeChat()) estadoChat.grupo = 'abertos';
  document.getElementById('gruposChat').innerHTML = gruposChat()
    .map(
      ([id, nome, icone]) =>
        `<button type="button" data-grupo="${id}" class="${id === estadoChat.grupo ? 'on' : ''}" aria-pressed="${id === estadoChat.grupo}" title="${nome}">${iconeChat(icone, 'book-icon ico')}<span class="gl">${nome}</span><em>${todas.filter((c) => noGrupoChat(c, id)).length}</em></button>`,
    )
    .join('');
  const naoLidas = todas.filter((c) => naoLidasDaConversa(c)).length,
    chip = document.getElementById('filtroNaoLidasChat');
  chip.classList.toggle('on', estadoChat.soNaoLidas);
  chip.setAttribute('aria-pressed', String(estadoChat.soNaoLidas));
  chip.querySelector('b').textContent = String(naoLidas);
  const lista = todas.filter(
    (c) =>
      noGrupoChat(c, estadoChat.grupo) &&
      (!estadoChat.soNaoLidas || naoLidasDaConversa(c)) &&
      (!busca ||
        [
          ...Object.values(dadosConversaChat(c)).filter((v) => typeof v === 'string'),
          ...(c.etiquetas || []).map((t) => t.nome),
        ]
          .join(' ')
          .toLowerCase()
          .includes(busca)),
  );
  // Redesenha sem perder a rolagem nem o foco de quem navega pelo teclado.
  const rolagem = area.scrollTop,
    focada = area.contains(document.activeElement) ? document.activeElement.dataset.chave : null;
  area.innerHTML = lista.length
    ? lista.map(htmlItemConversa).join('')
    : `<p class="chat-vazio">${todas.length ? 'Nenhuma conversa aqui.' : 'Nenhuma conversa iniciada pelos clientes.'}</p>`;
  area.scrollTop = rolagem;
  if (focada) area.querySelector(`[data-chave="${CSS.escape(focada)}"]`)?.focus();
  cx.classList.toggle('col', listaEncolhida);
  atualizarBadgeChat();
  renderizarMensagensAdmin();
}
async function abrirConversaChat(login, id) {
  const anterior = conversaSelecionada;
  conversaSelecionada = id === 'equipe' && !login ? 'equipe' : `${login}::${id}`;
  chamadoSelecionado = String(id);
  if (anterior !== conversaSelecionada) {
    if (estadoChat.gravacao) pararGravacaoChat(false);
    estadoChat.resposta = estadoChat.edicao = null;
    estadoChat.modo = 'texto';
    estadoChat.ultimaMensagem = '';
    document.getElementById('textoAdmin').value = '';
  }
  const cx = document.getElementById('chatCx');
  cx.classList.add('open');
  const c = conversaAtualChat();
  if (c?.equipe) {
    if (c.mensagens.some((m) => m.naoLida)) await lerEquipeChat().catch(() => {});
  } else if (c?.mensagens.some((m) => m.autorTipo === 'cliente' && !m.lidoAdmin))
    await BookStore.readChat(id).catch(() => {});
  mostrarConversasChat();
  carregarPessoasChat();
  // No celular a lista some: o foco vai para o campo da conversa aberta.
  if (window.matchMedia('(max-width: 760px)').matches)
    document.querySelector('#chatThread .th-back')?.focus();
}
function voltarListaChat() {
  document.getElementById('chatCx').classList.remove('open', 'showinfo');
  const item = document.querySelector(
    `#listaConversasChat [data-chave="${CSS.escape(conversaSelecionada)}"]`,
  );
  item?.focus();
}

/* ===== Conteúdo das bolhas ===== */
function htmlArquivoChat(m) {
  const a = m.anexo,
    url = a?.caminho ? urlAnexoChat(a) : '',
    legenda = legendaChat(m),
    p = legenda ? `<p>${escapar(legenda)}</p>` : '';
  if (m.tipo === 'imagem')
    return (
      (url
        ? `<a class="media img" href="${escapar(url)}" target="_blank" rel="noopener" aria-label="Abrir foto ${escapar(a.nome)}"><img src="${escapar(url)}" alt="Foto ${escapar(a.nome)}" loading="lazy"></a>`
        : '<span class="media" aria-hidden="true"></span>') + p
    );
  if (m.tipo === 'video')
    return `<span class="media vid">${url ? `<video src="${escapar(url)}" preload="metadata" playsinline aria-label="Vídeo ${escapar(a.nome)}"></video><button type="button" class="play" data-video aria-label="Reproduzir vídeo">${iconeChat('play', 'book-icon ico')}</button>` : `<span class="play" aria-hidden="true">${iconeChat('play', 'book-icon ico')}</span>`}${a?.duracao != null ? `<span class="dur">${duracaoChat(a.duracao)}</span>` : ''}</span>${p}`;
  if (m.tipo === 'audio') {
    const dur = a?.duracao != null ? duracaoChat(a.duracao) : '0:00';
    return `<div class="audio" data-duracao="${escapar(a?.duracao ?? '')}"><button type="button" data-tocar aria-label="Ouvir áudio"${url ? '' : ' disabled'}>${iconeChat('play', 'book-icon ico')}</button><span class="wave" aria-hidden="true">${ondaChat(
      34,
    )
      .map((h) => `<i style="height:${h}px"></i>`)
      .join(
        '',
      )}</span><small data-tempo="${dur}">${dur}</small>${url ? `<audio preload="none" src="${escapar(url)}"></audio>` : ''}</div>${p}`;
  }
  const planilha = m.tipo === 'planilha',
    nome = a?.nome || m.texto,
    tipo = planilha ? 'Planilha' : 'PDF',
    corpo = `<span class="fi ${planilha ? 'xls' : 'pdf'}" aria-hidden="true">${iconeChat(planilha ? 'sheet' : 'doc', 'book-icon ico')}</span><span><b>${escapar(nome)}</b><small>${a ? escapar(tamanhoChat(a.tamanho)) + ' · ' : ''}${tipo}</small></span>`;
  return (
    (url
      ? `<a class="file" href="${escapar(url)}"${planilha ? ` download="${escapar(nome)}"` : ' target="_blank" rel="noopener"'}>${corpo}</a>`
      : `<span class="file">${corpo}</span>`) + p
  );
}
function htmlBolhaChat(m, todas, c) {
  if (m.tipo === 'sistema')
    return `<div class="sys">${iconeChat('help', 'book-icon ico')}<span>${escapar(m.texto)} · <time datetime="${escapar(m.criadaEm)}">${horaChat(m.criadaEm)}</time></span></div>`;
  // Chamado: a equipe fica à direita. Equipe: quem escreveu (eu) fica à direita.
  const eu = c.equipe ? !!m.minha : m.autorTipo === 'admin',
    nota = m.tipo === 'nota',
    citada = m.respostaA && !m.apagada ? todas.find((x) => x.id === m.respostaA) : null,
    extras = extrasChat(c);
  let corpo = '';
  if (nota && !m.apagada)
    corpo += `<div class="nlabel">${iconeChat('lock', 'book-icon ico')}Nota interna · só a equipe vê</div>`;
  if ((c.equipe ? !m.minha : eu && !m.minha) && !m.apagada)
    corpo += `<div class="who2">${escapar(m.autorNome)}</div>`;
  if (citada)
    corpo += `<button type="button" class="quote" data-ir="${escapar(citada.id)}"><b>${escapar(citada.autorNome)}</b>${escapar(resumoMensagemChat(citada))}</button>`;
  corpo += ehArquivoChat(m)
    ? htmlArquivoChat(m)
    : `<p>${escapar(m.apagada ? 'Mensagem apagada' : m.texto)}</p>`;
  const lida = (c.equipe ? m.minha && c.extra : eu) && !nota && !m.apagada,
    meta = `<div class="meta">${m.favorita && !m.apagada ? `<span class="fav-on" title="Favorita">${iconeChat('star', 'book-icon ico')}<span class="sr-only">Favorita</span></span>` : ''}${m.editadaEm && !m.apagada ? 'editada · ' : ''}<time datetime="${escapar(m.criadaEm)}" title="${escapar(new Date(m.criadaEm).toLocaleString('pt-BR'))}">${horaChat(m.criadaEm)}</time>${lida ? `${iconeChat('checks', 'book-icon ico')}${lidaChat(m, c) ? 'Lida' : 'Enviada'}` : ''}</div>`;
  const fechado = conversaFechada(c);
  const acoes =
    m.apagada || fechado
      ? ''
      : `<div class="acts"><button type="button" data-acao-msg="responder" aria-label="Responder a ${escapar(m.autorNome)}" title="Responder">${iconeChat('reply', 'book-icon ico')}</button>${extras ? `<button type="button" data-acao-msg="favoritar" aria-pressed="${!!m.favorita}" aria-label="${m.favorita ? 'Tirar dos favoritos' : 'Favoritar'}" title="${m.favorita ? 'Tirar dos favoritos' : 'Favoritar'}">${iconeChat('star', 'book-icon ico')}</button>` : ''}${podeEditarChat(m, c) ? `<button type="button" data-acao-msg="editar" aria-label="Editar mensagem" title="Editar">${iconeChat('edit', 'book-icon ico')}</button>` : ''}${m.minha ? `<button type="button" data-acao-msg="apagar" aria-label="Apagar mensagem" title="Apagar">${iconeChat('trash', 'book-icon ico')}</button>` : ''}</div>`;
  return `<div class="mg${eu ? ' me' : ''}${nota ? ' note' : ''}${m.apagada ? ' deleted' : ''}${ehArquivoChat(m) ? ' arq' : ''}" data-msg="${escapar(m.id)}"><div class="bub">${corpo}${meta}</div>${acoes}</div>`;
}

function htmlTopoConversaChat(c, d) {
  const voltar = `<button type="button" class="ib th-back" data-chat-acao="voltar" aria-label="Voltar para a lista de conversas">${iconeChat('chev', 'book-icon ico flip')}</button>`;
  const detalhes = `<button class="ib" type="button" data-chat-acao="detalhes" aria-label="Detalhes da conversa" title="Detalhes" aria-controls="chatInfo" aria-expanded="${detalhesVisiveisChat()}">${iconeChat('dotsV', 'book-icon ico')}</button>`;
  if (!c)
    return `${voltar}<div class="t"><b>Selecione uma conversa</b><small>Mensagens organizadas por cliente e chamado</small></div>`;
  if (c.equipe)
    return `${voltar}<span class="av" aria-hidden="true">${escapar(d.av)}</span><div class="t"><b>${escapar(d.titulo)}</b><small>${escapar(d.sub)}</small></div><div class="chips"><span class="st">${escapar(d.status)}</span></div><span class="grow"></span>${detalhes}`;
  const chamar =
    !d.fechado && c.id
      ? `<button class="btn" type="button" data-chat-acao="chamar" aria-label="Chamar alguém" title="Chamar alguém">${iconeChat('users', 'book-icon ico')}<span class="hide-m">Chamar</span></button>`
      : '';
  const status = podeAbaChat('abaChamados')
    ? d.fechado
      ? '<button class="btn" type="button" data-chat-acao="reabrir">Reabrir</button>'
      : `<button class="btn" type="button" data-chat-acao="finalizar" aria-label="Finalizar chamado" title="Finalizar chamado">${iconeChat('ok', 'book-icon ico')}<span class="hide-m">Finalizar</span></button>`
    : '';
  const card =
    podeAbaChat('abaOS') && !d.fechado
      ? `<button class="btn p" type="button" data-chat-acao="card" aria-label="Abrir card" title="Abrir card">${iconeChat('kanban', 'book-icon ico')}<span class="hide-m">Abrir card</span></button>`
      : '';
  const total = c.etiquetas?.length || 0,
    etiquetar = extrasChat(c)
      ? `<button class="chip chiph" type="button" data-tag aria-haspopup="dialog" title="Etiquetas da conversa">${iconeChat(total ? 'filter' : 'plus', 'book-icon ico')}${total ? `Etiquetas <b class="tgc">${total}</b>` : 'Etiquetar'}</button>`
      : '';
  return `${voltar}<span class="av" aria-hidden="true">${escapar(d.av)}</span><div class="t"><b>${escapar(d.titulo)}</b><small>${escapar(d.sub)}</small></div><div class="chips"><span class="st${d.fechado ? '' : ' a'}">${escapar(d.status)}</span>${etiquetar}</div><span class="grow"></span>${chamar}${status}${card}${detalhes}`;
}
// Detalhes: no computador largo ficam abertos até a pessoa fechar; em telas menores, só quando pede.
const detalhesVisiveisChat = () => {
  const cx = document.getElementById('chatCx');
  return (
    cx.classList.contains('showinfo') || (!cx.classList.contains('noinfo') && innerWidth > 1280)
  );
};
// Abas Mídia (fotos e vídeos), Anexos (PDF e planilhas) e Favoritos (da própria pessoa).
function htmlMidiasChat(c) {
  const msgs = (c.mensagens || []).filter((m) => !m.apagada),
    midias = msgs.filter((m) => ['imagem', 'video'].includes(m.tipo)),
    anexos = msgs.filter((m) => ['pdf', 'planilha'].includes(m.tipo)),
    favoritas = extrasChat(c) ? msgs.filter((m) => m.favorita) : [],
    abas = [
      ['midia', 'Mídia', midias.length],
      ['anexos', 'Anexos', anexos.length],
      ...(extrasChat(c) ? [['favoritos', 'Favoritos', favoritas.length]] : []),
    ];
  if (!abas.some(([id]) => id === estadoChat.aba)) estadoChat.aba = 'midia';
  const aba = estadoChat.aba;
  let corpo;
  if (aba === 'midia')
    corpo = midias.length
      ? `<div class="thumbs">${midias
          .map((m) =>
            m.tipo === 'imagem' && m.anexo?.caminho
              ? `<button type="button" class="thumb" data-ir="${escapar(m.id)}" aria-label="Ver foto na conversa"><img src="${escapar(urlAnexoChat(m.anexo))}" alt="" loading="lazy"></button>`
              : `<button type="button" class="thumb vid" data-ir="${escapar(m.id)}" aria-label="Ver ${m.tipo === 'video' ? 'vídeo' : 'foto'} na conversa">${iconeChat(m.tipo === 'video' ? 'play' : 'image', 'book-icon ico')}</button>`,
          )
          .join('')}</div>`
      : '<p class="iempty">Nenhuma mídia nesta conversa.</p>';
  else if (aba === 'anexos')
    corpo = anexos.length
      ? `<div class="ifiles">${anexos.map((m) => htmlArquivoChat({ ...m, texto: '' })).join('')}</div>`
      : '<p class="iempty">Nenhum anexo nesta conversa.</p>';
  else
    corpo = favoritas.length
      ? `<div class="ifavs">${favoritas
          .map(
            (m) =>
              `<button type="button" class="ifav" data-ir="${escapar(m.id)}"><b>${escapar(m.autorNome)} · ${escapar(horaListaChat(m.criadaEm))}</b><span>${escapar(resumoMensagemChat(m))}</span></button>`,
          )
          .join('')}</div>`
      : '<p class="iempty">Nenhuma mensagem favorita. Use a estrela na mensagem.</p>';
  return `<section><div class="itabs" role="tablist" aria-label="Arquivos da conversa">${abas
    .map(
      ([id, nome, n]) =>
        `<button type="button" role="tab" data-aba-info="${id}" class="${id === aba ? 'on' : ''}" aria-selected="${id === aba}">${nome}<em>${n}</em></button>`,
    )
    .join('')}</div><div role="tabpanel">${corpo}</div></section>`;
}
function htmlDetalhesChat(c, d) {
  const topo = `<div class="ihead"><b>Detalhes</b><button class="ib" type="button" data-chat-acao="fecharDetalhes" aria-label="Fechar detalhes" title="Fechar (Esc)">${iconeChat('x', 'book-icon ico')}</button></div>`;
  if (!c)
    return `${topo}<div class="iscroll"><p class="iempty pad">Selecione uma conversa para ver os detalhes.</p>${htmlFundosChat()}</div>`;
  const prof = `<div class="prof"><span class="av" aria-hidden="true">${escapar(d.av)}</span><div class="pt2"><b>${escapar(d.titulo)}</b><small>${escapar(d.sub)}</small>${c.equipe ? '' : `<span class="st${d.fechado ? '' : ' a'}">${escapar(d.status)}</span>`}</div></div>`;
  if (c.equipe)
    return `${topo}<div class="iscroll">${prof}<section><h4>Grupo</h4><div class="irow">${iconeChat('users', 'book-icon ico')}<span class="ik">Quem vê</span><span class="iv">Equipe com Avaliações</span></div></section>${htmlMidiasChat(c)}${htmlFundosChat()}</div>`;
  const ch = d.chamado || {},
    linhas = [
      ['message', 'Chamado', `#${c.chamadoId}`],
      ['building', 'Condomínio', ch.hotel],
      ['key', 'Apartamento', ch.apartamento],
      ['filter', 'Categoria', ch.categoria],
      ['bell', 'Prioridade', ch.prioridade],
      ['users', 'Aberto por', ch.criadaPor || d.who],
    ]
      .filter(([, , v]) => v)
      .map(
        ([icone, nome, valor]) =>
          `<div class="irow">${iconeChat(icone, 'book-icon ico')}<span class="ik">${nome}</span><span class="iv">${nome === 'Prioridade' ? `<span class="lb ${/Alta|Urgente/.test(valor) ? 'red' : 'gray'}">${escapar(valor)}</span>` : escapar(valor)}</span></div>`,
      )
      .join('');
  const etiquetas = extrasChat(c)
    ? `<div class="itags">${c.etiquetas.length ? htmlTagsChat(c.etiquetas) : '<span class="iempty">Sem etiquetas</span>'}<button class="ilink" type="button" data-tag aria-haspopup="dialog">${iconeChat('plus', 'book-icon ico')}Etiquetar</button></div>`
    : '';
  const podeChamar = !d.fechado && c.id;
  const rapido = [
    podeAbaChat('abaOS') && !d.fechado
      ? `<button class="btn" type="button" data-chat-acao="card">${iconeChat('kanban', 'book-icon ico')}Abrir card</button>`
      : '',
    podeChamar
      ? `<button class="btn" type="button" data-chat-acao="chamar">${iconeChat('users', 'book-icon ico')}Chamar</button>`
      : '',
    podeAbaChat('abaChamados')
      ? d.fechado
        ? '<button class="btn only-m" type="button" data-chat-acao="reabrir">Reabrir</button>'
        : `<button class="btn only-m" type="button" data-chat-acao="finalizar">${iconeChat('ok', 'book-icon ico')}Finalizar</button>`
      : '',
  ].join('');
  const pessoas = estadoChat.pessoas[c.id],
    nomeDe = (id) => pessoas?.people?.find((p) => p.id === id)?.nome || 'Equipe',
    remover = podeChamar && extrasChat(c),
    participantes = [
      `<div class="pt"><span class="av" aria-hidden="true">${escapar(d.av)}</span><span class="pn">${escapar(d.who)}<small>abriu o chamado</small></span></div>`,
      ...(pessoas?.participants || []).map((p) => {
        const nome = p.user_id
          ? nomeDe(p.user_id)
          : `Setor ${pessoas.sectors.find((s) => s.id === p.sector_id)?.name || ''}`.trim();
        return `<div class="pt"><span class="av" aria-hidden="true">${escapar(iniciaisChat(nome.replace(/^Setor /, '')))}</span><span class="pn">${escapar(nome)}<small>chamado por ${escapar(nomeDe(p.added_by))}</small></span>${remover ? `<button class="ib pt-x" type="button" data-remover-tipo="${p.user_id ? 'usuario' : 'setor'}" data-remover-id="${escapar(p.user_id || p.sector_id)}" aria-label="Remover ${escapar(nome)}" title="Remover da conversa">${iconeChat('x', 'book-icon ico')}</button>` : ''}</div>`;
      }),
    ].join('');
  return `${topo}<div class="iscroll">${prof}${rapido ? `<div class="iq">${rapido}</div>` : ''}<section><h4>Chamado</h4>${etiquetas}${linhas}</section><section><h4>Participantes<span class="grow"></span>${podeChamar ? `<button class="ilink" type="button" data-chat-acao="chamar">${iconeChat('plus', 'book-icon ico')}Chamar</button>` : ''}</h4><div class="pts">${participantes}</div>${d.fechado ? '<p class="pt-note">Chamado finalizado: participantes só leem o histórico.</p>' : ''}</section>${htmlMidiasChat(c)}${htmlFundosChat()}</div>`;
}
const htmlFundosChat = () =>
  `<section><h4>Fundo do chat</h4><div class="wps">${FUNDOS_CHAT.map(([id, nome]) => `<button type="button" data-fundo="${id}" class="${id === fundoChat ? 'on' : ''}" aria-pressed="${id === fundoChat}"><i class="wpv-${id}" aria-hidden="true"></i>${nome}</button>`).join('')}</div></section>`;

function renderizarMensagensAdmin() {
  const cx = document.getElementById('chatCx'),
    area = document.getElementById('mensagensAdmin'),
    c = conversaAtualChat(),
    d = c ? dadosConversaChat(c) : null;
  cx.classList.remove('wp-padrao', 'wp-liso', 'wp-azul');
  cx.classList.add('wp-' + fundoChat);
  cx.classList.toggle('noinfo', estadoChat.detalhes === false);
  document.getElementById('cabecalhoConversaChat').innerHTML = htmlTopoConversaChat(c, d);
  const info = document.getElementById('chatInfo'),
    rolagemInfo = info.querySelector('.iscroll')?.scrollTop || 0,
    htmlInfo = htmlDetalhesChat(c, d);
  // Só redesenha os Detalhes quando mudam (as miniaturas não piscam a cada atualização).
  if (htmlInfoChat !== htmlInfo || !info.firstElementChild) {
    info.innerHTML = htmlInfo;
    htmlInfoChat = htmlInfo;
    if (info.querySelector('.iscroll')) info.querySelector('.iscroll').scrollTop = rolagemInfo;
  }
  atualizarCompositorChat(c, d);
  if (!c) {
    area.innerHTML = '<p class="chat-vazio">Selecione uma conversa para ver as mensagens.</p>';
    htmlFeedChat = '';
    return;
  }
  const msgs = c.mensagens || [],
    ultima = msgs.at(-1)?.id || '',
    noFim = area.scrollHeight - area.scrollTop - area.clientHeight < 80,
    rolagem = area.scrollTop;
  let dia = '';
  const html = msgs.length
    ? msgs
        .map((m) => {
          const rotulo = rotuloDiaChat(m.criadaEm),
            separador = rotulo !== dia ? `<div class="day">${escapar(rotulo)}</div>` : '';
          dia = rotulo;
          return separador + htmlBolhaChat(m, msgs, c);
        })
        .join('')
    : `<p class="chat-vazio">${c.equipe ? 'Escreva para a equipe.' : 'Envie uma resposta para iniciar a conversa.'}</p>`;
  if (html !== htmlFeedChat) {
    // Áudio ou vídeo tocando continua tocando depois de redesenhar.
    const tocando = [...area.querySelectorAll('audio,video')]
      .filter((x) => !x.paused)
      .map((x) => [x.closest('[data-msg]')?.dataset.msg, x.closest('.audio,.media')]);
    area.innerHTML = html;
    htmlFeedChat = html;
    for (const [id, no] of tocando)
      area
        .querySelector(
          `[data-msg="${CSS.escape(id || '')}"] ${no.matches('.audio') ? '.audio' : '.media'}`,
        )
        ?.replaceWith(no);
    // Só desce para o fim quando chega mensagem nova ou quem lê já estava no fim.
    area.scrollTop = noFim || ultima !== estadoChat.ultimaMensagem ? area.scrollHeight : rolagem;
  }
  estadoChat.ultimaMensagem = ultima;
  // O botão Editar some sozinho quando o prazo de 1 minuto acaba.
  clearTimeout(timerEdicaoChat);
  const restante = Math.min(
    ...msgs
      .filter((m) => podeEditarChat(m, c))
      .map((m) => PRAZO_EDICAO_CHAT - (Date.now() - new Date(m.criadaEm).getTime())),
  );
  if (Number.isFinite(restante))
    timerEdicaoChat = setTimeout(renderizarMensagensAdmin, Math.max(restante, 0) + 50);
}
// Com o campo vazio, o botão grava áudio (como no protótipo); com texto, envia.
const gravaAudioChat = () =>
  !estadoChat.edicao &&
  estadoChat.modo !== 'nota' &&
  !document.getElementById('textoAdmin').value.trim();
function atualizarBotaoEnviarChat() {
  const enviar = document.getElementById('enviarAdmin'),
    audio = gravaAudioChat(),
    rotulo = estadoChat.edicao ? 'Salvar mensagem' : audio ? 'Gravar áudio' : 'Enviar mensagem';
  enviar.classList.toggle('send', !audio);
  enviar.innerHTML = iconeChat(estadoChat.edicao ? 'ok' : audio ? 'mic' : 'send', 'book-icon ico');
  enviar.setAttribute('aria-label', rotulo);
  enviar.title = estadoChat.edicao ? 'Salvar (Enter)' : audio ? 'Gravar áudio' : 'Enviar (Enter)';
}
function atualizarCompositorChat(c, d) {
  const form = document.getElementById('chatCompositor'),
    campo = document.getElementById('textoAdmin'),
    enviar = document.getElementById('enviarAdmin'),
    anexar = document.getElementById('chatAnexar'),
    barra = document.getElementById('chatBarra'),
    gravando = !!estadoChat.gravacao,
    fechado = !!d?.fechado,
    ativo = !!c && !fechado && !estadoChat.enviando;
  if (estadoChat.edicao && !podeEditarChat(estadoChat.edicao, c)) estadoChat.edicao = null;
  form.classList.toggle('notemode', estadoChat.modo === 'nota' && !estadoChat.edicao);
  form.setAttribute('aria-busy', String(!!estadoChat.enviando));
  form.querySelectorAll('[data-chat-modo]').forEach((b) => {
    const on = b.dataset.chatModo === estadoChat.modo;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
    b.disabled = !ativo || !!estadoChat.edicao || gravando;
  });
  document.getElementById('chatFechado').hidden = !fechado;
  document.getElementById('chatFechadoReabrir').hidden = !podeAbaChat('abaChamados');
  document.getElementById('chatLinha').hidden = fechado || gravando;
  document.getElementById('chatGravando').hidden = fechado || !gravando;
  form.querySelector('.cmp-mode').hidden = fechado;
  campo.disabled = enviar.disabled = !ativo;
  // Anexo vira mensagem que o cliente vê: não existe anexo em nota interna (regra da 31).
  anexar.disabled = !ativo || !!estadoChat.edicao || estadoChat.modo === 'nota';
  anexar.title =
    estadoChat.modo === 'nota'
      ? 'Anexos e áudios não vão em nota interna: troque para Mensagem'
      : 'Anexar';
  if (anexar.disabled) fecharMenuAnexoChat();
  campo.placeholder = estadoChat.modo === 'nota' ? 'Nota que só a equipe vê' : 'Escrever mensagem';
  document.getElementById('rotuloTextoAdmin').textContent = estadoChat.edicao
    ? 'Editar mensagem'
    : estadoChat.modo === 'nota'
      ? 'Nota interna (só a equipe vê)'
      : c?.equipe
        ? 'Mensagem para a equipe'
        : 'Mensagem para o cliente';
  const dica = document.getElementById('chatDica');
  dica.textContent = estadoChat.enviando
    ? `Enviando ${estadoChat.enviando}…`
    : 'Quem abriu o chamado vê esta conversa.';
  dica.hidden =
    !estadoChat.enviando && (fechado || estadoChat.modo === 'nota' || !!c?.equipe || !c);
  const alvo = estadoChat.edicao || estadoChat.resposta;
  barra.hidden = !alvo || fechado;
  barra.classList.toggle('edit', !!estadoChat.edicao);
  if (alvo) {
    barra.querySelector('b').textContent = estadoChat.edicao
      ? 'Editando mensagem'
      : `Respondendo a ${alvo.autorNome}`;
    barra.querySelector('span').textContent = resumoMensagemChat(alvo);
  }
  atualizarBotaoEnviarChat();
  ajustarAlturaCampoChat();
}
function ajustarAlturaCampoChat() {
  const campo = document.getElementById('textoAdmin');
  campo.style.height = 'auto';
  campo.style.height = Math.min(140, campo.scrollHeight + 2) + 'px';
}

/* ===== Envio, edição, exclusão e leitura (chamado ou equipe) ===== */
async function carregarEquipeChat() {
  if (!podeEquipeChat()) return;
  try {
    const proxima = await BookAPI.request('/api/chats/equipe');
    if (JSON.stringify(proxima) === JSON.stringify(estadoChat.equipe)) return;
    estadoChat.equipe = proxima;
    if (!document.getElementById('visaoChat').hidden) mostrarConversasChat();
    else atualizarBadgeChat();
  } catch {}
}
async function acaoEquipeChat(rota, corpo, timeoutMs) {
  await BookAPI.request('/api/chats/equipe' + rota, {
    method: 'POST',
    body: JSON.stringify(corpo),
    ...(timeoutMs ? { timeoutMs } : {}),
  });
  await carregarEquipeChat();
}
async function lerEquipeChat() {
  const seen = estadoChat.equipe?.mensagens?.at(-1)?.criadaEm;
  if (seen) await acaoEquipeChat('/read', { seen });
}
async function enviarMensagemAdmin(event) {
  event.preventDefault();
  const campo = document.getElementById('textoAdmin'),
    texto = campo.value.trim(),
    c = conversaAtualChat();
  if (!conversaSelecionada || !chamadoSelecionado || !texto || !c) return;
  try {
    if (estadoChat.edicao) {
      if (c.equipe) await acaoEquipeChat('/edit', { id: estadoChat.edicao.id, texto });
      else await BookStore.editChat(chamadoSelecionado, estadoChat.edicao.id, texto);
      estadoChat.edicao = null;
    } else {
      if (c.equipe)
        await acaoEquipeChat('/send', {
          id: crypto.randomUUID(),
          texto,
          tipo: estadoChat.modo,
          respostaA: estadoChat.resposta?.id || null,
        });
      else
        await BookStore.sendChat(chamadoSelecionado, texto, {
          tipo: estadoChat.modo,
          respostaA: estadoChat.resposta?.id,
        });
      estadoChat.resposta = null;
    }
    campo.value = '';
    mostrarConversasChat();
    if (!campo.disabled) campo.focus();
  } catch (error) {
    // A gravação antiga avisava o erro; o envio novo mantém o aviso (ex.: chamado fechado).
    alert(error.message);
  }
}
async function apagarMensagemChat(m) {
  if (!confirm('Apagar esta mensagem? Ela some para todos e fica "Mensagem apagada".')) return;
  try {
    if (conversaAtualChat()?.equipe) await acaoEquipeChat('/delete', { id: m.id });
    else await BookStore.deleteChat(chamadoSelecionado, m.id);
    if (estadoChat.resposta?.id === m.id) estadoChat.resposta = null;
    if (estadoChat.edicao?.id === m.id) estadoChat.edicao = null;
    mostrarConversasChat();
  } catch (error) {
    alert(error.message);
  }
}
async function favoritarMensagemChat(m) {
  const c = conversaAtualChat();
  if (!c) return;
  const corpo = { origem: origemChat(c), id: m.id, favorita: !m.favorita };
  try {
    if (c.equipe) {
      await BookAPI.request('/api/chats/favorite', {
        method: 'POST',
        body: JSON.stringify(corpo),
      });
      await carregarEquipeChat();
    } else await BookStore.chatRequest('/api/chats/favorite', corpo);
    mostrarConversasChat();
  } catch (error) {
    exibirAvisoChat(error.message);
  }
}
async function mudarStatusConversaChat(status) {
  await alterarStatus(chamadoSelecionado, status);
  mostrarConversasChat();
}

/* ===== Anexos: escolher, conferir, ler e enviar ===== */
function fecharMenuAnexoChat() {
  const menu = document.getElementById('chatMenuAnexo');
  if (!menu || menu.hidden) return;
  menu.hidden = true;
  document.getElementById('chatAnexar').setAttribute('aria-expanded', 'false');
}
function alternarMenuAnexoChat() {
  const menu = document.getElementById('chatMenuAnexo');
  if (!menu.hidden) return fecharMenuAnexoChat();
  menu.hidden = false;
  document.getElementById('chatAnexar').setAttribute('aria-expanded', 'true');
  menu.querySelector('button')?.focus();
}
// Campo de arquivo criado na hora, fora da página (a store monta lista de anexos em todo
// input[type=file] da página, o que não serve ao chat).
function escolherArquivoChat(tipo) {
  fecharMenuAnexoChat();
  const regra = ESCOLHA_ARQUIVO_CHAT[tipo];
  if (!regra) return;
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = regra.accept;
  input.multiple = !!regra.multiple;
  if (regra.capture) input.setAttribute('capture', regra.capture);
  input.addEventListener('change', async () => {
    for (const arquivo of [...input.files]) if (!(await enviarArquivoChat(arquivo))) break;
  });
  input.click();
}
function tipoArquivoChat(arquivo) {
  const ext = String(arquivo.name || '')
      .split('.')
      .pop()
      .toLowerCase(),
    informado = String(arquivo.type || '')
      .split(';')[0]
      .toLowerCase();
  if (ext === 'csv') return 'text/csv';
  if (informado.startsWith('audio/') && ACEITOS_CHAT.has(informado)) return informado;
  if (ACEITOS_CHAT.has(informado)) return informado;
  return EXTENSOES_CHAT[ext] || informado;
}
const base64Chat = (arquivo) =>
  new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).split(',')[1] || '');
    leitor.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    leitor.readAsDataURL(arquivo);
  });
// Envia um arquivo para a conversa aberta. Devolve false se não enviou (para parar a fila).
async function enviarArquivoChat(arquivo, opcoes = {}) {
  const c = conversaAtualChat();
  if (!c || conversaFechada(c) || estadoChat.enviando) return false;
  const tipo = tipoArquivoChat(arquivo);
  if (!ACEITOS_CHAT.has(tipo)) {
    exibirAvisoChat(
      'Formato não permitido. Use foto, vídeo (MP4, WEBM), PDF, planilha (XLSX, CSV) ou áudio.',
    );
    return false;
  }
  if (!arquivo.size || arquivo.size > LIMITE_ARQUIVO_CHAT) {
    exibirAvisoChat('Cada anexo do chat deve ter até 25 MB.');
    return false;
  }
  estadoChat.enviando = arquivo.name || 'arquivo';
  renderizarMensagensAdmin();
  try {
    const corpo = {
      id: crypto.randomUUID(),
      arquivo: {
        nome: (arquivo.name || 'arquivo').slice(0, 200),
        tipo,
        dados: await base64Chat(arquivo),
        ...(opcoes.duracao != null ? { duracao: Math.round(opcoes.duracao) } : {}),
      },
      ...(estadoChat.resposta ? { respostaA: estadoChat.resposta.id } : {}),
    };
    if (c.equipe) await acaoEquipeChat('/file', corpo, 120000);
    else
      await BookStore.chatRequest(
        '/api/chats/file',
        { chamadoId: String(c.chamadoId), ...corpo },
        120000,
      );
    estadoChat.resposta = null;
    return true;
  } catch (error) {
    exibirAvisoChat(error.message);
    return false;
  } finally {
    estadoChat.enviando = '';
    mostrarConversasChat();
  }
}

/* ===== Áudio gravado no navegador (MediaRecorder) ===== */
async function iniciarGravacaoChat() {
  if (estadoChat.gravacao || estadoChat.enviando) return;
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined')
    return exibirAvisoChat('Este navegador não grava áudio.');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    return exibirAvisoChat('Não foi possível usar o microfone. Confira a permissão do navegador.');
  }
  const tipo =
    ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find((t) =>
      MediaRecorder.isTypeSupported?.(t),
    ) || '';
  let recorder;
  try {
    recorder = new MediaRecorder(stream, tipo ? { mimeType: tipo } : {});
  } catch {
    stream.getTracks().forEach((t) => t.stop());
    return exibirAvisoChat('Este navegador não grava áudio.');
  }
  const gravacao = { recorder, stream, partes: [], inicio: Date.now(), timer: null };
  recorder.addEventListener('dataavailable', (e) => e.data?.size && gravacao.partes.push(e.data));
  recorder.start(250);
  estadoChat.gravacao = gravacao;
  const tempo = document.getElementById('chatGravandoTempo');
  tempo.textContent = '0:00';
  gravacao.timer = setInterval(() => {
    const passou = Date.now() - gravacao.inicio;
    tempo.textContent = duracaoChat(passou / 1000);
    if (passou >= LIMITE_AUDIO_CHAT) pararGravacaoChat(true);
  }, 250);
  renderizarMensagensAdmin();
  document.getElementById('chatEnviarAudio').focus();
}
function pararGravacaoChat(enviar) {
  const gravacao = estadoChat.gravacao;
  if (!gravacao) return;
  estadoChat.gravacao = null;
  clearInterval(gravacao.timer);
  const duracao = (Date.now() - gravacao.inicio) / 1000;
  gravacao.recorder.addEventListener(
    'stop',
    () => {
      gravacao.stream.getTracks().forEach((t) => t.stop());
      if (!enviar || !gravacao.partes.length) return;
      const tipo = (gravacao.recorder.mimeType || gravacao.partes[0].type || 'audio/webm')
          .split(';')[0]
          .replace(/^video\//, 'audio/'),
        ext = { 'audio/ogg': 'ogg', 'audio/mp4': 'm4a' }[tipo] || 'webm',
        agora = new Date(),
        nome = `Áudio ${agora.toLocaleDateString('pt-BR').replaceAll('/', '-')} ${agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }).replace(':', 'h')}.${ext}`;
      enviarArquivoChat(new File(gravacao.partes, nome, { type: tipo }), {
        duracao: Math.max(1, duracao),
      });
    },
    { once: true },
  );
  try {
    gravacao.recorder.stop();
  } catch {
    gravacao.stream.getTracks().forEach((t) => t.stop());
  }
  renderizarMensagensAdmin();
  document.getElementById('textoAdmin').focus();
}
// Botão de tocar do áudio: ícone, onda andando e tempo (eventos de mídia não sobem, por isso a captura).
function atualizarAudioChat(audio) {
  const caixa = audio.closest('.audio');
  if (!caixa) return;
  const botao = caixa.querySelector('[data-tocar]'),
    total =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : Number(caixa.dataset.duracao) || 0,
    parte = total ? Math.min(1, audio.currentTime / total) : 0,
    barras = caixa.querySelectorAll('.wave i'),
    tempo = caixa.querySelector('small');
  botao.innerHTML = iconeChat(audio.paused ? 'play' : 'pause', 'book-icon ico');
  botao.setAttribute('aria-label', audio.paused ? 'Ouvir áudio' : 'Pausar áudio');
  barras.forEach((b, i) => b.classList.toggle('p', i < Math.round(parte * barras.length)));
  tempo.textContent =
    audio.paused && !audio.currentTime ? tempo.dataset.tempo : duracaoChat(audio.currentTime);
}

/* ===== Participantes ===== */
async function carregarPessoasChat() {
  const c = conversaAtualChat();
  if (!c?.id || c.equipe || !/^[0-9a-f-]{36}$/i.test(c.id)) return;
  try {
    estadoChat.pessoas[c.id] = await BookStore.chatPeople(c.id);
    if (conversaAtualChat()?.id === c.id) renderizarMensagensAdmin();
  } catch {}
}
function abrirChamarChat() {
  const c = conversaAtualChat(),
    dialogo = document.getElementById('chatChamarDialog'),
    lista = document.getElementById('chatChamarLista'),
    pessoas = estadoChat.pessoas[c?.id];
  if (!c || c.equipe) return;
  document.getElementById('chatChamarSub').textContent = dadosConversaChat(c).titulo;
  const ja = new Set((pessoas?.participants || []).map((p) => p.user_id || p.sector_id)),
    eu = sessaoChat()?.id,
    opcoes = [
      ...(pessoas?.people || [])
        .filter((p) => p.id !== eu && !ja.has(p.id))
        .map((p) => ['usuario', p.id, p.nome]),
      ...(pessoas?.sectors || [])
        .filter((s) => !ja.has(s.id))
        .map((s) => ['setor', s.id, `Setor ${s.name}`]),
    ];
  lista.innerHTML = !pessoas
    ? '<p class="iempty">Não foi possível carregar a equipe. Tente de novo em instantes.</p>'
    : opcoes.length
      ? opcoes
          .map(
            ([tipo, id, nome]) =>
              `<button class="callp" type="button" data-chamar-tipo="${tipo}" data-chamar-id="${escapar(id)}"><span class="av" aria-hidden="true">${escapar(iniciaisChat(nome.replace(/^Setor /, '')))}</span><b>${escapar(nome)}</b>${iconeChat('plus', 'book-icon ico')}</button>`,
          )
          .join('')
      : '<p class="iempty">Toda a equipe já participa desta conversa.</p>';
  dialogo.showModal();
}
async function chamarPessoaChat(tipo, id) {
  const c = conversaAtualChat();
  if (!c) return;
  try {
    await BookStore.inviteChat(
      c.chamadoId,
      c.id,
      tipo === 'setor' ? { setor: id } : { usuario: id },
    );
    document.getElementById('chatChamarDialog').close();
    await carregarPessoasChat();
    mostrarConversasChat();
  } catch (error) {
    alert(error.message);
  }
}
// Remover quem foi chamado (pessoa ou setor). O banco confere quem pode e registra a auditoria.
async function removerParticipanteChat(tipo, id) {
  const c = conversaAtualChat();
  if (!c || c.equipe) return;
  try {
    await BookStore.chatRequest('/api/chats/remove', {
      chamadoId: String(c.chamadoId),
      ticket: c.id,
      usuario: tipo === 'usuario' ? id : null,
      setor: tipo === 'setor' ? id : null,
    });
    await carregarPessoasChat();
    mostrarConversasChat();
    exibirAvisoChat('Participante removido da conversa.');
  } catch (error) {
    exibirAvisoChat(error.message);
  }
}

/* ===== Etiquetas da conversa (menu do protótipo: buscar, marcar e criar) ===== */
const normalizarChat = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const CORES_ETIQUETA_CHAT = [
  ['n', 'Cinza'],
  ['o', 'Laranja'],
  ['g', 'Verde'],
  ['b', 'Azul'],
];
let menuEtiquetasChat = null;
function fecharEtiquetasChat() {
  if (!menuEtiquetasChat) return;
  const { no, posicionar, fora, origem } = menuEtiquetasChat;
  menuEtiquetasChat = null;
  no.remove();
  document.removeEventListener('pointerdown', fora, true);
  removeEventListener('scroll', posicionar, true);
  removeEventListener('resize', posicionar);
  if (origem?.isConnected) origem.focus();
}
async function abrirEtiquetasChat(botao) {
  if (menuEtiquetasChat) return fecharEtiquetasChat();
  const c = conversaAtualChat();
  if (!c || !extrasChat(c) || c.equipe) return;
  try {
    catalogoEtiquetasChat = await BookAPI.request('/api/chats/tags');
  } catch (error) {
    return exibirAvisoChat(error.message);
  }
  let busca = '',
    cor = 'n';
  const no = document.createElement('div');
  no.className = 'chat-tgm';
  no.setAttribute('role', 'dialog');
  no.setAttribute('aria-label', 'Etiquetas da conversa');
  document.body.append(no);
  const onde = botao.closest('#chatInfo')
    ? '#chatInfo [data-tag]'
    : '#cabecalhoConversaChat [data-tag]';
  const ancora = () => (botao.isConnected ? botao : document.querySelector(onde) || botao);
  const posicionar = () => {
    const b = ancora();
    if (!b.isConnected || !menuEtiquetasChat) return fecharEtiquetasChat();
    const r = b.getBoundingClientRect(),
      abaixo = innerHeight - r.bottom - 14,
      acima = r.top - 14,
      sobe = abaixo < 260 && acima > abaixo;
    no.style.maxHeight = Math.max(140, sobe ? acima : abaixo) + 'px';
    no.style.left = Math.max(8, Math.min(innerWidth - no.offsetWidth - 8, r.left)) + 'px';
    no.style.top = sobe ? 'auto' : r.bottom + 6 + 'px';
    no.style.bottom = sobe ? innerHeight - r.top + 6 + 'px' : 'auto';
    no.classList.toggle('up', sobe);
  };
  const fora = (e) => {
    if (!no.contains(e.target) && !e.target.closest('[data-tag]')) fecharEtiquetasChat();
  };
  menuEtiquetasChat = { no, posicionar, fora, origem: botao };
  const marcadas = () => new Set((conversaAtualChat()?.etiquetas || []).map((t) => t.id));
  function desenhar() {
    const tem = marcadas(),
      termo = busca.trim(),
      lista = catalogoEtiquetasChat.filter(
        (t) => !termo || normalizarChat(t.nome).includes(normalizarChat(termo)),
      ),
      exata = catalogoEtiquetasChat.some((t) => normalizarChat(t.nome) === normalizarChat(termo));
    no.innerHTML = `<input id="chatTgBusca" type="text" placeholder="Buscar ou criar etiqueta" aria-label="Buscar ou criar etiqueta" autocomplete="off" maxlength="40" data-no-dictation value="${escapar(busca)}"><div class="tl" role="listbox" aria-multiselectable="true" aria-label="Etiquetas">${
      lista.length
        ? lista
            .map(
              (t) =>
                `<button type="button" class="ti2" role="option" data-tg-id="${escapar(t.id)}" aria-selected="${tem.has(t.id)}"><span class="ck" aria-hidden="true"></span><span class="tg ${escapar(t.cor)}">${escapar(t.nome)}</span></button>`,
            )
            .join('')
        : `<span class="empty2">${catalogoEtiquetasChat.length ? 'Nenhuma etiqueta com esse nome.' : 'Nenhuma etiqueta criada ainda.'}</span>`
    }</div>${
      termo && !exata
        ? `<div class="new"><b>Criar "${escapar(termo)}"</b><div class="cols" role="group" aria-label="Cor da etiqueta">${CORES_ETIQUETA_CHAT.map(([id, nome]) => `<button type="button" data-tg-cor="${id}" class="cor-${id}" aria-pressed="${cor === id}" aria-label="${nome}" title="${nome}"></button>`).join('')}</div><button class="btn p" type="button" data-tg-criar>Criar etiqueta</button></div>`
        : ''
    }`;
    const campo = no.querySelector('#chatTgBusca');
    campo.focus();
    campo.setSelectionRange(campo.value.length, campo.value.length);
    posicionar();
  }
  async function marcar(id) {
    const c2 = conversaAtualChat();
    try {
      await BookStore.chatRequest('/api/chats/tag', {
        chamadoId: String(c2.chamadoId),
        ticket: c2.id,
        etiqueta: id,
        marcada: !marcadas().has(id),
      });
      mostrarConversasChat();
      if (menuEtiquetasChat?.no === no) desenhar();
    } catch (error) {
      exibirAvisoChat(error.message);
    }
  }
  no.addEventListener('input', (e) => {
    if (e.target.id !== 'chatTgBusca') return;
    busca = e.target.value;
    desenhar();
  });
  no.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      return fecharEtiquetasChat();
    }
    if (e.key === 'Enter' && e.target.id === 'chatTgBusca') {
      e.preventDefault();
      (no.querySelector('[data-tg-criar]') || no.querySelector('.ti2'))?.click();
    }
  });
  no.addEventListener('click', async (e) => {
    const item = e.target.closest('[data-tg-id]');
    if (item) return marcar(item.dataset.tgId);
    const escolha = e.target.closest('[data-tg-cor]');
    if (escolha) {
      cor = escolha.dataset.tgCor;
      return desenhar();
    }
    if (e.target.closest('[data-tg-criar]')) {
      const nome = busca.trim();
      if (!nome) return;
      try {
        catalogoEtiquetasChat = await BookStore.chatRequest('/api/chats/tags', { nome, cor });
        const nova = catalogoEtiquetasChat.find(
          (t) => normalizarChat(t.nome) === normalizarChat(nome),
        );
        busca = '';
        if (nova) await marcar(nova.id);
        else desenhar();
        exibirAvisoChat('Etiqueta criada.');
      } catch (error) {
        exibirAvisoChat(error.message);
      }
    }
  });
  addEventListener('scroll', posicionar, true);
  addEventListener('resize', posicionar);
  desenhar();
  setTimeout(() => document.addEventListener('pointerdown', fora, true), 0);
}
function alternarDetalhesChat(abrir) {
  const cx = document.getElementById('chatCx'),
    largo = innerWidth > 1280,
    visivel = detalhesVisiveisChat(),
    mostrar = abrir ?? !visivel;
  cx.classList.toggle('showinfo', mostrar && !largo);
  estadoChat.detalhes = largo ? mostrar : null;
  if (!mostrar) cx.classList.remove('showinfo');
  renderizarMensagensAdmin();
  if (mostrar && !largo)
    document.querySelector('#chatInfo [data-chat-acao="fecharDetalhes"]')?.focus();
  else if (!mostrar) document.querySelector('#chatThread [data-chat-acao="detalhes"]')?.focus();
}

function iniciarChatAdmin() {
  const cx = document.getElementById('chatCx');
  if (!cx || cx.dataset.pronto) return;
  cx.dataset.pronto = '1';
  document.querySelectorAll('#visaoChat [data-icone]').forEach((s) => {
    s.outerHTML = iconeChat(s.dataset.icone, 'book-icon ico');
  });
  document.getElementById('chatGravandoOnda').innerHTML = ondaChat(24)
    .map((h) => `<i style="height:${Math.round(h * 0.7)}px"></i>`)
    .join('');
  const campo = document.getElementById('textoAdmin');
  campo.addEventListener('input', () => {
    ajustarAlturaCampoChat();
    atualizarBotaoEnviarChat();
  });
  // Enter envia; Shift+Enter quebra a linha; Esc cancela a resposta ou a edição.
  campo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (campo.value.trim()) document.getElementById('chatCompositor').requestSubmit();
    }
    if (e.key === 'Escape' && (estadoChat.resposta || estadoChat.edicao)) {
      e.stopPropagation();
      if (estadoChat.edicao) campo.value = '';
      estadoChat.resposta = estadoChat.edicao = null;
      renderizarMensagensAdmin();
    }
  });
  document.getElementById('buscaConversaChat').addEventListener('input', (e) => {
    estadoChat.busca = e.target.value;
    mostrarConversasChat();
  });
  // Lista de conversas: Tab entra, setas sobem e descem, Enter abre.
  document.getElementById('listaConversasChat').addEventListener('keydown', (e) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const itens = [...e.currentTarget.querySelectorAll('.cv')],
      i = itens.indexOf(document.activeElement);
    if (!itens.length) return;
    e.preventDefault();
    const destino =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? itens.length - 1
          : Math.max(0, Math.min(itens.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
    itens[destino].focus();
  });
  cx.addEventListener('click', (e) => {
    if (!e.target.closest('#chatMenuAnexo,[data-chat-acao="anexar"]')) fecharMenuAnexoChat();
    // Campo vazio: o botão de enviar vira o microfone e começa a gravar.
    if (e.target.closest('#enviarAdmin') && gravaAudioChat()) {
      e.preventDefault();
      return iniciarGravacaoChat();
    }
    const item = e.target.closest('.cv[data-chave]');
    if (item)
      return item.dataset.chave === 'equipe'
        ? abrirConversaChat('', 'equipe')
        : abrirConversaChat(item.dataset.login, item.dataset.chamado);
    const grupo = e.target.closest('[data-grupo]');
    if (grupo) {
      estadoChat.grupo = grupo.dataset.grupo;
      return mostrarConversasChat();
    }
    const fundo = e.target.closest('[data-fundo]');
    if (fundo) {
      fundoChat = fundo.dataset.fundo;
      try {
        localStorage.setItem('bt:chatbg', fundoChat);
      } catch {}
      return renderizarMensagensAdmin();
    }
    const abaInfo = e.target.closest('[data-aba-info]');
    if (abaInfo) {
      estadoChat.aba = abaInfo.dataset.abaInfo;
      renderizarMensagensAdmin();
      return document.querySelector(`#chatInfo [data-aba-info="${estadoChat.aba}"]`)?.focus();
    }
    const modo = e.target.closest('[data-chat-modo]');
    if (modo) {
      estadoChat.modo = modo.dataset.chatModo;
      renderizarMensagensAdmin();
      return campo.focus();
    }
    const anexo = e.target.closest('[data-anexo]');
    if (anexo) return escolherArquivoChat(anexo.dataset.anexo);
    const tocar = e.target.closest('[data-tocar]');
    if (tocar) {
      const audio = tocar.closest('.audio').querySelector('audio');
      if (!audio) return;
      document.querySelectorAll('#visaoChat audio').forEach((a) => a !== audio && a.pause());
      if (audio.paused)
        audio.play().catch(() => exibirAvisoChat('Não foi possível tocar o áudio.'));
      else audio.pause();
      return;
    }
    const video = e.target.closest('[data-video]');
    if (video) {
      const v = video.parentElement.querySelector('video');
      v.controls = true;
      video.parentElement.querySelector('.dur')?.remove();
      video.remove();
      return v.play().catch(() => {});
    }
    if (e.target.closest('[data-tag]')) return abrirEtiquetasChat(e.target.closest('[data-tag]'));
    const remover = e.target.closest('[data-remover-tipo]');
    if (remover)
      return removerParticipanteChat(remover.dataset.removerTipo, remover.dataset.removerId);
    const ir = e.target.closest('[data-ir]');
    if (ir) {
      const alvo = document.querySelector(
        `#mensagensAdmin [data-msg="${CSS.escape(ir.dataset.ir)}"]`,
      );
      alvo?.scrollIntoView({ block: 'center' });
      alvo?.classList.add('flash');
      return setTimeout(() => alvo?.classList.remove('flash'), 1200);
    }
    const acaoMsg = e.target.closest('[data-acao-msg]');
    if (acaoMsg) {
      const id = acaoMsg.closest('[data-msg]').dataset.msg,
        m = conversaAtualChat()?.mensagens.find((x) => x.id === id);
      if (!m) return;
      if (acaoMsg.dataset.acaoMsg === 'favoritar') return favoritarMensagemChat(m);
      if (acaoMsg.dataset.acaoMsg === 'responder') {
        estadoChat.resposta = m;
        estadoChat.edicao = null;
      } else if (acaoMsg.dataset.acaoMsg === 'editar') {
        estadoChat.edicao = m;
        estadoChat.resposta = null;
        campo.value = m.texto;
      } else return apagarMensagemChat(m);
      renderizarMensagensAdmin();
      campo.focus();
      return campo.setSelectionRange(campo.value.length, campo.value.length);
    }
    const acao = e.target.closest('[data-chat-acao]')?.dataset.chatAcao;
    if (!acao) {
      // Detalhes por cima da conversa (telas menores): clicar fora fecha.
      if (cx.classList.contains('showinfo') && e.target.closest('#chatThread'))
        alternarDetalhesChat(false);
      return;
    }
    if (acao === 'anexar') return alternarMenuAnexoChat();
    if (acao === 'cancelarGravacao') return pararGravacaoChat(false);
    if (acao === 'enviarAudio') return pararGravacaoChat(true);
    if (acao === 'voltar') return voltarListaChat();
    if (acao === 'detalhes') return alternarDetalhesChat();
    if (acao === 'fecharDetalhes') return alternarDetalhesChat(false);
    if (acao === 'notificacoes') return ativarNotificacoesChat();
    if (acao === 'naoLidas') {
      estadoChat.soNaoLidas = !estadoChat.soNaoLidas;
      return mostrarConversasChat();
    }
    if (acao === 'encolher') {
      listaEncolhida = !listaEncolhida;
      try {
        localStorage.setItem('bt:chatcol', listaEncolhida ? '1' : '0');
      } catch {}
      const b = e.target.closest('[data-chat-acao]');
      b.setAttribute('aria-label', listaEncolhida ? 'Abrir lista' : 'Encolher lista');
      b.title = b.getAttribute('aria-label');
      b.setAttribute('aria-expanded', String(!listaEncolhida));
      return mostrarConversasChat();
    }
    if (acao === 'cancelar') {
      if (estadoChat.edicao) campo.value = '';
      estadoChat.resposta = estadoChat.edicao = null;
      renderizarMensagensAdmin();
      return campo.focus();
    }
    if (acao === 'finalizar') return mudarStatusConversaChat('Fechado');
    if (acao === 'reabrir') return mudarStatusConversaChat('Aberto');
    if (acao === 'card') return abrirFormularioOS(chamadoSelecionado);
    if (acao === 'chamar') return abrirChamarChat();
  });
  // Tocar áudio: ícone, onda e tempo acompanham (eventos de mídia só chegam por captura).
  for (const tipo of ['play', 'pause', 'timeupdate', 'ended'])
    cx.addEventListener(
      tipo,
      (e) => {
        if (e.target.matches?.('.audio audio')) atualizarAudioChat(e.target);
      },
      true,
    );
  document.getElementById('chatChamarDialog').addEventListener('click', (e) => {
    const b = e.target.closest('[data-chamar-tipo]');
    if (b) return chamarPessoaChat(b.dataset.chamarTipo, b.dataset.chamarId);
    if (e.target.closest('[data-fechar]') || e.target === e.currentTarget) e.currentTarget.close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || document.getElementById('visaoChat').hidden) return;
    if (document.getElementById('chatChamarDialog').open || menuEtiquetasChat) return;
    const menu = document.getElementById('chatMenuAnexo');
    if (!menu.hidden) {
      fecharMenuAnexoChat();
      return document.getElementById('chatAnexar').focus();
    }
    if (estadoChat.gravacao) return pararGravacaoChat(false);
    if (
      detalhesVisiveisChat() &&
      (cx.classList.contains('showinfo') || cx.contains(document.activeElement))
    )
      alternarDetalhesChat(false);
  });
  // Toque longo numa mensagem (celular) mostra Responder, Editar e Apagar.
  const feed = document.getElementById('mensagensAdmin');
  let toque = null;
  feed.addEventListener('pointerdown', (e) => {
    const mg = e.target.closest('.mg');
    if (!mg || e.pointerType === 'mouse') return;
    toque = setTimeout(() => {
      feed.querySelectorAll('.mg.show').forEach((x) => x.classList.remove('show'));
      mg.classList.add('show');
    }, 420);
  });
  ['pointerup', 'pointercancel', 'pointermove'].forEach((tipo) =>
    feed.addEventListener(tipo, () => clearTimeout(toque)),
  );
  window.addEventListener('resize', () => {
    if (innerWidth > 1280) cx.classList.remove('showinfo');
  });
  window.addEventListener('hashchange', fecharEtiquetasChat);
  // Conversa da equipe: carrega agora (aviso de não lidas) e a cada 15 s com o chat aberto.
  carregarEquipeChat();
  setInterval(() => {
    if (!document.hidden && !document.getElementById('visaoChat').hidden) carregarEquipeChat();
  }, 15000);
}

let avisoChatTimer = null;
function exibirAvisoChat(texto) {
  const aviso = document.getElementById('avisoChat'),
    rodape = document.getElementById('chatCompositor'),
    chatAberto = !document.getElementById('visaoChat').hidden && rodape?.getClientRects().length;
  aviso.textContent = texto;
  // Com o chat aberto, o aviso sobe para cima do rodapé de envio (não cobre a caixa de mensagem).
  aviso.style.bottom = chatAberto
    ? Math.max(22, innerHeight - rodape.getBoundingClientRect().top + 12) + 'px'
    : '';
  aviso.hidden = false;
  clearTimeout(avisoChatTimer);
  avisoChatTimer = setTimeout(() => (aviso.hidden = true), 6500);
}
function verificarNovasMensagensChat() {
  const conversas = lerConversasChat();
  let novas = [];
  conversas.forEach((c) =>
    (c.mensagens || []).forEach((m) => {
      if (!idsMensagensConhecidas.has(m.id)) {
        idsMensagensConhecidas.add(m.id);
        if (m.autorTipo === 'cliente') novas.push({ c, m });
      }
    }),
  );
  if (novas.length) {
    const { c } = novas.at(-1);
    exibirAvisoChat(
      `Nova mensagem de ${c.clienteNome || c.clienteLogin} · Chamado #${c.chamadoId}`,
    );
  }
  atualizarBadgeChat();
  if (document.getElementById('visaoChat') && !document.getElementById('visaoChat').hidden)
    mostrarConversasChat();
}
function ativarNotificacoesChat() {
  if (!('Notification' in window)) {
    alert('Este navegador não oferece notificações do sistema.');
    return;
  }
  Notification.requestPermission().then((p) =>
    alert(p === 'granted' ? 'Notificações ativadas.' : 'Permissão de notificações não concedida.'),
  );
}
iniciarChatAdmin();
