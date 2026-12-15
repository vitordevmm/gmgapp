import React, { useEffect, useMemo, useState } from 'react';
import LoadingSkeleton from './LoadingSkeleton';
import {
  DollarSign,
  Wallet,
  TrendingUp,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import { fetchAllRowsReadOnly } from '../lib/supabase';
import type {
  CobrancaSummaryRow,
  EmpresaRow,
  MonthlyChartPoint,
  PagamentoSummaryRow,
  PostoName,
} from '../types/database';

interface DashboardHomeProps {
  selectedPosto: PostoName;
}

const MONTH_NAMES_PT = [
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

function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function getLast6MonthsKeys(referenceDate: Date): { key: string; label: string }[] {
  const result: { key: string; label: string }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - i, 1);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const shortYear = String(yyyy).slice(-2);
    result.push({
      key: `${yyyy}-${mm}`,
      label: `${MONTH_NAMES_PT[d.getMonth()]}/${shortYear}`,
    });
  }
  return result;
}

export const DashboardHome: React.FC<DashboardHomeProps> = ({ selectedPosto }) => {
  const [empresas, setEmpresas] = useState<EmpresaRow[]>([]);
  const [cobrancas, setCobrancas] = useState<CobrancaSummaryRow[]>([]);
  const [pagamentos, setPagamentos] = useState<PagamentoSummaryRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboardReadOnly = async () => {
    setLoading(true);
    setError(null);
    try {
      const [empresasData, cobrancasData, pagamentosData] = await Promise.all([
        fetchAllRowsReadOnly<EmpresaRow>(
          'empresas',
          'id,nome,contato_whatsapp,cnpj,credito,debito,credito_litros_s10,credito_litros_s500,credito_litros_arla,data_ultima_cobranca,posto,apelidos'
        ),
        fetchAllRowsReadOnly<CobrancaSummaryRow>(
          'cobrancas',
          'id,empresa_id,data_cobranca,valor_total,valor_liquido,status,excluida'
        ),
        fetchAllRowsReadOnly<PagamentoSummaryRow>(
          'pagamentos',
          'id,empresa_id,valor,data_pagamento,metodo_pagamento'
        ),
      ]);

      setEmpresas(empresasData);
      setCobrancas(cobrancasData.filter((row) => !row.excluida));
      setPagamentos(pagamentosData);
    } catch (err: any) {
      setError(err?.message || 'Erro ao carregar dados do Supabase em modo leitura.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboardReadOnly();
  }, []);

  // Conjunto de empresas pertencentes ao posto selecionado (Tupaciguara como default quando nulo)
  const postoEmpresaIds = useMemo(() => {
    const ids = new Set<string>();
    for (const emp of empresas) {
      const empPosto = (emp.posto || 'Tupaciguara').trim();
      if (empPosto.toLowerCase() === selectedPosto.toLowerCase()) {
        ids.add(emp.id);
      }
    }
    return ids;
  }, [empresas, selectedPosto]);

  // 1) Total a Receber (Fiado): Soma de todos os débitos das empresas do posto
  const totalAReceberFiado = useMemo(() => {
    let total = 0;
    for (const emp of empresas) {
      if (postoEmpresaIds.has(emp.id)) {
        total += Number(emp.debito || 0);
      }
    }
    return total;
  }, [empresas, postoEmpresaIds]);

  // Determina o mês corrente de referência (usa o mês atual ou o último mês com movimentação no banco)
  const referenceMonthDate = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  }, []);

  const currentMonthKey = useMemo(() => {
    const yyyy = referenceMonthDate.getFullYear();
    const mm = String(referenceMonthDate.getMonth() + 1).padStart(2, '0');
    return `${yyyy}-${mm}`;
  }, [referenceMonthDate]);

  // 2) Total Recebido (Este Mês) — calculado sobre 100% dos pagamentos (sem truncar em 1000 linhas)
  // Também calcula o valor que o site antigo exibia (limitado às primeiras 1.000 linhas) para transparência
  const { totalRecebidoMesCompleto, totalRecebidoLegado1000 } = useMemo(() => {
    let completo = 0;
    let legado1000 = 0;

    pagamentos.forEach((pag, index) => {
      if (!postoEmpresaIds.has(pag.empresa_id)) return;
      if (!pag.data_pagamento) return;
      const monthKey = pag.data_pagamento.slice(0, 7);
      if (monthKey === currentMonthKey) {
        const val = Number(pag.valor || 0);
        completo += val;
        if (index < 1000) {
          legado1000 += val;
        }
      }
    });

    return {
      totalRecebidoMesCompleto: completo,
      totalRecebidoLegado1000: legado1000,
    };
  }, [pagamentos, postoEmpresaIds, currentMonthKey]);

  // 3) Série dos últimos 6 meses: Faturamento vs Recebimento
  const chartData: MonthlyChartPoint[] = useMemo(() => {
    const months = getLast6MonthsKeys(referenceMonthDate);
    const map = new Map<string, MonthlyChartPoint>();

    for (const m of months) {
      map.set(m.key, {
        monthKey: m.key,
        label: m.label,
        faturamento: 0,
        recebimento: 0,
      });
    }

    for (const cob of cobrancas) {
      if (!postoEmpresaIds.has(cob.empresa_id) || !cob.data_cobranca) continue;
      const key = cob.data_cobranca.slice(0, 7);
      const bucket = map.get(key);
      if (bucket) {
        bucket.faturamento += Number(cob.valor_total || 0);
      }
    }

    for (const pag of pagamentos) {
      if (!postoEmpresaIds.has(pag.empresa_id) || !pag.data_pagamento) continue;
      const key = pag.data_pagamento.slice(0, 7);
      const bucket = map.get(key);
      if (bucket) {
        bucket.recebimento += Number(pag.valor || 0);
      }
    }

    return months.map((m) => map.get(m.key)!);
  }, [cobrancas, pagamentos, postoEmpresaIds, referenceMonthDate]);

  const maxChartValue = useMemo(() => {
    let max = 1600000; // Escala padrão de R$ 1600k conforme img 02
    for (const point of chartData) {
      if (point.faturamento > max) max = point.faturamento;
      if (point.recebimento > max) max = point.recebimento;
    }
    return Math.ceil(max / 400000) * 400000;
  }, [chartData]);

  const yTicks = useMemo(() => {
    const step = maxChartValue / 4;
    return [maxChartValue, step * 3, step * 2, step, 0];
  }, [maxChartValue]);

  if (loading) return <LoadingSkeleton kind="dashboard" label="Carregando painel de desempenho" />;

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Cabeçalho do Dashboard de Desempenho (Fiel à img 02) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[26px] font-extrabold text-slate-900 tracking-tight">
            Dashboard de Desempenho ({selectedPosto})
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Acompanhe a saúde financeira e o volume de caixa.
          </p>
        </div>

        <button
          type="button"
          onClick={loadDashboardReadOnly}
          disabled={loading}
          className="self-start sm:self-auto inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-2xs transition cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`} />
          Atualizar Dados
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2.5">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Cards Principais: Total a Receber (Fiado) e Total Recebido (Este Mês) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Card 1: Total a Receber (Fiado) */}
        <div className="rounded-2xl bg-[#FFFBFB] border border-red-100 p-6 shadow-2xs flex flex-col justify-between min-h-[148px]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-red-700">
              Total a Receber (Fiado)
            </span>
            <DollarSign className="w-4 h-4 text-red-500" />
          </div>

          <div className="my-3">
            {loading ? (
              <div className="h-9 w-48 bg-red-100/70 animate-pulse rounded-lg" />
            ) : (
              <div className="text-3xl sm:text-[32px] font-extrabold text-red-600 tracking-tight tabular-nums">
                {formatBRL(totalAReceberFiado)}
              </div>
            )}
          </div>

          <p className="text-[11px] text-red-500 font-medium">
            Soma de todos os débitos das empresas
          </p>
        </div>

        {/* Card 2: Total Recebido (Este Mês) */}
        <div className="rounded-2xl bg-[#F7FEF9] border border-emerald-100 p-6 shadow-2xs flex flex-col justify-between min-h-[148px]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-800">
              Total Recebido (Este Mês)
            </span>
            <Wallet className="w-4 h-4 text-emerald-600" />
          </div>

          <div className="my-3">
            {loading ? (
              <div className="h-9 w-48 bg-emerald-100/70 animate-pulse rounded-lg" />
            ) : (
              <div className="text-3xl sm:text-[32px] font-extrabold text-emerald-600 tracking-tight tabular-nums">
                {formatBRL(totalRecebidoMesCompleto)}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500 font-medium">
              Soma de todos os pagamentos registrados neste mês
            </p>
            {!loading && totalRecebidoMesCompleto !== totalRecebidoLegado1000 && (
              <span
                title="O site antigo truncava a busca em 1.000 pagamentos. Este painel soma 100% dos registros."
                className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800"
              >
                100% dos registros ({pagamentos.length} lidos)
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Gráfico: Faturamento vs Recebimento (Últimos 6 meses) — Fiel à img 02 */}
      <div className="rounded-2xl bg-white border border-slate-200/80 p-6 sm:p-8 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-8">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-blue-600" />
              <h2 className="text-base font-bold text-slate-900">
                Faturamento vs Recebimento (Últimos 6 meses)
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Comparação entre o valor de combustível vendido (Faturamento) e os pagamentos
              recebidos no mês.
            </p>
          </div>

          <div className="flex items-center gap-4 text-xs font-semibold">
            <div className="flex items-center gap-1.5 text-slate-600">
              <span
                className={`w-3 h-3 rounded-xs inline-block ${
                  selectedPosto === 'Rio Verde' ? 'bg-[#16A34A]' : 'bg-[#2563EB]'
                }`}
              />
              Faturamento
            </div>
            <div className="flex items-center gap-1.5 text-slate-600">
              <span
                className={`w-3 h-3 rounded-xs inline-block ${
                  selectedPosto === 'Rio Verde' ? 'bg-[#0D9488]' : 'bg-[#10B981]'
                }`}
              />
              Recebimento
            </div>
          </div>
        </div>

        {/* Área do Gráfico de Barras */}
        <div className="relative h-72 flex">
          {/* Eixo Y */}
          <div className="w-16 pr-3 flex flex-col justify-between text-right text-[11px] font-medium text-slate-400 pb-7 select-none">
            {yTicks.map((tick) => (
              <div key={tick} className="leading-none">
                R$ {Math.round(tick / 1000)}k
              </div>
            ))}
          </div>

          {/* Grid + Colunas */}
          <div className="flex-1 relative flex flex-col">
            <div className="flex-1 relative border-b border-slate-200">
              {/* Linhas Horizontais Pontilhadas */}
              {yTicks.map((tick, idx) => {
                const topPercent = (idx / (yTicks.length - 1)) * 100;
                return (
                  <div
                    key={tick}
                    style={{ top: `${topPercent}%` }}
                    className="absolute inset-x-0 border-t border-dashed border-slate-100 pointer-events-none"
                  />
                );
              })}

              {/* Barras por Mês */}
              <div className="absolute inset-0 grid grid-cols-6 gap-2 sm:gap-6 px-2 sm:px-6 items-end">
                {chartData.map((point) => {
                  const fatHeightPercent = Math.min(
                    100,
                    Math.max(2, (point.faturamento / maxChartValue) * 100)
                  );
                  const recHeightPercent = Math.min(
                    100,
                    Math.max(2, (point.recebimento / maxChartValue) * 100)
                  );

                  return (
                    <div
                      key={point.monthKey}
                      className="h-full flex items-end justify-center gap-1.5 sm:gap-3 group relative"
                    >
                      {/* Tooltip ao passar o mouse */}
                      <div className="opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none absolute -top-14 left-1/2 -translate-x-1/2 z-20 bg-slate-900 text-white text-[11px] rounded-xl px-3 py-2 shadow-lg whitespace-nowrap">
                        <div className="font-bold text-slate-200 mb-0.5">{point.label}</div>
                        <div className="text-blue-300">
                          Faturamento: {formatBRL(point.faturamento)}
                        </div>
                        <div className="text-emerald-300">
                          Recebimento: {formatBRL(point.recebimento)}
                        </div>
                      </div>

                      {/* Barra 1: Faturamento (Azul em Tupaciguara / Verde Principal em Rio Verde) */}
                      <div
                        style={{ height: loading ? '15%' : `${fatHeightPercent}%` }}
                        className={`w-5 sm:w-9 rounded-t-md transition-all duration-500 ${
                          selectedPosto === 'Rio Verde'
                            ? 'bg-[#16A34A] hover:bg-green-500'
                            : 'bg-[#2563EB] hover:bg-blue-500'
                        }`}
                      />

                      {/* Barra 2: Recebimento */}
                      <div
                        style={{ height: loading ? '15%' : `${recHeightPercent}%` }}
                        className={`w-5 sm:w-9 rounded-t-md transition-all duration-500 ${
                          selectedPosto === 'Rio Verde'
                            ? 'bg-[#0D9488] hover:bg-teal-400'
                            : 'bg-[#10B981] hover:bg-emerald-400'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Rótulos do Eixo X */}
            <div className="h-7 grid grid-cols-6 gap-2 sm:gap-6 px-2 sm:px-6 items-center text-center text-xs font-medium text-slate-500">
              {chartData.map((point) => (
                <div key={point.monthKey}>{point.label}</div>
              ))}
            </div>
          </div>
        </div>

        {/* Rodapé de Integridade do Banco (Somente Leitura) */}
        <div className="mt-6 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <div className="flex items-center gap-1.5 text-slate-600 font-medium">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Modo Protegido Ativo: Leitura sincronizada com o banco Supabase ({empresas.length}{' '}
            empresas, {cobrancas.length} cobranças e {pagamentos.length} pagamentos preservados).
          </div>
        </div>
      </div>
    </div>
  );
};
