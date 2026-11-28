/* Tela de administração: chat dos chamados com os clientes (visual do protótipo aprovado,
   artifacts/sistema/chat2.part.html). As conversas vêm das tabelas do chat (migrações 31 e 35),
   uma por chamado; a lista antiga conversasSuporte fica só como histórico. Quem pode o quê
   (nota interna, editar em 1 minuto, apagar, chamar alguém, chamado fechado) é decidido no banco;
   aqui a tela só esconde o que não se aplica. */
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
};
const GRUPOS_CHAT = [
  ['aguardando', 'Aguardando resposta', 'clock'],
  ['abertos', 'Chamados abertos', 'inbox'],
  ['finalizados', 'Finalizados', 'checks'],
];
const FUNDOS_CHAT = [
  ['padrao', 'Padrão'],
  ['liso', 'Liso'],
  ['azul', 'Azul'],
];
const PRAZO_EDICAO_CHAT = 60000;
let fundoChat = 'padrao',
  listaEncolhida = false,
  timerEdicaoChat = null;
try {
  fundoChat = localStorage.getItem('bt:chatbg') || 'padrao';
  listaEncolhida = localStorage.getItem('bt:chatcol') === '1';
} catch {}
if (!FUNDOS_CHAT.some(([id]) => id === fundoChat)) fundoChat = 'padrao';

const iconeChat = (nome, classe = 'book-icon') =>
  window.BookIcons ? BookIcons.svg(nome, classe).outerHTML : '';
function lerConversasChat() {
  const v = BookStore.chats();
  return Array.isArray(v) ? v : [];
}
function chaveConversaChat(c) {
  return `${c.clienteLogin}::${c.chamadoId}`;
}
const naoLidasDaConversa = (c) =>
  (c.mensagens || []).filter((m) => m.autorTipo === 'cliente' && !m.lidoAdmin).length;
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
  c ? chamados().find((x) => String(x.id) === String(c.chamadoId)) : null;
// O status do próprio chamado manda (muda na hora ao finalizar ou reabrir por aqui).
const conversaFechada = (c) => {
  const chamado = chamadoDaConversa(c);
  return chamado ? chamado.status === 'Fechado' : !!c?.fechado;
};
const mensagemReal = (m) => !['nota', 'sistema'].includes(m.tipo) && !m.apagada;
const aguardandoResposta = (c) =>
  !conversaFechada(c) &&
  [...(c.mensagens || [])].reverse().find(mensagemReal)?.autorTipo === 'cliente';
const noGrupoChat = (c, grupo) =>
  grupo === 'aguardando'
    ? aguardandoResposta(c)
    : grupo === 'finalizados'
      ? conversaFechada(c)
      : !conversaFechada(c);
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
const podeEditarChat = (m) =>
  !!m?.minha &&
  ['texto', 'nota'].includes(m.tipo || 'texto') &&
  !m.apagada &&
  (m.tipo === 'nota' || !m.lidoCliente) &&
  Date.now() - new Date(m.criadaEm).getTime() <= PRAZO_EDICAO_CHAT;

function htmlItemConversa(c) {
  const d = dadosConversaChat(c),
    ultima = [...(c.mensagens || [])].reverse().find((m) => m.tipo !== 'sistema'),
    naoLidas = naoLidasDaConversa(c),
    key = chaveConversaChat(c),
    on = key === conversaSelecionada,
    previa = ultima
      ? ultima.apagada
        ? 'Mensagem apagada'
        : (ultima.tipo === 'nota' ? 'Nota: ' : '') + ultima.texto
      : 'Sem mensagens';
  return `<button type="button" class="cv${on ? ' on' : ''}${naoLidas ? ' unread' : ''}" data-chave="${escapar(key)}" data-chamado="${escapar(c.chamadoId)}" data-login="${escapar(c.clienteLogin || '')}"${on ? ' aria-current="true"' : ''} title="${escapar(d.titulo)}"><span class="av" aria-hidden="true">${escapar(d.av)}</span><b>${escapar(d.titulo)}</b><time${ultima ? ` datetime="${escapar(ultima.criadaEm)}"` : ''}>${escapar(horaListaChat(ultima?.criadaEm))}</time><small>${ultima?.autorTipo === 'admin' && ultima.tipo !== 'nota' ? `<span class="tick">${iconeChat('checks')}</span>` : ''}<span class="txt">${escapar(previa)}</span></small>${naoLidas ? `<span class="un">${naoLidas}<span class="sr-only"> não lidas</span></span>` : '<span></span>'}<span class="foot2"><span>${escapar(d.sub)}</span><span>${escapar(d.who)}</span></span></button>`;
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
  document.getElementById('gruposChat').innerHTML = GRUPOS_CHAT.map(
    ([id, nome, icone]) =>
      `<button type="button" data-grupo="${id}" class="${id === estadoChat.grupo ? 'on' : ''}" aria-pressed="${id === estadoChat.grupo}" title="${nome}">${iconeChat(icone, 'book-icon ico')}<span class="gl">${nome}</span><em>${todas.filter((c) => noGrupoChat(c, id)).length}</em></button>`,
  ).join('');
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
        Object.values(dadosConversaChat(c))
          .filter((v) => typeof v === 'string')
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
  conversaSelecionada = `${login}::${id}`;
  chamadoSelecionado = String(id);
  if (anterior !== conversaSelecionada) {
    estadoChat.resposta = estadoChat.edicao = null;
    estadoChat.modo = 'texto';
    estadoChat.ultimaMensagem = '';
    document.getElementById('textoAdmin').value = '';
  }
  const cx = document.getElementById('chatCx');
  cx.classList.add('open');
  const c = conversaAtualChat();
  if (c?.mensagens.some((m) => m.autorTipo === 'cliente' && !m.lidoAdmin))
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

function htmlBolhaChat(m, todas) {
  if (m.tipo === 'sistema')
    return `<div class="sys">${iconeChat('help', 'book-icon ico')}<span>${escapar(m.texto)} · <time datetime="${escapar(m.criadaEm)}">${horaChat(m.criadaEm)}</time></span></div>`;
  const eu = m.autorTipo === 'admin',
    nota = m.tipo === 'nota',
    citada = m.respostaA && !m.apagada ? todas.find((x) => x.id === m.respostaA) : null;
  let corpo = '';
  if (nota && !m.apagada)
    corpo += `<div class="nlabel">${iconeChat('lock', 'book-icon ico')}Nota interna · só a equipe vê</div>`;
  if (eu && !m.minha && !m.apagada) corpo += `<div class="who2">${escapar(m.autorNome)}</div>`;
  if (citada)
    corpo += `<button type="button" class="quote" data-ir="${escapar(citada.id)}"><b>${escapar(citada.autorNome)}</b>${escapar(citada.apagada ? 'Mensagem apagada' : citada.texto)}</button>`;
  corpo += `<p>${escapar(m.apagada ? 'Mensagem apagada' : m.texto)}</p>`;
  const lida = eu && !nota && !m.apagada,
    meta = `<div class="meta">${m.editadaEm && !m.apagada ? 'editada · ' : ''}<time datetime="${escapar(m.criadaEm)}" title="${escapar(new Date(m.criadaEm).toLocaleString('pt-BR'))}">${horaChat(m.criadaEm)}</time>${lida ? `${iconeChat('checks', 'book-icon ico')}${m.lidoCliente ? 'Lida' : 'Enviada'}` : ''}</div>`;
  const fechado = conversaFechada(conversaAtualChat());
  const acoes =
    m.apagada || fechado
      ? ''
      : `<div class="acts"><button type="button" data-acao-msg="responder" aria-label="Responder a ${escapar(m.autorNome)}" title="Responder">${iconeChat('reply', 'book-icon ico')}</button>${podeEditarChat(m) ? `<button type="button" data-acao-msg="editar" aria-label="Editar mensagem" title="Editar">${iconeChat('edit', 'book-icon ico')}</button>` : ''}${m.minha ? `<button type="button" data-acao-msg="apagar" aria-label="Apagar mensagem" title="Apagar">${iconeChat('trash', 'book-icon ico')}</button>` : ''}</div>`;
  return `<div class="mg${eu ? ' me' : ''}${nota ? ' note' : ''}${m.apagada ? ' deleted' : ''}" data-msg="${escapar(m.id)}"><div class="bub">${corpo}${meta}</div>${acoes}</div>`;
}

function htmlTopoConversaChat(c, d) {
  const voltar = `<button type="button" class="ib th-back" data-chat-acao="voltar" aria-label="Voltar para a lista de conversas">${iconeChat('chev', 'book-icon ico flip')}</button>`;
  if (!c)
    return `${voltar}<div class="t"><b>Selecione uma conversa</b><small>Mensagens organizadas por cliente e chamado</small></div>`;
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
  return `${voltar}<span class="av" aria-hidden="true">${escapar(d.av)}</span><div class="t"><b>${escapar(d.titulo)}</b><small>${escapar(d.sub)}</small></div><div class="chips"><span class="st${d.fechado ? '' : ' a'}">${escapar(d.status)}</span></div><span class="grow"></span>${chamar}${status}${card}<button class="ib" type="button" data-chat-acao="detalhes" aria-label="Detalhes da conversa" title="Detalhes" aria-controls="chatInfo" aria-expanded="${detalhesVisiveisChat()}">${iconeChat('dotsV', 'book-icon ico')}</button>`;
}
// Detalhes: no computador largo ficam abertos até a pessoa fechar; em telas menores, só quando pede.
const detalhesVisiveisChat = () => {
  const cx = document.getElementById('chatCx');
  return (
    cx.classList.contains('showinfo') || (!cx.classList.contains('noinfo') && innerWidth > 1280)
  );
};
function htmlDetalhesChat(c, d) {
  if (!c)
    return `<div class="ihead"><b>Detalhes</b><button class="ib" type="button" data-chat-acao="fecharDetalhes" aria-label="Fechar detalhes" title="Fechar (Esc)">${iconeChat('x', 'book-icon ico')}</button></div><div class="iscroll"><p class="iempty pad">Selecione uma conversa para ver os detalhes.</p>${htmlFundosChat()}</div>`;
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
    participantes = [
      `<div class="pt"><span class="av" aria-hidden="true">${escapar(d.av)}</span><span class="pn">${escapar(d.who)}<small>abriu o chamado</small></span></div>`,
      ...(pessoas?.participants || []).map((p) => {
        const nome = p.user_id
          ? nomeDe(p.user_id)
          : `Setor ${pessoas.sectors.find((s) => s.id === p.sector_id)?.name || ''}`.trim();
        return `<div class="pt"><span class="av" aria-hidden="true">${escapar(iniciaisChat(nome.replace(/^Setor /, '')))}</span><span class="pn">${escapar(nome)}<small>chamado por ${escapar(nomeDe(p.added_by))}</small></span></div>`;
      }),
    ].join('');
  return `<div class="ihead"><b>Detalhes</b><button class="ib" type="button" data-chat-acao="fecharDetalhes" aria-label="Fechar detalhes" title="Fechar (Esc)">${iconeChat('x', 'book-icon ico')}</button></div><div class="iscroll"><div class="prof"><span class="av" aria-hidden="true">${escapar(d.av)}</span><div class="pt2"><b>${escapar(d.titulo)}</b><small>${escapar(d.sub)}</small><span class="st${d.fechado ? '' : ' a'}">${escapar(d.status)}</span></div></div>${rapido ? `<div class="iq">${rapido}</div>` : ''}<section><h4>Chamado</h4>${linhas}</section><section><h4>Participantes<span class="grow"></span>${podeChamar ? `<button class="ilink" type="button" data-chat-acao="chamar">${iconeChat('plus', 'book-icon ico')}Chamar</button>` : ''}</h4><div class="pts">${participantes}</div>${d.fechado ? '<p class="pt-note">Chamado finalizado: participantes só leem o histórico.</p>' : ''}</section>${htmlFundosChat()}</div>`;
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
    rolagemInfo = info.querySelector('.iscroll')?.scrollTop || 0;
  info.innerHTML = htmlDetalhesChat(c, d);
  if (info.querySelector('.iscroll')) info.querySelector('.iscroll').scrollTop = rolagemInfo;
  atualizarCompositorChat(c, d);
  if (!c) {
    area.innerHTML = '<p class="chat-vazio">Selecione uma conversa para ver as mensagens.</p>';
    return;
  }
  const msgs = c.mensagens || [],
    ultima = msgs.at(-1)?.id || '',
    noFim = area.scrollHeight - area.scrollTop - area.clientHeight < 80,
    rolagem = area.scrollTop;
  let dia = '';
  area.innerHTML = msgs.length
    ? msgs
        .map((m) => {
          const rotulo = rotuloDiaChat(m.criadaEm),
            separador = rotulo !== dia ? `<div class="day">${escapar(rotulo)}</div>` : '';
          dia = rotulo;
          return separador + htmlBolhaChat(m, msgs);
        })
        .join('')
    : '<p class="chat-vazio">Envie uma resposta para iniciar a conversa.</p>';
  // Só desce para o fim quando chega mensagem nova ou quem lê já estava no fim.
  area.scrollTop = noFim || ultima !== estadoChat.ultimaMensagem ? area.scrollHeight : rolagem;
  estadoChat.ultimaMensagem = ultima;
  // O botão Editar some sozinho quando o prazo de 1 minuto acaba.
  clearTimeout(timerEdicaoChat);
  const restante = Math.min(
    ...msgs
      .filter(podeEditarChat)
      .map((m) => PRAZO_EDICAO_CHAT - (Date.now() - new Date(m.criadaEm).getTime())),
  );
  if (Number.isFinite(restante))
    timerEdicaoChat = setTimeout(renderizarMensagensAdmin, Math.max(restante, 0) + 50);
}
function atualizarCompositorChat(c, d) {
  const form = document.getElementById('chatCompositor'),
    campo = document.getElementById('textoAdmin'),
    enviar = document.getElementById('enviarAdmin'),
    barra = document.getElementById('chatBarra'),
    fechado = !!d?.fechado,
    ativo = !!c && !fechado;
  if (estadoChat.edicao && !podeEditarChat(estadoChat.edicao)) estadoChat.edicao = null;
  form.classList.toggle('notemode', estadoChat.modo === 'nota' && !estadoChat.edicao);
  form.querySelectorAll('[data-chat-modo]').forEach((b) => {
    const on = b.dataset.chatModo === estadoChat.modo;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
    b.disabled = !ativo || !!estadoChat.edicao;
  });
  document.getElementById('chatFechado').hidden = !fechado;
  document.getElementById('chatFechadoReabrir').hidden = !podeAbaChat('abaChamados');
  form.querySelector('.row').hidden = fechado;
  form.querySelector('.cmp-mode').hidden = fechado;
  campo.disabled = enviar.disabled = !ativo;
  campo.placeholder = estadoChat.modo === 'nota' ? 'Nota que só a equipe vê' : 'Escrever mensagem';
  document.getElementById('rotuloTextoAdmin').textContent = estadoChat.edicao
    ? 'Editar mensagem'
    : estadoChat.modo === 'nota'
      ? 'Nota interna (só a equipe vê)'
      : 'Mensagem para o cliente';
  document.getElementById('chatDica').hidden = fechado || estadoChat.modo === 'nota';
  const alvo = estadoChat.edicao || estadoChat.resposta;
  barra.hidden = !alvo || fechado;
  barra.classList.toggle('edit', !!estadoChat.edicao);
  if (alvo) {
    barra.querySelector('b').textContent = estadoChat.edicao
      ? 'Editando mensagem'
      : `Respondendo a ${alvo.autorNome}`;
    barra.querySelector('span').textContent = alvo.texto;
  }
  enviar.innerHTML = iconeChat(estadoChat.edicao ? 'ok' : 'send', 'book-icon ico');
  enviar.setAttribute('aria-label', estadoChat.edicao ? 'Salvar mensagem' : 'Enviar mensagem');
  enviar.title = estadoChat.edicao ? 'Salvar (Enter)' : 'Enviar (Enter)';
  ajustarAlturaCampoChat();
}
function ajustarAlturaCampoChat() {
  const campo = document.getElementById('textoAdmin');
  campo.style.height = 'auto';
  campo.style.height = Math.min(140, campo.scrollHeight + 2) + 'px';
}
async function enviarMensagemAdmin(event) {
  event.preventDefault();
  const campo = document.getElementById('textoAdmin'),
    texto = campo.value.trim();
  if (!conversaSelecionada || !chamadoSelecionado || !texto) return;
  try {
    if (estadoChat.edicao) {
      await BookStore.editChat(chamadoSelecionado, estadoChat.edicao.id, texto);
      estadoChat.edicao = null;
    } else {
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
    await BookStore.deleteChat(chamadoSelecionado, m.id);
    if (estadoChat.resposta?.id === m.id) estadoChat.resposta = null;
    if (estadoChat.edicao?.id === m.id) estadoChat.edicao = null;
    mostrarConversasChat();
  } catch (error) {
    alert(error.message);
  }
}
async function mudarStatusConversaChat(status) {
  await alterarStatus(chamadoSelecionado, status);
  mostrarConversasChat();
}
async function carregarPessoasChat() {
  const c = conversaAtualChat();
  if (!c?.id || !/^[0-9a-f-]{36}$/i.test(c.id)) return;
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
  if (!c) return;
  document.getElementById('chatChamarSub').textContent = dadosConversaChat(c).titulo;
  const ja = new Set((pessoas?.participants || []).map((p) => p.user_id || p.sector_id)),
    eu = typeof sessao !== 'undefined' ? sessao?.id : null,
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
  const campo = document.getElementById('textoAdmin');
  campo.addEventListener('input', ajustarAlturaCampoChat);
  // Enter envia; Shift+Enter quebra a linha; Esc cancela a resposta ou a edição.
  campo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      document.getElementById('chatCompositor').requestSubmit();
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
    const item = e.target.closest('.cv[data-chave]');
    if (item) return abrirConversaChat(item.dataset.login, item.dataset.chamado);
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
    const modo = e.target.closest('[data-chat-modo]');
    if (modo) {
      estadoChat.modo = modo.dataset.chatModo;
      renderizarMensagensAdmin();
      return campo.focus();
    }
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
  document.getElementById('chatChamarDialog').addEventListener('click', (e) => {
    const b = e.target.closest('[data-chamar-tipo]');
    if (b) return chamarPessoaChat(b.dataset.chamarTipo, b.dataset.chamarId);
    if (e.target.closest('[data-fechar]') || e.target === e.currentTarget) e.currentTarget.close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || document.getElementById('visaoChat').hidden) return;
    if (document.getElementById('chatChamarDialog').open) return;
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
}

let avisoChatTimer = null;
function exibirAvisoChat(texto) {
  const aviso = document.getElementById('avisoChat');
  aviso.textContent = texto;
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
