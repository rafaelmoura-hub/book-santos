async function entrar(event) {
  event.preventDefault();
  const mensagem = document.getElementById('mensagem');
  const button = event.target.querySelector('button[type="submit"]');
  if (button.disabled) return;
  button.disabled = true;
  event.target.setAttribute('aria-busy', 'true');
  mensagem.textContent = '';
  try {
    const usuario = await BookAPI.request('/api/login', {
      method: 'POST',
      body: JSON.stringify({
        login: document.getElementById('login').value.trim(),
        senha: document.getElementById('senha').value,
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
// Keep the password manager field and submission flow intact.
// O botão de mostrar senha já vem no HTML (não aparece depois da tela pronta); cria só se faltar.
const passwordInput = document.getElementById('senha');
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
