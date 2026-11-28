/* Pacote P6 (Bases): Onboarding no padrão do protótipo. Painel "Cadastrar apartamento"
   (Condomínio, Número, Bloco, Quartos, Hóspedes, Aceita pet e Fechadura eletrônica: só sim ou não,
   sem senha) e painel "Últimos cadastrados" com a data e a etiqueta Ativo. Grava pela rota
   POST /api/bases/apartments (migração 44); clicar num cadastrado abre a leitura e o Editar.
   O condomínio novo e os apartamentos em lote ficam em Condomínios ("+ Condomínio" e Editar). */
window.BookOnboarding = (() => {
  const B = window.BookBases;
  const el = (id) => document.getElementById(id);
  const LIMITE = 8;
  let novo = '';
  const campos = () => [
    {
      n: 'c',
      label: 'Condomínio',
      type: 'select',
      full: true,
      opts: window.BookCatalog?.hotels || [],
      v: el('onbForm')?.elements.c?.value || window.BookCatalog?.hotels?.[0] || '',
    },
    { n: 'n', label: 'Número', req: true, ph: 'Ex.: 1410', max: 16 },
    { n: 'b', label: 'Bloco', ph: 'Ex.: B', max: 10 },
    { n: 'q', label: 'Quartos', type: 'select', opts: ['1', '2', '3', '4'], v: '2' },
    {
      n: 'h',
      label: 'Hóspedes',
      type: 'select',
      opts: ['1', '2', '3', '4', '5', '6', '7', '8'],
      v: '4',
    },
    {
      n: 'x',
      label: 'Comodidades',
      type: 'chk',
      full: true,
      opts: [
        { n: 'pet', t: 'Aceita pet', v: true },
        { n: 'lock', t: 'Fechadura eletrônica', v: false },
      ],
    },
  ];
  function checarNumero(form) {
    return (value) => {
      const numero = value.trim().toUpperCase();
      if (!/^[A-Z0-9]{1,16}$/.test(numero)) return 'Use só letras e números';
      if (BookStore.apartments(form.elements.c.value).includes(numero))
        return 'Esse apartamento já está cadastrado';
      return '';
    };
  }
  function montar() {
    const section = el('visaoOnboarding');
    section.classList.add('bs-tela');
    section.innerHTML =
      '<div class="bs-topo"><h2>Onboarding</h2></div><div class="bs-grid2"><section class="bs-panel" aria-labelledby="onbTitulo"><h3 id="onbTitulo">Cadastrar apartamento</h3><div id="onbFormHost"></div></section><section class="bs-panel" aria-labelledby="onbUltimosTitulo"><h3 id="onbUltimosTitulo">Últimos cadastrados</h3><p id="onbStatus" class="bs-status" role="status"></p><div class="bs-rows" id="onbLista"></div></section></div>';
    formulario();
    const lista = el('onbLista');
    const abrir = (rw) =>
      rw &&
      B.openApartment(rw.dataset.hotel, rw.dataset.apt, {
        sub: 'Onboarding · Últimos cadastrados',
      });
    lista.onclick = (event) => abrir(event.target.closest('.bs-rw'));
    lista.onkeydown = (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      abrir(event.target.closest('.bs-rw'));
    };
  }
  function formulario() {
    const host = el('onbFormHost'),
      fields = campos();
    host.innerHTML = `<form class="bs-form" id="onbForm" novalidate>${fields.map(B.fieldHtml).join('')}<p class="bs-form-msg" role="alert"></p><div class="bs-f full"><button class="bs-btn bs-p bs-largo" type="submit">Cadastrar</button></div></form>`;
    const form = el('onbForm');
    fields[1].check = checarNumero(form);
    form.elements.c.addEventListener('change', () =>
      B.setErr(form.querySelector('[data-f="n"]'), ''),
    );
    B.bindForm(form, fields, async (v) => {
      let r;
      try {
        r = await BookAPI.request('/api/bases/apartments', {
          method: 'POST',
          body: JSON.stringify({
            hotel: v.c,
            apartment: v.n,
            block: v.b || null,
            bedrooms: Number(v.q),
            guests: Number(v.h),
            pet: v.pet,
            lock: v.lock,
          }),
        });
      } catch (error) {
        if (error.status === 409 || error.status === 400)
          throw Object.assign(
            new Error(error.status === 409 ? 'Esse apartamento já está cadastrado' : error.message),
            {
              field: 'n',
            },
          );
        throw error;
      }
      B.putProfile(r);
      novo = r.hotel + '/' + r.apartment;
      form.elements.n.value = '';
      form.elements.b.value = '';
      B.toast('Apartamento cadastrado');
      desenhar();
      // Atualiza Condomínios, Vistorias e Cards com o apartamento novo.
      await BookStore.refreshCatalog().catch(() => {});
    });
  }
  async function carregar(force = false) {
    if (!el('onbLista')) return;
    el('onbStatus').textContent = '';
    try {
      await B.loadProfiles(force);
    } catch (error) {
      el('onbStatus').textContent = 'Últimos cadastrados indisponíveis: ' + error.message;
    }
    desenhar();
  }
  function desenhar() {
    const lista = el('onbLista');
    if (!lista) return;
    if (B.profilesError) {
      lista.innerHTML = '';
      return;
    }
    const ativos = new Set(
      (window.BookCatalog?.hotels || []).flatMap((h) =>
        BookStore.apartments(h).map((a) => h + '/' + a),
      ),
    );
    const ultimos = (B.list() || [])
      .filter((p) => p.createdAt && ativos.has(p.hotel + '/' + p.apartment))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, LIMITE);
    if (!ultimos.length) {
      lista.innerHTML =
        '<p class="bs-rows-vazio">Nenhum apartamento cadastrado por aqui ainda.</p>';
      return;
    }
    lista.innerHTML = ultimos
      .map(
        (p) =>
          `<div class="bs-rw" role="button" tabindex="0" data-hotel="${B.esc(p.hotel)}" data-apt="${B.esc(p.apartment)}"><div class="t"><b>${B.esc(p.hotel + ' · ' + B.unitTitle(p))}</b><small>${B.esc(B.dataBR(p.createdAt, { curta: true }))}</small></div>${B.lb('Ativo', 'green')}</div>`,
      )
      .join('');
    // O apartamento novo só entra na lista depois que o catálogo atualiza; destaca nessa hora.
    const linha = novo
      ? [...lista.querySelectorAll('.bs-rw')].find(
          (rw) => rw.dataset.hotel + '/' + rw.dataset.apt === novo,
        )
      : null;
    if (linha) {
      B.flash(linha);
      novo = '';
    }
  }
  function init() {
    if (!el('visaoOnboarding')) return;
    montar();
    window.addEventListener('book:catalog', () => {
      const form = el('onbForm');
      const atual = form?.elements.c.value;
      const select = form?.elements.c;
      if (select) {
        select.replaceChildren(...(window.BookCatalog?.hotels || []).map((h) => new Option(h, h)));
        if ((window.BookCatalog?.hotels || []).includes(atual)) select.value = atual;
      }
      desenhar();
    });
    window.addEventListener('book:bases', desenhar);
    // admin.js não chama nada ao abrir o Onboarding: carrega quando a seção aparece.
    const section = el('visaoOnboarding');
    new MutationObserver(() => {
      if (!section.hidden) carregar();
    }).observe(section, { attributes: true, attributeFilter: ['hidden'] });
    if (!section.hidden) carregar();
  }
  return { init, carregar };
})();
