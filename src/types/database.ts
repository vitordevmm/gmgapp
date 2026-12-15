export type PostoName = 'Tupaciguara' | 'Rio Verde';

export type NavSectionId =
  | 'dashboard'
  | 'clientes-veiculos'
  | 'estoque'
  | 'pagamento-gmg'
  | 'cheques-gmg'
  | 'nova-cobranca'
  | 'livro-caixa'
  | 'historico'
  | 'analytics';

export interface EmpresaRow {
  id: string;
  nome: string;
  contato_whatsapp: string | null;
  cnpj: string | null;
  created_at?: string | null;
  credito: number | null;
  debito: number | null;
  credito_litros_s10: number | null;
  credito_litros_s500: number | null;
  credito_litros_arla: number | null;
  data_ultima_cobranca: string | null;
  posto: string | null;
  apelidos: string | null;
}

export interface VeiculoRow {
  id: string;
  placa: string;
  modelo: string;
  empresa_id: string;
  credito: number | null;
  debito: number | null;
  debito_litros_s10: number | null;
  debito_litros_s500: number | null;
  debito_litros_arla: number | null;
}

export interface CobrancaItemJson {
  excluido?: boolean;
  placa?: string;
  litros?: number;
  empresa?: string;
  data_hora?: string;
  frentista?: string;
  veiculo_id?: string | null;
  tipo_combustivel?: string;
  valor_pago_item?: number;
  valor_liquido_item?: number;
  preco_unitario?: number;
  valor_bruto_item?: number;
  litros_credito_usados?: number;
  valor_credito_litros?: number;
  valor_credito_placa?: number;
  valor_credito_reais?: number;
  credito_modo?: string;
}

export interface CobrancaRow {
  excluida?: boolean;
  id: string;
  empresa_id: string;
  veiculo_id: string | null;
  data_cobranca: string;
  litros_s10: number | null;
  litros_s500: number | null;
  litros_arla: number | null;
  preco_s10: number | null;
  preco_s500: number | null;
  preco_arla: number | null;
  valor_total: number;
  valor_liquido: number;
  valor_pago: number | null;
  status: 'Pendente' | 'Pago';
  data_pagamento: string | null;
  url_comprovante: string | null;
  created_at?: string | null;
  itens_json: CobrancaItemJson[] | null;
  credito_reais_usado: number | null;
  credito_placa_usado: number | null;
  litros_s10_credito_usado: number | null;
  litros_s500_credito_usado: number | null;
  litros_arla_credito_usado: number | null;
}

export interface PagamentoRow {
  id: string;
  empresa_id: string;
  valor: number;
  data_pagamento: string;
  url_comprovante: string | null;
  created_at?: string | null;
  metodo_pagamento: string | null;
  cheque_numero: string | null;
  cheque_status: string | null;
  cheque_data_bom_para: string | null;
  cheque_data_deposito: string | null;
  cheque_url_comprovante: string | null;
  cheque_observacao: string | null;
}

export interface CobrancaSummaryRow {
  excluida?: boolean;
  id: string;
  empresa_id: string;
  data_cobranca: string;
  valor_total: number;
  valor_liquido: number;
  status: 'Pendente' | 'Pago';
}

export interface PagamentoSummaryRow {
  id: string;
  empresa_id: string;
  valor: number;
  data_pagamento: string;
  metodo_pagamento: string | null;
}

export interface MonthlyChartPoint {
  monthKey: string; // YYYY-MM
  label: string;    // e.g. Jun/26
  faturamento: number;
  recebimento: number;
}

export interface NotaGmgRow {
  id: string;
  empresa_id: string;
  codigo_fiscal: string;
  quantidade: number;
  tipo_combustivel: string;
  valor_pagar: number;
  valor_pago: number;
  status: 'Pendente' | 'Pago' | string;
  created_at?: string | null;
}

export interface PagamentoGmgRow {
  id: string;
  empresa_id: string;
  valor: number;
  data_pagamento: string;
  created_at?: string | null;
}
