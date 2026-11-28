// Tipos de serviço do BOOK TASK (decisões 4B e 1A de 28/11/2026) e mapeamento dos tipos do Pipefy.
// Mesma regra da função SQL public.book_service_type_from_pipefy (migração 32); os testes conferem os dois.
const SERVICE_TYPES = Object.freeze([
  { code: 'manutencao_interna', name: 'Manutenção interna' },
  { code: 'patrimonio', name: 'Patrimônio' },
  { code: 'ar_condicionado', name: 'Ar-condicionado' },
  { code: 'eletrica', name: 'Elétrica' },
  { code: 'hidraulica', name: 'Hidráulica' },
  { code: 'marcenaria', name: 'Marcenaria' },
  { code: 'persianas_cortinas', name: 'Persianas e cortinas' },
  { code: 'tv_internet', name: 'TV e internet' },
  { code: 'outros', name: 'Outros' },
]);

// Nomes como aparecem no Pipefy. Os que não estão aqui vão para Outros.
// "Aquecedores" fica em Outros até confirmação (decisão provisória de 28/11/2026).
const PIPEFY_SERVICE_TYPES = Object.freeze({
  'Manutencista Interno': 'manutencao_interna',
  Patrimônio: 'patrimonio',
  'Ar Condicionado': 'ar_condicionado',
  'Técnico de refrigeração': 'ar_condicionado',
  Elétrica: 'eletrica',
  Eletricista: 'eletrica',
  Resistência: 'eletrica',
  Hidraulica: 'hidraulica',
  Encanador: 'hidraulica',
  Sifão: 'hidraulica',
  Desentupidora: 'hidraulica',
  Marceneiro: 'marcenaria',
  'Persianas e Cortinas': 'persianas_cortinas',
  'Técnico tv a cabo e internet': 'tv_internet',
});

const ACCENTS = 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ';
const PLAIN = 'aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn';

function serviceTypeKey(value) {
  const translated = [...String(value ?? '')]
    .map((char) => {
      const index = ACCENTS.indexOf(char);
      return index < 0 ? char : PLAIN[index];
    })
    .join('');
  const key = translated
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return key || null;
}

const BY_KEY = new Map(
  Object.entries(PIPEFY_SERVICE_TYPES).map(([name, code]) => [serviceTypeKey(name), code]),
);

// Devolve { tipoServico, tipoServicoOriginal } para gravar no card; vazio devolve nulos.
function serviceTypeFromPipefy(original) {
  const key = serviceTypeKey(original);
  if (!key) return { tipoServico: null, tipoServicoOriginal: null };
  return {
    tipoServico: BY_KEY.get(key) || 'outros',
    tipoServicoOriginal: String(original).trim().slice(0, 200),
  };
}

module.exports = { SERVICE_TYPES, PIPEFY_SERVICE_TYPES, serviceTypeKey, serviceTypeFromPipefy };
