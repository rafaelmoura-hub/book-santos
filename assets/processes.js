(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BookProcesses = api;
})(typeof window === 'undefined' ? globalThis : window, () => {
  const f = (key, label, type = 'text', required = false, options) => ({
    key,
    label,
    type,
    required,
    options,
  });
  const definitions = {
    reservas: {
      label: 'Reservas',
      singular: 'reserva',
      phases: [
        'Novas reservas',
        'Coleta de dados',
        'Conferência',
        'Pronta para check-in',
        'Autorizada',
        'Cancelada',
      ],
      terminal: ['Autorizada', 'Cancelada'],
      checks: ['Documentos conferidos', 'Contrato conferido', 'Autorização enviada à portaria'],
      fields: [
        f('cliente', 'Hóspede / titular', 'text', true),
        f('canal', 'Canal', 'select', true, ['Site', 'Airbnb', 'Booking', 'Direta', 'Outro']),
        f('codigo', 'Código da reserva'),
        f('checkin', 'Check-in', 'date', true),
        f('checkout', 'Check-out', 'date', true),
        f('hospedes', 'Número de hóspedes', 'number', true),
        f('contato', 'Contato'),
        f('nomeContrato', 'Nome no contrato'),
      ],
    },
    onboarding: {
      label: 'Onboarding',
      singular: 'onboarding',
      phases: [
        'Boas-vindas',
        'Coleta de dados',
        'Checagem',
        'Ativação',
        'Criação do anúncio',
        'Acompanhamento',
        'Concluído',
        'Desistência',
      ],
      terminal: ['Concluído', 'Desistência'],
      checks: [
        'Cadastro conferido',
        'Contrato conferido',
        'Vistoria inicial realizada',
        'Acessos conferidos em local seguro',
        'Manual do apartamento conferido',
        'Fotos recebidas',
        'Anúncio revisado',
      ],
      fields: [
        f('cliente', 'Proprietário / contato', 'text', true),
        f('email', 'E-mail', 'email'),
        f('telefone', 'Telefone'),
        f('tipoPessoa', 'Tipo de pessoa', 'select', false, ['Pessoa física', 'Pessoa jurídica']),
        f('pets', 'Aceita pets', 'select', false, ['Não informado', 'Sim', 'Não']),
        f('capacidade', 'Máximo de hóspedes', 'number'),
        f('enxoval', 'Enxoval', 'textarea'),
        f('peculiaridades', 'Regras e peculiaridades do prédio', 'textarea'),
        f('pendencias', 'Pendências para ativação', 'textarea'),
      ],
    },
    projetos: {
      label: 'Projetos',
      singular: 'projeto',
      global: true,
      phases: ['Backlog', 'Planejamento', 'Execução', 'Em espera', 'Concluído', 'Arquivado'],
      terminal: ['Concluído', 'Arquivado'],
      checks: ['Escopo definido', 'Orçamento revisado', 'Execução conferida'],
      fields: [
        f('categoria', 'Categoria', 'select', true, [
          'Operação',
          'Manutenção',
          'Tecnologia',
          'Melhorias',
          'Outro',
        ]),
        f('inicio', 'Início', 'date'),
        f('conclusao', 'Conclusão', 'date'),
        f('custoPrevisto', 'Custo previsto (R$)', 'money'),
        f('custoReal', 'Custo realizado (R$)', 'money'),
        f('resultados', 'Resultados alcançados', 'textarea'),
      ],
    },
    compras: {
      label: 'Compras',
      singular: 'solicitação de compra',
      phases: ['Solicitada', 'Cotação', 'Aprovação', 'Comprada', 'Recebida', 'Cancelada'],
      terminal: ['Recebida', 'Cancelada'],
      checks: [
        'Orçamento conferido',
        'Compra aprovada',
        'Comprovante anexado',
        'Entrega conferida',
      ],
      fields: [
        f('itens', 'Itens / especificação', 'textarea', true),
        f('quantidade', 'Quantidade', 'number', true),
        f('servicoId', 'Card de serviço vinculado (opcional)'),
        f('fornecedor', 'Fornecedor'),
        f('valorEstimado', 'Valor estimado (R$)', 'money'),
        f('valorFinal', 'Valor final (R$)', 'money'),
        f('pagador', 'Responsável pelo pagamento', 'select', false, [
          'A definir',
          'BOOK TESK',
          'Proprietário',
          'Hóspede',
          'Airbnb',
          'Fundo de danos',
          'Governança',
          'Compartilhado',
        ]),
      ],
    },
    danos: {
      label: 'Danos e reposições',
      singular: 'registro de dano',
      phases: ['Comunicação', 'Aguardando', 'Reposição', 'Arquivado'],
      terminal: ['Arquivado'],
      checks: ['Dano documentado', 'Responsável comunicado', 'Reposição conferida'],
      fields: [
        f('item', 'Item danificado', 'text', true),
        f('quantidade', 'Quantidade', 'number', true),
        f('hospede', 'Hóspede'),
        f('canal', 'Canal', 'select', false, ['Direta', 'Airbnb', 'Booking', 'Outro']),
        f('codigo', 'Código da reserva'),
        f('origem', 'Quem informou', 'select', true, [
          'Vistoria',
          'Governança',
          'Hóspede',
          'Atendimento',
          'Patrimônio',
          'Proprietário',
          'Comentários',
          'Vistoria pós Check-out',
          'Administração Condomínio',
          'Prevenção',
          'Outro',
        ]),
        f('cobrar', 'Cobrar do hóspede', 'select', false, ['A avaliar', 'Sim', 'Não']),
        f('cobranca', 'Situação da cobrança', 'select', false, [
          'Não definida',
          'Cobrando',
          'Pago',
          'Pago pelo AirCover',
          'Assumido pelo hóspede',
          'Negado pelo hóspede',
          'Encerrada',
        ]),
        f('valor', 'Valor do dano (R$)', 'money'),
      ],
    },
    desempenho: {
      label: 'Planos da equipe',
      singular: 'plano da equipe',
      tab: 'avaliacoes',
      global: true,
      phases: ['Avaliação', 'Reunião com gestão', 'Feedback', 'Plano de ação', 'Concluído'],
      terminal: ['Concluído'],
      checks: [
        'Autoavaliação recebida',
        'Conversa com gestão realizada',
        'Feedback apresentado',
        'Plano de ação acordado',
      ],
      fields: [
        f('funcionario', 'Funcionário', 'user', true),
        f('inicio', 'Início do período', 'date', true),
        f('fim', 'Fim do período', 'date', true),
        f('pontosFortes', 'Pontos fortes', 'textarea'),
        f('melhorias', 'Pontos de melhoria', 'textarea'),
        f('plano', 'Plano de ação', 'textarea'),
        f('reuniao', 'Data da reunião', 'date'),
      ],
    },
  };
  const flowPhases = {
    ordensServico: ['Novo', 'Em andamento', 'Recusa proprietário', 'Resolvido'],
    vistorias: ['Registrada', 'Em revisão', 'Concluída'],
    feedbacks: ['Feedback', 'Em andamento', 'Concluído'],
  };
  const phaseLabel = (phase) =>
    ({ 'Em andamento': 'Andamento', 'Recusa proprietário': 'Recusado', Resolvido: 'Finalizado' })[
      phase
    ] || phase;
  const orderStatusLabel = (status) =>
    ({
      Aberta: 'Novo',
      'Em andamento': 'Andamento',
      Recusada: 'Recusado',
      Finalizada: 'Finalizado',
    })[status] || 'Novo';
  function servicePhase(row) {
    if (row.data?.status === 'Finalizada') return 'Resolvido';
    if (row.data?.status === 'Recusada' || row.phase === 'Recusa proprietário')
      return 'Recusa proprietário';
    if (
      ['Em andamento', 'Aguardando proprietário', 'Pendente fornecedor', 'Conferência'].includes(
        row.phase,
      ) ||
      row.data?.status === 'Em andamento'
    )
      return 'Em andamento';
    return 'Novo';
  }
  function date(value) {
    return (
      typeof value === 'string' &&
      /^[1-9]\d{3}-\d\d-\d\d$/.test(value) &&
      Number.isFinite(Date.parse(value + 'T12:00:00Z')) &&
      new Date(value + 'T12:00:00Z').toISOString().slice(0, 10) === value
    );
  }
  function csv(rows) {
    return (
      '\ufeff' +
      rows
        .map((row) =>
          row
            .map((v) => {
              let s = String(v ?? '');
              if (/^[\s]*[=+@\-]/.test(s)) s = "'" + s;
              return '"' + s.replaceAll('"', '""') + '"';
            })
            .join(';'),
        )
        .join('\r\n')
    );
  }
  function nextInspection(value) {
    if (!date(value)) return null;
    const [y, m, d] = value.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1 + 3, 1)),
      last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    first.setUTCDate(Math.min(d, last));
    return first.toISOString().slice(0, 10);
  }
  const urgencyLabel = (value) =>
    ({ Normal: 'Baixa', Alta: 'Média', Urgente: 'Alta' })[value] || 'Baixa';
  const urgencyBadge = (value) =>
    ({ Normal: '🟢⚠️ Baixa', Alta: '🟡⚠️ Média', Urgente: '🔴⚠️ Alta' })[value] || 'Não informada';
  function deadlineState(
    data,
    today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()),
  ) {
    if (data.status === 'Finalizada') return 'done';
    if (data.status === 'Recusada' || !date(data.vencimento)) return 'future';
    return data.vencimento < today ? 'late' : data.vencimento === today ? 'today' : 'future';
  }
  return {
    definitions,
    flowPhases,
    phaseLabel,
    servicePhase,
    orderStatusLabel,
    date,
    csv,
    nextInspection,
    urgencyLabel,
    urgencyBadge,
    deadlineState,
  };
});
