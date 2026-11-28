const failure = (status, message) => Object.assign(new Error(message), { status });
const { boundedBytes } = require('./security');

function createSupabase({ url, key, secretKey, fetchImpl = fetch }) {
  if (!url || !key?.startsWith('sb_publishable_'))
    throw new Error('Configure SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY no arquivo .env.');
  const origin = new URL(url);
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/')
    throw new Error('SUPABASE_URL deve ser a URL HTTPS do projeto.');
  async function request(route, { token, method = 'GET', body, timeoutMs = 15000 } = {}) {
    let response;
    try {
      response = await fetchImpl(new URL(route, origin), {
        method,
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'error',
        headers: {
          apikey: key,
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw failure(503, 'Não foi possível conectar ao Supabase. Verifique sua conexão.');
    }
    let data;
    if (response.status === 204) data = null;
    else {
      try {
        data = JSON.parse((await boundedBytes(response, 16 * 1024 * 1024)).toString('utf8'));
      } catch {
        throw failure(
          503,
          'Resposta incompleta do Supabase. Atualize os dados antes de tentar novamente.',
        );
      }
    }
    if (!response.ok) {
      if (data?.code === '23505')
        throw failure(
          409,
          'Já existe um registro com esse identificador ou código. Confira a lista antes de tentar novamente.',
        );
      if (['PGRST205', 'PGRST202', '42P01', '42703'].includes(data?.code))
        throw Object.assign(
          failure(503, 'Execute primeiro a migração SQL do BOOK TASK no Supabase.'),
          { missing: true },
        );
      if (response.status === 409 || data?.code === 'PT409')
        throw failure(
          409,
          data?.message || 'Registro alterado por outro usuário. Atualize e tente novamente.',
        );
      if (data?.code === '22023') throw failure(400, data.message || 'Dados inválidos.');
      if (data?.code === '42501') throw failure(403, 'Sem permissão para esta operação.');
      if (['23514', '22P02', '22003', '22007', '22008'].includes(data?.code))
        throw failure(
          400,
          'Registro com valores inválidos ou acima do limite de tamanho permitido.',
        );
      if (response.status === 401 || (response.status === 400 && route.startsWith('/auth/')))
        throw failure(401, 'E-mail ou senha inválidos, ou e-mail ainda não confirmado.');
      if (response.status === 429)
        throw failure(429, 'Muitas tentativas. Aguarde antes de tentar novamente.');
      throw failure(
        response.status === 403 ? 403 : 502,
        'O Supabase recusou a operação. Verifique as permissões do projeto.',
      );
    }
    return data;
  }
  async function adminRequest(route, { method, body }) {
    if (!secretKey?.startsWith('sb_secret_'))
      throw failure(
        503,
        'O cadastro de contas ainda não foi habilitado pelo responsável pelo sistema.',
      );
    let response;
    try {
      response = await fetchImpl(new URL(route, origin), {
        method,
        signal: AbortSignal.timeout(15000),
        redirect: 'error',
        headers: { apikey: secretKey, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw failure(
        503,
        'Falha de conexão ao cadastrar a conta. Confira no painel antes de tentar novamente.',
      );
    }
    let data;
    try {
      data =
        response.status === 204
          ? null
          : JSON.parse((await boundedBytes(response, 1024 * 1024)).toString('utf8'));
    } catch {
      throw failure(
        503,
        'Resposta incompleta ao cadastrar a conta. Confira no painel antes de tentar novamente.',
      );
    }
    if (!response.ok) {
      if (
        ['email_exists', 'email_conflict', 'user_already_exists'].includes(data?.code) ||
        response.status === 409
      )
        throw failure(409, 'Já existe uma conta com esse e-mail.');
      if (response.status === 422 || response.status === 400)
        throw failure(400, 'O cadastro foi recusado. Confira o e-mail e os requisitos de senha.');
      throw failure(
        502,
        'Não foi possível cadastrar a conta. Confira a configuração administrativa.',
      );
    }
    return data;
  }
  const manageProfile = (token, id, input, version) =>
    request('/rest/v1/rpc/book_manage_user', {
      token,
      method: 'POST',
      body: {
        target_id: id,
        display_name: input.nome,
        role_name: input.funcao,
        hotels: input.hotels,
        expected_version: version,
        ...(input.tabs !== undefined ? { selected_tabs: input.tabs } : {}),
      },
    });
  async function ensureMaster(token) {
    const profile = await provider.profile(token);
    if (profile.funcao !== 'adm' || !profile.mestre)
      throw failure(403, 'Somente o administrador mestre pode gerenciar usuários.');
  }
  /* ---------- bloco P7 (Equipe): leitura com a coluna de pausa da migração 45 ---------- */
  // Lê book_profiles com paused_at. Enquanto a 45 não estiver no banco, a coluna falta (42703):
  // lê sem ela, para não derrubar o login de todos, e tenta de novo depois de um minuto.
  let pauseColumnMissingUntil = 0;
  async function profilesWithPause(route, columns, token) {
    if (Date.now() >= pauseColumnMissingUntil) {
      try {
        return await request(route.replace('{cols}', columns + ',paused_at'), { token });
      } catch (error) {
        if (!error.missing) throw error;
        pauseColumnMissingUntil = Date.now() + 60000;
      }
    }
    return request(route.replace('{cols}', columns), { token });
  }
  // Conta pausada (R11): o servidor recusa a sessão. A conta do Supabase continua existindo.
  function refusePaused(profile) {
    const paused = !!profile?.paused_at;
    if (profile) delete profile.paused_at;
    if (paused)
      throw failure(
        403,
        'Sua conta está pausada. Fale com o administrador mestre para voltar a entrar.',
      );
  }
  /* ---------- fim do bloco P7 (leitura) ---------- */
  const provider = {
    async activity(token, filters) {
      if (
        (await request('/rest/v1/rpc/book_schema_version', { token, method: 'POST', body: {} })) <
        19
      )
        throw failure(
          503,
          'Aplique a migração 202610300019_activity.sql para os indicadores por período.',
        );
      return request('/rest/v1/rpc/book_activity_snapshot', {
        token,
        method: 'POST',
        body: { filters },
        timeoutMs: 30000,
      });
    },
    async scheduleCard(token, input) {
      if (
        (await request('/rest/v1/rpc/book_schema_version', { token, method: 'POST', body: {} })) <
        19
      )
        throw failure(
          503,
          'Aplique a migração 202610300019_activity.sql para remarcar cards com histórico.',
        );
      return request('/rest/v1/rpc/book_card_schedule', {
        token,
        method: 'POST',
        body: {
          target_id: input.id,
          expected_version: input.version,
          due_date: input.due,
          comment_body: input.comment || '',
        },
      });
    },
    decision(token, hotel) {
      return request('/rest/v1/rpc/book_decision_snapshot', {
        token,
        method: 'POST',
        body: { site: hotel || null },
        timeoutMs: 30000,
      });
    },
    processes(token, kind, offset, filters) {
      return request('/rest/v1/rpc/book_process_page', {
        token,
        method: 'POST',
        body: { process_kind: kind, page_offset: offset, filters },
      });
    },
    labels(token, input = {}) {
      return request('/rest/v1/rpc/book_labels_catalog', {
        token,
        method: 'POST',
        body: { new_name: input.name ?? null, new_color: input.color ?? null },
      });
    },
    cardLabels(token, ids) {
      return request('/rest/v1/rpc/book_labels_read', {
        token,
        method: 'POST',
        body: { card_ids: ids },
      });
    },
    assignLabels(token, input) {
      return request('/rest/v1/rpc/book_labels_assign', {
        token,
        method: 'POST',
        body: {
          target_id: input.id,
          expected_version: input.version,
          selected_ids: input.labelIds,
        },
      });
    },
    async servicePage(token, offset, filters) {
      if (
        (await request('/rest/v1/rpc/book_schema_version', { token, method: 'POST', body: {} })) <
        17
      )
        throw failure(
          503,
          'Aplique a migração 202610290017_simplify.sql para usar as quatro etapas do quadro.',
        );
      return request('/rest/v1/rpc/book_service_page', {
        token,
        method: 'POST',
        body: { page_offset: offset, filters },
      });
    },
    saveProcess(token, input) {
      return request('/rest/v1/rpc/book_process_save', {
        token,
        method: 'POST',
        body: {
          process_id: input.id,
          process_kind: input.kind,
          expected_version: input.version,
          site: input.hotel,
          unit: input.apartment,
          new_phase: input.phase,
          document: input.data,
        },
      });
    },
    flowDetails(token, source, id, before) {
      return request('/rest/v1/rpc/book_flow_details', {
        token,
        method: 'POST',
        body: { source_name: source, target_id: id, before_id: before || null },
      });
    },
    saveFlow(token, input) {
      return request('/rest/v1/rpc/book_flow_save', {
        token,
        method: 'POST',
        body: {
          source_name: input.source,
          target_id: input.id,
          expected_version: input.version,
          expected_record_version: input.recordVersion,
          new_phase: input.phase,
          document: input.data,
        },
      });
    },
    flowComment(token, input) {
      return request('/rest/v1/rpc/book_flow_comment', {
        token,
        method: 'POST',
        body: { source_name: input.source, target_id: input.id, message_body: input.body },
      });
    },
    flowCommentDelete(token, id) {
      return request('/rest/v1/rpc/book_flow_comment_delete', {
        token,
        method: 'POST',
        body: { event_id: id },
      });
    },
    // Quadros dos processos (migração 46): uma página de 50 de uma fase ou de todas.
    boardPage(token, process, offset, filters) {
      const fn = {
        chamados: 'book_ticket_page',
        vistorias: 'book_inspection_task_page',
        danos: 'book_damage_page',
        feedbacks: 'book_feedback_page',
      }[process];
      return request('/rest/v1/rpc/' + fn, {
        token,
        method: 'POST',
        body: { page_offset: offset, filters },
      });
    },
    saveInspectionTask(token, input) {
      return request('/rest/v1/rpc/book_inspection_task_save', {
        token,
        method: 'POST',
        body: { task_id: input.id, expected_version: input.version, document: input.data },
      });
    },
    moveInspectionTask(token, input) {
      return request('/rest/v1/rpc/book_inspection_task_move', {
        token,
        method: 'POST',
        body: {
          task_id: input.id,
          expected_version: input.version,
          new_phase: input.phase,
          inspection: input.inspection,
        },
      });
    },
    processService(token, input) {
      return request('/rest/v1/rpc/book_process_service', {
        token,
        method: 'POST',
        body: {
          source_name: input.source,
          target_id: input.id,
          expected_version: input.version,
          record_id: input.recordId,
        },
      });
    },
    receivePurchase(token, input) {
      return request('/rest/v1/rpc/book_purchase_receive', {
        token,
        method: 'POST',
        body: {
          process_id: input.id,
          expected_version: input.version,
          stock_version: input.stockVersion,
          material_id: input.materialId,
          quantity: input.quantity,
        },
      });
    },
    aiCommit(token, changes, stockVersion = null) {
      return request('/rest/v1/rpc/book_ai_commit', {
        token,
        method: 'POST',
        body: { changes, expected_stock_version: stockVersion },
      });
    },
    async record(token, collection, id) {
      const query = new URLSearchParams({
        select: 'id,data,owner_id,version,hotel',
        collection: `eq.${collection}`,
        id: `eq.${id}`,
        limit: '1',
      });
      return (await request(`/rest/v1/book_records?${query}`, { token }))[0] || null;
    },
    searchRecords(token, collection, filters = {}) {
      const query = new URLSearchParams({
        select: 'id,data,owner_id,version,hotel',
        collection: `eq.${collection}`,
        order: 'id.desc',
        limit: String(filters.limit || 20),
      });
      if (filters.cursor) query.set('id', `lt.${filters.cursor}`);
      for (const key of ['hotel', 'apartamento', 'status'])
        if (filters[key]) query.set(`data->>${key}`, `eq.${filters[key]}`);
      return request(`/rest/v1/book_records?${query}`, { token });
    },
    notes(token) {
      return request(
        '/rest/v1/book_notes?select=id,title,body,version,updated_at&order=updated_at.desc&limit=200',
        { token },
      );
    },
    notifications(token) {
      return request('/rest/v1/rpc/book_notifications', { token, method: 'POST', body: {} });
    },
    supportRead(token, id, seen) {
      return request('/rest/v1/rpc/book_support_read', {
        token,
        method: 'POST',
        body: { target_ticket: id, seen_at: seen },
      });
    },
    // Chat dos chamados (migração 35): lista já filtrada pelo banco, envio e leitura.
    ticketChats(token) {
      return request('/rest/v1/rpc/book_ticket_chats', { token, method: 'POST', body: {} });
    },
    sendTicketChat(token, input) {
      return request('/rest/v1/rpc/book_ticket_post', {
        token,
        method: 'POST',
        body: {
          message_id: input.id,
          chamado: input.chamadoId,
          message_kind: input.tipo === 'nota' ? 'nota' : 'texto',
          message_body: input.texto,
          ...(input.respostaA ? { reply: input.respostaA } : {}),
        },
      });
    },
    // Editar e apagar (migração 31): o banco confere autor, prazo de 1 minuto, leitura e fechado.
    editTicketChat(token, input) {
      return request('/rest/v1/rpc/book_support_edit', {
        token,
        method: 'POST',
        body: { target: input.id, new_body: input.texto },
      });
    },
    deleteTicketChat(token, input) {
      return request('/rest/v1/rpc/book_support_delete', {
        token,
        method: 'POST',
        body: { target: input.id },
      });
    },
    // Quem participa da conversa e quem pode ser chamado (só a equipe lê; RLS das migrações 1, 30 e 35).
    async ticketPeople(token, ticket) {
      const id = encodeURIComponent(ticket);
      const [participants, people, sectors] = await Promise.all([
        request(
          `/rest/v1/book_support_participants?select=user_id,sector_id,added_by,added_at&ticket_id=eq.${id}&order=added_at`,
          { token },
        ),
        request('/rest/v1/book_profiles?select=id,nome&funcao=eq.adm&order=nome', { token }),
        request(
          '/rest/v1/book_sectors?select=id,name&archived_at=is.null&kind=neq.governanca&order=name',
          { token },
        ),
      ]);
      return { participants, people, sectors };
    },
    inviteTicketChat(token, input) {
      return request('/rest/v1/rpc/book_support_invite', {
        token,
        method: 'POST',
        body: {
          ticket: input.ticket,
          target_user: input.usuario || null,
          target_sector: input.setor || null,
        },
      });
    },
    readTicketChat(token, input) {
      return request('/rest/v1/rpc/book_ticket_read', {
        token,
        method: 'POST',
        body: { chamado: input.chamadoId, seen_at: input.seen },
      });
    },
    // Chat, parte 2 (migração 40). Lista com anexo, favorito e etiquetas. Enquanto a 40 não for
    // aplicada, usa a lista da 35 e lê os anexos direto (RLS da 31); sem "etiquetas", a tela
    // esconde etiquetas, favoritos e remover.
    async chatThreads(token) {
      try {
        return await request('/rest/v1/rpc/book_chat_threads', { token, method: 'POST', body: {} });
      } catch (error) {
        if (!error.missing) throw error;
      }
      const list = await provider.ticketChats(token);
      const ids = list.map((c) => c.id).filter((id) => /^[a-f0-9-]{36}$/.test(id));
      const files = ids.length
        ? await request(
            `/rest/v1/book_support_messages?select=id,attachment&attachment=not.is.null&deleted_at=is.null&ticket_id=in.(${ids.join(',')})&limit=5000`,
            { token },
          )
        : [];
      const byId = new Map(files.map((f) => [f.id, f.attachment]));
      return list.map((c) => ({
        ...c,
        mensagens: (c.mensagens || []).map((m) => ({ ...m, anexo: byId.get(m.id) || null })),
      }));
    },
    // Conversa do chamado (cria no primeiro envio, como book_ticket_post): dá a pasta do anexo.
    ticketThread(token, chamadoId) {
      return request('/rest/v1/rpc/book_ticket_thread', {
        token,
        method: 'POST',
        body: { chamado: chamadoId },
      });
    },
    sendTicketFile(token, input) {
      return request('/rest/v1/rpc/book_ticket_post', {
        token,
        method: 'POST',
        body: {
          message_id: input.id,
          chamado: input.chamadoId,
          message_kind: input.kind,
          message_body: input.texto || '',
          reply: input.respostaA || null,
          file: input.file,
        },
      });
    },
    removeTicketParticipant(token, input) {
      return request('/rest/v1/rpc/book_support_remove', {
        token,
        method: 'POST',
        body: {
          ticket: input.ticket,
          target_user: input.usuario || null,
          target_sector: input.setor || null,
        },
      });
    },
    favoriteChat(token, input) {
      return request('/rest/v1/rpc/book_chat_favorite', {
        token,
        method: 'POST',
        body: { origin: input.origem, message: input.id, favorite: input.favorita },
      });
    },
    chatTags(token, input = {}) {
      return request('/rest/v1/rpc/book_chat_tag_catalog', {
        token,
        method: 'POST',
        body: { new_name: input.nome ?? null, new_color: input.cor ?? null },
      });
    },
    tagChat(token, input) {
      return request('/rest/v1/rpc/book_chat_tag_set', {
        token,
        method: 'POST',
        body: { ticket: input.ticket, tag: input.etiqueta, tagged: input.marcada },
      });
    },
    // Conversa da equipe (book_team_messages, migrações 13 e 31). Sem a 40, lê a tabela direto.
    async teamChat(token, me) {
      try {
        return await request('/rest/v1/rpc/book_team_chat', { token, method: 'POST', body: {} });
      } catch (error) {
        if (!error.missing) throw error;
      }
      const rows = await request(
        '/rest/v1/book_team_messages?select=*&order=created_at.desc,id.desc&limit=200',
        { token },
      );
      return {
        vistoEm: null,
        extra: false,
        mensagens: rows.reverse().map((m) => ({
          id: m.id,
          autorTipo: 'admin',
          autorNome: m.author_name,
          minha: m.author_id === me,
          tipo: m.kind || 'texto',
          texto: m.body,
          criadaEm: m.created_at,
          editadaEm: m.edited_at || null,
          apagada: !!m.deleted_at,
          respostaA: m.reply_to || null,
          alvoNome: m.target_name || null,
          anexo: m.deleted_at ? null : m.attachment || null,
          favorita: false,
          lida: false,
          naoLida: false,
        })),
      };
    },
    sendTeamChat(token, input) {
      return request('/rest/v1/rpc/book_team_post', {
        token,
        method: 'POST',
        body: {
          message_id: input.id,
          message_kind: input.kind || (input.tipo === 'nota' ? 'nota' : 'texto'),
          message_body: input.texto || '',
          reply: input.respostaA || null,
          file: input.file || null,
        },
      });
    },
    editTeamChat(token, input) {
      return request('/rest/v1/rpc/book_team_edit', {
        token,
        method: 'POST',
        body: { target: input.id, new_body: input.texto },
      });
    },
    deleteTeamChat(token, input) {
      return request('/rest/v1/rpc/book_team_delete', {
        token,
        method: 'POST',
        body: { target: input.id },
      });
    },
    readTeamChat(token, input) {
      return request('/rest/v1/rpc/book_team_read', {
        token,
        method: 'POST',
        body: { seen_at: input.seen },
      });
    },
    // Pasta privada book-chat: envio, limpeza de envio que não virou mensagem e download.
    // A política de cada operação é do banco (migração 31): pasta da própria pessoa, conversa
    // aberta em que ela escreve e leitura só por quem lê a mensagem.
    async uploadChatFile(token, filename, bytes, type) {
      let response;
      try {
        response = await fetchImpl(new URL(`/storage/v1/object/book-chat/${filename}`, origin), {
          method: 'POST',
          signal: AbortSignal.timeout(60000),
          redirect: 'error',
          headers: { apikey: key, Authorization: `Bearer ${token}`, 'Content-Type': type },
          body: bytes,
        });
      } catch {
        throw failure(503, 'Falha ao enviar o anexo. Tente novamente.');
      }
      if (!response.ok)
        throw failure(
          response.status === 403 || response.status === 400 ? 403 : 502,
          'O anexo não foi salvo. Confira se a conversa está aberta e se a migração do chat foi aplicada.',
        );
    },
    removeChatFiles(token, paths) {
      return request('/storage/v1/object/book-chat', {
        token,
        method: 'DELETE',
        body: { prefixes: paths },
      });
    },
    async chatFile(token, filename) {
      let response;
      try {
        response = await fetchImpl(
          new URL(`/storage/v1/object/authenticated/book-chat/${filename}`, origin),
          {
            signal: AbortSignal.timeout(60000),
            redirect: 'error',
            headers: { apikey: key, Authorization: `Bearer ${token}` },
          },
        );
      } catch {
        throw failure(503, 'Não foi possível carregar o anexo.');
      }
      if (!response.ok) throw failure(404, 'Anexo indisponível ou sem permissão de acesso.');
      return response;
    },
    supportSummary(token) {
      return request('/rest/v1/rpc/book_support_summary', { token, method: 'POST', body: {} });
    },
    reminders(token) {
      return request('/rest/v1/book_reminders?select=*&order=due_at&limit=200', { token });
    },
    dueReminders(token) {
      return request('/rest/v1/rpc/book_due_reminders', { token, method: 'POST', body: {} });
    },
    ackReminder(token, id, due) {
      return request('/rest/v1/rpc/book_ack_reminder', {
        token,
        method: 'POST',
        body: { target_note: id, delivered_due: due },
      });
    },
    saveReminder(token, input) {
      return request('/rest/v1/rpc/book_save_reminder', {
        token,
        method: 'POST',
        body: {
          target_note: input.id,
          expected_version: input.version,
          next_due: input.due,
          repeat_mode: input.repeat,
          is_enabled: input.enabled,
        },
      });
    },
    async feedbacks(token, offset = 0, grade) {
      const query = new URLSearchParams({
        select: '*',
        order: 'created_at.desc,id.desc',
        limit: '51',
        offset: String(offset),
      });
      if (grade) query.set('data->>grau', 'eq.' + grade);
      const rows = await request('/rest/v1/book_feedbacks?' + query, { token });
      if (!rows.length) return rows;
      const q = new URLSearchParams({
        select: 'record_id,phase',
        source: 'eq.feedbacks',
        record_id: 'in.(' + rows.map((r) => r.id).join(',') + ')',
        limit: '51',
      });
      const meta = await request('/rest/v1/book_flow_meta?' + q, { token });
      return rows.map((r) => ({
        ...r,
        flowPhase: meta.find((m) => m.record_id === r.id)?.phase || 'Feedback',
      }));
    },
    // Início: total de feedbacks e quantos já estão em Concluído, só pela contagem do PostgREST
    // (Content-Range com count=exact), sem trazer as linhas. Usa o token de quem pede (RLS).
    async feedbackSummary(token) {
      const count = async (route) => {
        let response;
        try {
          response = await fetchImpl(new URL(route, origin), {
            method: 'GET',
            signal: AbortSignal.timeout(15000),
            redirect: 'error',
            headers: {
              apikey: key,
              Authorization: `Bearer ${token}`,
              Prefer: 'count=exact',
              'Range-Unit': 'items',
              Range: '0-0',
            },
          });
        } catch {
          throw failure(503, 'Não foi possível conectar ao Supabase. Verifique sua conexão.');
        }
        await response.body?.cancel();
        const total = /\/(\d+)$/.exec(response.headers.get('content-range') || '')?.[1];
        if (!response.ok || total === undefined)
          throw failure(
            response.status === 403 ? 403 : 502,
            'O Supabase recusou a contagem de feedbacks.',
          );
        return Number(total);
      };
      const done = new URLSearchParams({
        select: 'record_id',
        source: 'eq.feedbacks',
        phase: 'eq.Concluído',
      });
      const [total, finished] = await Promise.all([
        count('/rest/v1/book_feedbacks?select=id'),
        count('/rest/v1/book_flow_meta?' + done),
      ]);
      return { total, done: finished };
    },
    saveFeedback(token, input) {
      return request('/rest/v1/rpc/book_save_feedback', {
        token,
        method: 'POST',
        body: { feedback_id: input.id, expected_version: input.version, document: input.data },
      });
    },
    feedbackService(token, input) {
      return request('/rest/v1/rpc/book_feedback_service', {
        token,
        method: 'POST',
        body: { feedback_id: input.id, expected_version: input.version, record_id: input.recordId },
      });
    },
    evaluations(token, before, beforeId) {
      const q = new URLSearchParams({ select: '*', order: 'created_at.desc,id.desc', limit: '51' });
      if (before && beforeId)
        q.set('or', `(created_at.lt.${before},and(created_at.eq.${before},id.lt.${beforeId}))`);
      return request('/rest/v1/book_team_messages?' + q, { token });
    },
    sendEvaluation(token, input) {
      return request('/rest/v1/rpc/book_team_send', {
        token,
        method: 'POST',
        body: { message_id: input.id, message_body: input.body, target_user: input.target },
      });
    },
    saveNote(token, input) {
      return request('/rest/v1/rpc/book_save_note', {
        token,
        method: 'POST',
        body: {
          note_id: input.id,
          note_title: input.title,
          note_body: input.body,
          expected_version: input.version,
          remove_note: input.remove === true,
        },
      });
    },
    support(token, id, offset = 0, status) {
      const query = new URLSearchParams({
        select: id ? '*,book_support_messages(*)' : '*',
        order: 'updated_at.desc,id.desc',
        limit: id ? '1' : '51',
        offset: String(offset),
      });
      if (id) query.set('id', `eq.${id}`);
      if (status) query.set('status', 'eq.' + status);
      // O chat dos chamados usa a mesma tabela; o suporte do sistema fica só com o que não tem chamado.
      query.set('chamado_id', 'is.null');
      return request(`/rest/v1/book_support_tickets?${query}`, { token });
    },
    sendSupport(token, input) {
      return request('/rest/v1/rpc/book_support_send', {
        token,
        method: 'POST',
        body: {
          ticket_id: input.id,
          subject: input.subject || '',
          body: input.body || '',
          expected_version: input.version,
          new_status: input.status || null,
        },
      });
    },
    editOrder(token, input) {
      return request('/rest/v1/rpc/book_order_edit', {
        token,
        method: 'POST',
        body: { target_id: input.id, expected_version: input.version, document: input.document },
      });
    },
    reopenOrder(token, input) {
      return request('/rest/v1/rpc/book_reopen_order', {
        token,
        method: 'POST',
        body: { record_id: input.id, expected_version: input.version, reason: input.reason },
      });
    },
    backup(token, selected) {
      return request('/rest/v1/rpc/book_backup', {
        token,
        method: 'POST',
        body: { selected },
        timeoutMs: 120000,
      });
    },
    async finance(token, payer, cursor, start, end) {
      const result = await request('/rest/v1/rpc/book_finance_history', {
        token,
        method: 'POST',
        body: {
          payer: payer || null,
          cursor_id: cursor || null,
          page_size: 50,
          start_date: start || null,
          end_date: end || null,
        },
      });
      result.records = result.records.map((row) => ({
        ...row,
        hotel: row.hotel === 'Unique' ? 'Unique Residence' : row.hotel,
      }));
      return result;
    },
    counts(token) {
      return request('/rest/v1/rpc/book_counts', { token, method: 'POST', body: {} });
    },
    /* ---------- P8: financeiro por quem paga e proprietário no card ----------
       Funções das migrações 033 (aprovação), 036 e 038 (adiantamento) e 042 (por pagador).
       Quem marcou e quando vêm sempre do banco. */
    // Painéis por processo (pacote P4, migração 48): números do painel pronto e os gráficos
    // montados pelo mestre e pelos administradores. O banco confere aba e condomínio.
    panel(token, process, days, mine) {
      return request('/rest/v1/rpc/book_panel_snapshot', {
        token,
        method: 'POST',
        body: { process_kind: process, period_days: days, only_mine: mine },
        timeoutMs: 30000,
      });
    },
    dashboards(token, process) {
      return request('/rest/v1/rpc/book_dashboard_list', {
        token,
        method: 'POST',
        body: { process_kind: process },
      });
    },
    addDashboard(token, input) {
      return request('/rest/v1/rpc/book_dashboard_add', {
        token,
        method: 'POST',
        body: {
          process_kind: input.process,
          chart_title: input.title,
          chart_type: input.chart,
          chart_measure: input.measure,
          chart_group: input.group,
          chart_period: input.period,
        },
      });
    },
    removeDashboard(token, id) {
      return request('/rest/v1/rpc/book_dashboard_remove', {
        token,
        method: 'POST',
        body: { target_id: id },
      });
    },
    financePayers(token, start, end) {
      return request('/rest/v1/rpc/book_finance_payers', {
        token,
        method: 'POST',
        body: { start_date: start || null, end_date: end || null },
      });
    },
    // Regra da 033: finaliza o mestre e quem está no Administrativo ou na Supervisão.
    async canFinalize(token, user) {
      if (user?.mestre) return true;
      return request('/rest/v1/rpc/book_in_sector', {
        token,
        method: 'POST',
        body: { kinds: ['administrativo', 'supervisao'] },
      });
    },
    ownerLimit(token, hotel, apartment) {
      return request('/rest/v1/rpc/book_owner_limit_for', {
        token,
        method: 'POST',
        body: { site: hotel, unit: apartment },
      });
    },
    async ownerState(token, id) {
      const query = `record_id=eq.${encodeURIComponent(id)}&limit=1`;
      const [approval, advance] = await Promise.all([
        request(`/rest/v1/book_owner_approvals?select=*&${query}`, { token }),
        request(`/rest/v1/book_owner_advances?select=*&${query}`, { token }),
      ]);
      return { approval: approval?.[0] || null, advance: advance?.[0] || null };
    },
    ownerApprovalMark(token, input) {
      return request('/rest/v1/rpc/book_owner_approval_mark', {
        token,
        method: 'POST',
        body: {
          target_id: input.id,
          expected_version: input.version,
          amount: input.amount,
          file_ref: input.fileRef,
          file_name: input.fileName,
        },
      });
    },
    ownerAdvanceSave(token, input) {
      return request('/rest/v1/rpc/book_owner_advance_save', {
        token,
        method: 'POST',
        body: {
          target_id: input.id,
          expected_version: input.version,
          amount: input.amount ?? null,
          new_status: input.status,
        },
      });
    },
    ownerAdvanceCancel(token, input) {
      return request('/rest/v1/rpc/book_owner_advance_cancel', {
        token,
        method: 'POST',
        body: { target_id: input.id, expected_version: input.version, reason: input.reason },
      });
    },
    /* ---------- fim do bloco P8 ---------- */
    /* ---------- bloco P7 (Equipe): setores e pausa, migrações 30 e 45 ---------- */
    sectors(token) {
      return request('/rest/v1/rpc/book_sectors_overview', { token, method: 'POST', body: {} });
    },
    saveSector(token, input) {
      return request('/rest/v1/rpc/book_sector_edit', {
        token,
        method: 'POST',
        body: {
          target_sector: input.id || null,
          expected_version: input.version,
          sector_name: input.nome,
          sector_kind: input.kind || null,
          hotels: input.hotels ?? null,
        },
      });
    },
    sectorMember(token, input) {
      return request('/rest/v1/rpc/book_sector_member', {
        token,
        method: 'POST',
        body: { target_sector: input.sector, target_user: input.user, is_member: input.member },
      });
    },
    async pauseUser(token, input) {
      await ensureMaster(token);
      return request('/rest/v1/rpc/book_user_pause', {
        token,
        method: 'POST',
        body: { target_id: input.id, expected_version: input.version, pause: input.paused },
      });
    },
    /* ---------- fim do bloco P7 ---------- */
    canCreateUsers: !!secretKey?.startsWith('sb_secret_'),
    async managedUsers(token) {
      await ensureMaster(token);
      // P7: inclui paused_at (migração 45) para a coluna Situação.
      return profilesWithPause(
        '/rest/v1/book_profiles?select={cols}&order=nome&limit=10000',
        'id,nome,login,funcao,mestre,version,tabs,book_hotel_access(hotel)',
        token,
      );
    },
    async saveUser(token, input) {
      await ensureMaster(token);
      if (input.id) return manageProfile(token, input.id, input, input.version);
      // Probe the new RPC with the caller's identity before creating an Auth account.
      await request('/rest/v1/book_profiles?select=version&limit=1', { token });
      const created = await adminRequest('/auth/v1/admin/users', {
        method: 'POST',
        body: { email: input.login, password: input.senha, email_confirm: true },
      });
      const id = created?.id;
      if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id))
        throw failure(
          502,
          'A conta não pôde ser confirmada. Confira no painel antes de tentar novamente.',
        );
      try {
        await manageProfile(token, id, input, 0);
      } catch (error) {
        // A timeout can mean the transaction committed: do not delete a valid account.
        let profiles;
        try {
          profiles = await request(`/rest/v1/book_profiles?select=id&id=eq.${id}`, { token });
        } catch {
          throw failure(
            503,
            'Não foi possível confirmar o cadastro. Atualize a lista antes de tentar novamente.',
          );
        }
        if (profiles?.length) return;
        try {
          await adminRequest(`/auth/v1/admin/users/${id}`, { method: 'DELETE' });
        } catch {
          throw failure(
            503,
            'Conta criada sem perfil. O responsável precisa concluir a liberação no Supabase.',
          );
        }
        throw error;
      }
    },
    async records(token, collection, cursor, limit = 100) {
      const query = new URLSearchParams({
        select: 'id,data,owner_id,version,updated_at',
        collection: `eq.${collection}`,
        order: 'id.desc',
        limit: String(limit + 1),
      });
      if (cursor) query.set('id', `lt.${cursor}`);
      const rows = await request(`/rest/v1/book_records?${query}`, { token });
      return {
        rows: rows.slice(0, limit).map((row) =>
          row.data?.hotel === 'Unique'
            ? {
                ...row,
                hotel: row.hotel === 'Unique' ? 'Unique Residence' : row.hotel,
                data: { ...row.data, hotel: 'Unique Residence' },
              }
            : row,
        ),
        next: rows.length > limit ? rows[limit - 1].id : null,
      };
    },
    async access(token) {
      return (await request('/rest/v1/book_hotel_access?select=hotel', { token })).map((row) => ({
        ...row,
        hotel: row.hotel === 'Unique' ? 'Unique Residence' : row.hotel,
      }));
    },
    apartments(token) {
      return request(
        '/rest/v1/book_apartments?select=hotel,apartment&order=apartment&limit=10000',
        { token },
      );
    },
    async condominiums(token) {
      // Older schemas can still open the existing app until migration 16 is applied.
      const version = await request('/rest/v1/rpc/book_schema_version', {
        token,
        method: 'POST',
        body: {},
      });
      if (version < 16)
        return [...new Set((await this.apartments(token)).map((r) => r.hotel))].map((name) => ({
          name,
        }));
      return request(
        '/rest/v1/book_condominiums?select=name&name=neq.Unique&order=name&limit=10000',
        { token },
      );
    },
    apartmentInfo(token, input) {
      return request('/rest/v1/rpc/book_apartment_info', {
        token,
        method: 'POST',
        body: {
          site: input.hotel,
          unit: input.apartment,
          expected_version: input.version ?? null,
          fields: input.fields ?? null,
        },
      });
    },
    removeCatalog(token, input) {
      return request('/rest/v1/rpc/book_catalog_remove', {
        token,
        method: 'POST',
        body: { site: input.hotel, unit: input.apartment || null },
      });
    },
    inspectionCoverage(token) {
      return request('/rest/v1/rpc/book_inspection_coverage', {
        token,
        method: 'POST',
        body: {},
        timeoutMs: 30000,
      });
    },
    async saveCatalog(token, input) {
      if (
        (await request('/rest/v1/rpc/book_schema_version', { token, method: 'POST', body: {} })) <
        16
      )
        throw failure(
          503,
          'Aplique a migração 202610290016_onboarding_catalog.sql no Supabase para habilitar o cadastro.',
        );
      return request('/rest/v1/rpc/book_catalog_add', {
        token,
        method: 'POST',
        body: { entry_kind: input.kind, site_name: input.hotel, units: input.apartments },
      });
    },
    // ---- Pacote P6 (Bases), migração 44: tabela Condomínios, apartamentos com bloco, quartos,
    // hóspedes, pet e fechadura eletrônica (só sim ou não, sem senha), cadastro de um apartamento
    // pelo Onboarding e edição desses campos. A leitura passa pela RLS do condomínio.
    condominiumSummary(token) {
      return request('/rest/v1/rpc/book_condominium_summary', {
        token,
        method: 'POST',
        body: {},
        timeoutMs: 30000,
      });
    },
    async apartmentProfiles(token) {
      const rows = await request(
        '/rest/v1/book_apartments?select=hotel,apartment,block,bedrooms,guests,accepts_pet,electronic_lock,created_at,profile_version&order=hotel,apartment&limit=10000',
        { token },
      );
      return rows.map((r) => ({
        hotel: r.hotel,
        apartment: r.apartment,
        block: r.block,
        bedrooms: r.bedrooms,
        guests: r.guests,
        pet: r.accepts_pet,
        lock: r.electronic_lock,
        createdAt: r.created_at,
        version: r.profile_version,
      }));
    },
    registerApartment(token, input) {
      return request('/rest/v1/rpc/book_apartment_register', {
        token,
        method: 'POST',
        body: {
          site: input.hotel,
          unit: input.apartment,
          unit_block: input.block,
          unit_bedrooms: input.bedrooms,
          unit_guests: input.guests,
          unit_pet: input.pet,
          unit_lock: input.lock,
        },
      });
    },
    saveApartmentProfile(token, input) {
      return request('/rest/v1/rpc/book_apartment_profile_save', {
        token,
        method: 'POST',
        body: {
          site: input.hotel,
          unit: input.apartment,
          expected_version: input.version,
          unit_block: input.block,
          unit_bedrooms: input.bedrooms,
          unit_guests: input.guests,
          unit_pet: input.pet,
          unit_lock: input.lock,
        },
      });
    },
    // ---- fim do bloco P6 (Bases).
    async ready({ release = false } = {}) {
      await request('/auth/v1/settings');
      if (
        ![14, 15, 16, 17, 18, 19].includes(
          await request('/rest/v1/rpc/book_schema_version', { method: 'POST', body: {} }),
        )
      )
        throw failure(
          503,
          'Aplique as migrações até 202610280014_routine.sql antes de publicar esta versão. O painel SAD utiliza também a migração 15.',
        );
      if (release) {
        const state = await request('/rest/v1/rpc/book_release_status', {
          method: 'POST',
          body: {},
        });
        if (state?.release !== 29 || state.ready !== true)
          throw failure(
            503,
            'Recursos recentes incompletos. Confira as migrações 19 a 29 no Supabase.',
          );
      }
      return { ok: true };
    },
    async commit(token, changes) {
      if (
        changes.some((c) => c.collection === 'ordensServico' && c.data?.status === 'Recusada') &&
        (await request('/rest/v1/rpc/book_schema_version', { token, method: 'POST', body: {} })) <
          18
      )
        throw failure(
          503,
          'Aplique a migração 202610290018_card_states.sql para usar os quatro status do card.',
        );
      return request('/rest/v1/rpc/book_commit', { token, method: 'POST', body: { changes } });
    },
    removeFiles(token, paths) {
      return request('/storage/v1/object/book-attachments', {
        token,
        method: 'DELETE',
        body: { prefixes: paths },
      });
    },
    async upload(token, filename, bytes, type) {
      let response;
      try {
        response = await fetchImpl(
          new URL(`/storage/v1/object/book-attachments/${filename}`, origin),
          {
            method: 'POST',
            signal: AbortSignal.timeout(30000),
            redirect: 'error',
            headers: { apikey: key, Authorization: `Bearer ${token}`, 'Content-Type': type },
            body: bytes,
          },
        );
      } catch {
        throw failure(503, 'Falha ao enviar anexo. Tente novamente.');
      }
      if (!response.ok)
        throw failure(
          502,
          'O anexo não foi salvo. Confira o acesso ao hotel e a migração do Storage.',
        );
    },
    async file(token, filename) {
      let response;
      try {
        response = await fetchImpl(
          new URL(`/storage/v1/object/authenticated/book-attachments/${filename}`, origin),
          {
            signal: AbortSignal.timeout(30000),
            redirect: 'error',
            headers: { apikey: key, Authorization: `Bearer ${token}` },
          },
        );
      } catch {
        throw failure(503, 'Não foi possível carregar o anexo.');
      }
      if (!response.ok) throw failure(404, 'Anexo indisponível ou sem permissão de acesso.');
      return response;
    },
    recoverPassword(email) {
      return request('/auth/v1/recover', { method: 'POST', body: { email } });
    },
    verifyRecovery(email, token) {
      return request('/auth/v1/verify', {
        method: 'POST',
        body: { email, token, type: 'recovery' },
      });
    },
    updatePassword(token, password) {
      return request('/auth/v1/user', { token, method: 'PUT', body: { password } });
    },
    logoutAll(token) {
      return request('/auth/v1/logout?scope=global', { token, method: 'POST' });
    },
    async mfaFactors(token) {
      const user = await request('/auth/v1/user', { token });
      return user.factors || [];
    },
    async mfaEnroll(token) {
      await request('/rest/v1/rpc/book_mfa_allowed', { token, method: 'POST', body: {} });
      return request('/auth/v1/factors', {
        token,
        method: 'POST',
        body: { factor_type: 'totp', friendly_name: 'BOOK TASK ' + Date.now() },
      });
    },
    mfaRemove(token, id) {
      return request('/auth/v1/factors/' + encodeURIComponent(id), { token, method: 'DELETE' });
    },
    async mfaVerify(token, id, code) {
      const challenge = await request('/auth/v1/factors/' + encodeURIComponent(id) + '/challenge', {
        token,
        method: 'POST',
        body: {},
      });
      return request('/auth/v1/factors/' + encodeURIComponent(id) + '/verify', {
        token,
        method: 'POST',
        body: { challenge_id: challenge.id, code },
      });
    },
    login(email, password) {
      return request('/auth/v1/token?grant_type=password', {
        method: 'POST',
        body: { email, password },
      });
    },
    refresh(refreshToken) {
      return request('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        body: { refresh_token: refreshToken },
      });
    },
    async profile(token) {
      const user = await request('/auth/v1/user', { token });
      // P7: a leitura inclui paused_at (migração 45) e recusa a conta pausada.
      const rows = await profilesWithPause(
        `/rest/v1/book_profiles?select={cols}&id=eq.${encodeURIComponent(user.id)}`,
        'id,nome,login,funcao,mestre,tabs',
        token,
      );
      if (!rows?.[0])
        throw failure(
          403,
          'Seu acesso ainda não foi liberado. Peça ao administrador para cadastrar seu perfil.',
        );
      const result = rows[0];
      refusePaused(result);
      const factors = user.factors || [];
      let aal;
      try {
        aal = JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).aal;
      } catch {}
      Object.defineProperty(result, 'mfaRequired', {
        value:
          result.funcao === 'adm' &&
          factors.some((f) => f.status === 'verified' && f.factor_type === 'totp') &&
          aal !== 'aal2',
      });
      return result;
    },
    users(token) {
      return request('/rest/v1/book_profiles?select=id,nome,login,funcao,mestre&order=nome', {
        token,
      });
    },
    logout(token) {
      return request('/auth/v1/logout?scope=local', { token, method: 'POST' });
    },
    async check() {
      await request('/auth/v1/settings');
      return { ok: true };
    },
  };
  return provider;
}
module.exports = { createSupabase };
