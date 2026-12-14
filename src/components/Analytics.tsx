import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { ArrowDownRight, ArrowUpRight, Building2, Download, RefreshCw, Wallet } from 'lucide-react';
import { fetchAllRowsReadOnly } from '../lib/supabase';
import type { CobrancaRow, EmpresaRow, PagamentoRow, PostoName } from '../types/database';
import LoadingSkeleton from './LoadingSkeleton';

type CashRow = { id: string; tipo: string; categoria: string | null; valor: number; observacao: string | null; data_movimento: string; created_at: string | null };
const CASH_START_AT = '2026-12-11T18:45:07Z';
const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
const liters = (value: number) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(value);
const today = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; };
const day = (value: string | null | undefined) => (value || '').slice(0, 10);
const brDate = (value: string | null | undefined) => { const iso = day(value); return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—'; };
const number = (value: number | null | undefined) => Number(value || 0);
const safeCell = (value: string) => /^[\s]*[=+@\-]/.test(value) ? `'${value}` : value;
const companyPosto = (company: EmpresaRow, posto: PostoName) => ['ambos', 'ambas', posto.toLocaleLowerCase('pt-BR')].includes((company.posto || 'Tupaciguara').trim().toLocaleLowerCase('pt-BR'));
const totalLiters = (charge: CobrancaRow) => number(charge.litros_s10) + number(charge.litros_s500) + number(charge.litros_arla);

function exportBook(name: string, sheets: { title: string; rows: Record<string, string | number>[]; widths: number[] }[]) {
  const book = XLSX.utils.book_new();
  for (const { title, rows, widths } of sheets) {
    const sheet = XLSX.utils.json_to_sheet(rows);
    sheet['!cols'] = widths.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(book, sheet, title);
  }
  XLSX.writeFile(book, name);
}

export function Analytics({ selectedPosto }: { selectedPosto: PostoName }) {
  const [companies, setCompanies] = useState<EmpresaRow[]>([]);
  const [charges, setCharges] = useState<CobrancaRow[]>([]);
  const [payments, setPayments] = useState<PagamentoRow[]>([]);
  const [cash, setCash] = useState<CashRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [closingDate, setClosingDate] = useState(today);

  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    Promise.all([
      fetchAllRowsReadOnly<EmpresaRow>('empresas', 'id,nome,posto,debito,credito,credito_litros_s10,credito_litros_s500,credito_litros_arla,data_ultima_cobranca'),
      fetchAllRowsReadOnly<CobrancaRow>('cobrancas', 'id,empresa_id,data_cobranca,litros_s10,litros_s500,litros_arla,valor_total,valor_liquido,status,created_at'),
      fetchAllRowsReadOnly<PagamentoRow>('pagamentos', 'id,empresa_id,valor,data_pagamento,created_at,metodo_pagamento'),
      fetchAllRowsReadOnly<CashRow>('caixa_movimentacoes', 'id,tipo,categoria,valor,observacao,data_movimento,created_at', (query) => query.gte('created_at', CASH_START_AT)),
    ]).then(([firms, bills, paid, movements]) => { if (active) { setCompanies(firms); setCharges(bills); setPayments(paid); setCash(movements); } })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Falha ao carregar os dados de Analytics.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload]);

  const visibleCompanies = useMemo(() => companies.filter((company) => companyPosto(company, selectedPosto)), [companies, selectedPosto]);
  const byId = useMemo(() => new Map(visibleCompanies.map((company) => [company.id, company])), [visibleCompanies]);
  const visibleCharges = useMemo(() => charges.filter((charge) => byId.has(charge.empresa_id)), [charges, byId]);
  const visiblePayments = useMemo(() => payments.filter((payment) => byId.has(payment.empresa_id)), [payments, byId]);
  const debtors = useMemo(() => [...visibleCompanies].filter((company) => number(company.debito) > 0).sort((a, b) => number(b.debito) - number(a.debito)), [visibleCompanies]);
  const debt = visibleCompanies.reduce((sum, company) => sum + number(company.debito), 0);
  const credit = visibleCompanies.reduce((sum, company) => sum + number(company.credito), 0);
  const rangeValid = !fromDate || !toDate || fromDate <= toDate;
  const rangePayments = visiblePayments.filter((payment) => (!fromDate || day(payment.data_pagamento) >= fromDate) && (!toDate || day(payment.data_pagamento) <= toDate));
  const dailyCharges = visibleCharges.filter((charge) => day(charge.data_cobranca) === closingDate);
  const dailyPayments = visiblePayments.filter((payment) => day(payment.data_pagamento) === closingDate);
  const dailyBilled = dailyCharges.reduce((sum, charge) => sum + number(charge.valor_total), 0);
  const dailyReceived = dailyPayments.reduce((sum, payment) => sum + number(payment.valor), 0);
  const dailyLiters = dailyCharges.reduce((sum, charge) => sum + totalLiters(charge), 0);
  const methods = Array.from(dailyPayments.reduce((map, payment) => { const method = payment.metodo_pagamento?.trim() || 'Não informado'; map.set(method, (map.get(method) || 0) + number(payment.valor)); return map; }, new Map<string, number>())).sort((a, b) => b[1] - a[1]);
  const dailyManualCash = selectedPosto === 'Tupaciguara' ? cash.filter((row) => day(row.data_movimento) === closingDate) : [];
  const dailyCashIncome = dailyManualCash.filter((row) => row.tipo === 'ENTRADA').reduce((sum, row) => sum + number(row.valor), 0);
  const dailyCashOutgo = dailyManualCash.filter((row) => row.tipo === 'SAIDA').reduce((sum, row) => sum + number(row.valor), 0);
  const dailyCashPayments = selectedPosto === 'Tupaciguara' ? dailyPayments.filter((payment) => payment.metodo_pagamento?.trim().toLocaleLowerCase('pt-BR') === 'dinheiro' && (payment.created_at || '') >= CASH_START_AT).reduce((sum, payment) => sum + number(payment.valor), 0) : 0;

  const exportPayments = () => exportBook(`pagamentos-${selectedPosto.toLowerCase()}-${fromDate}-a-${toDate}.xlsx`, [{ title: 'Pagamentos', widths: [30, 17, 22, 18, 19, 19], rows: rangePayments.sort((a, b) => day(b.data_pagamento).localeCompare(day(a.data_pagamento))).map((payment) => { const company = byId.get(payment.empresa_id)!; return { Empresa: safeCell(company.nome), 'Data do pagamento': brDate(payment.data_pagamento), 'Forma de pagamento': safeCell(payment.metodo_pagamento || 'Não informado'), 'Valor pago (R$)': number(payment.valor), 'Débito atual (R$)': number(company.debito), 'Crédito atual (R$)': number(company.credito) }; }) }]);
  const exportBalances = () => {
    const lastPayment = new Map<string, string>();
    for (const payment of visiblePayments) if (day(payment.data_pagamento) > (lastPayment.get(payment.empresa_id) || '')) lastPayment.set(payment.empresa_id, day(payment.data_pagamento));
    exportBook(`cobrancas-saldos-${selectedPosto.toLowerCase()}-${today()}.xlsx`, [{ title: 'Cobranças e Saldos', widths: [32, 21, 21, 20, 20, 18, 18, 18], rows: [...visibleCompanies].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).map((company) => ({ Empresa: safeCell(company.nome), 'Última cobrança': brDate(company.data_ultima_cobranca), 'Último pagamento': brDate(lastPayment.get(company.id)), 'Débito atual (R$)': number(company.debito), 'Crédito atual (R$)': number(company.credito), 'Crédito S10 (L)': number(company.credito_litros_s10), 'Crédito S500 (L)': number(company.credito_litros_s500), 'Crédito ARLA (L)': number(company.credito_litros_arla) })) }]);
  };
  const exportClosing = () => {
    const summary = [
      { Indicador: 'Posto', Valor: selectedPosto }, { Indicador: 'Data', Valor: brDate(closingDate) },
      { Indicador: 'Faturado em cobranças (R$)', Valor: dailyBilled }, { Indicador: 'Recebido em pagamentos (R$)', Valor: dailyReceived },
      { Indicador: 'Diferença entre recebimentos e cobranças (R$)', Valor: dailyReceived - dailyBilled },
      { Indicador: 'Litros cobrados', Valor: dailyLiters },
      ...methods.map(([method, amount]) => ({ Indicador: `Recebido via ${safeCell(method)} (R$)`, Valor: amount })),
      ...(selectedPosto === 'Tupaciguara' ? [
        { Indicador: 'Dinheiro recebido após início do caixa (R$)', Valor: dailyCashPayments },
        { Indicador: 'Entradas manuais no cofre (R$)', Valor: dailyCashIncome },
        { Indicador: 'Saídas manuais do cofre (R$)', Valor: dailyCashOutgo },
        { Indicador: 'Movimento líquido em dinheiro no dia (R$)', Valor: dailyCashPayments + dailyCashIncome - dailyCashOutgo },
      ] : []),
    ];
    const billRows = dailyCharges.map((charge) => ({ Empresa: safeCell(byId.get(charge.empresa_id)?.nome || 'Empresa'), Data: brDate(charge.data_cobranca), 'S10 (L)': number(charge.litros_s10), 'S500 (L)': number(charge.litros_s500), 'ARLA (L)': number(charge.litros_arla), 'Valor bruto (R$)': number(charge.valor_total), 'Valor a cobrar (R$)': number(charge.valor_liquido), Status: safeCell(charge.status) }));
    const payRows = dailyPayments.map((payment) => ({ Empresa: safeCell(byId.get(payment.empresa_id)?.nome || 'Empresa'), Data: brDate(payment.data_pagamento), Forma: safeCell(payment.metodo_pagamento || 'Não informado'), 'Valor (R$)': number(payment.valor) }));
    const cashRows = dailyManualCash.map((row) => ({ Tipo: safeCell(row.tipo), Categoria: safeCell(row.categoria || ''), Observação: safeCell(row.observacao || ''), 'Valor (R$)': number(row.valor) }));
    exportBook(`fechamento-${selectedPosto.toLowerCase()}-${closingDate}.xlsx`, [
      { title: 'Resumo', rows: summary, widths: [49, 22] },
      { title: 'Cobranças', rows: billRows, widths: [32, 17, 16, 16, 16, 20, 20, 16] },
      { title: 'Pagamentos', rows: payRows, widths: [32, 17, 23, 20] },
      ...(selectedPosto === 'Tupaciguara' ? [{ title: 'Caixa manual', rows: cashRows, widths: [15, 26, 55, 20] }] : []),
    ]);
  };

  if (loading) return <LoadingSkeleton kind="dashboard" label="Carregando Analytics" />;
  if (error) return <div className="mx-auto max-w-7xl space-y-4"><h1 className="text-2xl font-extrabold">Analytics</h1><p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p><button onClick={() => setReload((value) => value + 1)} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white">Tentar novamente</button></div>;
  return <div className="mx-auto max-w-7xl space-y-6 pb-8">
    <header className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-widest text-blue-600">Dados do posto · {selectedPosto}</p><h1 className="mt-1 text-3xl font-extrabold tracking-tight text-slate-950">Analytics</h1><p className="mt-1 text-sm text-slate-500">Saldos atuais, cobranças e recebimentos em um só lugar.</p></div><button onClick={() => setReload((value) => value + 1)} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"><RefreshCw size={16} /> Atualizar dados</button></header>
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Indicadores atuais">
      <div className="rounded-2xl border border-slate-200 bg-white p-5"><Building2 className="text-blue-600" size={20} /><p className="mt-4 text-xs font-bold text-slate-500">Empresas cadastradas</p><strong className="mt-1 block text-3xl font-extrabold tabular-nums text-slate-950">{visibleCompanies.length}</strong></div>
      <div className="rounded-2xl border border-red-100 bg-red-50/60 p-5"><ArrowDownRight className="text-red-600" size={20} /><p className="mt-4 text-xs font-bold text-red-800">Total a receber</p><strong className="mt-1 block text-3xl font-extrabold tabular-nums text-red-700">{money(debt)}</strong></div>
      <div className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-5"><ArrowUpRight className="text-emerald-600" size={20} /><p className="mt-4 text-xs font-bold text-emerald-800">Crédito em reais</p><strong className="mt-1 block text-3xl font-extrabold tabular-nums text-emerald-700">{money(credit)}</strong></div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5"><Wallet className="text-slate-600" size={20} /><p className="mt-4 text-xs font-bold text-slate-500">Maior saldo devedor</p><strong className="mt-1 block truncate text-xl font-extrabold text-slate-950" title={debtors[0]?.nome}>{debtors[0]?.nome || 'Nenhum'}</strong><p className="mt-1 text-sm font-bold tabular-nums text-red-600">{debtors[0] ? money(number(debtors[0].debito)) : 'Sem débito'}</p></div>
    </section>
    <section className="grid gap-4 lg:grid-cols-[1.4fr_1fr]"><div className="rounded-2xl border border-slate-200 bg-white p-5"><div className="flex items-center justify-between"><h2 className="text-lg font-extrabold">Maiores saldos devedores</h2><span className="text-xs text-slate-500">Saldo atual</span></div>{debtors.length ? <div className="mt-4 divide-y divide-slate-100">{debtors.slice(0, 5).map((company, index) => <div key={company.id} className="flex items-center justify-between gap-3 py-3 text-sm"><span className="min-w-0 truncate"><span className="mr-3 text-xs font-bold text-slate-400">{String(index + 1).padStart(2, '0')}</span><strong>{company.nome}</strong></span><strong className="shrink-0 tabular-nums text-red-600">{money(number(company.debito))}</strong></div>)}</div> : <p className="mt-5 text-sm text-slate-500">Nenhuma empresa com débito.</p>}</div><div className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="text-lg font-extrabold">Movimento em {brDate(closingDate)}</h2><p className="mt-1 text-xs text-slate-500">Data da cobrança e data informada no pagamento.</p><div className="mt-6 space-y-4 text-sm"><div className="flex justify-between"><span>Cobranças</span><strong className="tabular-nums">{money(dailyBilled)}</strong></div><div className="flex justify-between"><span>Recebimentos</span><strong className="tabular-nums text-emerald-700">{money(dailyReceived)}</strong></div><div className="flex justify-between border-t pt-4"><span>Litros cobrados</span><strong className="tabular-nums">{liters(dailyLiters)} L</strong></div></div></div></section>
    <section><div className="mb-4"><h2 className="text-xl font-extrabold text-slate-950">Relatórios</h2><p className="text-sm text-slate-500">Planilhas Excel geradas com os dados atuais do posto selecionado.</p></div><div className="grid gap-4 xl:grid-cols-3">
      <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-extrabold">Pagamentos por período</h3><p className="mt-2 min-h-12 text-sm text-slate-500">Cada pagamento, forma, valor e saldo atual da empresa.</p><div className="mt-5 grid grid-cols-2 gap-3"><label className="text-xs font-bold text-slate-600">De<input aria-label="Início do período de pagamentos" type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 p-2 text-sm" /></label><label className="text-xs font-bold text-slate-600">Até<input aria-label="Fim do período de pagamentos" type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 p-2 text-sm" /></label></div>{!rangeValid && <p role="alert" className="mt-2 text-xs text-red-600">A data inicial deve ser anterior à final.</p>}<p className="mt-4 text-xs text-slate-500">{rangeValid ? `${rangePayments.length} pagamento(s) · ${money(rangePayments.reduce((sum, payment) => sum + number(payment.valor), 0))}` : 'Corrija o período'}</p><button disabled={!rangeValid || !rangePayments.length} onClick={exportPayments} className="mt-auto flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-bold text-white disabled:opacity-40"><Download size={16} /> Exportar pagamentos</button></article>
      <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-extrabold">Cobranças e saldos</h3><p className="mt-2 min-h-12 text-sm text-slate-500">Todas as empresas, débito, crédito em reais e litros, últimas datas.</p><div className="my-5 rounded-xl bg-slate-50 p-4 text-sm"><p>{visibleCompanies.length} empresas no relatório</p><p className="mt-2 font-bold text-red-600">{money(debt)} a receber</p></div><button onClick={exportBalances} className="mt-auto flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white"><Download size={16} /> Exportar saldos</button></article>
      <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-extrabold">Fechamento diário</h3><p className="mt-2 min-h-12 text-sm text-slate-500">Resumo, cobranças, recebimentos por forma e detalhamento.</p><label className="mt-5 text-xs font-bold text-slate-600">Data do fechamento<input aria-label="Data do fechamento" type="date" value={closingDate} onChange={(event) => setClosingDate(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 p-2 text-sm" /></label><p className="mt-4 text-xs text-slate-500">{dailyCharges.length} cobrança(s) · {dailyPayments.length} pagamento(s)</p><button onClick={exportClosing} className="mt-auto flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-bold text-white"><Download size={16} /> Exportar fechamento</button></article>
    </div></section>
  </div>;
}
