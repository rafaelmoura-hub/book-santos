window.BookCollaboration = (() => {
  let user,
    editing = null,
    attachments = [],
    saving = false,
    reminders = [],
    selectedNote,
    team = [],
    older = null,
    teamBusy = false;
  const el = (id) => document.getElementById(id);
  const request = (url, body) =>
    BookAPI.request(url, body ? { method: 'POST', body: JSON.stringify(body) } : {});
  const esc = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const status = (id, text) => {
    el(id).textContent = text;
  };
  // Feedbacks no quadro comum dos processos (adm/processos.js): Feedback, Em andamento e
  // Concluído, com Categoria e Origem. Aqui fica a janela de editar assunto, observações e anexos.
  function loadFeedbacks() {
    window.BookProcessos?.mostrar('feedbacks');
  }
  function fillApartments(value = '') {
    const select = el('feedbackApartment');
    select.replaceChildren(new Option('Selecione o apartamento', ''));
    for (const apartment of BookStore.apartments(el('feedbackHotel').value))
      select.append(new Option(apartment, apartment));
    select.value = value;
    select.disabled = !el('feedbackHotel').value;
  }
  function existingFiles() {
    el('feedbackExisting').replaceChildren(
      ...attachments.map((file, index) => {
        const row = document.createElement('div');
        row.className = 'attachment-row';
        const name = document.createElement('span');
        name.textContent = file.nome;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'botao-secundario';
        remove.textContent = 'Remover';
        remove.onclick = () => {
          attachments.splice(index, 1);
          existingFiles();
        };
        row.append(name, remove);
        return row;
      }),
    );
  }
  function openFeedback(feedback) {
    if (saving) return;
    editing = feedback || { id: crypto.randomUUID(), version: 0, data: {} };
    attachments = structuredClone(feedback?.data.anexos || []);
    el('feedbackForm').reset();
    el('feedbackFiles').dispatchEvent(new Event('change'));
    el('feedbackDialogTitle').textContent = feedback ? 'Editar feedback' : 'Novo feedback';
    el('feedbackSubject').value = feedback?.data.assunto || '';
    el('feedbackHotel').value = feedback?.hotel || '';
    el('feedbackHotel').disabled = !!feedback;
    fillApartments(feedback?.data.apartamento || '');
    el('feedbackGrade').value = feedback?.data.grau || 'Razoável';
    el('feedbackNotes').value = feedback?.data.observacoes || '';
    el('feedbackCreateService').checked = false;
    el('feedbackCreateService').disabled = !!feedback?.service_id || !BookWorkspace.can('os');
    existingFiles();
    status('feedbackFormStatus', '');
    el('feedbackDialog').showModal();
  }
  const readFile = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ nome: file.name, dados: reader.result });
      reader.onerror = () => reject(Error('Não foi possível ler ' + file.name));
      reader.readAsDataURL(file);
    });
  async function saveFeedback(event) {
    event.preventDefault();
    if (saving) return;
    saving = true;
    const buttons = [...el('feedbackDialog').querySelectorAll('button')];
    buttons.forEach((b) => (b.disabled = true));
    el('feedbackFiles').disabled = true;
    let saved = false;
    try {
      const files = [...el('feedbackFiles').files];
      BookStore.validateFiles(files);
      if (attachments.length + files.length > 20) throw Error('Use até 20 anexos por feedback.');
      status('feedbackFormStatus', files.length ? 'Carregando e enviando anexos…' : 'Salvando…');
      el('feedbackDialog').setAttribute('aria-busy', 'true');
      const data = {
        assunto: el('feedbackSubject').value.trim(),
        hotel: el('feedbackHotel').value,
        apartamento: el('feedbackApartment').value,
        grau: el('feedbackGrade').value,
        observacoes: el('feedbackNotes').value,
        anexos: [...attachments, ...(await Promise.all(files.map(readFile)))],
        // Categoria e Origem (migração 46) ficam como estão no quadro.
        ...(editing.data?.categoria ? { categoria: editing.data.categoria } : {}),
        ...(editing.data?.origem ? { origem: editing.data.origem } : {}),
      };
      await request('/api/feedbacks', { id: editing.id, version: Number(editing.version), data });
      saved = true;
      if (el('feedbackCreateService').checked)
        await request('/api/feedbacks/service', {
          id: editing.id,
          version: Number(editing.version) + 1,
          recordId: String(BookStore.id()),
        });
      el('feedbackDialog').close();
      loadFeedbacks();
      status('feedbackStatus', 'Feedback salvo.');
    } catch (error) {
      if (saved) {
        el('feedbackDialog').close();
        loadFeedbacks();
        status(
          'feedbackStatus',
          'Feedback salvo. O card de serviço não foi confirmado: ' +
            error.message +
            ' Confira a lista antes de tentar novamente.',
        );
      } else status('feedbackFormStatus', error.message);
    } finally {
      saving = false;
      buttons.forEach((b) => (b.disabled = false));
      el('feedbackFiles').disabled = false;
      el('feedbackDialog').removeAttribute('aria-busy');
    }
  }
  // Avaliações (A1 a A3), iguais ao protótipo: Mural da equipe (mais recentes primeiro) e Planos de
  // desenvolvimento. Os planos são os registros do processo "desempenho" (Funcionário, Plano, Fim).
  const initials = (name) => {
    const words = String(name || '?')
      .trim()
      .split(/\s+/);
    return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
  };
  const when = (value) => {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    const day = (d) =>
      new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
    const today = day(new Date()),
      yesterday = day(new Date(Date.now() - 86400000)),
      target = day(date);
    if (target === today)
      return date.toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'America/Sao_Paulo',
      });
    if (target === yesterday) return 'ontem';
    return target.slice(8, 10) + '/' + target.slice(5, 7);
  };
  const MONTHS = [
    'Jan',
    'Fev',
    'Mar',
    'Abr',
    'Mai',
    'Jun',
    'Jul',
    'Ago',
    'Set',
    'Out',
    'Nov',
    'Dez',
  ];
  const monthYear = (value) =>
    /^\d{4}-\d{2}/.test(String(value || ''))
      ? MONTHS[Number(value.slice(5, 7)) - 1] + '/' + value.slice(0, 4)
      : 'Sem prazo';
  let plansLoadedAt = 0;
  async function loadPlans(force = false) {
    const area = el('evaluationPlanRows');
    if (!area || (!force && Date.now() - plansLoadedAt < 60000)) return;
    plansLoadedAt = Date.now();
    try {
      const page = await request(
        '/api/processes?kind=desempenho&offset=0&filters=' + encodeURIComponent('{}'),
      );
      const rows = [...(page?.rows || [])].sort(
        (x, y) =>
          (x.phase === 'Concluído') - (y.phase === 'Concluído') ||
          String(x.data?.fim || '9999').localeCompare(String(y.data?.fim || '9999')),
      );
      area.replaceChildren(
        ...rows.map((plan) => {
          const row = document.createElement('div');
          row.className = 'pn-rw';
          const text = document.createElement('div');
          text.className = 't';
          const who = memberName(plan.data?.funcionario);
          text.append(
            Object.assign(document.createElement('b'), {
              textContent: who || plan.data?.titulo || 'Plano da equipe',
            }),
            Object.assign(document.createElement('small'), {
              textContent:
                String(plan.data?.plano || plan.data?.melhorias || plan.data?.titulo || '')
                  .split('\n')[0]
                  .slice(0, 160) || plan.phase,
            }),
          );
          const due = document.createElement('span');
          due.className = 'pn-lb ' + (plan.phase === 'Concluído' ? 'gray' : 'blue');
          due.textContent = plan.phase === 'Concluído' ? 'Concluído' : monthYear(plan.data?.fim);
          row.append(text, due);
          return row;
        }),
      );
      if (!rows.length) area.textContent = 'Nenhum plano de desenvolvimento registrado.';
    } catch (error) {
      plansLoadedAt = 0;
      area.textContent = error.message;
    }
  }
  let members = [];
  const memberName = (id) => members.find((m) => m.id === id)?.nome || '';
  async function loadEvaluations(more = false) {
    if (teamBusy || !BookWorkspace.can('avaliacoes')) return;
    teamBusy = true;
    try {
      const area = el('evaluationThread');
      const rows = await request(
        '/api/evaluations' +
          (more && older
            ? '?before=' + encodeURIComponent(older.time) + '&beforeId=' + older.id
            : ''),
      );
      const page = rows.slice(0, 50);
      team = more ? [...team, ...page] : page;
      older = page.length ? { time: page.at(-1).created_at, id: page.at(-1).id } : null;
      el('evaluationMore').hidden = rows.length <= 50;
      area.replaceChildren(
        ...team.map((m) => {
          const row = document.createElement('div');
          row.className = 'pn-rw' + (m.author_id === user.id ? ' pn-mine' : '');
          const av = Object.assign(document.createElement('span'), {
            className: 'pn-av',
            textContent: initials(m.author_name),
          });
          av.setAttribute('aria-hidden', 'true');
          const text = document.createElement('div');
          text.className = 't';
          text.append(
            Object.assign(document.createElement('b'), {
              textContent: m.author_name + (m.target_name ? ' · Sobre ' + m.target_name : ''),
            }),
            Object.assign(document.createElement('small'), { textContent: m.body }),
          );
          const time = Object.assign(document.createElement('small'), {
            textContent: when(m.created_at),
          });
          time.title = new Date(m.created_at).toLocaleString('pt-BR');
          row.append(av, text, time);
          return row;
        }),
      );
      if (!team.length) area.textContent = 'Comece a conversa com a equipe.';
      status('evaluationStatus', '');
      if (!more) loadPlans();
    } catch (error) {
      status('evaluationStatus', error.message);
    } finally {
      teamBusy = false;
    }
  }
  async function loadReminders() {
    reminders = await request('/api/workspace/reminders');
    if (selectedNote) renderReminder();
  }
  function renderReminder() {
    const r = reminders.find((item) => item.note_id === selectedNote?.id);
    el('noteReminder').hidden = !selectedNote?.version;
    el('reminderEnabled').checked = !!r?.enabled;
    el('reminderRepeat').value = r?.repeat || 'once';
    const date = r ? new Date(r.due_at) : new Date(Date.now() + 3600000);
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    el('reminderDate').value = local.toISOString().slice(0, 16);
    status(
      'reminderStatus',
      r?.last_delivered_at
        ? 'Último aviso: ' + new Date(r.last_delivered_at).toLocaleString('pt-BR')
        : '',
    );
  }
  function noteSelected(note) {
    selectedNote = note;
    if (el('noteReminder'))
      loadReminders().catch((error) => status('reminderStatus', error.message));
  }
  async function openReminderNote(id) {
    await BookWorkspace.openNotes();
    const button = [...document.querySelectorAll('#notesList button')].find(
      (b) => b.dataset.noteId === id,
    );
    button?.click();
  }
  function init(profile) {
    user = profile;
    for (const [name, title] of [
      ['feedbacks', 'Feedbacks'],
      ['avaliacoes', 'Avaliações'],
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'aba';
      button.id = 'aba' + name[0].toUpperCase() + name.slice(1);
      button.textContent = title;
      button.hidden = !BookWorkspace.can(name);
      button.onclick = () => mostrarAba(name);
      document.querySelector('nav').append(button);
    }
    const feedback = document.createElement('section');
    feedback.id = 'visaoFeedbacks';
    feedback.hidden = true;
    feedback.innerHTML = '<p id="feedbackStatus" class="kb-notice" role="status"></p>';
    document.querySelector('main').append(feedback);
    const modal = document.createElement('dialog');
    modal.id = 'feedbackDialog';
    modal.className = 'collaboration-dialog';
    modal.innerHTML =
      '<div class="titulo-secao"><h2 id="feedbackDialogTitle">Novo feedback</h2><button type="button" id="feedbackClose" class="botao-secundario">Fechar</button></div><form id="feedbackForm"><label>Assunto<input id="feedbackSubject" maxlength="120" required></label><div class="collaboration-fields"><label>Condomínio<select id="feedbackHotel" required><option value="">Selecione</option></select></label><label>Apartamento<select id="feedbackApartment" required disabled></select></label></div><label>Grau<select id="feedbackGrade"><option>Crítico</option><option selected>Razoável</option><option>Irrelevante</option></select></label><label>Observações<textarea id="feedbackNotes" maxlength="8000" rows="4"></textarea></label><div id="feedbackExisting"></div><label>Anexos<input id="feedbackFiles" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,application/pdf" multiple></label><label class="collaboration-check"><input id="feedbackCreateService" type="checkbox"> Criar também um card de serviço</label><button class="acao-principal" type="submit">Salvar feedback</button><p id="feedbackFormStatus" role="status"></p></form>';
    modal.setAttribute('aria-labelledby', 'feedbackDialogTitle');
    document.body.append(modal);
    for (const hotel of BookCatalog.hotels) el('feedbackHotel').append(new Option(hotel, hotel));
    el('feedbackHotel').onchange = () => fillApartments();
    el('feedbackClose').onclick = () => {
      if (!saving) modal.close();
    };
    modal.addEventListener('cancel', (event) => {
      if (saving) event.preventDefault();
    });
    el('feedbackForm').onsubmit = saveFeedback;
    BookStore.setupAttachments();
    const evaluation = document.createElement('section');
    evaluation.id = 'visaoAvaliacoes';
    evaluation.hidden = true;
    evaluation.innerHTML =
      '<div class="pn-grid2"><section class="pn-panel" aria-labelledby="evaluationMural"><h2 id="evaluationMural">Mural da equipe</h2><div id="evaluationThread" class="pn-rows" aria-live="polite"></div><button id="evaluationMore" type="button" class="gx-btn" hidden>Mensagens anteriores</button><p id="evaluationStatus" class="eq-status" role="status"></p><form id="evaluationForm" class="pn-compose"><label class="kb-sr" for="evaluationTarget">Sobre</label><select id="evaluationTarget" title="Sobre quem é a mensagem"><option value="">Para a equipe</option></select><label class="kb-sr" for="evaluationBody">Mensagem</label><textarea id="evaluationBody" maxlength="2000" rows="1" required placeholder="Escrever para a equipe"></textarea><button id="evaluationSend" type="submit" class="pn-send" aria-label="Publicar" title="Publicar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12 20 4l-6 16-3-7-7-1Z"/><path d="m11 13 9-9"/></svg></button></form></section><section class="pn-panel" id="evaluationPlans" aria-labelledby="evaluationPlansTitle"><h2 id="evaluationPlansTitle">Planos de desenvolvimento</h2><div id="evaluationPlanRows" class="pn-rows">Carregando…</div></section></div>';
    document.querySelector('main').append(evaluation);
    el('evaluationMore').onclick = () => loadEvaluations(true);
    // O quadro completo dos planos (routine.js, ".routine-team-plans") fica dentro do painel de planos.
    new MutationObserver((_, observer) => {
      const manage = evaluation.querySelector(':scope > .routine-team-plans');
      if (!manage) return;
      el('evaluationPlans').append(manage);
      manage.addEventListener('toggle', () => {
        if (!manage.open) loadPlans(true);
      });
      observer.disconnect();
    }).observe(evaluation, { childList: true });
    const early = evaluation.querySelector(':scope > .routine-team-plans');
    if (early) el('evaluationPlans').append(early);
    if (BookWorkspace.can('avaliacoes'))
      request('/api/users')
        .then((rows) => {
          members = rows;
          for (const member of rows.filter((r) => r.funcao === 'adm'))
            el('evaluationTarget').append(new Option(member.nome, member.id));
          if (el('evaluationPlanRows')?.children.length) loadPlans(true);
        })
        .catch((error) => status('evaluationStatus', error.message));
    let messageId = null;
    el('evaluationForm').onsubmit = async (event) => {
      event.preventDefault();
      if (saving) return;
      saving = true;
      el('evaluationSend').disabled = true;
      messageId ??= crypto.randomUUID();
      try {
        await request('/api/evaluations', {
          id: messageId,
          body: el('evaluationBody').value.trim(),
          target: el('evaluationTarget').value || null,
        });
        messageId = null;
        el('evaluationBody').value = '';
        await loadEvaluations();
        el('evaluationThread').scrollTop = 0;
      } catch (error) {
        status('evaluationStatus', error.message);
      } finally {
        saving = false;
        el('evaluationSend').disabled = false;
      }
    };
    el('evaluationBody').oninput = () => {
      messageId = null;
    };
    el('evaluationBody').onkeydown = (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        el('evaluationForm').requestSubmit();
      }
    };
    el('evaluationTarget').onchange = () => {
      messageId = null;
    };
    const reminder = document.createElement('fieldset');
    reminder.id = 'noteReminder';
    reminder.hidden = true;
    reminder.innerHTML =
      '<legend>Lembrete</legend><label class="collaboration-check"><input id="reminderEnabled" type="checkbox"> Ativar lembrete desta nota</label><label>Data e hora<input id="reminderDate" type="datetime-local"></label><label>Repetir<select id="reminderRepeat"><option value="once">Uma vez</option><option value="daily">Todos os dias</option></select></label><button id="reminderSave" type="button" class="botao-secundario">Salvar lembrete</button><p class="workspace-hint">Horário deste dispositivo. A repetição diária usa o horário de São Paulo. Avisos com o site aberto; vencidos aparecem no próximo acesso.</p><p id="reminderStatus" role="status"></p>';
    el('notesForm').after(reminder);
    el('reminderSave').onclick = async () => {
      if (saving || !selectedNote?.version) return;
      saving = true;
      el('reminderSave').disabled = true;
      try {
        const date = new Date(el('reminderDate').value);
        if (!Number.isFinite(date.getTime())) throw Error('Informe data e hora.');
        const current = reminders.find((r) => r.note_id === selectedNote.id);
        await request('/api/workspace/reminders', {
          id: selectedNote.id,
          version: Number(current?.version || 0),
          due: date.toISOString(),
          repeat: el('reminderRepeat').value,
          enabled: el('reminderEnabled').checked,
        });
        await loadReminders();
        status('reminderStatus', 'Lembrete salvo.');
        BookNotifications.refresh();
      } catch (error) {
        status('reminderStatus', error.message);
        await loadReminders().catch(() => {});
      } finally {
        saving = false;
        el('reminderSave').disabled = false;
      }
    };
    setInterval(() => {
      const thread = el('evaluationThread');
      if (
        !document.hidden &&
        !el('visaoAvaliacoes').hidden &&
        team.length <= 50 &&
        thread.scrollTop < 60
      )
        loadEvaluations();
      if (!document.hidden && user.mestre && !el('visaoSuporte').hidden) BookWorkspace.loadMaster();
    }, 15000);
  }
  // Janela de editar o feedback (assunto, observações e anexos), aberta pelo card do quadro.
  const editFeedback = (row) =>
    openFeedback({
      id: row.id,
      version: row.version,
      hotel: row.hotel,
      service_id: row.serviceId,
      data: row.data,
    });
  return { init, loadFeedbacks, editFeedback, loadEvaluations, noteSelected, openReminderNote };
})();
