/* Tela de administração: cards (ordens de serviço): formulário, lista, detalhe, status e edição. */
function preencherApartamentos() {
  const hotel = document.getElementById('osHotel').value;
  const unidades = apartamentos(hotel);
  const campo = document.getElementById('osApartamento');
  campo.disabled = !hotel || !unidades.length;
  campo.innerHTML =
    `<option value="">${!hotel ? 'Selecione primeiro o condomínio' : unidades.length ? 'Selecione o apartamento' : 'Nenhum apartamento cadastrado'}</option>` +
    unidades.map((a) => `<option value="${escapar(a)}">${escapar(a)}</option>`).join('');
}
function abrirFormularioOS(
  chamadoId = '',
  hotelPreselecionado = '',
  apartamentoPreselecionado = '',
) {
  fecharModal();
  document.getElementById('formOS').reset();
  const c = chamadoId ? chamados().find((item) => item.id == chamadoId) : null;
  document.getElementById('osChamado').value = chamadoId || '';
  document.getElementById('osHotel').value = c?.hotel || hotelPreselecionado || '';
  preencherApartamentos();
  document.getElementById('osResponsavel').innerHTML =
    '<option value="">Selecione o responsável</option>' +
    usuariosQueFinalizam()
      .map(
        (usuario) => `<option value="${escapar(usuario.login)}">${escapar(usuario.nome)}</option>`,
      )
      .join('');
  if (c || apartamentoPreselecionado)
    document.getElementById('osApartamento').value = c?.apartamento || apartamentoPreselecionado;
  document.getElementById('osModal').style.display = 'block';
}
async function salvarOS(event) {
  event.preventDefault();
  const arquivos = [...document.getElementById('osAnexos').files];
  BookStore.validateFiles(arquivos);
  if (
    arquivos.some((arquivo) => arquivo.size > 5 * 1024 * 1024) ||
    arquivos.reduce((total, arquivo) => total + arquivo.size, 0) > 10 * 1024 * 1024
  ) {
    alert('Cada anexo pode ter até 5 MB e o conjunto até 10 MB.');
    return;
  }
  return Promise.all(
    arquivos.map(
      (arquivo) =>
        new Promise((resolve, reject) => {
          const leitor = new FileReader();
          leitor.onload = () =>
            resolve({ nome: arquivo.name, tipo: arquivo.type, dados: leitor.result });
          leitor.onerror = () => reject(new Error('Falha ao ler um anexo.'));
          leitor.readAsDataURL(arquivo);
        }),
    ),
  )
    .then(async (anexos) => {
      const order = {
        id: BookStore.id(),
        chamadoId: document.getElementById('osChamado').value || null,
        hotel: document.getElementById('osHotel').value,
        apartamento: document.getElementById('osApartamento').value,
        titulo: document.getElementById('osTitulo').value.trim(),
        descricao: document.getElementById('osDescricao').value.trim(),
        prioridade: document.getElementById('osPrioridade').value,
        responsavelLogin: document.getElementById('osResponsavel').value,
        anexos,
        status: 'Aberta',
        vencimento: document.getElementById('osVencimento').value,
        data: new Date().toLocaleString('pt-BR'),
        abertaEm: new Date().toISOString(),
        criadaPor: sessao.nome,
        criadaPorLogin: sessao.login,
      };
      const items = osList();
      items.push(order);
      try {
        await BookStore.setItem('ordensServico', JSON.stringify(items));
      } catch (erro) {
        return;
      }
      document.getElementById('osModal').style.display = 'none';
      atualizarPainel();
    })
    .catch(() => alert('Não foi possível ler um dos anexos selecionados.'));
}
/* Quadro dos cards (etapa 3 do visual): uma coluna por fase, na mesma ordem do status. */
const FASES_OS = [
  ['Aberta', 'Novo'],
  ['Em andamento', 'Andamento'],
  ['Recusada', 'Recusado'],
  ['Finalizada', 'Finalizado'],
];
let faseQuadroOS = 0;
function iconeOS(nome) {
  return window.BookIcons ? BookIcons.svg(nome, 'book-icon kb-ico').outerHTML : '';
}
function nomeResponsavelOS(login) {
  return usuariosQueFinalizam().find((usuario) => usuario.login === login)?.nome || login || '';
}
function iniciaisOS(nome) {
  const partes = String(nome || '')
    .split('@')[0]
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (!partes.length) return '?';
  return (partes[0][0] + (partes.length > 1 ? partes.at(-1)[0] : '')).toUpperCase();
}
function urgenciaOS(o) {
  if (o.importacao?.parcial && !o.prioridadeDefinidaPeloAdmin) return '';
  return ['Normal', 'Alta', 'Urgente'].includes(o.prioridade) ? o.prioridade : '';
}
function cartaoOS(o) {
  const id = Number(o.id),
    status = o.status || 'Aberta',
    titulo = o.titulo || 'Card sem título',
    prazo = BookProcesses.deadlineState(o, BookPeriods.today()),
    urgencia = urgenciaOS(o),
    responsavel = nomeResponsavelOS(o.responsavelLogin),
    anexos = Array.isArray(o.anexos) ? o.anexos.length : 0;
  const textoUrgencia = urgencia ? BookProcesses.urgencyLabel(urgencia) : 'Não informada';
  const textoPrazo = o.vencimento
    ? formatarData(o.vencimento) +
      (prazo === 'late' ? ' · Vencida' : prazo === 'today' ? ' · Hoje' : '')
    : 'Sem prazo';
  return `<article class="card-os kb-card${status === 'Finalizada' ? ' kb-done' : ''}" data-urgency="${urgencia || 'none'}" data-status="${escapar(status)}"><div class="kb-lbls"><span class="kb-urg"><span class="kb-sr">Urgência </span>${escapar(textoUrgencia)}</span><div class="label-chips" data-label-card="${escapar(o.id)}"></div></div><h3 class="kb-title"><button type="button" class="kb-open" data-on-click="abrirOS(${id})" data-focus-id="os-${escapar(o.id)}" aria-label="${escapar(`Abrir card #${o.id}: ${titulo}`)}">${escapar(titulo)}</button></h3><p class="kb-apt">${escapar(o.hotel)} · Apto ${escapar(o.apartamento)}</p><div class="kb-foot"><span class="kb-due${prazo === 'late' ? ' kb-late' : ''}">${iconeOS('cal')}<span class="kb-sr">Vencimento </span>${escapar(textoPrazo)}</span>${anexos ? `<span class="kb-files">${iconeOS('clip')}<span class="kb-sr">Anexos </span>${anexos}</span>` : ''}<span class="kb-av" title="${escapar(responsavel ? 'Responsável: ' + responsavel : 'Responsável a definir')}"><span class="kb-sr">${escapar(responsavel ? 'Responsável: ' + responsavel : 'Responsável a definir')}</span><span aria-hidden="true">${escapar(responsavel ? iniciaisOS(responsavel) : '?')}</span></span></div><label class="status-os kb-move"><span>Fase</span><select ${o.importacao?.parcial ? 'disabled' : ''} aria-label="${escapar(`Fase do card #${o.id}`)}" data-on-change="alterarStatusOS(${id},this.value)">${opcoesStatusOS(status)}</select></label></article>`;
}
function irParaFaseOS(indice, suave = true) {
  const quadro = document.querySelector('#listaOS .kb-board');
  const coluna = quadro?.children[indice];
  if (!coluna) return;
  const movimento =
    suave && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto';
  quadro.scrollTo({ left: coluna.offsetLeft - quadro.offsetLeft, behavior: movimento });
  marcarFaseOS(indice);
}
function marcarFaseOS(indice) {
  faseQuadroOS = indice;
  document.querySelectorAll('#listaOS .kb-tabs button').forEach((aba, i) => {
    aba.classList.toggle('on', i === indice);
    if (i === indice) aba.setAttribute('aria-current', 'true');
    else aba.removeAttribute('aria-current');
  });
}
function ligarQuadroOS(area) {
  const quadro = area.querySelector('.kb-board');
  if (!quadro) return;
  area.querySelectorAll('.kb-tabs button').forEach((aba, i) => {
    aba.onclick = () => irParaFaseOS(i);
  });
  let quadroPendente = 0;
  quadro.addEventListener(
    'scroll',
    () => {
      if (quadroPendente) return;
      quadroPendente = requestAnimationFrame(() => {
        quadroPendente = 0;
        const largura = quadro.clientWidth || 1;
        // No computador as colunas cabem lado a lado e as abas ficam escondidas.
        if (quadro.scrollWidth <= largura + 1) return;
        marcarFaseOS(Math.min(FASES_OS.length - 1, Math.round(quadro.scrollLeft / largura)));
      });
    },
    { passive: true },
  );
  if (faseQuadroOS) irParaFaseOS(faseQuadroOS, false);
}
function opcoesStatusOS(status) {
  return ['Aberta', 'Em andamento', 'Recusada', 'Finalizada']
    .map(
      (value) =>
        `<option value="${value}" ${status === value ? 'selected' : ''}>${BookProcesses.orderStatusLabel(value)}</option>`,
    )
    .join('');
}
function mostrarOS() {
  const area = document.getElementById('listaOS');
  if (!area) return;
  const filtro =
    document.getElementById('filtroApartamento')?.value.trim().toLocaleLowerCase('pt-BR') || '';
  const filtroStatus = document.getElementById('filtroStatusOS')?.value || '';
  const items = osList().filter(
    (o) =>
      (!filtro || String(o.apartamento).toLocaleLowerCase('pt-BR').includes(filtro)) &&
      (!filtroStatus || (o.status || 'Aberta') === filtroStatus),
  );
  const andamento = items.filter((o) => o.status === 'Em andamento').length;
  const resumo = document.getElementById('resumoListaOS');
  if (resumo) resumo.textContent = `${items.length} cards exibidos · ${andamento} em andamento`;
  const ordemStatus = { 'Em andamento': 0, Aberta: 1, Recusada: 2, Finalizada: 3 };
  items.sort(
    (a, b) =>
      (ordemStatus[a.status || 'Aberta'] ?? 1) - (ordemStatus[b.status || 'Aberta'] ?? 1) ||
      String(a.vencimento || '9999-12-31').localeCompare(String(b.vencimento || '9999-12-31')),
  );
  if (!items.length) {
    area.innerHTML = '<p class="vazio">Nenhum card encontrado para esse apartamento.</p>';
    BookLabels.hydrate(area);
    return;
  }
  const porFase = FASES_OS.map(([valor]) => items.filter((o) => (o.status || 'Aberta') === valor));
  const abas = FASES_OS.map(
    ([valor, nome], i) =>
      `<button type="button" data-fase="${valor}" class="${i === faseQuadroOS ? 'on' : ''}" ${i === faseQuadroOS ? 'aria-current="true"' : ''} aria-label="${escapar(`${nome}: ${porFase[i].length} ${porFase[i].length === 1 ? 'card' : 'cards'}`)}"><b>${porFase[i].length}</b><span>${nome}</span></button>`,
  ).join('');
  const colunas = FASES_OS.map(
    ([valor, nome], i) =>
      `<section class="kb-phase" data-fase="${valor}" aria-label="${escapar(`${nome}, ${porFase[i].length} ${porFase[i].length === 1 ? 'card' : 'cards'}`)}"><div class="kb-ph"><h3>${nome}</h3><span>${porFase[i].length}</span></div>${porFase[i].map(cartaoOS).join('') || '<p class="kb-empty">Nenhum card nesta fase.</p>'}</section>`,
  ).join('');
  area.innerHTML = `<div class="kb-wrap"><div class="kb-tabs" role="group" aria-label="Fases do quadro">${abas}</div><div class="kb-board">${colunas}</div></div>`;
  ligarQuadroOS(area);
  BookLabels.hydrate(area);
}
function abrirOS(id) {
  const o = osList().find((item) => item.id == id);
  if (!o) return;
  document.getElementById('fechamentoIdOS').value = String(o.id);
  const chamadoVinculado = o.chamadoId ? chamados().find((c) => c.id == o.chamadoId) : null;
  const vinculo = o.chamadoId
    ? `<p><b>Chamado vinculado:</b> #${escapar(o.chamadoId)}${chamadoVinculado ? ` - ${escapar(chamadoVinculado.assunto)}` : ''}</p>`
    : '<p>Card independente</p>';
  const anexos =
    Array.isArray(o.anexos) && o.anexos.length
      ? o.anexos
          .map((a) => {
            if (a.tipo?.startsWith('image/'))
              return `<figure><img decoding="async" loading="lazy" src="${a.dados}" alt="${escapar(a.nome)}"><figcaption>${escapar(a.nome)}</figcaption></figure>`;
            if (a.tipo?.startsWith('video/'))
              return `<p>${escapar(a.nome)}<video preload="metadata" src="${a.dados}" controls></video></p>`;
            return `<p><a href="${a.dados}" download="${escapar(a.nome)}">Baixar ${escapar(a.nome)}</a></p>`;
          })
          .join('')
      : '<p>Nenhum anexo neste card</p>';
  const fotosFechamento = (o.fechamento?.fotos || [])
    .map(
      (f) =>
        `<figure><img decoding="async" loading="lazy" src="${f.dados}" alt="${escapar(f.nome)}"><figcaption>${escapar(f.nome)}</figcaption></figure>`,
    )
    .join('');
  const fechamento = o.fechamento
    ? `<h3>Dados do fechamento</h3><p><b>Data de fechamento:</b> ${formatarData(o.fechamento.data)}</p><p><b>Serviço executado por terceiro:</b> ${escapar(o.fechamento.terceiro)}</p><p><b>Valor do serviço:</b> ${formatarMoeda(o.fechamento.valorServico)}</p><p><b>Tipo de material:</b> ${escapar(o.fechamento.tipoMaterial)}</p><p><b>Valor do material:</b> ${formatarMoeda(o.fechamento.valorMaterial)}</p><p><b>Descrição do material:</b> ${escapar(o.fechamento.descricaoMaterial || 'Não informado')}</p><p><b>Responsável pelo pagamento:</b> ${escapar(o.fechamento.responsavelPagamento)}</p><p><b>Quem executou:</b> ${escapar(o.fechamento.executadoPor)}</p><p><b>Custo total:</b> ${formatarMoeda(o.fechamento.custoTotal)}</p><p><b>Observações:</b> ${escapar(o.fechamento.observacao || 'Nenhuma')}</p><h4>Fotos do serviço concluído</h4>${fotosFechamento || '<p>Nenhuma foto anexada.</p>'}`
    : `<p>${o.status === 'Finalizada' ? 'Sem dados de fechamento registrados para este card.' : 'Este card ainda não foi finalizado.'}</p>`;
  const status = o.status || 'Aberta',
    fase = BookProcesses.orderStatusLabel(status),
    atual = FASES_OS.findIndex(([valor]) => valor === status),
    prazo = BookProcesses.deadlineState(o, BookPeriods.today());
  const passos = FASES_OS.map(
    ([valor, nome], i) =>
      // Recusado não é etapa obrigatória: só aparece marcado quando é a fase atual.
      `<li class="${i < atual && valor !== 'Recusada' ? 'feito' : i === atual ? 'atual' : ''}"${i === atual ? ' aria-current="step"' : ''}>${nome}</li>`,
  ).join('');
  const area = document.getElementById('osDetalhes');
  // As ações ficam num bloco fixo (#osAcoes) que acompanha a coluna da direita a cada abertura.
  const acoes = document.getElementById('osAcoes');
  area.innerHTML = `<div class="cm-head"><p class="cm-crumb">Cards<span aria-hidden="true">/</span><b>${escapar(fase)}</b></p><h2 id="osDetalhesTitulo">${escapar(o.titulo || 'Card')}</h2><p class="cm-meta">${escapar(o.hotel)} · Apto ${escapar(o.apartamento)}</p></div><div class="cm-body"><div class="cm-l" id="osDetalhesCampos"><section class="cm-sec"><h3>Descrição</h3><p class="cm-desc">${escapar(o.descricao) || 'Sem descrição.'}</p></section><section class="cm-sec cm-files"><h3>Anexos e arquivos</h3>${anexos}</section><section class="cm-sec cm-close">${o.fechamento ? '' : '<h3>Fechamento</h3>'}${fechamento}</section></div><aside class="cm-r" aria-label="Fase, resumo e ações do card"><section class="cm-box"><h3>Fase</h3><ol class="cm-steps">${passos}</ol><label class="cm-field">Status do card<select id="osDetalheStatus" data-on-change="alterarStatusOS(${Number(o.id)},this.value)" ${BookWorkspace.can('os') && !o.importacao?.parcial ? '' : 'disabled'}>${opcoesStatusOS(status)}</select></label>${o.motivoRecusa ? `<p class="cm-note"><b>${status === 'Recusada' ? 'Motivo da recusa' : 'Último motivo de recusa'}:</b> ${escapar(o.motivoRecusa)}</p>` : ''}</section><section class="cm-box"><h3>Resumo</h3><div class="cm-resumo"><p><b>Card #:</b> ${escapar(o.id)}</p><p><b>Hotel:</b> ${escapar(o.hotel)}</p><p><b>Apartamento:</b> ${escapar(o.apartamento)}</p><p><b>Abertura:</b> ${escapar(o.data)}</p><p class="deadline deadline-${prazo}"><b>Vencimento:</b> ${formatarData(o.vencimento)}</p><p><b>Urgência:</b> ${escapar(o.importacao?.parcial && !o.prioridadeDefinidaPeloAdmin ? 'Não informada' : BookProcesses.urgencyBadge(o.prioridade))}</p>${vinculo}</div></section></aside></div>`;
  area.querySelector('.cm-r').append(acoes);
  let editButton = document.getElementById('botaoEditarOS');
  if (!editButton) {
    editButton = document.createElement('button');
    editButton.id = 'botaoEditarOS';
    editButton.type = 'button';
    editButton.className = 'botao-secundario';
    editButton.textContent = 'Editar card';
    acoes.append(editButton);
  }
  editButton.hidden = !BookWorkspace.can('os');
  editButton.onclick = () => editarDadosOS(String(o.id));
  BookLabels.mountDetails(String(o.id));
  const botaoFechamento = document.getElementById('botaoFinalizarOS');
  botaoFechamento.hidden = o.status === 'Finalizada';
  if (o.importacao?.parcial) botaoFechamento.hidden = true;
  if (!BookWorkspace.can('os')) botaoFechamento.hidden = true;
  let reabrir = document.getElementById('botaoReabrirOS');
  if (!reabrir) {
    reabrir = document.createElement('button');
    reabrir.id = 'botaoReabrirOS';
    reabrir.type = 'button';
    reabrir.className = 'acao-principal';
    reabrir.textContent = 'Reabrir card para corrigir';
    reabrir.onclick = async () => {
      await alterarStatusOS(document.getElementById('fechamentoIdOS').value, 'Em andamento');
      abrirOS(document.getElementById('fechamentoIdOS').value);
    };
    botaoFechamento.after(reabrir);
  }
  reabrir.hidden = o.status !== 'Finalizada' || !BookWorkspace.can('os') || !!o.importacao?.parcial;
  botaoFechamento.textContent =
    o.status === 'Em andamento' || o.fechamento
      ? 'Preencher/editar informações do serviço'
      : 'Registrar informações e finalizar o card';
  document.getElementById('osDetalhesModal').style.display = 'block';
  window.BookRoutine?.orderOpened(String(o.id));
}
async function alterarStatusOS(id, status) {
  const items = osList(),
    order = items.find((o) => o.id == id);
  if (!order) return;
  if (order.importacao?.parcial) {
    alert('Histórico parcial: os dados do imóvel ainda precisam de conferência.');
    mostrarOS();
    return;
  }
  if (!['Aberta', 'Em andamento', 'Recusada', 'Finalizada'].includes(status)) {
    alert('Status inválido.');
    mostrarOS();
    return;
  }
  if (order.status === status) return;
  const wasOpen = document.getElementById('osDetalhesModal').style.display === 'block';
  if (!BookWorkspace.can('os')) {
    alert('Sem permissão para alterar cards.');
    mostrarOS();
    return;
  }
  if (order.status === 'Finalizada' && status !== 'Finalizada') {
    if (status !== 'Em andamento') {
      alert('Reabra o card como Andamento para corrigir o fechamento.');
      mostrarOS();
      if (wasOpen) abrirOS(id);
      return;
    }
    const reason = prompt('Motivo da reabertura do card (3 a 1000 caracteres):');
    if (!reason?.trim()) {
      mostrarOS();
      if (wasOpen) abrirOS(id);
      return;
    }
    try {
      await BookAPI.request('/api/orders/reopen', {
        method: 'POST',
        body: JSON.stringify({
          id: String(order.id),
          version: order.__bookVersion,
          reason: reason.trim(),
        }),
      });
      await BookStore.refresh(true);
      atualizarPainel();
    } catch (error) {
      alert(error.message);
    }
    mostrarOS();
    if (wasOpen) abrirOS(id);
    return;
  }
  if (status === 'Finalizada') {
    abrirFechamentoOS(id);
    mostrarOS();
    return;
  }
  if (status === 'Recusada') {
    const motivo = prompt(
      'Motivo da recusa do card (3 a 2000 caracteres):',
      order.motivoRecusa || '',
    );
    if (motivo === null) {
      mostrarOS();
      if (wasOpen) abrirOS(id);
      return;
    }
    if (motivo.trim().length < 3 || motivo.trim().length > 2000) {
      alert('Informe um motivo de 3 a 2000 caracteres.');
      mostrarOS();
      if (wasOpen) abrirOS(id);
      return;
    }
    order.motivoRecusa = motivo.trim();
  }
  order.status = status;
  try {
    await BookStore.setItem('ordensServico', JSON.stringify(items));
    atualizarPainel();
    if (wasOpen) abrirOS(id);
  } catch (error) {
    alert(error.message);
    mostrarOS();
    if (wasOpen) abrirOS(id);
  }
}
function editarDadosOS(id) {
  const order = osList().find((item) => String(item.id) === String(id));
  if (!order || !BookWorkspace.can('os')) return;
  let dialog = document.getElementById('editarCardDialog');
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'editarCardDialog';
    dialog.className = 'workspace-dialog';
    document.body.append(dialog);
  }
  dialog.innerHTML =
    '<form><h2>Editar card</h2><p>Status e histórico de origem são preservados.</p><label>Título<input name="titulo" required maxlength="200"></label><label>Descrição<textarea name="descricao" maxlength="10000"></textarea></label><label>Urgência<select name="prioridade"><option value="">Não informada</option><option value="Urgente">🔴⚠️ Alta</option><option value="Alta">🟡⚠️ Média</option><option value="Normal">🟢⚠️ Baixa</option></select></label><label>Vencimento<input name="vencimento" type="date"></label><p role="status"></p><button type="button">Cancelar</button><button type="submit">Salvar alterações</button></form>';
  const form = dialog.querySelector('form');
  for (const key of ['titulo', 'descricao', 'prioridade', 'vencimento'])
    form.elements[key].value = order[key] || '';
  form.querySelector('[type=button]').onclick = () => dialog.close();
  form.onsubmit = async (event) => {
    event.preventDefault();
    const submit = form.querySelector('[type=submit]');
    if (submit.disabled) return;
    submit.disabled = true;
    const document = {
      titulo: form.elements.titulo.value.trim(),
      descricao: form.elements.descricao.value.trim(),
      vencimento: form.elements.vencimento.value,
    };
    if (form.elements.prioridade.value) document.prioridade = form.elements.prioridade.value;
    try {
      const row = await BookAPI.request('/api/orders/edit', {
        method: 'POST',
        body: JSON.stringify({ id: String(order.id), version: order.__bookVersion, document }),
      });
      BookStore.includeRecord('ordensServico', row);
      dialog.close();
      atualizarPainel();
      abrirOS(id);
    } catch (error) {
      form.querySelector('[role=status]').textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  };
  dialog.showModal();
}
