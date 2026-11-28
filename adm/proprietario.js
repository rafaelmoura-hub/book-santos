/* Proprietário no card (pacote P8): quem pode finalizar, aprovação do proprietário com o print e
   pagamento adiantado pela Book Santos. As regras são do banco (migrações 033, 036 e 038); esta tela
   só lê o estado (GET /api/cards/actions) para explicar o motivo antes de tentar mover o card. */
window.BookOwner = (() => {
  const FINALIZA =
    'Somente os assistentes administrativos e a supervisão finalizam cards. Peça a um deles para finalizar.';
  const SITUACAO = {
    a_cobrar: ['A cobrar', 'orange'],
    cobrado: ['Cobrado', 'blue'],
    recebido: ['Recebido', 'green'],
    cancelado: ['Cancelado', 'gray'],
  };
  let permissao = null,
    pedidoPermissao = null;
  const estados = new Map();
  const esc = (valor) =>
    String(valor ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const dinheiro = (valor) => BookMoney.format(valor || '0');
  const centavos = (valor) => {
    try {
      return BigInt(BookMoney.decimal(valor ?? '0').replace('.', ''));
    } catch {
      return 0n;
    }
  };
  const quando = (valor) => {
    const data = valor ? new Date(valor) : null;
    return data && Number.isFinite(data.getTime())
      ? data.toLocaleString('pt-BR', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '';
  };
  const textoLimite = (limite) =>
    limite === null || limite === undefined
      ? 'Sem limite cadastrado'
      : centavos(limite) === 0n
        ? 'Pedir aprovação sempre'
        : 'Até ' + dinheiro(limite);

  const limiteFrase = (limite) =>
    centavos(limite) === 0n ? 'pede aprovação sempre' : 'até ' + dinheiro(limite);

  /* ---------- permissão de finalizar (quadro) ---------- */
  function carregarPermissao(forcar = false) {
    if (pedidoPermissao && !forcar) return pedidoPermissao;
    pedidoPermissao = BookAPI.request('/api/cards/actions')
      .then((resposta) => {
        const antes = permissao;
        permissao =
          resposta.canFinalize === true ? true : resposta.canFinalize === false ? false : null;
        if (antes !== permissao && typeof desenharQuadroOS === 'function') desenharQuadroOS();
        return permissao;
      })
      .catch(() => {
        pedidoPermissao = null;
        return permissao;
      });
    return pedidoPermissao;
  }
  // true, false ou null (ainda não sabe: a tela não bloqueia e o banco decide).
  const podeFinalizar = () => permissao;

  async function acoes(id) {
    const estado = await BookAPI.request('/api/cards/actions?id=' + encodeURIComponent(id));
    estados.set(String(id), estado);
    if (estado.canFinalize === true || estado.canFinalize === false) permissao = estado.canFinalize;
    return estado;
  }
  const motivoAprovacao = (estado, custo = estado.cost) =>
    `O custo deste card (${dinheiro(custo)}) passa do limite do proprietário do apartamento ${estado.apartment} (${limiteFrase(estado.limit)}). Peça a aprovação pelo WhatsApp e marque "Aprovado pelo proprietário" com o print antes de avançar.`;

  // Antes de mover o card: '' segue; texto é o motivo (o card não sai do lugar).
  async function conferirMovimento(order, para) {
    if (order.status === 'Finalizada' || !['Em andamento', 'Finalizada'].includes(para)) return '';
    if (para === 'Finalizada') {
      await carregarPermissao();
      if (permissao === false) return FINALIZA;
    }
    let estado;
    try {
      estado = await acoes(String(order.id));
    } catch {
      return '';
    }
    if (para === 'Finalizada' && estado.canFinalize === false) return FINALIZA;
    // Para Finalizado o custo ainda vai ser informado no fechamento, que confere de novo.
    if (para === 'Em andamento' && estado.needsApproval) return motivoAprovacao(estado);
    return '';
  }
  // Fechamento: custo novo do formulário. Mesma regra do gatilho da 033: confere quando a fase muda
  // ou quando o custo sobe; reabrir (sair de Finalizado) não é bloqueado.
  async function conferirFechamento(order, custo, finalizar) {
    let estado;
    try {
      estado = await acoes(String(order.id));
    } catch {
      return '';
    }
    if (finalizar && order.status !== 'Finalizada' && estado.canFinalize === false) return FINALIZA;
    const para = finalizar ? 'Finalizada' : 'Em andamento';
    const mudaFase = order.status !== para,
      sobe = centavos(custo) > centavos(estado.cost);
    if (order.status === 'Finalizada' || (!mudaFase && !sobe) || estado.limit === null) return '';
    const aprovado = estado.approval && centavos(estado.approval.amount) >= centavos(custo);
    if (centavos(custo) > centavos(estado.limit) && !aprovado)
      return motivoAprovacao(estado, custo);
    return '';
  }

  /* ---------- aviso (o card não avançou e por quê) ---------- */
  function explicar(order, motivo) {
    let dialogo = document.getElementById('donoAviso');
    if (!dialogo) {
      dialogo = document.createElement('dialog');
      dialogo.id = 'donoAviso';
      dialogo.className = 'dono-aviso';
      dialogo.setAttribute('aria-labelledby', 'donoAvisoTitulo');
      document.body.append(dialogo);
    }
    const aprovacao = motivo !== FINALIZA;
    dialogo.innerHTML = `<h2 id="donoAvisoTitulo">${aprovacao ? 'Precisa da aprovação do proprietário' : 'Finalizar não está liberado para você'}</h2><p id="donoAvisoTexto">${esc(motivo)}</p><p class="dono-aviso-card">Card #${esc(order.id)} · ${esc(order.titulo || '')}</p><div class="dono-aviso-botoes"><button type="button" class="botao-secundario" data-fechar>Fechar</button>${aprovacao ? '<button type="button" class="acao-principal" data-abrir>Abrir o card</button>' : ''}</div>`;
    dialogo.querySelector('[data-fechar]').onclick = () => dialogo.close();
    const abrir = dialogo.querySelector('[data-abrir]');
    if (abrir)
      abrir.onclick = () => {
        dialogo.close();
        abrirOS(order.id);
      };
    if (typeof avisoQuadroOS === 'function') avisoQuadroOS(motivo);
    if (!dialogo.open) dialogo.showModal();
  }

  /* ---------- bloco do proprietário no card aberto ---------- */
  function montar(order) {
    const lateral = document.querySelector('#osDetalhes .cm-r');
    if (!lateral || !BookWorkspace.can('os')) return;
    const caixa = document.createElement('section');
    caixa.className = 'cm-box dono-box';
    caixa.id = 'osProprietario';
    caixa.dataset.id = String(order.id);
    caixa.innerHTML = '<h3>Proprietário</h3><p class="dono-muted">Carregando…</p>';
    const resumo = lateral.querySelectorAll('.cm-box')[1];
    if (resumo) resumo.after(caixa);
    else lateral.prepend(caixa);
    acoes(String(order.id))
      .then((estado) => desenhar(caixa, estado, order))
      .catch((error) => {
        caixa.innerHTML = `<h3>Proprietário</h3><p class="dono-muted">${esc(error.message)}</p>`;
      });
    ajustarFinalizar(order);
  }
  // Quem não finaliza ainda preenche as informações; o botão diz isso.
  function ajustarFinalizar(order) {
    const botao = document.getElementById('botaoFinalizarOS');
    if (!botao || botao.hidden || permissao !== false || order.status === 'Finalizada') return;
    botao.textContent = 'Preencher informações do serviço';
  }
  function chip(texto, cor) {
    return `<span class="dono-chip dono-${cor}">${esc(texto)}</span>`;
  }
  function desenhar(caixa, estado, order) {
    if (!caixa.isConnected) return;
    const finalizado = estado.status === 'Finalizada';
    if (!estado.ownerRules) {
      caixa.innerHTML =
        '<h3>Proprietário</h3><p class="dono-muted">Aprovação e adiantamento ainda não estão disponíveis neste banco.</p>';
      return;
    }
    let situacao;
    if (estado.approved)
      situacao = `${chip('Aprovado pelo proprietário', 'green')}<p class="dono-linha">${dinheiro(estado.approval.amount)} · ${esc(estado.approval.by)} · ${esc(quando(estado.approval.at))}</p>${estado.approval.file?.dados ? `<p class="dono-linha"><a href="${esc(estado.approval.file.dados)}" target="_blank" rel="noopener">Ver print: ${esc(estado.approval.file.nome)}</a></p>` : ''}`;
    else if (estado.needsApproval)
      situacao = `${chip('Precisa da aprovação', 'orange')}<p class="dono-linha">Acima do limite: o card não avança para Andamento nem Finalizado até marcar a aprovação.</p>`;
    else
      situacao = `${chip(estado.limit === null ? 'Segue sem aprovação' : 'Dentro do limite', 'gray')}${estado.approval ? `<p class="dono-linha">Aprovação anterior de ${dinheiro(estado.approval.amount)} não cobre o custo atual.</p>` : ''}`;
    const podeMarcar = !finalizado;
    const botaoMarcar = podeMarcar
      ? `<button type="button" class="botao-secundario" data-dono="aprovar">${estado.approval ? 'Atualizar aprovação' : 'Marcar aprovado pelo proprietário'}</button>`
      : '';
    caixa.innerHTML = `<h3>Proprietário</h3><dl class="dono-dados"><div><dt>Quem paga</dt><dd>${esc(estado.payer || 'Ainda não informado')}</dd></div><div><dt>Custo do card</dt><dd>${dinheiro(estado.cost)}</dd></div><div><dt>Limite sem aviso</dt><dd>${esc(textoLimite(estado.limit))}</dd></div></dl><div class="dono-situacao" data-dono-aprovacao="${estado.approved ? 'aprovado' : estado.needsApproval ? 'pendente' : 'livre'}">${situacao}</div>${botaoMarcar}<div class="dono-form" data-dono-form hidden></div>${adiantamento(estado)}<p class="dono-status" role="status" aria-live="polite"></p>`;
    caixa.onclick = (event) => {
      const botao = event.target.closest('[data-dono]');
      if (!botao || botao.disabled) return;
      acao(caixa, estado, order, botao.dataset.dono);
    };
  }
  function adiantamento(estado) {
    const a = estado.advance;
    if (!estado.canAdvance && !a) return '';
    const status = a?.status;
    const passos = ['a_cobrar', 'cobrado', 'recebido']
      .map((s, i) => {
        const atual = ['a_cobrar', 'cobrado', 'recebido'].indexOf(status);
        return `<li class="${status !== 'cancelado' && i < atual ? 'feito' : status !== 'cancelado' && i === atual ? 'atual' : ''}">${SITUACAO[s][0]}</li>`;
      })
      .join('');
    let corpo = '';
    if (!a)
      corpo = `<p class="dono-linha">Se o proprietário aprovou mas não pagou, a Book paga e depois cobra dele.</p><button type="button" class="botao-secundario" data-dono="adiantar">Registrar adiantamento</button>`;
    else {
      const [rotulo, cor] = SITUACAO[status];
      const quem =
        status === 'recebido'
          ? `Recebido por ${a.receivedBy} em ${quando(a.receivedAt)}`
          : status === 'cobrado'
            ? `Cobrado por ${a.chargedBy} em ${quando(a.chargedAt)}`
            : status === 'cancelado'
              ? `Cancelado por ${a.cancelledBy} em ${quando(a.cancelledAt)}`
              : `Registrado por ${a.advancedBy} em ${quando(a.advancedAt)}`;
      corpo = `${status === 'cancelado' ? '' : `<ol class="cm-steps dono-passos">${passos}</ol>`}<p class="dono-linha">${chip(rotulo, cor)} <b>${dinheiro(a.amount)}</b> a cobrar do proprietário</p><p class="dono-linha dono-muted">${esc(quem)}</p>${status === 'cancelado' ? `<p class="dono-linha"><b>Motivo:</b> ${esc(a.reason)}</p>` : ''}<div class="dono-botoes">${status === 'a_cobrar' ? '<button type="button" class="botao-secundario" data-dono="cobrado">Marcar como cobrado</button><button type="button" class="botao-secundario" data-dono="valor">Corrigir valor</button>' : ''}${status === 'cobrado' ? '<button type="button" class="botao-secundario" data-dono="recebido">Marcar como recebido</button>' : ''}${['a_cobrar', 'cobrado'].includes(status) ? '<button type="button" class="botao-secundario dono-perigo" data-dono="cancelar">Cancelar adiantamento</button>' : ''}${status === 'cancelado' && estado.canAdvance ? '<button type="button" class="botao-secundario" data-dono="adiantar">Registrar novo adiantamento</button>' : ''}</div>`;
    }
    return `<div class="dono-adiantamento" data-dono-adiantamento="${esc(status || 'nenhum')}"><h4>Pagamento adiantado pela Book</h4>${corpo}</div>`;
  }
  function lerArquivo(arquivo) {
    return new Promise((resolve, reject) => {
      const leitor = new FileReader();
      leitor.onload = () => resolve(leitor.result);
      leitor.onerror = () => reject(new Error('Não foi possível ler o print.'));
      leitor.readAsDataURL(arquivo);
    });
  }
  async function enviar(caixa, order, rota, corpo) {
    const status = caixa.querySelector('.dono-status');
    caixa.setAttribute('aria-busy', 'true');
    caixa.querySelectorAll('button,input,textarea').forEach((n) => (n.disabled = true));
    status.textContent = 'Salvando…';
    try {
      const estado = await BookAPI.request(rota, { method: 'POST', body: JSON.stringify(corpo) });
      estados.set(String(order.id), estado);
      desenhar(caixa, estado, order);
      caixa.querySelector('.dono-status').textContent = 'Salvo.';
    } catch (error) {
      caixa.querySelectorAll('button,input,textarea').forEach((n) => (n.disabled = false));
      status.textContent = error.message;
    } finally {
      caixa.removeAttribute('aria-busy');
    }
  }
  function formulario(caixa, html, aoEnviar) {
    const area = caixa.querySelector('[data-dono-form]');
    area.innerHTML = `<form>${html}<div class="dono-botoes"><button type="submit" class="acao-principal">Salvar</button><button type="button" class="botao-secundario" data-cancelar>Cancelar</button></div></form>`;
    area.hidden = false;
    const form = area.querySelector('form');
    form.querySelector('[data-cancelar]').onclick = () => {
      area.hidden = true;
      area.innerHTML = '';
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      aoEnviar(form);
    };
    form.querySelector('input,textarea')?.focus();
  }
  function acao(caixa, estado, order, tipo) {
    const id = String(order.id),
      versao = estado.advance?.version || 0,
      status = caixa.querySelector('.dono-status');
    if (tipo === 'aprovar')
      return formulario(
        caixa,
        `<label>Valor aprovado (R$)<input name="valor" data-money inputmode="decimal" required value="${esc(BookMoney.decimal(estado.cost))}"></label><label>Print da aprovação no WhatsApp<input name="print" type="file" accept="image/jpeg,image/png,image/webp,image/gif,application/pdf" required></label>`,
        async (form) => {
          const arquivo = form.elements.print.files[0];
          if (!arquivo) return (status.textContent = 'Anexe o print da aprovação.');
          if (arquivo.size > 5 * 1024 * 1024)
            return (status.textContent = 'O print pode ter até 5 MB.');
          let valor;
          try {
            valor = BookMoney.parse(form.elements.valor.value);
          } catch (error) {
            return (status.textContent = error.message);
          }
          const dados = await lerArquivo(arquivo).catch((error) => {
            status.textContent = error.message;
          });
          if (!dados) return;
          enviar(caixa, order, '/api/owner/approval', {
            id,
            version: estado.approval?.version || 0,
            amount: valor,
            file: { nome: arquivo.name, dados },
          });
        },
      );
    if (tipo === 'adiantar' || tipo === 'valor')
      return formulario(
        caixa,
        `<label>Valor a cobrar do proprietário (R$)<input name="valor" data-money inputmode="decimal" required value="${esc(BookMoney.decimal(tipo === 'valor' ? estado.advance.amount : estado.cost))}"></label>`,
        (form) => {
          let valor;
          try {
            valor = BookMoney.parse(form.elements.valor.value);
          } catch (error) {
            return (status.textContent = error.message);
          }
          enviar(caixa, order, '/api/owner/advance', {
            id,
            version: versao,
            amount: valor,
            status: 'a_cobrar',
          });
        },
      );
    if (tipo === 'cobrado' || tipo === 'recebido')
      return enviar(caixa, order, '/api/owner/advance', { id, version: versao, status: tipo });
    if (tipo === 'cancelar')
      return formulario(
        caixa,
        '<label>Motivo do cancelamento<textarea name="motivo" required minlength="3" maxlength="300"></textarea></label>',
        (form) => {
          const motivo = form.elements.motivo.value.trim();
          if (motivo.length < 3)
            return (status.textContent = 'Informe o motivo do cancelamento (3 a 300 caracteres).');
          enviar(caixa, order, '/api/owner/advance/cancel', {
            id,
            version: versao,
            reason: motivo,
          });
        },
      );
  }
  return {
    carregarPermissao,
    podeFinalizar,
    conferirMovimento,
    conferirFechamento,
    explicar,
    montar,
    FINALIZA,
  };
})();
