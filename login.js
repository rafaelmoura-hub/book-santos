// Login em duas etapas, como no protótipo: primeiro o e-mail e Continuar; depois a senha, com o
// e-mail mostrado e Trocar. O envio no fim é o mesmo POST /api/login de antes.
const loginForm = document.querySelector('.login-box form');
const emailInput = document.getElementById('login');
const passwordInput = document.getElementById('senha');
const show = (node, visible) => {
  if (node && 'hidden' in node) node.hidden = !visible;
};
function passo(step, focus = true) {
  if (!loginForm?.dataset) return;
  const senha = step === 'senha';
  loginForm.dataset.step = step;
  // O e-mail fica no formulário nas duas etapas (só some da vista), para o gerenciador de senhas.
  const emailBox = loginForm.querySelector('.lg-email');
  emailBox?.classList.toggle('lg-oculto', senha);
  emailInput.tabIndex = senha ? -1 : 0;
  if (senha) emailBox?.setAttribute('aria-hidden', 'true');
  else emailBox?.removeAttribute('aria-hidden');
  show(loginForm.querySelector('.lg-step'), senha);
  show(loginForm.querySelector('.lg-senha'), senha);
  passwordInput.required = senha;
  const shown = document.getElementById('lgEmail');
  if (shown) shown.textContent = emailInput.value.trim();
  const title = document.getElementById('lgTitulo');
  if (title) title.textContent = senha ? 'Digite sua senha' : 'Boas-vindas ao BOOK TASK';
  const submit = loginForm.querySelector('button[type="submit"]');
  if (submit) submit.textContent = senha ? 'Entrar' : 'Continuar';
  const mensagem = document.getElementById('mensagem');
  if (mensagem) mensagem.textContent = '';
  if (focus) (senha ? passwordInput : emailInput).focus();
}
async function entrar(event) {
  event.preventDefault();
  const mensagem = document.getElementById('mensagem');
  // Etapa do e-mail: confere o e-mail e mostra a senha. Se o navegador já preencheu a senha,
  // entra direto (preenchimento automático e gerenciador de senhas).
  if (loginForm?.dataset && loginForm.dataset.step !== 'senha' && !passwordInput.value) {
    if (emailInput.checkValidity && !emailInput.checkValidity()) {
      emailInput.reportValidity();
      return;
    }
    passo('senha');
    return;
  }
  const button = event.target.querySelector('button[type="submit"]');
  if (button.disabled) return;
  button.disabled = true;
  event.target.setAttribute('aria-busy', 'true');
  mensagem.textContent = '';
  try {
    const usuario = await BookAPI.request('/api/login', {
      method: 'POST',
      body: JSON.stringify({
        login: emailInput.value.trim(),
        senha: passwordInput.value,
      }),
    });
    if (usuario.mfaRequired || usuario.mfaEnrollRequired) {
      BookAccount.challenge(usuario);
      return;
    }
    // The server cookie is the session; browser storage is optional.
    try {
      localStorage.removeItem('usuariosBookSantos');
      localStorage.removeItem('usuarioLogado');
    } catch {}
    location.href = usuario.funcao === 'adm' ? '/adm/admin.html' : '/cliente/cliente.html';
  } catch (error) {
    mensagem.textContent = error.message;
  } finally {
    event.target.setAttribute('aria-busy', 'false');
    button.disabled = false;
  }
}
if (location.protocol === 'file:') {
  document.querySelector('button[type="submit"]').disabled = true;
  document.getElementById('mensagem').textContent =
    'Abra pelo servidor: execute npm.cmd start na pasta do projeto e acesse http://127.0.0.1:3000. O arquivo HTML sozinho não conecta ao sistema.';
}
const trocar = document.getElementById('trocarEmail');
if (trocar && 'onclick' in trocar) trocar.onclick = () => passo('email');
// Keep the password manager field and submission flow intact.
// O botão de mostrar senha já vem no HTML (não aparece depois da tela pronta); cria só se faltar.
let revealPassword = document.getElementById('mostrarSenha');
if (!revealPassword?.setAttribute) {
  const passwordWrap = document.createElement('div');
  passwordWrap.className = 'password-field';
  passwordInput.before(passwordWrap);
  passwordWrap.append(passwordInput);
  revealPassword = document.createElement('button');
  revealPassword.type = 'button';
  revealPassword.className = 'password-reveal';
  revealPassword.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  revealPassword.setAttribute('aria-label', 'Mostrar senha');
  revealPassword.setAttribute('aria-controls', 'senha');
  revealPassword.setAttribute('aria-pressed', 'false');
  passwordWrap.append(revealPassword);
}
revealPassword.onclick = () => {
  const show = passwordInput.type === 'password';
  passwordInput.type = show ? 'text' : 'password';
  revealPassword.title = show ? 'Ocultar senha' : 'Mostrar senha';
  revealPassword.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha');
  revealPassword.setAttribute('aria-pressed', String(show));
};

if (typeof BookAccount !== 'undefined') BookAccount.init();
