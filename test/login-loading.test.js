const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');

for (const fail of [false, true])
  test(`login encerra carregamento após ${fail ? 'erro' : 'sucesso'}`, async () => {
    const classes = new Set(),
      button = { disabled: false },
      attributes = {},
      message = {};
    let settle,
      requests = 0;
    const request = new Promise((resolve, reject) => {
      settle = () => (fail ? reject(Error('Login inválido')) : resolve({ funcao: 'adm' }));
    });
    const logo = { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } };
    const location = { protocol: 'http:' },
      created = [],
      password = { type: 'password', value: 'secret', before() {} };
    const element = () => {
      const e = { append() {}, setAttribute() {} };
      created.push(e);
      return e;
    };
    const context = {
      location,
      localStorage: { removeItem() {} },
      BookAPI: {
        request() {
          requests++;
          return request;
        },
      },
      document: {
        createElement: element,
        getElementById: (id) =>
          id === 'mensagem' ? message : id === 'senha' ? password : { value: 'teste' },
        querySelector: () => logo,
      },
    };
    vm.runInNewContext(readFileSync('login.js', 'utf8'), context);
    created[1].onclick();
    assert.equal(password.type, 'text');
    assert.equal(password.value, 'secret');
    created[1].onclick();
    assert.equal(password.type, 'password');
    const event = {
      preventDefault() {},
      target: {
        querySelector: (selector) => {
          assert.equal(selector, 'button[type="submit"]');
          return button;
        },
        setAttribute(k, v) {
          attributes[k] = v;
        },
      },
    };
    const pending = context.entrar(event);
    // A logo não gira mais ao entrar: o botão desabilitado já indica o carregamento.
    assert.equal(classes.has('login-loading'), false);
    assert.equal(button.disabled, true);
    assert.equal(attributes['aria-busy'], 'true');
    await context.entrar(event);
    assert.equal(requests, 1);
    settle();
    await pending;
    assert.equal(classes.has('login-loading'), false);
    assert.equal(button.disabled, false);
    assert.equal(attributes['aria-busy'], 'false');
    if (fail) assert.equal(message.textContent, 'Login inválido');
    else assert.equal(location.href, '/adm/admin.html');
  });

test('login em duas etapas: e-mail e Continuar, depois a senha com Trocar e o mesmo POST', async () => {
  const node = (extra = {}) => ({
    hidden: false,
    textContent: '',
    tabIndex: 0,
    attrs: {},
    classes: new Set(),
    classList: {
      toggle(c, on) {
        this.owner.classes[on ? 'add' : 'delete'](c);
      },
      add() {},
      remove() {},
    },
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
    removeAttribute(k) {
      delete this.attrs[k];
    },
    focus() {
      focused = this;
    },
    ...extra,
  });
  let focused = null;
  const make = (extra) => {
    const n = node(extra);
    n.classList.owner = n;
    return n;
  };
  const emailBox = make(),
    step = make({ hidden: true }),
    senhaBox = make({ hidden: true }),
    submit = make({ disabled: false, textContent: 'Continuar' });
  const form = make({
    dataset: { step: 'email' },
    querySelector: (s) =>
      ({
        '.lg-email': emailBox,
        '.lg-step': step,
        '.lg-senha': senhaBox,
        'button[type="submit"]': submit,
      })[s],
  });
  const ids = {
    login: make({ value: ' pessoa@example.com ', checkValidity: () => true }),
    senha: make({ value: '', type: 'password', required: false }),
    mensagem: make(),
    lgEmail: make(),
    lgTitulo: make({ textContent: 'Boas-vindas ao BOOK TASK' }),
    trocarEmail: make({ onclick: null }),
    mostrarSenha: make({ onclick: null }),
  };
  const bodies = [];
  const location = { protocol: 'http:' };
  const context = {
    location,
    localStorage: { removeItem() {} },
    BookAPI: {
      request: async (url, opts) => {
        bodies.push([url, JSON.parse(opts.body)]);
        return { funcao: 'cliente' };
      },
    },
    document: {
      createElement: () => make(),
      getElementById: (id) => ids[id],
      querySelector: (s) => (s === '.login-box form' ? form : submit),
    },
  };
  vm.runInNewContext(readFileSync('login.js', 'utf8'), context);
  const event = {
    preventDefault() {},
    target: { querySelector: () => submit, setAttribute() {} },
  };
  // Etapa 1: Continuar só mostra a senha, sem chamar o servidor.
  await context.entrar(event);
  assert.equal(bodies.length, 0);
  assert.equal(form.dataset.step, 'senha');
  assert.equal(step.hidden, false);
  assert.equal(senhaBox.hidden, false);
  assert.equal(ids.senha.required, true);
  assert.equal(ids.lgEmail.textContent, 'pessoa@example.com');
  assert.equal(ids.lgTitulo.textContent, 'Digite sua senha');
  assert.equal(submit.textContent, 'Entrar');
  assert.equal(focused, ids.senha);
  // O e-mail continua no formulário (para o gerenciador de senhas), só fora da vista.
  assert.ok(emailBox.classes.has('lg-oculto'));
  assert.equal(ids.login.tabIndex, -1);
  // Trocar volta para o e-mail.
  ids.trocarEmail.onclick();
  assert.equal(form.dataset.step, 'email');
  assert.equal(step.hidden, true);
  assert.equal(emailBox.classes.has('lg-oculto'), false);
  assert.equal(submit.textContent, 'Continuar');
  assert.equal(focused, ids.login);
  // De novo: Continuar, senha e Entrar fazem o mesmo POST /api/login.
  await context.entrar(event);
  ids.senha.value = 'segredo';
  await context.entrar(event);
  assert.deepEqual(bodies, [['/api/login', { login: 'pessoa@example.com', senha: 'segredo' }]]);
  assert.equal(location.href, '/cliente/cliente.html');
});
