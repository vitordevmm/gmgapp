import React, { useEffect, useMemo, useRef, useState } from 'react';
import LoadingSkeleton from './LoadingSkeleton';
import {
  Building2,
  Phone,
  MapPin,
  FileBadge,
  Tag,
  Pencil,
  Trash2,
  PlusCircle,
  FileSpreadsheet,
  ChevronLeft,
  ChevronRight,
  Upload,
  ExternalLink,
  X,
  Save,
  Loader2,
  AlertTriangle,
  Fuel,
  Download,
  Printer,
  QrCode,
  Banknote,
  CreditCard,
  MoreHorizontal,
  Calculator,
  Clock,
  Truck,
} from 'lucide-react';
import { fetchAllRowsReadOnly, supabase } from '../lib/supabase';
import { printFullReportElement } from '../lib/printReport';
import { chooseDefaultPaymentItems } from '../lib/paymentSelection';
import {
  SingleDatePicker,
  RangeDatePicker,
  formatISODateBR,
  toISODateString,
} from './CustomCalendar';
import {
  CustomSelect,
  CustomCheckbox,
  CustomPlateFilter,
  CustomFileInput,
  type CustomSelectOption,
} from './CustomUI';
import type { PendingConfirmation } from './SafetyConfirmAndUndo';
import type {
  CobrancaItemJson,
  CobrancaRow,
  EmpresaRow,
  PagamentoRow,
  VeiculoRow,
} from '../types/database';

export type BalanceAdjustModalTarget =
  | 'debito'
  | 'credito'
  | 'litros_all'
  | 'litros_s10'
  | 'litros_s500'
  | 'litros_arla';

interface EmpresaGerenciarViewProps {
  empresa: EmpresaRow;
  veiculosEmpresa: VeiculoRow[];
  onEmpresaUpdated: (updated: EmpresaRow) => void;
  onVeiculoUpdated: (updated: VeiculoRow) => void;
  onOpenEditEmpresaPopup: () => void;
  onOpenAdjustBalanceModal: (type: BalanceAdjustModalTarget) => void;
  onRequestConfirmation: (conf: PendingConfirmation) => void;
  onTriggerUndoNotification: (message: string, onUndo?: () => Promise<void>) => void;
}

/**
 * Representa cada abastecimento individual separado por Placa e Data/Hora
 * (extraído de `cobrancas.itens_json` ou da linha de `cobrancas` caso não possua itens_json).
 */
export interface IndividualFuelingItem {
  uid: string; // `${cobrancaId}::${itemIndex}`
  cobrancaId: string;
  itemIndex: number; // -1 quando a cobrança não possui itens_json detalhado
  isoDate: string; // YYYY-MM-DD (para filtro de período)
  dataHoraDisplay: string; // ex: "17/11/2026 07:00:43"
  empresaNome: string;
  placa: string;
  modeloVeiculo: string;
  combustivel: 'S10' | 'S500' | 'ARLA' | string;
  litros: number;
  frentista: string;
  precoUnitario: number;
  valorBruto: number; // litros * precoUnitario (exibido no Relatório estilo img 03)
  valorLiquidoItem: number; // valor financeiro cobrado deste item após crédito de litros/reais
  valorPagoItem: number;
  restanteItem: number;
  statusItem: 'Pago' | 'Pendente';
  parentCobranca: CobrancaRow;
}

const ITEMS_PER_PAGE = 10;

const PAYMENT_METHOD_OPTIONS: CustomSelectOption<'Pix' | 'Dinheiro' | 'Cheque' | 'Outro'>[] = [
  {
    value: 'Pix',
    label: 'Pix',
    description: 'Transferência instantânea via chave ou QR Code',
    icon: <QrCode className="w-4 h-4 text-emerald-500" />,
  },
  {
    value: 'Dinheiro',
    label: 'Dinheiro',
    description: 'Pagamento em espécie no caixa',
    icon: <Banknote className="w-4 h-4 text-green-600" />,
  },
  {
    value: 'Cheque',
    label: 'Cheque',
    description: 'Cheque à vista ou pré-datado (Bom para)',
    icon: <CreditCard className="w-4 h-4 text-amber-500" />,
  },
  {
    value: 'Outro',
    label: 'Outros',
    description: 'TED, boleto ou acordo com observação',
    icon: <MoreHorizontal className="w-4 h-4 text-blue-500" />,
  },
];

export function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatBRL3Decimals(value: number): string {
  // Se o 3º decimal for diferente de 0 (ex: R$ 188,214 na img 03), mostra 3 casas; senão 2 casas
  const rounded3 = Math.round(value * 1000) / 1000;
  const has3rd = Math.round((rounded3 * 100 - Math.trunc(rounded3 * 100)) * 10) !== 0;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: has3rd ? 3 : 2,
  }).format(rounded3);
}

export function formatLitros(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function parseDataHoraToISO(dataHora: string | undefined, fallbackISO: string): string {
  if (!dataHora) return fallbackISO;
  // Formato esperado: "17/11/2026 07:00:43" ou "17/11/2026"
  const match = dataHora.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (match) {
    return `${match[3]}-${match[2]}-${match[1]}`;
  }
  return fallbackISO;
}

function parseDataHoraSortable(dataHora: string | undefined, fallbackISO: string): string {
  if (!dataHora) return `${fallbackISO} 00:00:00`;
  const match = dataHora
    .trim()
    .match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}:\d{2}(?::\d{2})?))?/);
  if (match) {
    const timePart = match[4] || '00:00:00';
    return `${match[3]}-${match[2]}-${match[1]} ${timePart}`;
  }
  return `${fallbackISO} 00:00:00`;
}

function getFuelPriceFromCobranca(cob: CobrancaRow, tipo: string | undefined): number {
  const t = (tipo || '').trim().toUpperCase();
  if (t.includes('S10')) return Number(cob.preco_s10 || 0);
  if (t.includes('S500')) return Number(cob.preco_s500 || 0);
  if (t.includes('ARLA')) return Number(cob.preco_arla || 0);
  return Number(cob.preco_s10 || cob.preco_s500 || cob.preco_arla || 0);
}

function getFuelBadgeClasses(tipo: string): string {
  const t = tipo.trim().toUpperCase();
  if (t.includes('ARLA')) {
    return 'bg-purple-100 text-purple-700 border border-purple-200/80';
  }
  if (t.includes('S500')) {
    return 'bg-amber-100 text-amber-800 border border-amber-200/80';
  }
  return 'bg-blue-100 text-blue-700 border border-blue-200/80';
}

/**
 * Desmembra todas as linhas de `cobrancas` em abastecimentos individuais por Placa e Data/Hora.
 */
function unpackCobrancasToIndividualItems(
  cobrancas: CobrancaRow[],
  empresaNomeDefault: string,
  veiculosByPlaca: Map<string, VeiculoRow>,
  veiculosById: Map<string, VeiculoRow>
): IndividualFuelingItem[] {
  const result: IndividualFuelingItem[] = [];

  for (const cob of cobrancas) {
    if (cob.excluida) continue;
    const cobValorLiquido = Number(cob.valor_liquido ?? cob.valor_total ?? 0);
    const cobValorPago = Number(cob.valor_pago ?? 0);
    const cobIsPago =
      cob.status === 'Pago' || Math.max(0, cobValorLiquido - cobValorPago) <= 0.009;

    const items = Array.isArray(cob.itens_json) && cob.itens_json.length > 0 ? cob.itens_json : null;

    if (items) {
      // Calcula o peso financeiro líquido de cada item (considerando créditos de litros usados na cobrança)
      const s10Total = Number(cob.litros_s10 || 0);
      const s10Cred = Number(cob.litros_s10_credito_usado || 0);
      const s10PayRatio = s10Total > 0 ? Math.max(0, (s10Total - s10Cred) / s10Total) : 1;

      const s500Total = Number(cob.litros_s500 || 0);
      const s500Cred = Number(cob.litros_s500_credito_usado || 0);
      const s500PayRatio = s500Total > 0 ? Math.max(0, (s500Total - s500Cred) / s500Total) : 1;

      const arlaTotal = Number(cob.litros_arla || 0);
      const arlaCred = Number(cob.litros_arla_credito_usado || 0);
      const arlaPayRatio = arlaTotal > 0 ? Math.max(0, (arlaTotal - arlaCred) / arlaTotal) : 1;

      const rawItemNetValues = items.map((it) => {
        const litros = Number(it.litros || 0);
        const tipo = (it.tipo_combustivel || 'S10').trim().toUpperCase();
        const preco = getFuelPriceFromCobranca(cob, tipo);
        const bruto = litros * preco;
        let ratio = 1;
        if (tipo.includes('S10')) ratio = s10PayRatio;
        else if (tipo.includes('S500')) ratio = s500PayRatio;
        else if (tipo.includes('ARLA')) ratio = arlaPayRatio;
        return bruto * ratio;
      });

      const sumRawNet = rawItemNetValues.reduce((a, b) => a + b, 0);

      // Verifica se algum item já possui `valor_pago_item` salvo individualmente
      const hasExplicitItemPayments = items.some(
        (it) => typeof it.valor_pago_item === 'number'
      );

      let remainingPaidToDistribute = cobValorPago;

      items.forEach((it, idx) => {
        if (it.excluido) return;
        const placa = String(it.placa || 'SEM PLACA')
          .trim()
          .toUpperCase();
        const veic =
          veiculosByPlaca.get(placa) ||
          (it.veiculo_id ? veiculosById.get(it.veiculo_id) : undefined);
        const modelo = veic?.modelo || 'Importado';
        const tipo = String(it.tipo_combustivel || 'S10')
          .trim()
          .toUpperCase();
        const litros = Number(it.litros || 0);
        const precoUnitario = Number(it.preco_unitario ?? getFuelPriceFromCobranca(cob, tipo));
        const valorBruto = Number(it.valor_bruto_item ?? (litros * precoUnitario).toFixed(2));

        // Valor líquido proporcional ao total líquido da cobrança
        let valorLiquidoItem = typeof it.valor_liquido_item === 'number' ? it.valor_liquido_item : 0;
        if (typeof it.valor_liquido_item !== 'number' && cobValorLiquido > 0) {
          if (sumRawNet > 0) {
            valorLiquidoItem = Number(
              ((rawItemNetValues[idx] / sumRawNet) * cobValorLiquido).toFixed(2)
            );
          } else {
            valorLiquidoItem = Number((cobValorLiquido / items.length).toFixed(2));
          }
        }

        let valorPagoItem = 0;
        if (cobIsPago) {
          valorPagoItem = valorLiquidoItem;
        } else if (hasExplicitItemPayments) {
          valorPagoItem = Math.min(
            valorLiquidoItem,
            Number((it.valor_pago_item || 0).toFixed(2))
          );
        } else if (remainingPaidToDistribute > 0 && valorLiquidoItem > 0) {
          const applied = Math.min(remainingPaidToDistribute, valorLiquidoItem);
          valorPagoItem = Number(applied.toFixed(2));
          remainingPaidToDistribute = Number(
            (remainingPaidToDistribute - applied).toFixed(2)
          );
        }

        const restanteItem = Math.max(
          0,
          Number((valorLiquidoItem - valorPagoItem).toFixed(2))
        );
        const statusItem: 'Pago' | 'Pendente' =
          cobIsPago || restanteItem <= 0.009 ? 'Pago' : 'Pendente';

        const isoDate = parseDataHoraToISO(it.data_hora, cob.data_cobranca);

        result.push({
          uid: `${cob.id}::${idx}`,
          cobrancaId: cob.id,
          itemIndex: idx,
          isoDate,
          dataHoraDisplay: it.data_hora || formatISODateBR(cob.data_cobranca),
          empresaNome: it.empresa || empresaNomeDefault,
          placa,
          modeloVeiculo: modelo,
          combustivel: tipo,
          litros,
          frentista: it.frentista || 'GMG',
          precoUnitario,
          valorBruto,
          valorLiquidoItem,
          valorPagoItem,
          restanteItem,
          statusItem,
          parentCobranca: cob,
        });
      });
    } else {
      // Cobrança antiga sem itens_json
      const veic = cob.veiculo_id ? veiculosById.get(cob.veiculo_id) : undefined;
      const placa = veic?.placa?.toUpperCase() || 'GERAL';
      const modelo = veic?.modelo || 'Importado';
      const s10 = Number(cob.litros_s10 || 0);
      const s500 = Number(cob.litros_s500 || 0);
      const arla = Number(cob.litros_arla || 0);
      const tipo =
        s10 > 0 && s500 === 0 && arla === 0
          ? 'S10'
          : s500 > 0 && s10 === 0 && arla === 0
          ? 'S500'
          : arla > 0 && s10 === 0 && s500 === 0
          ? 'ARLA'
          : 'S10/ARLA';
      const litros = s10 + s500 + arla;
      const precoUnitario = getFuelPriceFromCobranca(cob, tipo);
      const restanteItem = Math.max(0, Number((cobValorLiquido - cobValorPago).toFixed(2)));

      result.push({
        uid: `${cob.id}::-1`,
        cobrancaId: cob.id,
        itemIndex: -1,
        isoDate: cob.data_cobranca,
        dataHoraDisplay: formatISODateBR(cob.data_cobranca),
        empresaNome: empresaNomeDefault,
        placa,
        modeloVeiculo: modelo,
        combustivel: tipo,
        litros,
        frentista: 'GMG',
        precoUnitario,
        valorBruto: Number(cob.valor_total || cobValorLiquido),
        valorLiquidoItem: cobValorLiquido,
        valorPagoItem: Math.min(cobValorLiquido, cobValorPago),
        restanteItem,
        statusItem: cobIsPago || restanteItem <= 0.009 ? 'Pago' : 'Pendente',
        parentCobranca: cob,
      });
    }
  }

  // Ordena do mais recente para o mais antigo por data/hora
  result.sort((a, b) => {
    const sortA = parseDataHoraSortable(a.dataHoraDisplay, a.isoDate);
    const sortB = parseDataHoraSortable(b.dataHoraDisplay, b.isoDate);
    return sortB.localeCompare(sortA);
  });

  return result;
}

export const EmpresaGerenciarView: React.FC<EmpresaGerenciarViewProps> = ({
  empresa,
  veiculosEmpresa,
  onEmpresaUpdated,
  onVeiculoUpdated,
  onOpenEditEmpresaPopup,
  onOpenAdjustBalanceModal,
  onRequestConfirmation,
  onTriggerUndoNotification,
}) => {
  const [cobrancas, setCobrancas] = useState<CobrancaRow[]>([]);
  const [pagamentos, setPagamentos] = useState<PagamentoRow[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(true);
  const [historyError, setHistoryError] = useState<string | null>(null);

  // Filtros de Placa e Período (Calendário de 2 cliques)
  const [placaFilter, setPlacaFilter] = useState<string>('');
  const [rangeStart, setRangeStart] = useState<string | null>(null);
  const [rangeEnd, setRangeEnd] = useState<string | null>(null);

  // Paginação (10 abastecimentos individuais por página e 10 pagamentos por página)
  const [cobrancasPage, setCobrancasPage] = useState<number>(1);
  const [pagamentosPage, setPagamentosPage] = useState<number>(1);

  // Pop-up: Registrar Pagamento (selecionando abastecimentos individuais separados por Data e Placa)
  const [payModalOpen, setPayModalOpen] = useState<boolean>(false);
  const [payDate, setPayDate] = useState<string>(toISODateString(new Date()));
  const [payMethod, setPayMethod] = useState<'Pix' | 'Dinheiro' | 'Cheque' | 'Outro'>('Pix');
  const [payAmountInput, setPayAmountInput] = useState<string>('');
  const [payChequeBomPara, setPayChequeBomPara] = useState<string>('');
  const [payObservacao, setPayObservacao] = useState<string>('');
  const [payFile, setPayFile] = useState<File | null>(null);
  const [selectedItemUids, setSelectedItemUids] = useState<string[]>([]);
  const [submittingPayment, setSubmittingPayment] = useState<boolean>(false);
  const [payError, setPayError] = useState<string | null>(null);
  const paymentAttempt = useRef<{ fingerprint: string; key: string } | null>(null);
  // RPCs instaladas e verificadas na produção em 15/12/2026.
  const paymentRpcEnabled = true;
  const priceRpcEnabled = true;

  // Pop-up: Editar Abastecimento Individual (Litros, Preço, Valores)
  const [editingItem, setEditingItem] = useState<IndividualFuelingItem | null>(null);
  const [editItemPlaca, setEditItemPlaca] = useState<string>('');
  const [editItemCombustivel, setEditItemCombustivel] = useState<string>('S10');
  const [editItemLitros, setEditItemLitros] = useState<string>('0');
  const [editItemPrecoUnit, setEditItemPrecoUnit] = useState<string>('0');
  const [editItemValorLiquido, setEditItemValorLiquido] = useState<string>('0');
  const [editItemValorPago, setEditItemValorPago] = useState<string>('0');
  const [editCobError, setEditCobError] = useState<string | null>(null);

  // Pop-up: Editar Pagamento
  const [editingPagamento, setEditingPagamento] = useState<PagamentoRow | null>(null);
  const [editPagDate, setEditPagDate] = useState<string>('');
  const [editPagMethod, setEditPagMethod] = useState<string>('Pix');
  const [editPagValor, setEditPagValor] = useState<string>('0');
  const [editPagBomPara, setEditPagBomPara] = useState<string>('');
  const [editPagObs, setEditPagObs] = useState<string>('');
  const [editPagError, setEditPagError] = useState<string | null>(null);
  const editPaymentAttempt = useRef<{ fingerprint: string; key: string } | null>(null);
  const [vehicleBalanceEdit, setVehicleBalanceEdit] = useState<{ vehicle: VeiculoRow; kind: 'debito' | 'credito' } | null>(null);
  const [vehicleBalanceInput, setVehicleBalanceInput] = useState('');
  const [vehicleBalanceError, setVehicleBalanceError] = useState('');
  const vehicleBalanceAttempt = useRef<{ fingerprint: string; key: string } | null>(null);

  // Pop-up: Relatório / Ver Planilha (Estilo Fiel à img 03: separado por Placa com Subtotais + Imprimir/PDF)
  const [reportModal, setReportModal] = useState<{
    mode: 'abastecimentos' | 'pagamento';
    items?: IndividualFuelingItem[];
    singlePagamento?: PagamentoRow;
    placaLabel: string;
    periodoLabel: string;
  } | null>(null);

  // Pop-up: Abastecimentos Pendentes + Memória de Cálculo de Créditos Utilizados + Imprimir
  const [pendingCalcModalOpen, setPendingCalcModalOpen] = useState<boolean>(false);

  const veiculosById = useMemo(() => {
    const map = new Map<string, VeiculoRow>();
    for (const v of veiculosEmpresa) {
      map.set(v.id, v);
    }
    return map;
  }, [veiculosEmpresa]);

  const veiculosByPlaca = useMemo(() => {
    const map = new Map<string, VeiculoRow>();
    for (const v of veiculosEmpresa) {
      if (v.placa) map.set(v.placa.trim().toUpperCase(), v);
    }
    return map;
  }, [veiculosEmpresa]);

  const loadEmpresaHistory = async () => {
    setLoadingHistory(true);
    setHistoryError(null);
    try {
      const [cobRows, pagRows] = await Promise.all([
        fetchAllRowsReadOnly<CobrancaRow>(
          'cobrancas',
          'id,empresa_id,veiculo_id,data_cobranca,litros_s10,litros_s500,litros_arla,preco_s10,preco_s500,preco_arla,valor_total,valor_liquido,valor_pago,status,data_pagamento,url_comprovante,created_at,itens_json,credito_reais_usado,credito_placa_usado,litros_s10_credito_usado,litros_s500_credito_usado,litros_arla_credito_usado,excluida',
          (q) =>
            q
              .eq('empresa_id', empresa.id)
              .order('data_cobranca', { ascending: false })
              .order('created_at', { ascending: false })
        ),
        fetchAllRowsReadOnly<PagamentoRow>(
          'pagamentos',
          'id,empresa_id,valor,data_pagamento,url_comprovante,created_at,metodo_pagamento,cheque_numero,cheque_status,cheque_data_bom_para,cheque_data_deposito,cheque_url_comprovante,cheque_observacao',
          (q) =>
            q
              .eq('empresa_id', empresa.id)
              .order('data_pagamento', { ascending: false })
              .order('created_at', { ascending: false })
        ),
      ]);
      setCobrancas(cobRows);
      setPagamentos(pagRows);
    } catch (err: any) {
      setHistoryError(err?.message || 'Erro ao carregar histórico da empresa.');
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    loadEmpresaHistory();
    setPlacaFilter('');
    setRangeStart(null);
    setRangeEnd(null);
    setCobrancasPage(1);
    setPagamentosPage(1);
  }, [empresa.id]);

  // Todos os abastecimentos individuais desmembrados por Placa e Data/Hora
  const allIndividualItems = useMemo(() => {
    return unpackCobrancasToIndividualItems(
      cobrancas,
      empresa.nome,
      veiculosByPlaca,
      veiculosById
    );
  }, [cobrancas, empresa.nome, veiculosByPlaca, veiculosById]);

  const todasPlacasEmpresa = useMemo(() => {
    const set = new Set<string>();
    for (const v of veiculosEmpresa) {
      if (v.placa) set.add(v.placa.trim().toUpperCase());
    }
    for (const it of allIndividualItems) {
      if (it.placa && it.placa !== 'SEM PLACA') set.add(it.placa);
    }
    return Array.from(set).sort();
  }, [veiculosEmpresa, allIndividualItems]);

  // Abastecimentos individuais em aberto (statusItem === 'Pendente' e restanteItem > 0), do mais antigo para o mais recente
  const openIndividualItems = useMemo(() => {
    return [...allIndividualItems]
      .filter((it) => it.statusItem === 'Pendente' && it.restanteItem > 0)
      .sort((a, b) => {
        const sortA = parseDataHoraSortable(a.dataHoraDisplay, a.isoDate);
        const sortB = parseDataHoraSortable(b.dataHoraDisplay, b.isoDate);
        return sortA.localeCompare(sortB);
      });
  }, [allIndividualItems]);

  const somaTotalEmAberto = useMemo(() => {
    return Number(
      openIndividualItems.reduce((acc, it) => acc + it.restanteItem, 0).toFixed(2)
    );
  }, [openIndividualItems]);

  // Há históricos legados cujo status pendente não corresponde ao débito atual.
  // A seleção inicial prioriza os lançamentos recentes até cobrir o saldo real.
  const defaultPaymentItemUids = useMemo(() => chooseDefaultPaymentItems(openIndividualItems.map((item) => ({
    uid: item.uid,
    remaining: item.restanteItem,
    blocked: Number(item.parentCobranca.valor_pago || 0) > 0
      && Array.isArray(item.parentCobranca.itens_json)
      && !item.parentCobranca.itens_json.some((row) => typeof row.valor_pago_item === 'number'),
  })), Number(empresa.debito || 0)), [openIndividualItems, empresa.debito]);

  // Abastecimentos individuais filtrados por Placa e Período
  const filteredIndividualItems = useMemo(() => {
    const placaQuery = placaFilter.trim().toUpperCase();
    const effectiveEnd = rangeEnd || rangeStart;

    return allIndividualItems.filter((it) => {
      if (rangeStart && it.isoDate < rangeStart && it.parentCobranca.data_cobranca < rangeStart) {
        return false;
      }
      if (
        effectiveEnd &&
        it.isoDate > effectiveEnd &&
        it.parentCobranca.data_cobranca > effectiveEnd
      ) {
        return false;
      }
      if (placaQuery && !it.placa.includes(placaQuery)) {
        return false;
      }
      return true;
    });
  }, [allIndividualItems, placaFilter, rangeStart, rangeEnd]);

  // Pagamentos filtrados por Período
  const filteredPagamentos = useMemo(() => {
    const effectiveEnd = rangeEnd || rangeStart;
    return pagamentos.filter((p) => {
      if (!p.data_pagamento) return true;
      if (rangeStart && p.data_pagamento < rangeStart) return false;
      if (effectiveEnd && p.data_pagamento > effectiveEnd) return false;
      return true;
    });
  }, [pagamentos, rangeStart, rangeEnd]);

  useEffect(() => {
    setCobrancasPage(1);
    setPagamentosPage(1);
  }, [placaFilter, rangeStart, rangeEnd]);

  const totalCobrancasPages = Math.max(
    1,
    Math.ceil(filteredIndividualItems.length / ITEMS_PER_PAGE)
  );
  const paginatedIndividualItems = useMemo(() => {
    const start = (cobrancasPage - 1) * ITEMS_PER_PAGE;
    return filteredIndividualItems.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredIndividualItems, cobrancasPage]);

  const totalPagamentosPages = Math.max(
    1,
    Math.ceil(filteredPagamentos.length / ITEMS_PER_PAGE)
  );
  const paginatedPagamentos = useMemo(() => {
    const start = (pagamentosPage - 1) * ITEMS_PER_PAGE;
    return filteredPagamentos.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredPagamentos, pagamentosPage]);

  /* ==========================================================================
     LÓGICA DO POP-UP "REGISTRAR PAGAMENTO" (Separado por Data e Placa)
     ========================================================================== */
  const handleOpenPayModal = () => {
    paymentAttempt.current = null;
    setPayDate(toISODateString(new Date()));
    setPayMethod('Pix');
    setPayAmountInput('');
    setPayChequeBomPara('');
    setPayObservacao('');
    setPayFile(null);
    setSelectedItemUids(defaultPaymentItemUids);
    setPayError(null);
    setPayModalOpen(true);
  };

  const isAllOpenSelected =
    openIndividualItems.length > 0 &&
    selectedItemUids.length === openIndividualItems.length;

  const handleToggleSelectAllOpen = () => {
    if (isAllOpenSelected) {
      setSelectedItemUids([]);
    } else {
      setSelectedItemUids(openIndividualItems.map((it) => it.uid));
    }
  };

  const handleToggleItemSelect = (uid: string) => {
    setSelectedItemUids((prev) =>
      prev.includes(uid) ? prev.filter((item) => item !== uid) : [...prev, uid]
    );
  };

  const paymentSimulation = useMemo(() => {
    const rawVal = Number(payAmountInput.replace(/\./g, '').replace(',', '.').trim());
    const valorDigitado = Number.isNaN(rawVal) || rawVal < 0 ? 0 : Number(rawVal.toFixed(2));

    const selecionados = openIndividualItems.filter((it) =>
      selectedItemUids.includes(it.uid)
    );
    const totalSelecionado = Number(
      selecionados.reduce((acc, it) => acc + it.restanteItem, 0).toFixed(2)
    );

    const valorAbatidoNosAbastecimentos = Math.min(valorDigitado, totalSelecionado, Math.max(0, Number(empresa.debito || 0)));
    const saldoDevedorRestanteSelecionados = Math.max(
      0,
      Number((totalSelecionado - valorAbatidoNosAbastecimentos).toFixed(2))
    );
    const sobraParaCredito = Math.max(
      0,
      Number((valorDigitado - valorAbatidoNosAbastecimentos).toFixed(2))
    );

    const placasSelecionadas = new Set<string>();
    for (const it of selecionados) {
      if (it.placa && it.placa !== 'SEM PLACA') {
        placasSelecionadas.add(it.placa);
      }
    }

    const isSinglePlacaTarget =
      !isAllOpenSelected &&
      selecionados.length >= 1 &&
      placasSelecionadas.size === 1;
    const targetPlacaIndividual = isSinglePlacaTarget
      ? Array.from(placasSelecionadas)[0]
      : null;

    return {
      valorDigitado,
      selecionados,
      totalSelecionado,
      valorAbatidoNosAbastecimentos,
      saldoDevedorRestanteSelecionados,
      sobraParaCredito,
      isSinglePlacaTarget,
      targetPlacaIndividual,
    };
  }, [payAmountInput, openIndividualItems, selectedItemUids, isAllOpenSelected, empresa.debito]);

  const handleConfirmRegisterPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayError(null);

    const {
      valorDigitado,
      selecionados,
      sobraParaCredito,
      isSinglePlacaTarget,
      targetPlacaIndividual,
    } = paymentSimulation;

    if (valorDigitado <= 0) {
      setPayError('Informe um valor pago maior que R$ 0,00.');
      return;
    }
    if (!payDate) {
      setPayError('Selecione a data do pagamento no calendário.');
      return;
    }
    if (payMethod === 'Outro' && !payObservacao.trim() && !payFile) {
      setPayError('Para o método "Outros", informe uma observação ou anexe o comprovante.');
      return;
    }

    if (!paymentRpcEnabled) {
      setPayError('A gravação segura de pagamentos está em validação no banco de testes. Ela será liberada após a instalação da operação transacional.');
      return;
    }

    // A chave é preservada em uma tentativa repetida após perda de rede.
    const rpcAllocations: { cobranca_id: string; item_index: number; valor: number }[] = [];
    let available = valorDigitado;
    let companyDebtRemaining = Math.max(0, Number(empresa.debito || 0));
    for (const item of selecionados) {
      const applied = Math.min(available, item.restanteItem, companyDebtRemaining);
      if (applied <= 0) break;
      const legacyPartiallyPaid = Number(item.parentCobranca.valor_pago || 0) > 0
        && Array.isArray(item.parentCobranca.itens_json)
        && !item.parentCobranca.itens_json.some((row) => typeof row.valor_pago_item === 'number');
      if (legacyPartiallyPaid) {
        setPayError('Esta cobrança antiga já teve pagamento parcial sem detalhamento por abastecimento. Revise o histórico e selecione outra cobrança para este pagamento.');
        return;
      }
      rpcAllocations.push({ cobranca_id: item.cobrancaId, item_index: item.itemIndex, valor: Number(applied.toFixed(2)) });
      available = Number((available - applied).toFixed(2));
      companyDebtRemaining = Number((companyDebtRemaining - applied).toFixed(2));
    }
    const plateVehicle = rpcAllocations.length > 0 && isSinglePlacaTarget && targetPlacaIndividual && available > 0
      ? veiculosEmpresa.find((vehicle) => vehicle.placa.trim().toUpperCase() === targetPlacaIndividual)
      : null;
    if (rpcAllocations.length > 0 && isSinglePlacaTarget && targetPlacaIndividual && available > 0 && !plateVehicle) {
      setPayError('Cadastre a placa antes de lançar um pagamento com crédito específico nela.');
      return;
    }
    const fingerprint = JSON.stringify({ empresa: empresa.id, valorDigitado, payDate, payMethod, payChequeBomPara, payObservacao, rpcAllocations, plateVehicleId: plateVehicle?.id, file: payFile && [payFile.name, payFile.size, payFile.lastModified] });
    if (!paymentAttempt.current || paymentAttempt.current.fingerprint !== fingerprint) {
      paymentAttempt.current = { fingerprint, key: crypto.randomUUID() };
    }
    setSubmittingPayment(true);
    try {
      let receiptUrl: string | null = null;
      if (payFile) {
        const extension = payFile.name.split('.').pop()?.toLowerCase() || 'jpg';
        const path = `pagamento-${empresa.id}-${paymentAttempt.current.key}.${extension}`;
        const { error: uploadError } = await supabase.storage.from('comprovantes').upload(path, payFile, { upsert: true });
        if (uploadError) throw uploadError;
        receiptUrl = supabase.storage.from('comprovantes').getPublicUrl(path).data.publicUrl;
      }
      const cashLiters = new Map<string, number>();
      if (payMethod === 'Dinheiro') for (const item of selecionados) {
        if (!rpcAllocations.some((application) => application.cobranca_id === item.cobrancaId && application.item_index === item.itemIndex)) continue;
        cashLiters.set(item.combustivel, (cashLiters.get(item.combustivel) || 0) + item.litros);
      }
      const litersText = [...cashLiters].map(([fuel, value]) => `${formatLitros(value)} L de ${fuel}`).join(', ');
      const observation = payMethod === 'Dinheiro'
        ? `Pagamento em dinheiro de ${empresa.nome}. Litros dos abastecimentos incluídos: ${litersText || 'não identificados'}${available > 0 ? ' (pagamento parcial ou excedente)' : ''}.${payObservacao.trim() ? ` Observação: ${payObservacao.trim()}` : ''}`
        : payObservacao.trim();
      const { data: paymentId, error: rpcError } = await supabase.rpc('gmg_registrar_pagamento_v1', {
        p_chave: paymentAttempt.current.key, p_empresa_id: empresa.id, p_valor: valorDigitado,
        p_data: payDate, p_metodo: payMethod, p_comprovante: receiptUrl, p_observacao: observation || null,
        p_bom_para: payMethod === 'Cheque' && payChequeBomPara ? payChequeBomPara : null,
        p_aplicacoes: rpcAllocations, p_veiculo_credito_id: plateVehicle?.id || null,
      });
      if (rpcError) throw rpcError;
      if (typeof paymentId !== 'string' || !paymentId) throw new Error('O banco não confirmou o pagamento. Consulte o histórico antes de tentar novamente.');
      paymentAttempt.current = null;
      setPayModalOpen(false);
      let refreshFailed = false;
      try {
        await loadEmpresaHistory();
        const { data: currentCompany } = await supabase.from('empresas').select('*').eq('id', empresa.id).single();
        if (currentCompany) onEmpresaUpdated(currentCompany as EmpresaRow);
        const { data: currentVehicles } = await supabase.from('veiculos').select('*').eq('empresa_id', empresa.id);
        for (const currentVehicle of currentVehicles || []) onVeiculoUpdated(currentVehicle as VeiculoRow);
      } catch {
        refreshFailed = true;
      }
      onTriggerUndoNotification(refreshFailed
        ? `Pagamento de ${formatBRL(valorDigitado)} registrado. Atualize a página para conferir o histórico.`
        : `Pagamento de ${formatBRL(valorDigitado)} registrado com segurança.`);
    } catch (cause) {
      const detail = cause && typeof cause === 'object' && 'message' in cause && typeof cause.message === 'string'
        ? cause.message : cause instanceof Error ? cause.message : '';
      setPayError(detail || 'Não foi possível registrar o pagamento. Confira o histórico antes de tentar novamente.');
    } finally {
      setSubmittingPayment(false);
    }
    return;
  };

  /* ==========================================================================
     LÓGICA DE EDITAR E EXCLUIR ABASTECIMENTO INDIVIDUAL (COM CONFIRMAÇÃO E REVERSÃO 5s)
     ========================================================================== */
  const handleOpenEditIndividualItem = (item: IndividualFuelingItem) => {
    setEditingItem(item);
    setEditItemPlaca(item.placa);
    setEditItemCombustivel(
      item.combustivel.includes('S500')
        ? 'S500'
        : item.combustivel.includes('ARLA')
        ? 'ARLA'
        : 'S10'
    );
    setEditItemLitros(String(item.litros));
    setEditItemPrecoUnit(String(item.precoUnitario));
    setEditItemValorLiquido(String(item.valorLiquidoItem));
    setEditItemValorPago(String(item.valorPagoItem));
    setEditCobError(null);
  };

  const handleRequestSaveEditItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!priceRpcEnabled || !editingItem || editingItem.itemIndex < 0) {
      setEditCobError('Este abastecimento ainda não pode ser ajustado com segurança.');
      return;
    }
    const novoPreco = Number(editItemPrecoUnit.replace(',', '.'));
    if (!Number.isFinite(novoPreco) || novoPreco <= 0 || novoPreco > 10000 || Math.round(novoPreco * 100) !== novoPreco * 100) {
      setEditCobError('Informe um preço positivo com até duas casas decimais.');
      return;
    }
    const item = editingItem;
    const chave = crypto.randomUUID();
    onRequestConfirmation({
      title: 'Confirmar novo preço?',
      description: `Alterar ${item.placa} de ${formatBRL(item.precoUnitario)} para ${formatBRL(novoPreco)} por litro? Créditos, débito e valor pago serão recalculados.` ,
      confirmLabel: 'Recalcular preço',
      variant: 'edit',
      onConfirm: async () => {
        const { data: ajusteId, error } = await supabase.rpc('gmg_ajustar_preco_abastecimento_v1', {
          p_chave: chave, p_cobranca_id: item.cobrancaId, p_item_index: item.itemIndex, p_novo_preco: novoPreco,
        });
        if (error) throw new Error(error.message);
        setEditingItem(null);
        await loadEmpresaHistory();
        const { data: company } = await supabase.from('empresas').select('*').eq('id', empresa.id).single();
        if (company) onEmpresaUpdated(company as EmpresaRow);
        const { data: vehicles } = await supabase.from('veiculos').select('*').eq('empresa_id', empresa.id);
        (vehicles || []).forEach((vehicle) => onVeiculoUpdated(vehicle as VeiculoRow));
        onTriggerUndoNotification('Preço recalculado.', async () => {
          const { error: undoError } = await supabase.rpc('gmg_reverter_ajuste_preco_v1', { p_ajuste_id: ajusteId });
          if (undoError) throw new Error(undoError.message);
          await loadEmpresaHistory();
          const { data: restoredCompany } = await supabase.from('empresas').select('*').eq('id', empresa.id).single();
          if (restoredCompany) onEmpresaUpdated(restoredCompany as EmpresaRow);
          const { data: restoredVehicles } = await supabase.from('veiculos').select('*').eq('empresa_id', empresa.id);
          (restoredVehicles || []).forEach((vehicle) => onVeiculoUpdated(vehicle as VeiculoRow));
        });
      },
    });
  };

  const handleRequestDeleteIndividualItem = (item: IndividualFuelingItem) => {
    if (item.itemIndex < 0) {
      setHistoryError('Esta cobrança antiga não tem detalhes suficientes para excluir um abastecimento individual.');
      return;
    }
    const key = crypto.randomUUID();
    onRequestConfirmation({
      title: `Excluir abastecimento da placa ${item.placa}?`,
      description: `${formatLitros(item.litros)} L de ${item.combustivel}, em ${item.dataHoraDisplay}. O débito e os créditos usados serão recalculados. Se já houve pagamento, o valor pago neste abastecimento virará crédito da empresa.`,
      confirmLabel: 'Excluir abastecimento', variant: 'delete',
      onConfirm: async () => {
        const { data: exclusionId, error } = await supabase.rpc('gmg_excluir_abastecimento_v1', {
          p_chave: key, p_cobranca_id: item.cobrancaId, p_item_index: item.itemIndex,
        });
        if (error) throw new Error(error.message);
        if (typeof exclusionId !== 'string') throw new Error('O banco não confirmou a exclusão. Atualize os dados antes de tentar novamente.');
        await loadEmpresaHistory();
        const { data: company } = await supabase.from('empresas').select('*').eq('id', empresa.id).single();
        if (company) onEmpresaUpdated(company as EmpresaRow);
        const { data: vehicles } = await supabase.from('veiculos').select('*').eq('empresa_id', empresa.id);
        (vehicles || []).forEach((vehicle) => onVeiculoUpdated(vehicle as VeiculoRow));
        onTriggerUndoNotification('Abastecimento excluído e saldos recalculados.', async () => {
          const { error: undoError } = await supabase.rpc('gmg_desfazer_exclusao_abastecimento_v1', { p_exclusao_id: exclusionId });
          if (undoError) throw new Error(undoError.message);
          await loadEmpresaHistory();
          const { data: restoredCompany } = await supabase.from('empresas').select('*').eq('id', empresa.id).single();
          if (restoredCompany) onEmpresaUpdated(restoredCompany as EmpresaRow);
          const { data: restoredVehicles } = await supabase.from('veiculos').select('*').eq('empresa_id', empresa.id);
          (restoredVehicles || []).forEach((vehicle) => onVeiculoUpdated(vehicle as VeiculoRow));
        });
      },
    });
  };

  /* ==========================================================================
     LÓGICA DE EDITAR E EXCLUIR PAGAMENTO (COM CONFIRMAÇÃO E REVERSÃO 5s)
     ========================================================================== */
  const handleOpenEditPagamento = (pag: PagamentoRow) => {
    editPaymentAttempt.current = null;
    setEditingPagamento(pag);
    setEditPagDate(pag.data_pagamento || toISODateString(new Date()));
    setEditPagMethod(pag.metodo_pagamento || 'Pix');
    setEditPagValor(String(Number(pag.valor || 0)));
    setEditPagBomPara(pag.cheque_data_bom_para || '');
    setEditPagObs(pag.cheque_observacao || '');
    setEditPagError(null);
  };

  const handleRequestSaveEditPagamento = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPagamento) return;

    const valorTexto = editPagValor.trim();
    const novoValor = Number(valorTexto.includes(',') ? valorTexto.replace(/\./g, '').replace(',', '.') : valorTexto);
    if (!Number.isFinite(novoValor) || novoValor <= 0 || novoValor > 100000000 || Math.abs(Math.round(novoValor * 100) - novoValor * 100) > 0.000001) {
      setEditPagError('Informe um valor pago válido.');
      return;
    }

    const pagSnapshot = { ...editingPagamento };
    const finalValor = Number(novoValor.toFixed(2));
    const valorAlterado = finalValor !== Number(pagSnapshot.valor);
    const fingerprintEdicao = JSON.stringify([pagSnapshot.id, finalValor, editPagDate, editPagMethod, editPagObs.trim(), editPagBomPara]);
    if (!editPaymentAttempt.current || editPaymentAttempt.current.fingerprint !== fingerprintEdicao) {
      editPaymentAttempt.current = { fingerprint: fingerprintEdicao, key: crypto.randomUUID() };
    }
    const chaveEdicao = editPaymentAttempt.current.key;

    onRequestConfirmation({
      title: 'Confirmar Edição de Pagamento?',
      description: `Você está alterando o pagamento de ${formatISODateBR(
        pagSnapshot.data_pagamento
      )} para ${formatBRL(finalValor)} (${editPagMethod}). Deseja confirmar esta alteração?`,
      confirmLabel: 'Confirmar Edição',
      variant: 'edit',
      onConfirm: async () => {
        if (valorAlterado) {
          const { data: edicaoId, error: rpcError } = await supabase.rpc('gmg_editar_valor_pagamento_v1', {
            p_chave: chaveEdicao,
            p_pagamento_id: pagSnapshot.id,
            p_novo_valor: finalValor,
            p_data: editPagDate,
            p_metodo: editPagMethod,
            p_observacao: editPagObs.trim() || null,
            p_bom_para: editPagMethod === 'Cheque' && editPagBomPara ? editPagBomPara : null,
          });
          if (rpcError) throw new Error(rpcError.message);
          if (typeof edicaoId !== 'string' || !edicaoId) throw new Error('A edição não foi confirmada pelo banco. Atualize o histórico antes de tentar novamente.');
          editPaymentAttempt.current = null;
          setEditingPagamento(null);
          try {
            await loadEmpresaHistory();
            const [company, vehicles] = await Promise.all([
              supabase.from('empresas').select('*').eq('id', empresa.id).single(),
              supabase.from('veiculos').select('*').eq('empresa_id', empresa.id),
            ]);
            if (company.data) onEmpresaUpdated(company.data as EmpresaRow);
            for (const vehicle of vehicles.data || []) onVeiculoUpdated(vehicle as VeiculoRow);
          } catch { /* A gravação já foi confirmada. Uma atualização posterior pode ser feita na tela. */ }
          onTriggerUndoNotification('Valor do pagamento recalculado nos abastecimentos.', async () => {
            const { error: undoError } = await supabase.rpc('gmg_desfazer_edicao_pagamento_v1', { p_edicao_id: edicaoId });
            if (undoError) throw new Error(undoError.message);
            await loadEmpresaHistory();
            const [company, vehicles] = await Promise.all([
              supabase.from('empresas').select('*').eq('id', empresa.id).single(),
              supabase.from('veiculos').select('*').eq('empresa_id', empresa.id),
            ]);
            if (company.data) onEmpresaUpdated(company.data as EmpresaRow);
            for (const vehicle of vehicles.data || []) onVeiculoUpdated(vehicle as VeiculoRow);
          });
          return;
        }
        const patch: Partial<PagamentoRow> = {
          data_pagamento: editPagDate,
          metodo_pagamento: editPagMethod,
          valor: finalValor,
          cheque_data_bom_para:
            editPagMethod === 'Cheque' && editPagBomPara ? editPagBomPara : null,
          cheque_status: editPagMethod === 'Cheque'
            ? (pagSnapshot.metodo_pagamento === 'Cheque'
              ? pagSnapshot.cheque_status || 'Aguardando Depósito'
              : 'Aguardando Depósito')
            : null,
          cheque_data_deposito: editPagMethod === 'Cheque' && pagSnapshot.metodo_pagamento === 'Cheque'
            ? pagSnapshot.cheque_data_deposito : null,
          cheque_observacao: editPagObs.trim() || null,
        };

        const { error: upErr } = await supabase
          .from('pagamentos')
          .update(patch)
          .eq('id', pagSnapshot.id);

        if (upErr) {
          throw new Error(upErr.message || 'Erro ao atualizar pagamento.');
        }

        setPagamentos((prev) =>
          prev.map((p) => (p.id === pagSnapshot.id ? { ...p, ...patch } : p))
        );
        setEditingPagamento(null);

        onTriggerUndoNotification('Pagamento editado com sucesso!', async () => {
          const revertPatch: Partial<PagamentoRow> = {
            data_pagamento: pagSnapshot.data_pagamento,
            metodo_pagamento: pagSnapshot.metodo_pagamento,
            valor: pagSnapshot.valor,
            cheque_data_bom_para: pagSnapshot.cheque_data_bom_para,
            cheque_status: pagSnapshot.cheque_status,
            cheque_data_deposito: pagSnapshot.cheque_data_deposito,
            cheque_observacao: pagSnapshot.cheque_observacao,
          };
          const { error: revErr } = await supabase
            .from('pagamentos')
            .update(revertPatch)
            .eq('id', pagSnapshot.id);
          if (revErr) throw revErr;

          setPagamentos((prev) =>
            prev.map((p) => (p.id === pagSnapshot.id ? pagSnapshot : p))
          );
        });
      },
    });
  };

  const handleRequestDeletePagamento = (pag: PagamentoRow) => {
    if (paymentRpcEnabled) {
      onRequestConfirmation({
        title: 'Reverter pagamento?',
        description: `O pagamento de ${formatBRL(Number(pag.valor || 0))} será removido. Os valores abatidos voltarão ao débito, créditos gerados serão retirados e abastecimentos não quitados ficarão pendentes. Se o crédito já foi usado, a operação será bloqueada para reconciliação.`,
        confirmLabel: 'Confirmar reversão', variant: 'delete',
        onConfirm: async () => {
          const { error: reversalError } = await supabase.rpc('gmg_reverter_pagamento_v1', { p_pagamento_id: pag.id });
          if (reversalError) throw reversalError;
          await loadEmpresaHistory();
          const { data: currentCompany } = await supabase.from('empresas').select('*').eq('id', empresa.id).single();
          if (currentCompany) onEmpresaUpdated(currentCompany as EmpresaRow);
          const { data: currentVehicles } = await supabase.from('veiculos').select('*').eq('empresa_id', empresa.id);
          for (const currentVehicle of currentVehicles || []) onVeiculoUpdated(currentVehicle as VeiculoRow);
          onTriggerUndoNotification('Pagamento revertido. Saldos e abastecimentos atualizados.');
        },
      });
      return;
    }
    setHistoryError(`O pagamento de ${formatBRL(Number(pag.valor || 0))} não pode ser excluído com segurança ainda. O sistema antigo não registra quais abastecimentos e créditos foram afetados. A exclusão ficará disponível após a operação transacional de reversão ser instalada e validada.`);
  };

  /* ==========================================================================
     AGRUPAMENTO POR PLACA PARA O RELATÓRIO / PLANILHA (Fiel à img 03)
     ========================================================================== */
  const reportPlatesGroups = useMemo(() => {
    if (!reportModal?.items) return [];
    const groupsMap = new Map<
      string,
      {
        placa: string;
        modelo: string;
        items: IndividualFuelingItem[];
        totalLitros: number;
        totalValorBruto: number;
      }
    >();

    for (const it of reportModal.items) {
      const existing = groupsMap.get(it.placa) || {
        placa: it.placa,
        modelo: it.modeloVeiculo,
        items: [],
        totalLitros: 0,
        totalValorBruto: 0,
      };
      existing.items.push(it);
      existing.totalLitros = Number((existing.totalLitros + it.litros).toFixed(2));
      existing.totalValorBruto = Number(
        (existing.totalValorBruto + it.valorBruto).toFixed(3)
      );
      groupsMap.set(it.placa, existing);
    }

    return Array.from(groupsMap.values()).sort((a, b) =>
      a.placa.localeCompare(b.placa)
    );
  }, [reportModal]);

  const getPeriodoDisplayLabel = () => {
    if (rangeStart && rangeEnd && rangeStart !== rangeEnd) {
      return `${formatISODateBR(rangeStart)} ATÉ ${formatISODateBR(rangeEnd)}`;
    }
    if (rangeStart) {
      return formatISODateBR(rangeStart);
    }
    if (filteredIndividualItems.length > 0) {
      const dates = filteredIndividualItems.map((i) => i.isoDate).sort();
      return `${formatISODateBR(dates[0])} ATÉ ${formatISODateBR(
        dates[dates.length - 1]
      )}`;
    }
    return 'TODOS OS PERÍODOS';
  };

  const handleExportReportCSV = () => {
    if (!reportModal) return;
    const lines: string[] = [];

    if (reportModal.mode === 'pagamento' && reportModal.singlePagamento) {
      const p = reportModal.singlePagamento;
      lines.push('Data Pagamento;Metodo;Valor Pago;Bom Para;Observacao');
      lines.push(
        `${formatISODateBR(p.data_pagamento)};${p.metodo_pagamento || '—'};${
          p.valor
        };${formatISODateBR(p.cheque_data_bom_para)};${(
          p.cheque_observacao || ''
        ).replace(/;/g, ',')}`
      );
    } else if (reportModal.items) {
      lines.push(
        'PLACA;DATA/HORA;EMPRESA;COMBUSTIVEL;VOLUME (L);FRENTISTA;PRECO UNIT.;VALOR TOTAL'
      );
      for (const grp of reportPlatesGroups) {
        for (const it of grp.items) {
          lines.push(
            `${it.placa};${it.dataHoraDisplay};${it.empresaNome};${
              it.combustivel
            };${it.litros};${it.frentista};${it.precoUnitario};${it.valorBruto.toFixed(
              3
            )}`
          );
        }
        lines.push(
          `SUBTOTAL ${grp.placa};;;;${grp.totalLitros};;;${grp.totalValorBruto.toFixed(
            3
          )}`
        );
      }
    }

    const csvContent = '\uFEFF' + lines.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `relatorio-abastecimentos-${empresa.nome
      .toLowerCase()
      .replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const veiculosComCreditoIndividual = useMemo(() => {
    return veiculosEmpresa
      .filter((v) => Number(v.credito || 0) > 0)
      .sort((a, b) => a.placa.localeCompare(b.placa));
  }, [veiculosEmpresa]);
  const creditoGeralCentavos = Math.round(Number(empresa.credito || 0) * 100);
  const creditoPlacasCentavos = veiculosComCreditoIndividual.reduce(
    (total, veiculo) => total + Math.round(Number(veiculo.credito || 0) * 100), 0
  );
  const creditoTotalReais = (creditoGeralCentavos + creditoPlacasCentavos) / 100;
  const veiculosOrdenados = [...veiculosEmpresa].sort((a, b) => a.placa.localeCompare(b.placa, 'pt-BR', { numeric: true }));
  const debitoTotalVeiculos = veiculosOrdenados.reduce((total, vehicle) => total + Math.round(Number(vehicle.debito || 0) * 100), 0) / 100;
  const creditoTotalVeiculos = veiculosOrdenados.reduce((total, vehicle) => total + Math.round(Number(vehicle.credito || 0) * 100), 0) / 100;

  const refreshVehicleBalance = async (vehicleId: string) => {
    const [company, vehicle] = await Promise.all([
      supabase.from('empresas').select('*').eq('id', empresa.id).single(),
      supabase.from('veiculos').select('*').eq('id', vehicleId).single(),
    ]);
    if (company.error || vehicle.error || !company.data || !vehicle.data) {
      throw new Error('Saldo salvo. Atualize a página para conferir os valores.');
    }
    onEmpresaUpdated(company.data as EmpresaRow);
    onVeiculoUpdated(vehicle.data as VeiculoRow);
  };

  const openVehicleBalanceEdit = (vehicle: VeiculoRow, kind: 'debito' | 'credito') => {
    vehicleBalanceAttempt.current = null;
    setVehicleBalanceError('');
    setVehicleBalanceInput(Number(vehicle[kind] || 0).toFixed(2).replace('.', ','));
    setVehicleBalanceEdit({ vehicle, kind });
  };

  const requestVehicleBalanceEdit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!vehicleBalanceEdit) return;
    const raw = vehicleBalanceInput.trim();
    const parsed = Number(raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100000000 || Math.abs(Math.round(parsed * 100) - parsed * 100) > 0.000001) {
      setVehicleBalanceError('Informe um valor válido, maior ou igual a zero, com até duas casas decimais.');
      return;
    }
    const { vehicle, kind } = vehicleBalanceEdit;
    const previous = Number(vehicle[kind] || 0);
    if (parsed === previous) {
      setVehicleBalanceError('Informe um valor diferente do atual.');
      return;
    }
    const fingerprint = JSON.stringify([empresa.id, vehicle.id, kind, previous, parsed]);
    if (!vehicleBalanceAttempt.current || vehicleBalanceAttempt.current.fingerprint !== fingerprint) {
      vehicleBalanceAttempt.current = { fingerprint, key: crypto.randomUUID() };
    }
    const key = vehicleBalanceAttempt.current.key;
    const label = kind === 'debito' ? 'débito' : 'crédito';
    onRequestConfirmation({
      title: `Ajustar ${label} da placa ${vehicle.placa}?`,
      description: `O ${label} da placa mudará de ${formatBRL(previous)} para ${formatBRL(parsed)}.${kind === 'debito' ? ' A diferença também altera o débito geral da empresa.' : ' O crédito próprio da empresa permanece igual.'}`,
      confirmLabel: 'Confirmar ajuste', variant: 'edit',
      onConfirm: async () => {
        const { data: adjustmentId, error } = await supabase.rpc('gmg_ajustar_saldo_veiculo_v1', {
          p_chave: key, p_empresa_id: empresa.id, p_veiculo_id: vehicle.id,
          p_tipo: kind, p_valor_esperado: previous, p_novo_valor: parsed,
        });
        if (error) { setVehicleBalanceError(error.message); throw new Error(error.message); }
        if (typeof adjustmentId !== 'string' || !adjustmentId) throw new Error('O banco não confirmou o ajuste. Atualize a página antes de tentar novamente.');
        vehicleBalanceAttempt.current = null;
        setVehicleBalanceEdit(null);
        try { await refreshVehicleBalance(vehicle.id); } catch { /* O ajuste foi confirmado; o usuário pode atualizar a página. */ }
        onTriggerUndoNotification(`${label === 'débito' ? 'Débito' : 'Crédito'} da placa ${vehicle.placa} ajustado.`, async () => {
          const { error: undoError } = await supabase.rpc('gmg_desfazer_ajuste_saldo_veiculo_v1', { p_ajuste_id: adjustmentId });
          if (undoError) throw new Error(undoError.message);
          await refreshVehicleBalance(vehicle.id);
        });
      },
    });
  };

  if (loadingHistory) return <LoadingSkeleton kind="detail" label="Carregando dados da empresa" />;

  return (
    <div className="space-y-6">
      {/* 1. Cabeçalho & Dados Cadastrais da Empresa (Sem botão duplicado de Registrar Pagamento) */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
        <div className="px-6 py-5 bg-[#0B1120] text-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center shrink-0">
              <Building2 className="w-6 h-6 text-blue-400" />
            </div>

            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-widest text-blue-400 block">
                Gerenciamento da Empresa
              </span>

              <div className="flex items-center gap-2.5 mt-0.5">
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight truncate">
                  {empresa.nome}
                </h2>
                <button
                  type="button"
                  onClick={onOpenEditEmpresaPopup}
                  title="Editar dados da empresa"
                  aria-label="Editar dados da empresa"
                  className="p-2 rounded-xl bg-slate-800 hover:bg-[#1D63FF] text-slate-300 hover:text-white border border-slate-700 hover:border-blue-500 transition cursor-pointer shadow-xs"
                >
                  <Pencil className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 self-start sm:self-auto">
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-blue-500/15 border border-blue-400/30 text-blue-300 text-xs font-extrabold">
              <MapPin className="w-3.5 h-3.5 text-blue-400" />
              Posto {empresa.posto || 'Tupaciguara'}
            </span>
          </div>
        </div>

        <div className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <FileBadge className="w-3.5 h-3.5 text-blue-600" />
              CNPJ
            </span>
            <div className="text-sm font-bold text-slate-800 mt-1.5 truncate">
              {empresa.cnpj ? (
                empresa.cnpj
              ) : (
                <span className="text-slate-400 italic font-normal">Não cadastrado</span>
              )}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-blue-600" />
              Número de Telefone
            </span>
            <div className="text-sm font-bold text-slate-800 mt-1.5 truncate">
              {empresa.contato_whatsapp ? (
                empresa.contato_whatsapp
              ) : (
                <span className="text-slate-400 italic font-normal">Não cadastrado</span>
              )}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-blue-600" />
              Apelidos
            </span>
            <div
              title={empresa.apelidos || undefined}
              className="text-sm font-bold text-slate-800 mt-1.5 truncate"
            >
              {empresa.apelidos ? (
                empresa.apelidos
              ) : (
                <span className="text-slate-400 italic font-normal">Nenhum apelido</span>
              )}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-blue-600" />
              Posto Vinculado
            </span>
            <div className="text-sm font-extrabold text-blue-700 mt-1.5">
              {empresa.posto || 'Tupaciguara'}
            </div>
          </div>
        </div>
      </div>

      {/* 2. Cards Financeiros: Débito Atual (Fiado), Crédito Disponível (R$) e Crédito em Litros (S10, S500 e Arla) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="rounded-2xl bg-[#FFFBFB] border border-red-100 p-6 shadow-2xs flex flex-col justify-between min-h-[152px]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#991B1B]">
              Débito Atual (Fiado)
            </span>
            <button
              type="button"
              onClick={() => onOpenAdjustBalanceModal('debito')}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-red-600 hover:text-red-800 px-2 py-1 rounded-lg hover:bg-red-100/60 transition cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              Ajustar
            </button>
          </div>

          <div className="my-3">
            <div className="text-3xl sm:text-[34px] font-extrabold text-[#E11D48] tracking-tight tabular-nums">
              {formatBRL(Number(empresa.debito || 0))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-red-500 font-medium">
              Valor total em abastecimentos não pagos.
            </p>
            {openIndividualItems.length > 0 && (
              <span className="text-[11px] font-semibold text-red-700/80 bg-red-100/70 px-2 py-0.5 rounded-full">
                {openIndividualItems.length} abastecimento(s) em aberto (
                {formatBRL(somaTotalEmAberto)})
              </span>
            )}
          </div>
        </div>

        <div className="rounded-2xl bg-[#F7FEF9] border border-emerald-100 p-6 shadow-2xs flex flex-col justify-between min-h-[152px]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#065F46]">
              Crédito Disponível (Reais)
            </span>
            <button
              type="button"
              onClick={() => onOpenAdjustBalanceModal('credito')}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 hover:text-emerald-800 px-2 py-1 rounded-lg hover:bg-emerald-100/60 transition cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              Ajustar crédito geral
            </button>
          </div>

          <div className="my-3">
            <div className="text-3xl sm:text-[34px] font-extrabold text-[#16A34A] tracking-tight tabular-nums">
              {formatBRL(creditoTotalReais)}
            </div>
          </div>

          <div className="border-t border-emerald-100 pt-3 space-y-2 text-xs text-emerald-900">
            <div className="flex items-center justify-between gap-3">
              <span>Crédito geral da empresa</span>
              <span className="font-bold tabular-nums">{formatBRL(creditoGeralCentavos / 100)}</span>
            </div>
            {veiculosComCreditoIndividual.map((veiculo) => (
              <div key={veiculo.id} className="flex items-center justify-between gap-3">
                <span>Placa {veiculo.placa}</span>
                <span className="font-bold tabular-nums">{formatBRL(Number(veiculo.credito || 0))}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Card Dedicado: Créditos Disponíveis em Litros (Diesel S10, Diesel S500 e Arla 32) */}
      <div className="rounded-2xl bg-white border border-slate-200/90 p-6 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-blue-50 border border-blue-200/80 flex items-center justify-center">
              <Fuel className="w-4 h-4 text-blue-600" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Crédito Disponível em Litros (S10, S500 e Arla)
              </h3>
              <p className="text-[11px] text-slate-500">
                Saldos positivos em litros para abatimento nos abastecimentos da empresa
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenAdjustBalanceModal('litros_all')}
            className="inline-flex items-center gap-1.5 text-xs font-extrabold text-blue-600 hover:text-blue-800 px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100/80 border border-blue-200/60 transition cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
            Ajustar Todos os Litros
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* 1. Crédito Litros S10 */}
          <div className="rounded-xl bg-blue-50/50 border border-blue-200/70 p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-blue-900">
                <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-700 text-[10px] font-extrabold">
                  S10
                </span>
                Crédito Diesel S10
              </span>
              <button
                type="button"
                onClick={() => onOpenAdjustBalanceModal('litros_s10')}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:text-blue-800 px-2 py-0.5 rounded-lg hover:bg-blue-100/70 transition cursor-pointer"
              >
                <Pencil className="w-3 h-3" />
                Ajustar
              </button>
            </div>

            <div className="my-2.5 text-2xl font-extrabold text-blue-700 tracking-tight tabular-nums">
              {formatLitros(Number(empresa.credito_litros_s10 || 0))} L
            </div>

            <p className="text-[11px] text-blue-600/80 font-medium">
              Saldo disponível de Diesel S10
            </p>
          </div>

          {/* 2. Crédito Litros S500 */}
          <div className="rounded-xl bg-amber-50/50 border border-amber-200/70 p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-extrabold">
                  S500
                </span>
                Crédito Diesel S500
              </span>
              <button
                type="button"
                onClick={() => onOpenAdjustBalanceModal('litros_s500')}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 hover:text-amber-900 px-2 py-0.5 rounded-lg hover:bg-amber-100/70 transition cursor-pointer"
              >
                <Pencil className="w-3 h-3" />
                Ajustar
              </button>
            </div>

            <div className="my-2.5 text-2xl font-extrabold text-amber-700 tracking-tight tabular-nums">
              {formatLitros(Number(empresa.credito_litros_s500 || 0))} L
            </div>

            <p className="text-[11px] text-amber-700/80 font-medium">
              Saldo disponível de Diesel S500
            </p>
          </div>

          {/* 3. Crédito Litros Arla */}
          <div className="rounded-xl bg-purple-50/50 border border-purple-200/70 p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-purple-900">
                <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-700 text-[10px] font-extrabold">
                  ARLA
                </span>
                Crédito Arla 32
              </span>
              <button
                type="button"
                onClick={() => onOpenAdjustBalanceModal('litros_arla')}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-purple-700 hover:text-purple-900 px-2 py-0.5 rounded-lg hover:bg-purple-100/70 transition cursor-pointer"
              >
                <Pencil className="w-3 h-3" />
                Ajustar
              </button>
            </div>

            <div className="my-2.5 text-2xl font-extrabold text-purple-700 tracking-tight tabular-nums">
              {formatLitros(Number(empresa.credito_litros_arla || 0))} L
            </div>

            <p className="text-[11px] text-purple-700/80 font-medium">
              Saldo disponível de Arla 32
            </p>
          </div>
        </div>
      </div>

      {/* 3. Barra de Ações (Com APENAS UM botão de Registrar Pagamento), Busca por Placa, Período e Ver Planilha */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <CustomPlateFilter
            value={placaFilter}
            onChange={setPlacaFilter}
            placas={todasPlacasEmpresa}
            placeholder="Filtrar por placa (ex: PZB3I46)..."
          />

          <RangeDatePicker
            startDate={rangeStart}
            endDate={rangeEnd}
            onChangeRange={(s, e) => {
              setRangeStart(s);
              setRangeEnd(e);
            }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() =>
              setReportModal({
                mode: 'abastecimentos',
                items: filteredIndividualItems,
                placaLabel: placaFilter.trim()
                  ? placaFilter.trim().toUpperCase()
                  : 'TODAS AS PLACAS',
                periodoLabel: getPeriodoDisplayLabel(),
              })
            }
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold border border-slate-200/80 transition cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-blue-600" />
            Ver Planilha
          </button>

          {/* Novo Botão no Meio: Abastecimentos Pendentes + Conta de Créditos Usados */}
          <button
            type="button"
            onClick={() => setPendingCalcModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-extrabold border border-amber-300/90 shadow-2xs transition cursor-pointer"
          >
            <Calculator className="w-4 h-4 text-amber-600" />
            Abastecimentos Pendentes ({openIndividualItems.length})
          </button>

          <button
            type="button"
            onClick={handleOpenPayModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1D63FF] hover:bg-blue-700 text-white text-xs font-extrabold shadow-xs transition cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            Registrar Pagamento
          </button>
        </div>
      </div>

      {historyError && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{historyError}</span>
        </div>
      )}

      {/* =====================================================================
          4. TABELA DE TODOS OS ABASTECIMENTOS SEPARADOS POR PLACA E DATA/HORA (10 POR PÁGINA)
         ===================================================================== */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0">
              <Fuel className="w-5 h-5 text-[#1D63FF]" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 tracking-tight">
                Abastecimentos Separados por Placa e Data ({filteredIndividualItems.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Cada abastecimento individual separado por placa, data/hora, combustível e volume •
                10 por página
              </p>
            </div>
          </div>

          <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-600 text-xs font-bold">
            Página {cobrancasPage} de {totalCobrancasPages}
          </span>
        </div>

        {loadingHistory ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Carregando abastecimentos da empresa...
          </div>
        ) : paginatedIndividualItems.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Nenhum abastecimento encontrado para os filtros selecionados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/90 text-slate-500 font-bold border-b border-slate-200/80 uppercase text-[10px] tracking-wider">
                  <th className="py-3.5 px-5">Data & Hora</th>
                  <th className="py-3.5 px-4">Placa</th>
                  <th className="py-3.5 px-4 text-center">Combustível</th>
                  <th className="py-3.5 px-4 text-right">Volume</th>
                  <th className="py-3.5 px-4">Frentista</th>
                  <th className="py-3.5 px-4 text-right">Preço Unit.</th>
                  <th className="py-3.5 px-4 text-right">Valor Total</th>
                  <th className="py-3.5 px-4 text-right">Valor Pago</th>
                  <th className="py-3.5 px-4 text-right">Restante</th>
                  <th className="py-3.5 px-4 text-center">Status</th>
                  <th className="py-3.5 px-5 text-center">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedIndividualItems.map((item) => {
                  const isPago = item.statusItem === 'Pago';
                  const [datePart, timePart] = item.dataHoraDisplay.split(' ');
                  const isPaidViaLiterCredit =
                    isPago && item.valorLiquidoItem === 0 && item.valorBruto > 0;
                  const fuelUpper = item.combustivel.trim().toUpperCase();
                  const dotColor = fuelUpper.includes('ARLA')
                    ? 'bg-purple-500'
                    : fuelUpper.includes('S500')
                    ? 'bg-amber-500'
                    : 'bg-blue-600';

                  return (
                    <tr
                      key={item.uid}
                      className="group hover:bg-blue-50/30 transition-colors"
                    >
                      {/* Data & Hora elegantes */}
                      <td className="py-3.5 px-5 whitespace-nowrap tabular-nums">
                        <div className="font-bold text-slate-900">{datePart}</div>
                        {timePart && (
                          <div className="text-[11px] font-medium text-slate-400 mt-0.5">
                            {timePart}
                          </div>
                        )}
                      </td>

                      {/* Placa estilo chip Mercosul */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-white border border-slate-200 shadow-2xs text-[11px] font-extrabold text-slate-800 tracking-wider">
                          {item.placa}
                        </span>
                      </td>

                      {/* Combustível com indicador colorido */}
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-extrabold ${getFuelBadgeClasses(
                            item.combustivel
                          )}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
                          {item.combustivel}
                        </span>
                      </td>

                      {/* Volume */}
                      <td className="py-3.5 px-4 text-right font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatLitros(item.litros)}{' '}
                        <span className="text-slate-400 font-semibold">L</span>
                      </td>

                      {/* Frentista */}
                      <td className="py-3.5 px-4 text-slate-600 font-medium whitespace-nowrap">
                        {item.frentista}
                      </td>

                      {/* Preço Unitário */}
                      <td className="py-3.5 px-4 text-right text-slate-500 font-semibold tabular-nums whitespace-nowrap">
                        {formatBRL(item.precoUnitario)}
                      </td>

                      {/* Valor Total */}
                      <td className="py-3.5 px-4 text-right font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatBRL3Decimals(item.valorBruto)}
                      </td>

                      {/* Valor Pago */}
                      <td className="py-3.5 px-4 text-right tabular-nums whitespace-nowrap">
                        {isPaidViaLiterCredit ? (
                          <span
                            title="Abatido com crédito em litros da empresa"
                            className="inline-flex items-center px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 text-[10px] font-bold border border-blue-200/60"
                          >
                            Crédito Litros
                          </span>
                        ) : (
                          <span
                            className={`font-bold ${
                              item.valorPagoItem > 0
                                ? 'text-emerald-600'
                                : 'text-slate-400'
                            }`}
                          >
                            {formatBRL(item.valorPagoItem)}
                          </span>
                        )}
                      </td>

                      {/* Restante (só fica vermelho quando realmente há valor pendente > 0) */}
                      <td className="py-3.5 px-4 text-right tabular-nums whitespace-nowrap">
                        <span
                          className={`font-extrabold ${
                            item.restanteItem > 0.009
                              ? 'text-red-600'
                              : 'text-slate-400 font-medium'
                          }`}
                        >
                          {formatBRL(item.restanteItem)}
                        </span>
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-extrabold ${
                            isPago
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                              : 'bg-red-50 text-red-700 border border-red-200/80'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isPago ? 'bg-emerald-500' : 'bg-red-500'
                            }`}
                          />
                          {isPago ? 'Pago' : 'Pendente'}
                        </span>
                      </td>

                      {/* Ações */}
                      <td className="py-3.5 px-5 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1 bg-slate-50 border border-slate-200/80 rounded-xl p-1">
                          <button
                            type="button"
                            onClick={() => {
                              const placaItems = filteredIndividualItems.filter(
                                (x) => x.placa === item.placa
                              );
                              setReportModal({
                                mode: 'abastecimentos',
                                items: placaItems,
                                placaLabel: item.placa,
                                periodoLabel: getPeriodoDisplayLabel(),
                              });
                            }}
                            title={`Ver Planilha da placa ${item.placa}`}
                            className="p-1.5 rounded-lg hover:bg-white hover:shadow-2xs text-slate-500 hover:text-blue-600 transition cursor-pointer"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5" />
                          </button>

                          {priceRpcEnabled && item.itemIndex >= 0 ? (
                            <button type="button" onClick={() => handleOpenEditIndividualItem(item)}
                              title="Alterar preço e recalcular saldo" className="p-1.5 rounded-lg text-amber-600 hover:bg-white cursor-pointer">
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400" title="Ajuste de preço aguarda validação da operação atômica">Ajustes suspensos</span>
                          )}
                          {item.itemIndex >= 0 && <button type="button" onClick={() => handleRequestDeleteIndividualItem(item)}
                            title="Excluir abastecimento e recalcular saldos" aria-label={`Excluir abastecimento da placa ${item.placa}`}
                            className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {totalCobrancasPages > 1 && (
          <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200/80 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setCobrancasPage((p) => Math.max(1, p - 1))}
              disabled={cobrancasPage === 1}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" /> Anterior
            </button>

            <div className="flex items-center gap-1">
              {Array.from({ length: totalCobrancasPages }).map((_, idx) => {
                const pageNum = idx + 1;
                if (
                  totalCobrancasPages > 7 &&
                  pageNum !== 1 &&
                  pageNum !== totalCobrancasPages &&
                  Math.abs(pageNum - cobrancasPage) > 1
                ) {
                  if (pageNum === 2 || pageNum === totalCobrancasPages - 1) {
                    return (
                      <span key={pageNum} className="px-1.5 text-xs text-slate-400">
                        ...
                      </span>
                    );
                  }
                  return null;
                }
                return (
                  <button
                    key={pageNum}
                    type="button"
                    onClick={() => setCobrancasPage(pageNum)}
                    className={`w-8 h-8 rounded-lg text-xs font-bold transition cursor-pointer ${
                      cobrancasPage === pageNum
                        ? 'bg-[#1D63FF] text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {pageNum}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() =>
                setCobrancasPage((p) => Math.min(totalCobrancasPages, p + 1))
              }
              disabled={cobrancasPage === totalCobrancasPages}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              Próxima <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* =====================================================================
          5. TABELA DE PAGAMENTOS DA EMPRESA (10 POR PÁGINA)
         ===================================================================== */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              Pagamentos Registrados ({filteredPagamentos.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Histórico completo de pagamentos da empresa • Exibindo 10 por página
            </p>
          </div>
          <span className="text-xs font-bold text-slate-500">
            Página {pagamentosPage} de {totalPagamentosPages}
          </span>
        </div>

        {loadingHistory ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Carregando pagamentos da empresa...
          </div>
        ) : paginatedPagamentos.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Nenhum pagamento encontrado para os filtros selecionados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200/80 uppercase text-[10px] tracking-wider">
                  <th className="py-3 px-4">Data</th>
                  <th className="py-3 px-4">Método</th>
                  <th className="py-3 px-4 text-right">Valor Pago</th>
                  <th className="py-3 px-4">Bom Para / Cheque</th>
                  <th className="py-3 px-4">Observação</th>
                  <th className="py-3 px-4 text-center">Comprovante</th>
                  <th className="py-3 px-4 text-center">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedPagamentos.map((pag) => (
                  <tr key={pag.id} className="hover:bg-slate-50/80 transition">
                    <td className="py-3 px-4 font-bold text-slate-900 whitespace-nowrap">
                      {formatISODateBR(pag.data_pagamento)}
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-800 font-bold text-[11px]">
                        {pag.metodo_pagamento === 'Outro'
                          ? 'Outros'
                          : pag.metodo_pagamento || 'Não informado'}
                      </span>
                    </td>

                    <td className="py-3 px-4 text-right font-extrabold text-emerald-600 tabular-nums whitespace-nowrap">
                      {formatBRL(Number(pag.valor || 0))}
                    </td>

                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {pag.cheque_data_bom_para ? (
                        <span className="font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded">
                          Bom para: {formatISODateBR(pag.cheque_data_bom_para)}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>

                    <td className="py-3 px-4 text-slate-600 max-w-xs truncate">
                      {pag.cheque_observacao || '—'}
                    </td>

                    <td className="py-3 px-4 text-center whitespace-nowrap">
                      {pag.url_comprovante ? (
                        <a
                          href={pag.url_comprovante}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-[11px]"
                        >
                          <ExternalLink className="w-3 h-3" />
                          Abrir
                        </a>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-center whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setReportModal({
                              mode: 'pagamento',
                              singlePagamento: pag,
                              placaLabel: 'PAGAMENTO',
                              periodoLabel: formatISODateBR(pag.data_pagamento),
                            })
                          }
                          title="Ver Planilha deste pagamento"
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-blue-50 text-slate-600 hover:text-blue-600 transition cursor-pointer"
                        >
                          <FileSpreadsheet className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenEditPagamento(pag)}
                          title="Editar pagamento"
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-amber-50 text-slate-600 hover:text-amber-700 transition cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRequestDeletePagamento(pag)}
                          title="Excluir pagamento"
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-red-50 text-slate-600 hover:text-red-600 transition cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPagamentosPages > 1 && (
          <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200/80 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setPagamentosPage((p) => Math.max(1, p - 1))}
              disabled={pagamentosPage === 1}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" /> Anterior
            </button>

            <div className="flex items-center gap-1">
              {Array.from({ length: totalPagamentosPages }).map((_, idx) => {
                const pageNum = idx + 1;
                if (
                  totalPagamentosPages > 7 &&
                  pageNum !== 1 &&
                  pageNum !== totalPagamentosPages &&
                  Math.abs(pageNum - pagamentosPage) > 1
                ) {
                  if (pageNum === 2 || pageNum === totalPagamentosPages - 1) {
                    return (
                      <span key={pageNum} className="px-1.5 text-xs text-slate-400">
                        ...
                      </span>
                    );
                  }
                  return null;
                }
                return (
                  <button
                    key={pageNum}
                    type="button"
                    onClick={() => setPagamentosPage(pageNum)}
                    className={`w-8 h-8 rounded-lg text-xs font-bold transition cursor-pointer ${
                      pagamentosPage === pageNum
                        ? 'bg-[#1D63FF] text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {pageNum}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() =>
                setPagamentosPage((p) => Math.min(totalPagamentosPages, p + 1))
              }
              disabled={pagamentosPage === totalPagamentosPages}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              Próxima <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs" aria-label="Veículos da empresa">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div className="flex items-center gap-2.5"><Truck className="h-5 w-5 text-blue-600" /><div><h3 className="font-extrabold text-slate-900">Veículos da empresa</h3><p className="text-xs text-slate-500">{veiculosOrdenados.length} placa(s) cadastrada(s)</p></div></div>
          <div className="flex flex-wrap gap-2 text-xs font-bold"><span className="rounded-lg bg-red-50 px-3 py-2 text-red-700">Débitos das placas: {formatBRL(debitoTotalVeiculos)}</span><span className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-700">Créditos das placas: {formatBRL(creditoTotalVeiculos)}</span></div>
        </div>
        {veiculosOrdenados.length ? <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-sm"><thead className="bg-slate-100 text-xs uppercase text-slate-600"><tr><th className="px-5 py-3 text-left">Placa</th><th className="px-5 py-3 text-left">Modelo</th><th className="px-5 py-3 text-right">Débito</th><th className="px-5 py-3 text-right">Crédito</th></tr></thead><tbody>{veiculosOrdenados.map((vehicle) => <tr key={vehicle.id} className="border-t border-slate-100"><td className="px-5 py-3 font-extrabold text-blue-700">{vehicle.placa}</td><td className="px-5 py-3 text-slate-600">{vehicle.modelo || 'Não informado'}</td><td className="px-5 py-3 text-right font-bold tabular-nums text-red-700"><div className="flex items-center justify-end gap-2"><span>{formatBRL(Number(vehicle.debito || 0))}</span><button type="button" onClick={() => openVehicleBalanceEdit(vehicle, 'debito')} title={`Editar débito da placa ${vehicle.placa}`} aria-label={`Editar débito da placa ${vehicle.placa}`} className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 cursor-pointer"><Pencil className="h-3.5 w-3.5" /></button></div></td><td className="px-5 py-3 text-right font-bold tabular-nums text-emerald-700"><div className="flex items-center justify-end gap-2"><span>{formatBRL(Number(vehicle.credito || 0))}</span><button type="button" onClick={() => openVehicleBalanceEdit(vehicle, 'credito')} title={`Editar crédito da placa ${vehicle.placa}`} aria-label={`Editar crédito da placa ${vehicle.placa}`} className="rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-50 cursor-pointer"><Pencil className="h-3.5 w-3.5" /></button></div></td></tr>)}</tbody></table></div> : <p className="px-5 py-8 text-center text-sm text-slate-500">Nenhum veículo cadastrado nesta empresa. As placas importadas em novas cobranças são cadastradas automaticamente.</p>}
        <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">Os saldos das placas podem diferir do saldo geral da empresa quando há abastecimentos sem placa ou lançamentos antigos.</p>
      </section>

      {vehicleBalanceEdit && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={requestVehicleBalanceEdit} className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-slate-950 px-5 py-4 text-white">
              <div><p className="text-[11px] font-bold uppercase tracking-wider text-blue-300">Placa {vehicleBalanceEdit.vehicle.placa}</p><h3 className="text-lg font-extrabold">Ajustar {vehicleBalanceEdit.kind === 'debito' ? 'débito' : 'crédito'}</h3></div>
              <button type="button" onClick={() => setVehicleBalanceEdit(null)} aria-label="Fechar ajuste" className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 cursor-pointer"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-4 p-5">
              <p className="text-sm text-slate-600">Valor atual: <strong>{formatBRL(Number(vehicleBalanceEdit.vehicle[vehicleBalanceEdit.kind] || 0))}</strong></p>
              <div><label htmlFor="novo-saldo-veiculo" className="mb-1 block text-xs font-bold text-slate-700">Novo valor (R$)</label><input id="novo-saldo-veiculo" value={vehicleBalanceInput} onChange={(event) => setVehicleBalanceInput(event.target.value)} inputMode="decimal" autoFocus className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 font-bold outline-none focus:border-blue-500" /></div>
              <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{vehicleBalanceEdit.kind === 'debito' ? 'A diferença também altera o débito geral da empresa.' : 'O crédito próprio da empresa fica igual. O total exibido soma os créditos das placas.'}</p>
              {vehicleBalanceError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{vehicleBalanceError}</p>}
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" onClick={() => setVehicleBalanceEdit(null)} className="rounded-xl bg-slate-100 px-4 py-2 text-xs font-bold cursor-pointer">Cancelar</button><button type="submit" className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white cursor-pointer">Salvar ajuste</button></div>
            </div>
          </form>
        </div>
      )}

      {/* =====================================================================
          POP-UP 1: REGISTRAR PAGAMENTO (Abastecimentos Separados por Data e Placa)
         ===================================================================== */}
      {payModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-[#0B1120] text-white flex items-center justify-between shrink-0">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-400 block">
                  Baixa de Abastecimentos & Recebimento
                </span>
                <h3 className="text-base font-extrabold tracking-tight">
                  Registrar Pagamento — {empresa.nome}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPayModalOpen(false)}
                disabled={submittingPayment}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleConfirmRegisterPayment}
              className="p-6 overflow-y-auto space-y-5 flex-1"
            >
              {!paymentRpcEnabled && <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">A gravação de pagamentos está temporariamente bloqueada enquanto a operação transacional é validada no Supabase de testes. Você pode conferir os valores nesta prévia.</div>}
              {payError && (
                <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{payError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Data do Pagamento
                  </label>
                  <SingleDatePicker value={payDate} onChange={setPayDate} />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Método de Pagamento
                  </label>
                  <CustomSelect
                    value={payMethod}
                    onChange={(val) => setPayMethod(val)}
                    options={PAYMENT_METHOD_OPTIONS}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Valor Pago (R$)
                  </label>
                  <input
                    type="text"
                    required
                    value={payAmountInput}
                    onChange={(e) => setPayAmountInput(e.target.value)}
                    placeholder="Ex: 2000,00"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-extrabold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              {payMethod === 'Cheque' && (
                <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-amber-900 mb-1">
                      Cheque Bom Para (Opcional)
                    </label>
                    <SingleDatePicker
                      value={payChequeBomPara}
                      onChange={setPayChequeBomPara}
                      placeholder="Selecionar data 'Bom para'"
                      allowClear
                    />
                  </div>
                  <div className="flex items-center text-xs text-amber-800">
                    Caso o cheque seja pré-datado, selecione a data no calendário ao lado e anexe a
                    foto do cheque abaixo.
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Anexar Comprovante (PDF, Foto do Cheque, Imagem ou Dinheiro)
                  </label>
                  <CustomFileInput
                    value={payFile}
                    onChange={setPayFile}
                    accept="image/*,.pdf"
                    placeholder="Escolher arquivo (PDF, JPG, PNG)..."
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Observação {payMethod === 'Outro' ? '(Obrigatório para Outros)' : '(Opcional)'}
                  </label>
                  <input
                    type="text"
                    value={payObservacao}
                    onChange={(e) => setPayObservacao(e.target.value)}
                    placeholder={
                      payMethod === 'Outro'
                        ? 'Descreva o método ou observação do pagamento...'
                        : 'Observação sobre o pagamento ou cheque...'
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              {/* Lista de Abastecimentos em Aberto Separados Individualmente por Data e Placa */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-4 py-3 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-extrabold text-slate-900">
                      Selecionar Abastecimentos em Aberto por Data e Placa (
                      {openIndividualItems.length})
                    </span>
                    <p className="text-[11px] text-slate-500">
                      Cada placa e abastecimento separado individualmente • Marque um, vários ou
                      todos
                    </p>
                  </div>

                  {openIndividualItems.length > 0 && (
                    <div className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:border-blue-500 transition">
                      <CustomCheckbox
                        checked={isAllOpenSelected}
                        indeterminate={
                          selectedItemUids.length > 0 && !isAllOpenSelected
                        }
                        onChange={handleToggleSelectAllOpen}
                        label={`Selecionar Todos (${formatBRL(somaTotalEmAberto)})`}
                      />
                    </div>
                  )}
                </div>

                {somaTotalEmAberto > Math.max(0, Number(empresa.debito || 0)) + 0.01 && (
                  <p role="status" className="mx-4 my-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    O histórico marcado como pendente soma {formatBRL(somaTotalEmAberto)}, mas o débito atual da empresa é {formatBRL(Number(empresa.debito || 0))}. Confira os abastecimentos selecionados; o abatimento fica limitado ao débito atual.
                  </p>
                )}
                {openIndividualItems.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    Esta empresa não possui abastecimentos pendentes no momento. Qualquer valor
                    registrado será adicionado ao Crédito Disponível.
                  </div>
                ) : (
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                    {openIndividualItems.map((item) => {
                      const isChecked = selectedItemUids.includes(item.uid);

                      return (
                        <div
                          key={item.uid}
                          onClick={() => handleToggleItemSelect(item.uid)}
                          className={`px-4 py-3 flex items-center justify-between gap-3 cursor-pointer transition ${
                            isChecked ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <div className="mt-0.5">
                              <CustomCheckbox
                                checked={isChecked}
                                onChange={() => handleToggleItemSelect(item.uid)}
                              />
                            </div>

                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-extrabold text-slate-900 tabular-nums">
                                  {item.dataHoraDisplay}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-[#13345B] text-white text-[10px] font-extrabold tracking-wider">
                                  Placa: {item.placa}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${getFuelBadgeClasses(
                                    item.combustivel
                                  )}`}
                                >
                                  {item.combustivel}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] text-slate-600">
                                <span>
                                  <strong>Volume:</strong> {formatLitros(item.litros)} L
                                </span>
                                <span>
                                  <strong>Preço Unit.:</strong> {formatBRL(item.precoUnitario)}
                                </span>
                                <span>
                                  <strong>Frentista:</strong> {item.frentista}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className="text-xs font-extrabold text-red-600 tabular-nums">
                              Restante: {formatBRL(item.restanteItem)}
                            </div>
                            <div className="text-[10px] text-slate-500 tabular-nums">
                              Cobrado: {formatBRL(item.valorLiquidoItem)} • Pago:{' '}
                              {formatBRL(item.valorPagoItem)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">
                    Total dos abastecimentos selecionados ({paymentSimulation.selecionados.length}):
                  </span>
                  <span className="font-bold tabular-nums">
                    {formatBRL(paymentSimulation.totalSelecionado)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Valor que será abatido agora:</span>
                  <span className="font-extrabold text-emerald-400 tabular-nums">
                    {formatBRL(paymentSimulation.valorAbatidoNosAbastecimentos)}
                  </span>
                </div>
                {paymentSimulation.saldoDevedorRestanteSelecionados > 0 && (
                  <div className="flex items-center justify-between text-amber-300">
                    <span>Restante pendente nos selecionados após pagamento:</span>
                    <span className="font-extrabold tabular-nums">
                      {formatBRL(paymentSimulation.saldoDevedorRestanteSelecionados)}
                    </span>
                  </div>
                )}
                {paymentSimulation.sobraParaCredito > 0 && (
                  <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-emerald-300">
                    <span>
                      Valor pago a mais (vai para{' '}
                      <strong>
                        {paymentSimulation.isSinglePlacaTarget &&
                        paymentSimulation.targetPlacaIndividual
                          ? `Crédito Individual da Placa ${paymentSimulation.targetPlacaIndividual}`
                          : 'Crédito Geral da Empresa'}
                      </strong>
                      ):
                    </span>
                    <span className="font-extrabold text-sm tabular-nums">
                      +{formatBRL(paymentSimulation.sobraParaCredito)}
                    </span>
                  </div>
                )}
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setPayModalOpen(false)}
                  disabled={submittingPayment}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submittingPayment || !paymentRpcEnabled}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-xs transition cursor-pointer disabled:opacity-40"
                >
                  {submittingPayment ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  Confirmar Pagamento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          POP-UP 2: EDITAR ABASTECIMENTO INDIVIDUAL (Placa, Combustível, Litros e Valores)
         ===================================================================== */}
      {editingItem && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden">
            <div className="px-6 py-4 bg-[#0B1120] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Pencil className="w-4 h-4 text-amber-400" />
                <h3 className="text-base font-extrabold">
                  Editar Abastecimento — Placa {editingItem.placa}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleRequestSaveEditItem} className="p-6 space-y-4">
              {editCobError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                  {editCobError}
                </div>
              )}

              <p className="text-xs text-slate-600">Placa {editingItem.placa} · {editingItem.combustivel} · {formatLitros(editingItem.litros)} L</p>
              <p className="text-xs text-slate-600">Preço atual: {formatBRL(editingItem.precoUnitario)} por litro</p>
              <label className="block text-xs font-bold text-slate-700" htmlFor="gmg-novo-preco">Novo preço por litro (R$)</label>
              <input id="gmg-novo-preco" inputMode="decimal" value={editItemPrecoUnit}
                onChange={(event) => setEditItemPrecoUnit(event.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold" />
              <p className="text-xs text-slate-500">O sistema recalcula o abatimento em litros, placa e reais, o valor líquido e o saldo. Se o novo valor ficar abaixo do que já foi pago, a diferença vira crédito da empresa.</p>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#1D63FF] hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  Salvar Abastecimento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          POP-UP 3: EDITAR PAGAMENTO
         ===================================================================== */}
      {editingPagamento && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-6 py-4 bg-[#0B1120] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Pencil className="w-4 h-4 text-amber-400" />
                <h3 className="text-base font-extrabold">Editar Pagamento</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingPagamento(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleRequestSaveEditPagamento} className="p-6 space-y-4">
              {editPagError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                  {editPagError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Data do Pagamento
                </label>
                <SingleDatePicker value={editPagDate} onChange={setEditPagDate} />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Método de Pagamento
                </label>
                <CustomSelect
                  value={editPagMethod as 'Pix' | 'Dinheiro' | 'Cheque' | 'Outro'}
                  onChange={(val) => setEditPagMethod(val)}
                  options={PAYMENT_METHOD_OPTIONS}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Valor Pago (R$)
                </label>
                <input
                  type="text"
                  value={editPagValor}
                  onChange={(event) => setEditPagValor(event.target.value)}
                  inputMode="decimal"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-extrabold"
                />
                <p className="mt-1 text-[11px] text-slate-500">Ao salvar, o valor é redistribuído entre os abastecimentos pendentes. O excedente vira crédito.</p>
              </div>

              {editPagMethod === 'Cheque' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Bom Para
                  </label>
                  <SingleDatePicker
                    value={editPagBomPara}
                    onChange={setEditPagBomPara}
                    allowClear
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Observação
                </label>
                <input
                  type="text"
                  value={editPagObs}
                  onChange={(e) => setEditPagObs(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditingPagamento(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#1D63FF] hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  Salvar Pagamento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          POP-UP 4: VER PLANILHA / RELATÓRIO DE ABASTECIMENTOS (Fiel à img 03: Separado por Placa!)
         ===================================================================== */}
      {reportModal && (
        <div className="gmg-printable-backdrop fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
          <div
            id="gmg-report-planilha-modal"
            className="gmg-printable-report bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden"
          >
            {/* Cabeçalho Fiel à img 03 */}
            <div className="px-6 py-5 bg-white border-b-2 border-[#13345B] flex flex-col md:flex-row md:items-center md:justify-between gap-4 shrink-0">
              <div className="min-w-0 flex-1">
                <h2 className="text-lg sm:text-xl font-extrabold text-[#13345B] tracking-tight uppercase">
                  GMG APP - RELATÓRIO DE ABASTECIMENTOS
                </h2>
                <p className="text-xs font-semibold text-slate-500 mt-1 uppercase tracking-wide">
                  EMPRESA: <strong className="text-slate-900">{empresa.nome}</strong> | PLACA:{' '}
                  <strong className="text-slate-900">{reportModal.placaLabel}</strong> | PERÍODO:{' '}
                  <strong className="text-slate-900">{reportModal.periodoLabel}</strong>
                  {reportModal.items ? (
                    <>
                      {' '}
                      | ITENS: <strong className="text-slate-900">{reportModal.items.length}</strong>
                    </>
                  ) : null}
                </p>
              </div>

              <div className="gmg-no-print flex items-center gap-2.5 shrink-0 self-start md:self-center">
                <button
                  type="button"
                  onClick={() =>
                    printFullReportElement(
                      'gmg-report-planilha-modal',
                      `Relatório de Abastecimentos - ${empresa.nome}`
                    )
                  }
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-extrabold whitespace-nowrap shadow-xs transition cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 shrink-0" />
                  Imprimir / PDF
                </button>

                <button
                  type="button"
                  onClick={handleExportReportCSV}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold whitespace-nowrap shadow-xs transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  Baixar .CSV
                </button>

                <button
                  type="button"
                  onClick={() => setReportModal(null)}
                  className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold whitespace-nowrap transition cursor-pointer"
                >
                  Fechar
                </button>
              </div>
            </div>

            {/* Corpo do Relatório Separado por Placa (Fiel à img 03) */}
            <div className="gmg-printable-scroll-body p-6 overflow-y-auto space-y-6 bg-[#F8FAFC]">
              {reportModal.mode === 'pagamento' && reportModal.singlePagamento ? (
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#13345B] text-white font-bold">
                        <th className="py-3 px-4">Data</th>
                        <th className="py-3 px-4">Método</th>
                        <th className="py-3 px-4 text-right">Valor Pago</th>
                        <th className="py-3 px-4">Bom Para</th>
                        <th className="py-3 px-4">Observação</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td className="py-3 px-4 font-bold">
                          {formatISODateBR(reportModal.singlePagamento.data_pagamento)}
                        </td>
                        <td className="py-3 px-4 font-bold">
                          {reportModal.singlePagamento.metodo_pagamento || '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-extrabold text-emerald-600">
                          {formatBRL(Number(reportModal.singlePagamento.valor || 0))}
                        </td>
                        <td className="py-3 px-4">
                          {formatISODateBR(
                            reportModal.singlePagamento.cheque_data_bom_para
                          )}
                        </td>
                        <td className="py-3 px-4">
                          {reportModal.singlePagamento.cheque_observacao || '—'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              ) : reportPlatesGroups.length === 0 ? (
                <div className="p-12 bg-white rounded-2xl border border-slate-200 text-center text-sm text-slate-500">
                  Nenhum abastecimento encontrado para o período/placa selecionado.
                </div>
              ) : (
                reportPlatesGroups.map((group) => (
                  <div
                    key={group.placa}
                    className="bg-white rounded-xl border border-slate-200/90 shadow-xs overflow-hidden"
                  >
                    {/* Topo do Bloco da Placa (ex: [PZB3I46] (Importado) --- 10 abastecimento(s) • 2.648,88 L • R$ 16.512,764) */}
                    <div className="px-5 py-3.5 bg-white flex flex-wrap items-center justify-between gap-2 border-b border-slate-200">
                      <div className="flex items-center gap-2.5">
                        <span className="px-3 py-1 rounded-md bg-[#1D4ED8] text-white text-xs font-extrabold tracking-wider">
                          {group.placa}
                        </span>
                        <span className="text-xs font-semibold text-slate-500">
                          ({group.modelo})
                        </span>
                      </div>

                      <div className="text-xs font-extrabold text-slate-700 tabular-nums">
                        {group.items.length} abastecimento(s) •{' '}
                        {formatLitros(group.totalLitros)} L •{' '}
                        <span className="text-[#1D4ED8]">
                          {formatBRL3Decimals(group.totalValorBruto)}
                        </span>
                      </div>
                    </div>

                    {/* Tabela de Abastecimentos daquela Placa */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50/90 text-slate-500 font-bold border-b border-slate-200/80 uppercase text-[10px] tracking-wider">
                            <th className="py-3 px-4">Data/Hora</th>
                            <th className="py-3 px-4">Empresa</th>
                            <th className="py-3 px-4 text-center">Placa</th>
                            <th className="py-3 px-4 text-center">Combustível</th>
                            <th className="py-3 px-4 text-right">Volume (l)</th>
                            <th className="py-3 px-4">Frentista</th>
                            <th className="py-3 px-4 text-right">Preço Unit.</th>
                            <th className="py-3 px-4 text-right">Valor Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {group.items.map((it) => (
                            <tr key={it.uid} className="hover:bg-slate-50">
                              <td className="py-2.5 px-4 font-medium text-slate-700 tabular-nums whitespace-nowrap">
                                {it.dataHoraDisplay}
                              </td>
                              <td className="py-2.5 px-4 font-extrabold text-slate-900">
                                {it.empresaNome}
                              </td>
                              <td className="py-2.5 px-4 text-center whitespace-nowrap">
                                <span className="px-2.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-extrabold text-slate-700">
                                  {it.placa}
                                </span>
                              </td>
                              <td className="py-2.5 px-4 text-center whitespace-nowrap">
                                <span
                                  className={`inline-block px-2.5 py-0.5 rounded text-[11px] font-extrabold ${getFuelBadgeClasses(
                                    it.combustivel
                                  )}`}
                                >
                                  {it.combustivel}
                                </span>
                              </td>
                              <td className="py-2.5 px-4 text-right font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                                {formatLitros(it.litros)} L
                              </td>
                              <td className="py-2.5 px-4 text-slate-600 font-medium">
                                {it.frentista}
                              </td>
                              <td className="py-2.5 px-4 text-right text-slate-600 font-semibold tabular-nums whitespace-nowrap">
                                {formatBRL(it.precoUnitario)}
                              </td>
                              <td className="py-2.5 px-4 text-right font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                                {formatBRL3Decimals(it.valorBruto)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="bg-slate-50/90 border-t border-slate-200 font-extrabold text-slate-900">
                            <td colSpan={4} className="py-3 px-4 uppercase text-xs">
                              SUBTOTAL DA PLACA {group.placa}
                            </td>
                            <td className="py-3 px-4 text-right tabular-nums text-xs">
                              {formatLitros(group.totalLitros)} L
                            </td>
                            <td colSpan={2} />
                            <td className="py-3 px-4 text-right text-sm text-[#13345B] tabular-nums">
                              {formatBRL3Decimals(group.totalValorBruto)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          POP-UP 5: ABASTECIMENTOS PENDENTES + CONTA DE CRÉDITOS USADOS + IMPRIMIR
         ===================================================================== */}
      {pendingCalcModalOpen && (() => {
        // Cobranças que possuem saldo pendente
        const pendingCobrancas = cobrancas
          .filter((c) => {
            const liq = Number(c.valor_liquido ?? c.valor_total ?? 0);
            const pag = Number(c.valor_pago ?? 0);
            return c.status === 'Pendente' && Math.max(0, liq - pag) > 0.009;
          })
          .sort((a, b) => b.data_cobranca.localeCompare(a.data_cobranca));

        // Cálculos consolidados de todas as cobranças pendentes
        let somaBrutaTotal = 0;
        let somaCreditoLitrosS10Reais = 0;
        let somaLitrosS10Usados = 0;
        let somaCreditoLitrosS500Reais = 0;
        let somaLitrosS500Usados = 0;
        let somaCreditoLitrosArlaReais = 0;
        let somaLitrosArlaUsados = 0;
        let somaCreditoReaisGeralUsado = 0;
        let somaCreditoPlacaUsado = 0;
        let somaPagamentosParciais = 0;
        let somaFinalRestanteAPagar = 0;

        const detailedBlocks = pendingCobrancas.map((cob) => {
          const cobItems = allIndividualItems.filter((it) => it.cobrancaId === cob.id);
          const pS10 = Number(cob.preco_s10 || 0);
          const pS500 = Number(cob.preco_s500 || 0);
          const pArla = Number(cob.preco_arla || 0);

          const lS10 = Number(cob.litros_s10 || 0);
          const lS500 = Number(cob.litros_s500 || 0);
          const lArla = Number(cob.litros_arla || 0);

          const brutoCalculado =
            cobItems.length > 0
              ? Number(cobItems.reduce((acc, i) => acc + i.valorBruto, 0).toFixed(2))
              : Number((lS10 * pS10 + lS500 * pS500 + lArla * pArla).toFixed(2));

          const valorBrutoCob = Math.max(brutoCalculado, Number(cob.valor_total || 0));

          const credLitS10 = Number(cob.litros_s10_credito_usado || 0);
          const credLitS10Reais = Number((credLitS10 * pS10).toFixed(2));

          const credLitS500 = Number(cob.litros_s500_credito_usado || 0);
          const credLitS500Reais = Number((credLitS500 * pS500).toFixed(2));

          const credLitArla = Number(cob.litros_arla_credito_usado || 0);
          const credLitArlaReais = Number((credLitArla * pArla).toFixed(2));

          const credReais = Number(cob.credito_reais_usado || 0);
          const credPlaca = Number(cob.credito_placa_usado || 0);

          const totalCreditoUsadoCob = Number(
            (
              credLitS10Reais +
              credLitS500Reais +
              credLitArlaReais +
              credReais +
              credPlaca
            ).toFixed(2)
          );

          const valorLiquidoCob = Number(cob.valor_liquido ?? cob.valor_total ?? 0);
          const valorPagoCob = Number(cob.valor_pago ?? 0);
          const valorFinalAposDescontar = Math.max(
            0,
            Number((valorLiquidoCob - valorPagoCob).toFixed(2))
          );

          somaBrutaTotal = Number((somaBrutaTotal + valorBrutoCob).toFixed(2));
          somaLitrosS10Usados = Number((somaLitrosS10Usados + credLitS10).toFixed(2));
          somaCreditoLitrosS10Reais = Number(
            (somaCreditoLitrosS10Reais + credLitS10Reais).toFixed(2)
          );
          somaLitrosS500Usados = Number((somaLitrosS500Usados + credLitS500).toFixed(2));
          somaCreditoLitrosS500Reais = Number(
            (somaCreditoLitrosS500Reais + credLitS500Reais).toFixed(2)
          );
          somaLitrosArlaUsados = Number((somaLitrosArlaUsados + credLitArla).toFixed(2));
          somaCreditoLitrosArlaReais = Number(
            (somaCreditoLitrosArlaReais + credLitArlaReais).toFixed(2)
          );
          somaCreditoReaisGeralUsado = Number(
            (somaCreditoReaisGeralUsado + credReais).toFixed(2)
          );
          somaCreditoPlacaUsado = Number((somaCreditoPlacaUsado + credPlaca).toFixed(2));
          somaPagamentosParciais = Number(
            (somaPagamentosParciais + valorPagoCob).toFixed(2)
          );
          somaFinalRestanteAPagar = Number(
            (somaFinalRestanteAPagar + valorFinalAposDescontar).toFixed(2)
          );

          return {
            cob,
            cobItems,
            pS10,
            pS500,
            pArla,
            lS10,
            lS500,
            lArla,
            valorBrutoCob,
            credLitS10,
            credLitS10Reais,
            credLitS500,
            credLitS500Reais,
            credLitArla,
            credLitArlaReais,
            credReais,
            credPlaca,
            totalCreditoUsadoCob,
            valorLiquidoCob,
            valorPagoCob,
            valorFinalAposDescontar,
          };
        });

        const somaTotalCreditosUsados = Number(
          (
            somaCreditoLitrosS10Reais +
            somaCreditoLitrosS500Reais +
            somaCreditoLitrosArlaReais +
            somaCreditoReaisGeralUsado +
            somaCreditoPlacaUsado
          ).toFixed(2)
        );
        // Concilia o bruto calculado pelos litros com o saldo financeiro registrado.
        const somaAjustesRegistrados = Number((somaFinalRestanteAPagar + somaTotalCreditosUsados + somaPagamentosParciais - somaBrutaTotal).toFixed(2));

        return (
          <div className="gmg-printable-backdrop fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
            <div
              id="gmg-report-pendentes-modal"
              className="gmg-printable-report bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden"
            >
              {/* Cabeçalho */}
              <div className="px-6 py-5 bg-white border-b-2 border-[#13345B] flex flex-col md:flex-row md:items-center md:justify-between gap-4 shrink-0">
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg sm:text-xl font-extrabold text-[#13345B] tracking-tight uppercase flex items-center gap-2">
                    <Clock className="w-5 h-5 text-amber-600 shrink-0" />
                    <span>GMG APP - ABASTECIMENTOS PENDENTES & MEMÓRIA DE CÁLCULO</span>
                  </h2>
                  <p className="text-xs font-semibold text-slate-500 mt-1 uppercase tracking-wide">
                    EMPRESA: <strong className="text-slate-900">{empresa.nome}</strong> | POSTO:{' '}
                    <strong className="text-slate-900">
                      {empresa.posto || 'Tupaciguara'}
                    </strong>{' '}
                    | ABASTECIMENTOS EM ABERTO:{' '}
                    <strong className="text-red-600">{openIndividualItems.length}</strong>
                  </p>
                </div>

                <div className="gmg-no-print flex items-center gap-2.5 shrink-0 self-start md:self-center">
                  <button
                    type="button"
                    onClick={() =>
                      printFullReportElement(
                        'gmg-report-pendentes-modal',
                        `Abastecimentos Pendentes - ${empresa.nome}`
                      )
                    }
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-extrabold whitespace-nowrap shadow-xs transition cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5 shrink-0" />
                    Imprimir / PDF
                  </button>

                  <button
                    type="button"
                    onClick={() => setPendingCalcModalOpen(false)}
                    className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold whitespace-nowrap transition cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
              </div>

              {/* Corpo do Demonstrativo */}
              <div className="gmg-printable-scroll-body p-6 overflow-y-auto space-y-6 bg-[#F8FAFC]">
                {/* 1. Resumo Geral Consolidado + Conta que Foi Feita */}
                <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                        Valor dos abastecimentos
                      </span>
                      <div className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
                        {formatBRL(somaBrutaTotal)}
                      </div>
                      <span className="text-[11px] text-slate-500">
                        Soma de todos os litros × preço unitário
                      </span>
                    </div>

                    <div className="p-4 rounded-xl bg-red-50/80 border border-red-200">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-red-800 block">Saldo pendente</span>
                      <div className="text-2xl font-extrabold text-red-700 mt-1 tabular-nums">{formatBRL(somaFinalRestanteAPagar)}</div>
                      <span className="text-[11px] text-red-700">Valor que ainda falta pagar</span>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-2">
                    <div className="font-extrabold text-[#13345B] uppercase tracking-wide text-[11px]">Como chegamos ao saldo</div>
                    <div className="flex justify-between gap-3"><span>Valor dos abastecimentos</span><strong className="tabular-nums">{formatBRL(somaBrutaTotal)}</strong></div>
                    {somaAjustesRegistrados !== 0 && <div className="flex justify-between gap-3"><span>Diferença entre valores registrados</span><strong className="tabular-nums">{somaAjustesRegistrados > 0 ? '+ ' : '− '}{formatBRL(Math.abs(somaAjustesRegistrados))}</strong></div>}
                    {somaTotalCreditosUsados > 0 && <div className="flex justify-between gap-3 text-emerald-700"><span>Créditos usados</span><strong className="tabular-nums">− {formatBRL(somaTotalCreditosUsados)}</strong></div>}
                    {somaPagamentosParciais > 0 && <div className="flex justify-between gap-3 text-emerald-700"><span>Pagamentos já recebidos</span><strong className="tabular-nums">− {formatBRL(somaPagamentosParciais)}</strong></div>}
                    <div className="flex justify-between gap-3 border-t border-slate-200 pt-2 font-extrabold text-red-700"><span>Saldo pendente</span><strong className="tabular-nums">{formatBRL(somaFinalRestanteAPagar)}</strong></div>
                  </div>

                  {/* Quadro Explicativo da Conta Geral Realizada */}
                  <details className="p-4 rounded-xl bg-[#0B1120] text-white text-xs space-y-2">
                    <summary className="flex items-center gap-2 font-extrabold text-blue-400 uppercase tracking-wider text-[11px] cursor-pointer">
                      <Calculator className="w-4 h-4" />
                      Ver detalhes dos créditos e pagamentos
                    </summary>

                    <div className="space-y-1 text-slate-300 font-medium">
                      <div className="flex items-center justify-between">
                        <span>(+) Valor Total Bruto dos Abastecimentos Pendentes:</span>
                        <span className="font-bold text-white tabular-nums">
                          {formatBRL(somaBrutaTotal)}
                        </span>
                      </div>

                      {somaAjustesRegistrados !== 0 && <div className="flex items-center justify-between"><span>Diferença entre valores registrados:</span><span className="font-bold tabular-nums">{somaAjustesRegistrados > 0 ? '+ ' : '− '}{formatBRL(Math.abs(somaAjustesRegistrados))}</span></div>}

                      {somaLitrosS10Usados > 0 && (
                        <div className="flex items-center justify-between text-emerald-300">
                          <span>
                            (−) Crédito de Litros Diesel S10 Utilizado ({formatLitros(somaLitrosS10Usados)} L abatidos):
                          </span>
                          <span className="font-bold tabular-nums">
                            - {formatBRL(somaCreditoLitrosS10Reais)}
                          </span>
                        </div>
                      )}

                      {somaLitrosS500Usados > 0 && (
                        <div className="flex items-center justify-between text-emerald-300">
                          <span>
                            (−) Crédito de Litros Diesel S500 Utilizado ({formatLitros(somaLitrosS500Usados)} L abatidos):
                          </span>
                          <span className="font-bold tabular-nums">
                            - {formatBRL(somaCreditoLitrosS500Reais)}
                          </span>
                        </div>
                      )}

                      {somaLitrosArlaUsados > 0 && (
                        <div className="flex items-center justify-between text-emerald-300">
                          <span>
                            (−) Crédito de Litros Arla 32 Utilizado ({formatLitros(somaLitrosArlaUsados)} L abatidos):
                          </span>
                          <span className="font-bold tabular-nums">
                            - {formatBRL(somaCreditoLitrosArlaReais)}
                          </span>
                        </div>
                      )}

                      {somaCreditoReaisGeralUsado > 0 && (
                        <div className="flex items-center justify-between text-emerald-300">
                          <span>(−) Crédito Geral em Reais (R$) Utilizado:</span>
                          <span className="font-bold tabular-nums">
                            - {formatBRL(somaCreditoReaisGeralUsado)}
                          </span>
                        </div>
                      )}

                      {somaCreditoPlacaUsado > 0 && (
                        <div className="flex items-center justify-between text-emerald-300">
                          <span>(−) Crédito Individual da Placa Utilizado:</span>
                          <span className="font-bold tabular-nums">
                            - {formatBRL(somaCreditoPlacaUsado)}
                          </span>
                        </div>
                      )}

                      {somaPagamentosParciais > 0 && (
                        <div className="flex items-center justify-between text-amber-300">
                          <span>(−) Pagamentos Parciais Já Recebidos:</span>
                          <span className="font-bold tabular-nums">
                            - {formatBRL(somaPagamentosParciais)}
                          </span>
                        </div>
                      )}

                      <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-sm font-extrabold text-white">
                        <span>
                          SALDO PENDENTE:
                        </span>
                        <span className="text-amber-400 text-base tabular-nums">
                          {formatBRL(somaFinalRestanteAPagar)}
                        </span>
                      </div>
                    </div>
                  </details>
                </div>

                {/* 2. Detalhamento Individual de Cada Nota / Abastecimento Pendente e Sua Conta */}
                {detailedBlocks.length === 0 ? (
                  <div className="p-12 bg-white rounded-2xl border border-slate-200 text-center text-sm text-slate-500">
                    Esta empresa não possui nenhum abastecimento pendente no momento.
                  </div>
                ) : (
                  detailedBlocks.map((b) => {
                    const ajusteRegistrado = Number((b.valorFinalAposDescontar + b.totalCreditoUsadoCob + b.valorPagoCob - b.valorBrutoCob).toFixed(2));
                    const hasAnyCreditUsed = b.totalCreditoUsadoCob > 0 || b.valorPagoCob > 0 || ajusteRegistrado !== 0;

                    return (
                      <div
                        key={b.cob.id}
                        className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden"
                      >
                        {/* Topo da Cobrança Pendente */}
                        <div className="px-5 py-3.5 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span className="px-3 py-1 rounded-lg bg-[#13345B] text-white text-xs font-extrabold">
                              Data: {formatISODateBR(b.cob.data_cobranca)}
                            </span>
                            <span className="px-2.5 py-0.5 rounded-full bg-red-100 text-red-700 text-[11px] font-extrabold">
                              Pendente
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-4 text-xs font-extrabold tabular-nums">
                            <span className="text-slate-600">
                              Valor Total Bruto: <strong>{formatBRL(b.valorBrutoCob)}</strong>
                            </span>
                            {b.totalCreditoUsadoCob > 0 && (
                              <span className="text-emerald-700">
                                Crédito Usado: <strong>- {formatBRL(b.totalCreditoUsadoCob)}</strong>
                              </span>
                            )}
                            {b.valorPagoCob > 0 && (
                              <span className="text-amber-700">
                                Já Pago: <strong>- {formatBRL(b.valorPagoCob)}</strong>
                              </span>
                            )}
                            <span className="text-red-600 text-sm">
                              Valor Final: {formatBRL(b.valorFinalAposDescontar)}
                            </span>
                          </div>
                        </div>

                        {/* Tabela dos Abastecimentos Separados por Placa daquela Data */}
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="bg-slate-50/90 text-slate-500 font-bold border-b border-slate-200/80 uppercase text-[10px] tracking-wider">
                                <th className="py-3 px-4">Data/Hora</th>
                                <th className="py-3 px-4">Placa</th>
                                <th className="py-3 px-4 text-center">Combustível</th>
                                <th className="py-3 px-4 text-right">Volume (l)</th>
                                <th className="py-3 px-4">Frentista</th>
                                <th className="py-3 px-4 text-right">Preço Unit.</th>
                                <th className="py-3 px-4 text-right">
                                  Subtotal Bruto (Litros × Preço)
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {b.cobItems.map((it) => (
                                <tr key={it.uid} className="hover:bg-slate-50">
                                  <td className="py-2.5 px-4 font-semibold text-slate-700 tabular-nums">
                                    {it.dataHoraDisplay}
                                  </td>
                                  <td className="py-2.5 px-4">
                                    <span className="px-2.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-extrabold text-slate-900">
                                      {it.placa}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-4 text-center">
                                    <span
                                      className={`inline-block px-2.5 py-0.5 rounded text-[11px] font-extrabold ${getFuelBadgeClasses(
                                        it.combustivel
                                      )}`}
                                    >
                                      {it.combustivel}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-4 text-right font-extrabold text-slate-900 tabular-nums">
                                    {formatLitros(it.litros)} L
                                  </td>
                                  <td className="py-2.5 px-4 text-slate-600">{it.frentista}</td>
                                  <td className="py-2.5 px-4 text-right text-slate-600 font-semibold tabular-nums">
                                    {formatBRL(it.precoUnitario)}
                                  </td>
                                  <td className="py-2.5 px-4 text-right font-extrabold text-slate-900 tabular-nums">
                                    {formatLitros(it.litros)} L × {formatBRL(it.precoUnitario)} ={' '}
                                    {formatBRL3Decimals(it.valorBruto)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        {/* Memória de Cálculo ("Conta que foi feita") deste Abastecimento */}
                        <div className="p-4 bg-slate-50 border-t border-slate-200 text-xs space-y-2">
                          <div className="font-extrabold text-slate-800 uppercase text-[11px] flex items-center gap-1.5">
                            <Calculator className="w-3.5 h-3.5 text-blue-600" />
                            Conta Realizada neste Abastecimento ({formatISODateBR(b.cob.data_cobranca)}):
                          </div>

                          <div className={`grid grid-cols-1 gap-3 ${hasAnyCreditUsed ? 'md:grid-cols-2' : ''}`}>
                            {/* Coluna Esquerda: Composição do Valor Total Bruto */}
                            <div className="p-3 rounded-xl bg-white border border-slate-200/80 space-y-1">
                              <span className="text-[10px] font-bold uppercase text-slate-400 block">
                                Composição do Valor Total Bruto
                              </span>
                              {b.lS10 > 0 && (
                                <div className="flex justify-between text-slate-700">
                                  <span>
                                    Diesel S10: {formatLitros(b.lS10)} L × {formatBRL(b.pS10)}
                                  </span>
                                  <strong className="tabular-nums">
                                    {formatBRL(b.lS10 * b.pS10)}
                                  </strong>
                                </div>
                              )}
                              {b.lS500 > 0 && (
                                <div className="flex justify-between text-slate-700">
                                  <span>
                                    Diesel S500: {formatLitros(b.lS500)} L × {formatBRL(b.pS500)}
                                  </span>
                                  <strong className="tabular-nums">
                                    {formatBRL(b.lS500 * b.pS500)}
                                  </strong>
                                </div>
                              )}
                              {b.lArla > 0 && (
                                <div className="flex justify-between text-slate-700">
                                  <span>
                                    Arla 32: {formatLitros(b.lArla)} L × {formatBRL(b.pArla)}
                                  </span>
                                  <strong className="tabular-nums">
                                    {formatBRL(b.lArla * b.pArla)}
                                  </strong>
                                </div>
                              )}
                              <div className="pt-1 border-t border-slate-100 flex justify-between font-extrabold text-slate-900">
                                <span>(=) Valor Total Bruto:</span>
                                <span className="tabular-nums">{formatBRL(b.valorBrutoCob)}</span>
                              </div>
                            </div>

                            {/* Coluna Direita: Créditos Descontados e Valor Final */}
                            {hasAnyCreditUsed && <div className="p-3 rounded-xl bg-white border border-slate-200/80 space-y-1">
                              <span className="text-[10px] font-bold uppercase text-slate-400 block">
                                Desconto de Créditos & Valor Final
                              </span>

                                <>
                                  {b.credLitS10 > 0 && (
                                    <div className="flex justify-between text-emerald-700 font-semibold">
                                      <span>
                                        (−) Crédito Litros S10: {formatLitros(b.credLitS10)} L ×{' '}
                                        {formatBRL(b.pS10)}
                                      </span>
                                      <span className="tabular-nums">
                                        - {formatBRL(b.credLitS10Reais)}
                                      </span>
                                    </div>
                                  )}
                                  {b.credLitS500 > 0 && (
                                    <div className="flex justify-between text-emerald-700 font-semibold">
                                      <span>
                                        (−) Crédito Litros S500: {formatLitros(b.credLitS500)} L ×{' '}
                                        {formatBRL(b.pS500)}
                                      </span>
                                      <span className="tabular-nums">
                                        - {formatBRL(b.credLitS500Reais)}
                                      </span>
                                    </div>
                                  )}
                                  {b.credLitArla > 0 && (
                                    <div className="flex justify-between text-emerald-700 font-semibold">
                                      <span>
                                        (−) Crédito Litros Arla: {formatLitros(b.credLitArla)} L ×{' '}
                                        {formatBRL(b.pArla)}
                                      </span>
                                      <span className="tabular-nums">
                                        - {formatBRL(b.credLitArlaReais)}
                                      </span>
                                    </div>
                                  )}
                                  {b.credReais > 0 && (
                                    <div className="flex justify-between text-emerald-700 font-semibold">
                                      <span>(−) Crédito Geral em Reais (R$) usado:</span>
                                      <span className="tabular-nums">
                                        - {formatBRL(b.credReais)}
                                      </span>
                                    </div>
                                  )}
                                  {b.credPlaca > 0 && (
                                    <div className="flex justify-between text-emerald-700 font-semibold">
                                      <span>(−) Crédito Individual da Placa usado:</span>
                                      <span className="tabular-nums">
                                        - {formatBRL(b.credPlaca)}
                                      </span>
                                    </div>
                                  )}
                                  {b.valorPagoCob > 0 && (
                                    <div className="flex justify-between text-amber-700 font-semibold">
                                      <span>(−) Valor Parcial Já Pago:</span>
                                      <span className="tabular-nums">
                                        - {formatBRL(b.valorPagoCob)}
                                      </span>
                                    </div>
                                  )}
                                  {ajusteRegistrado !== 0 && <div className="flex justify-between text-slate-700 font-semibold"><span>Diferença entre valores registrados:</span><span className="tabular-nums">{ajusteRegistrado > 0 ? '+ ' : '− '}{formatBRL(Math.abs(ajusteRegistrado))}</span></div>}
                                </>

                              <div className="pt-1.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 font-extrabold text-slate-900">
                                <span>
                                  Saldo pendente:
                                </span>
                                <span className="text-red-600 text-sm tabular-nums">
                                  {formatBRL(b.valorFinalAposDescontar)} (Valor Final)
                                </span>
                              </div>
                            </div>}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
