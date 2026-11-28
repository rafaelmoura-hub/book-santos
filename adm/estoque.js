/* Pacote P6 (Bases): Estoque no padrão do protótipo (decisão R17). Tabela Material, Quantidade,
   Mínimo, Preço e Situação; "Repor" quando a quantidade é menor ou igual ao mínimo (regra atual
   do banco, migração 20: sem mínimo conta como zero). "+ Material" abre o formulário e clicar na
   linha abre a leitura com Editar. Sem "+ Coluna": colunas extras que já existam continuam
   gravadas e aparecem na leitura e no Editar. Os dados seguem no registro estoqueBookSantos. */
const CHAVE_ESTOQUE = 'estoqueBookSantos';
const lerEstoque = () => {
  try {
    const dados = JSON.parse(BookStore.getItem(CHAVE_ESTOQUE) || 'null');
    return dados && Array.isArray(dados.itens) ? dados : { colunas: [], itens: [] };
  } catch {
    return { colunas: [], itens: [] };
  }
};
async function salvarEstoque(dados) {
  await BookStore.setItem(CHAVE_ESTOQUE, JSON.stringify(dados));
}
const estoqueNumero = (valor) =>
  valor == null || valor === '' || !Number.isFinite(Number(valor))
    ? null
    : Number(valor).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const estoqueRepor = (item) => Number(item.quantidade) <= Number(item.minimo ?? 0);
const estoquePreco = (valor) => {
  try {
    return BookMoney.format(valor ?? 0);
  } catch {
    return BookMoney.format(0);
  }
};
function estoqueSituacao(item) {
  return estoqueRepor(item) ? BookBases.lb('Repor', 'red') : BookBases.lb('OK', 'green');
}
let estoqueNovoId = '';
function mostrarEstoque() {
  const host = document.getElementById('estoqueTabela');
  if (!host) return;
  const B = BookBases,
    botao = document.getElementById('estoqueNovo');
  if (botao && !botao.dataset.pronto) {
    botao.dataset.pronto = 'true';
    botao.innerHTML = B.icon('plus') + '<span class="bs-rot">Material</span>';
    botao.setAttribute('aria-label', 'Novo material');
    botao.onclick = () => adicionarLinhaEstoque();
  }
  if (botao) botao.hidden = !B.can('estoque');
  const dados = lerEstoque();
  if (!dados.itens.length) {
    host.innerHTML =
      '<p class="bs-vazio">Nenhum material cadastrado. Use + Material para começar.</p>';
    return;
  }
  const tabela = B.table(
    host,
    [['Material'], ['Quantidade', 'n'], ['Mínimo', 'n'], ['Preço', 'n'], ['Situação']],
    dados.itens.map((item) => ({
      key: item.id,
      data: item,
      cells: [
        B.esc(item.nome || 'Material sem nome'),
        B.esc(estoqueNumero(item.quantidade) ?? '0'),
        estoqueNumero(item.minimo) == null
          ? '<span class="muted" title="Mínimo não definido">—</span>'
          : B.esc(estoqueNumero(item.minimo)),
        B.esc(estoquePreco(item.valor)),
        estoqueSituacao(item),
      ],
    })),
    (row) => abrirMaterialEstoque(row.data.id),
  );
  if (estoqueNovoId) {
    B.flash(
      [...tabela.querySelectorAll('tbody tr')].find((tr) => tr.dataset.key === estoqueNovoId),
    );
    estoqueNovoId = '';
  }
}
// Campos do formulário (criar e editar), com as colunas extras que já existam.
function camposEstoque(item = {}, colunas = []) {
  const quantidade = (valor) =>
    /^\d+([.,]\d{1,2})?$/.test(valor) ? '' : 'Use um número maior ou igual a zero';
  const preco = (valor) => {
    try {
      BookMoney.parse(precoEstoqueTexto(valor));
      return '';
    } catch {
      return 'Use um valor como 12,90';
    }
  };
  const decimal = (v) => (v == null || v === '' ? '' : String(v).replace('.', ','));
  return [
    {
      n: 'n',
      label: 'Material',
      req: true,
      full: true,
      ph: 'Ex.: Lâmpada LED 9W',
      v: item.nome || '',
      max: 160,
    },
    {
      n: 'q',
      label: 'Quantidade',
      req: true,
      im: 'decimal',
      v: decimal(item.quantidade),
      check: quantidade,
    },
    {
      n: 'm',
      label: 'Mínimo',
      req: true,
      im: 'decimal',
      v: decimal(item.minimo),
      check: quantidade,
    },
    {
      n: 'p',
      label: 'Preço',
      ph: 'R$ 0,00',
      im: 'decimal',
      v: item.valor != null && Number(item.valor) > 0 ? estoquePreco(item.valor) : '',
      check: preco,
    },
    ...colunas.map((c) => ({
      n: 'x' + c.id,
      label: c.nome,
      full: true,
      v: item.extra?.[c.id] || '',
      max: 500,
    })),
  ];
}
const precoEstoqueTexto = (valor) => {
  let texto = String(valor || '0')
    .replace(/R\$/i, '')
    .replace(/\s/g, '');
  if (texto.includes(',')) texto = texto.replace(/\./g, '');
  return texto || '0';
};
const numeroEstoque = (texto) => Number(String(texto).replace(',', '.'));
function aplicarCamposEstoque(item, v, colunas) {
  item.nome = v.n;
  item.quantidade = numeroEstoque(v.q);
  item.minimo = numeroEstoque(v.m);
  item.valor = BookMoney.parse(precoEstoqueTexto(v.p));
  for (const c of colunas) {
    item.extra ||= {};
    item.extra[c.id] = v['x' + c.id] || '';
  }
}
// Mantém o nome usado por events.js e pelo teste: "+ Material" abre o formulário.
function adicionarLinhaEstoque() {
  const B = BookBases,
    colunas = lerEstoque().colunas || [];
  B.formSheet({
    sub: 'Estoque',
    title: 'Novo material',
    submit: 'Criar material',
    fields: camposEstoque({}, colunas),
    onSubmit: async (v) => {
      const d = lerEstoque(),
        item = {
          id: String(Date.now()) + Math.random().toString(16).slice(2),
          nome: '',
          quantidade: 0,
          valor: '0.00',
          extra: {},
        };
      aplicarCamposEstoque(item, v, d.colunas || []);
      d.itens.unshift(item);
      await salvarEstoque(d);
      estoqueNovoId = item.id;
      B.closeSheet();
      mostrarEstoque();
      B.toast('Material criado');
    },
  });
}
function abrirMaterialEstoque(id) {
  const B = BookBases,
    d = lerEstoque(),
    item = d.itens.find((i) => i.id === id);
  if (!item) return;
  const extras = (d.colunas || [])
    .filter((c) => item.extra?.[c.id])
    .map((c) => [c.nome, B.esc(item.extra[c.id])]);
  const area = B.sheet({
    sub: 'Estoque',
    title: item.nome || 'Material sem nome',
    lbls: estoqueSituacao(item),
    focus: false,
    body:
      B.kv([
        ['Material', B.esc(item.nome || 'Material sem nome')],
        ['Quantidade', B.esc(estoqueNumero(item.quantidade) ?? '0')],
        ['Mínimo', B.esc(estoqueNumero(item.minimo) ?? 'Não definido')],
        ['Preço', B.esc(estoquePreco(item.valor))],
        ['Situação', estoqueSituacao(item)],
        ...extras,
      ]) + B.readActs(B.can('estoque')),
  });
  area.querySelector('[data-bs-edit]')?.addEventListener('click', () => editarMaterialEstoque(id));
}
function editarMaterialEstoque(id) {
  const B = BookBases,
    inicial = lerEstoque(),
    item = inicial.itens.find((i) => i.id === id);
  if (!item) return;
  const form = B.formSheet({
    sub: 'Estoque',
    title: item.nome || 'Material sem nome',
    submit: 'Salvar',
    extra:
      '<button type="button" class="bs-btn bs-g bs-perigo" data-bs-remove>Apagar material</button>',
    fields: camposEstoque(item, inicial.colunas || []),
    onCancel: () => abrirMaterialEstoque(id),
    onSubmit: async (v) => {
      const d = lerEstoque(),
        atual = d.itens.find((i) => i.id === id);
      if (!atual) throw new Error('Este material foi apagado por outra pessoa.');
      aplicarCamposEstoque(atual, v, d.colunas || []);
      await salvarEstoque(d);
      estoqueNovoId = id;
      mostrarEstoque();
      abrirMaterialEstoque(id);
      B.toast('Alterações salvas');
    },
  });
  form.querySelector('[data-bs-remove]').onclick = async () => {
    if (await removerLinhaEstoque(id)) {
      B.closeSheet();
      B.toast('Material apagado');
    }
  };
}
// Usado pelo painel de decisão (mínimo) e pela leitura antiga: grava um campo do material.
async function editarEstoque(id, campo, valor) {
  const d = lerEstoque(),
    item = d.itens.find((i) => i.id === id);
  if (!item) return;
  if (campo.startsWith('extra:')) {
    item.extra ||= {};
    item.extra[campo.slice(6)] = valor;
  } else if (campo === 'minimo' && valor === '') delete item.minimo;
  else
    item[campo] =
      campo === 'nome' ? valor : campo === 'valor' ? BookMoney.parse(valor) : Number(valor);
  await salvarEstoque(d);
}
// Material usado em card não sai (o banco também recusa). Devolve true quando apagou.
async function removerLinhaEstoque(id) {
  const emUso = osList().some((o) => (o.fechamento?.materiais || []).some((m) => m.id === id));
  if (emUso) {
    alert('Este material já foi usado em um card e não pode ser apagado.');
    return false;
  }
  const d = lerEstoque();
  if (!confirm('Apagar este material do estoque?')) return false;
  d.itens = d.itens.filter((i) => i.id !== id);
  await salvarEstoque(d);
  mostrarEstoque();
  return true;
}
