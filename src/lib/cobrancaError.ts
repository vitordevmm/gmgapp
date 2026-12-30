import type { EmpresaRow, VeiculoRow } from '../types/database';

// Mensagens públicas. Nunca repassar details, hint, SQL ou respostas HTTP ao operador.
const review = 'Volte à cobrança e confira os dados antes de salvar.';
const support = 'Copie o diagnóstico e envie à manutenção.';
const uncertain = 'Confira o histórico antes de tentar novamente para evitar uma cobrança duplicada.';

const rules: [RegExp, string, string, string][] = [
  [/^Placa inválida/i, 'PLACA-02', 'Placa inválida', 'Confira as placas da planilha. Use de 5 a 8 letras, números ou hífens.'],
  [/^Nome da Ipiranga sem vínculo/i, 'EMPRESA-01', 'Nome da Ipiranga sem vínculo único', 'Confira se o nome da planilha consta nos apelidos de uma única empresa do posto.'],
  [/^Empresa não encontrada/i, 'EMPRESA-02', 'Empresa não encontrada', 'Atualize o cadastro e selecione a empresa novamente.'],
  [/^(Posto inválido|Empresa não pertence|Abastecimento pertence)/i, 'POSTO-01', 'Posto incompatível', 'Confira o posto selecionado, a empresa e o posto da planilha.'],
  [/^Volume (inválido|deve)/i, 'LITROS-01', 'Volume inválido', 'Confira cada abastecimento. Informe até 100.000 L, acima de zero e com no máximo duas casas decimais.'],
  [/^Preço inválido/i, 'PRECO-01', 'Preço por litro inválido', 'Confira os preços dos combustíveis. Use valores positivos com até duas casas decimais.'],
  [/^Data\/hora do abastecimento/i, 'DATA-01', 'Data ou hora inválida', 'Confira as datas da planilha no formato DD/MM/AAAA HH:MM.'],
  [/^Data ou modo de crédito/i, 'CREDITO-01', 'Data ou opção de crédito inválida', review],
  [/^(Lista de abastecimentos|Abastecimento incompleto)/i, 'ITEM-01', 'Abastecimentos incompletos ou inválidos', review],
  [/^Chave já usada/i, 'CHAVE-01', 'Tentativa vinculada a outra cobrança', uncertain],
  [/^Chave da operação/i, 'CHAVE-02', 'Identificador da operação inválido', support],
  [/^(Acesso não autorizado|JWT expired)/i, 'ACESSO-01', 'Sessão inválida ou expirada', 'Entre novamente no sistema.'],
];

const database: Record<string, [string, string, string]> = {
  '23505': ['DUPLICADO-01', 'Registro duplicado', 'Confira as cobranças existentes e os cadastros das placas.'],
  '23503': ['VINCULO-01', 'Cadastro vinculado não encontrado', review],
  '23502': ['CAMPO-01', 'Campo obrigatório sem valor', support],
  '23514': ['REGRA-01', 'Uma regra do banco impediu a gravação', support],
  '22003': ['LIMITE-01', 'Valor acima do limite do banco', review],
  '42501': ['ACESSO-02', 'Sem permissão para gravar', 'Confirme seu acesso com o administrador.'],
  PGRST301: ['ACESSO-01', 'Sessão inválida ou expirada', 'Entre novamente no sistema.'],
  PGRST202: ['BANCO-01', 'Função de cobrança indisponível', support],
  '57014': ['TEMPO-01', 'Operação interrompida pelo banco', uncertain],
};

type ChargeDirectory = {
  destinationId: string;
  companies: Pick<EmpresaRow, 'id' | 'nome'>[];
  vehicles: Pick<VeiculoRow, 'placa' | 'empresa_id'>[];
};

export function describeChargeError(cause: unknown, directory?: ChargeDirectory) {
  const error = cause as { code?: unknown; message?: unknown };
  const message = typeof error?.message === 'string' ? error.message.trim() : '';
  const code = typeof error?.code === 'string' && /^(?:[A-Z0-9]{5}|PGRST\d{3})$/.test(error.code) ? error.code : '';
  const issue = (id: string, title: string, action: string) => ({
    id: 'COB-' + id, title, action, code, time: new Date().toISOString(),
  });
  const plate = /^Placa já vinculada a outra empresa:\s*([A-Z0-9-]{5,8})$/i.exec(message);
  if (plate) {
    const number = plate[1].toUpperCase();
    const ids = new Set(directory?.vehicles
      .filter(v => v.empresa_id !== directory.destinationId && v.placa?.trim().toUpperCase() === number)
      .map(v => v.empresa_id));
    const owners = directory?.companies.filter(c => ids.has(c.id)).map(c => c.nome.trim()).filter(Boolean) ?? [];
    const target = owners.length === 1 ? `à empresa ${owners[0]}`
      : owners.length > 1 ? `às empresas ${owners.join(', ')}` : 'a outra empresa';
    return issue('PLACA-01', `Placa ${number} já vinculada ${target}`,
      owners.length ? 'Confira a empresa de destino e o cadastro dessa placa antes de salvar.'
        : 'O nome da empresa não está disponível. Consulte o cadastro de veículos pela placa.');
  }
  for (const [pattern, id, title, action] of rules) {
    if (pattern.test(message)) return issue(id, title, action);
  }
  if (/failed to fetch|networkerror|load failed|timeout|timed out|aborterror/i.test(message)) {
    return issue('REDE-01', 'Falha de comunicação com o servidor', uncertain);
  }
  if (database[code]) return issue(...database[code]);
  return issue('CONFIRMACAO-01', 'Gravação não confirmada', uncertain + ' ' + support);
}
