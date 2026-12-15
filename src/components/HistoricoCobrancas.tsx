import React, { useEffect, useMemo, useState } from 'react';
import LoadingSkeleton from './LoadingSkeleton';
import { exportStyledBook } from '../lib/styledSpreadsheet';
import { ArrowLeft, Download, FileSpreadsheet, Search, Trash2, Upload } from 'lucide-react';
import { fetchAllRowsReadOnly, supabase } from '../lib/supabase';
import { findIpirangaCompanies, parseIpirangaFile, type ImportedFueling } from '../lib/ipirangaImport';
import { printFullReportElement } from '../lib/printReport';
import type { CobrancaItemJson, CobrancaRow, EmpresaRow, PostoName } from '../types/database';
import { CustomFileInput, CustomSelect, type CustomSelectOption } from './CustomUI';
import Pagination from './Pagination';
import { ConfirmActionModal, TimedUndoToast, type PendingConfirmation, type UndoNotification } from './SafetyConfirmAndUndo';

interface Props { selectedPosto: PostoName }
type StatusFilter = 'todos' | 'Pago' | 'Pendente';
type FuelFilter = 'todos' | 'S10' | 'S500' | 'ARLA';
type AnalysisRow = { sourceNames: string[]; company: EmpresaRow | null; liters: number; fuelings: number; date: string; status: 'Cobrar' | 'Já cobrado' | 'Conferir' | 'Sem vínculo'; latest: string; items: ImportedFueling[] };
const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
const money3 = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(value);
const volume = (value: number) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 }).format(value);
const dateBR = (value: string) => value ? value.slice(0, 10).split('-').reverse().join('/') : '—';
const safeCell = (value: string) => /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
const fuelingDate = (value: string) => {
  const br = value.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const iso = value.match(/^\d{4}-\d{2}-\d{2}/);
  return iso?.[0] || '';
};
const totals = (charge: CobrancaRow) => ({
  S10: Number(charge.litros_s10 || 0), S500: Number(charge.litros_s500 || 0), ARLA: Number(charge.litros_arla || 0),
});
const unitPrice = (charge: CobrancaRow, fuel: string) => fuel.toUpperCase().includes('S500')
  ? Number(charge.preco_s500 || 0) : fuel.toUpperCase().includes('ARLA')
    ? Number(charge.preco_arla || 0) : Number(charge.preco_s10 || 0);
const itemUnitPrice = (charge: CobrancaRow, item: CobrancaItemJson) =>
  Number(item.preco_unitario ?? unitPrice(charge, item.tipo_combustivel || 'S10'));
const PAGE_SIZE = 20;
const DETAIL_COLUMNS = 'id,empresa_id,veiculo_id,data_cobranca,litros_s10,litros_s500,litros_arla,preco_s10,preco_s500,preco_arla,valor_total,valor_liquido,valor_pago,status,data_pagamento,url_comprovante,created_at,itens_json,credito_reais_usado,credito_placa_usado,litros_s10_credito_usado,litros_s500_credito_usado,litros_arla_credito_usado,excluida';

export const HistoricoCobrancas: React.FC<Props> = ({ selectedPosto }) => {
  const [companies, setCompanies] = useState<EmpresaRow[]>([]);
  const [charges, setCharges] = useState<CobrancaRow[]>([]);
  const [analysisCharges, setAnalysisCharges] = useState<CobrancaRow[] | null>(null);
  const [page, setPage] = useState(1);
  const [detailLoading, setDetailLoading] = useState(false);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [status, setStatus] = useState<StatusFilter>('todos');
  const [fuel, setFuel] = useState<FuelFilter>('todos');
  const [minValue, setMinValue] = useState('');
  const [maxValue, setMaxValue] = useState('');
  const [minLiters, setMinLiters] = useState('');
  const [maxLiters, setMaxLiters] = useState('');
  const [openCharge, setOpenCharge] = useState<CobrancaRow | null>(null);
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [fuelings, setFuelings] = useState<ImportedFueling[]>([]);
  const [analysisError, setAnalysisError] = useState('');
  const [parsing, setParsing] = useState(false);
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingConfirmation | null>(null);
  const [confirmExecuting, setConfirmExecuting] = useState(false);
  const [undoToast, setUndoToast] = useState<UndoNotification | null>(null);

  const refreshCharges = async () => {
    const rows = await fetchAllRowsReadOnly<CobrancaRow>('cobrancas',
      'id,empresa_id,data_cobranca,litros_s10,litros_s500,litros_arla,valor_total,valor_liquido,status,created_at,excluida');
    setCharges(rows);
    setAnalysisCharges(null);
  };
  const requestDeleteCharge = (charge: CobrancaRow) => {
    const key = crypto.randomUUID();
    setPendingConfirmation({
      title: 'Excluir cobrança inteira?',
      description: `A cobrança de ${byCompany.get(charge.empresa_id)?.nome || 'empresa'} em ${dateBR(charge.data_cobranca)} será retirada do histórico. Os abastecimentos, saldos e créditos serão recalculados. Valores já pagos nesses abastecimentos viram crédito da empresa.`,
      confirmLabel: 'Excluir cobrança', variant: 'delete',
      onConfirm: async () => {
        const { data: exclusionId, error: exclusionError } = await supabase.rpc('gmg_excluir_abastecimento_v1', {
          p_chave: key, p_cobranca_id: charge.id, p_item_index: null,
        });
        if (exclusionError) throw new Error(exclusionError.message);
        if (typeof exclusionId !== 'string') throw new Error('O banco não confirmou a exclusão. Atualize a lista antes de tentar novamente.');
        try { await refreshCharges(); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Atualize a lista para ver a exclusão.'); }
        setUndoToast({ id: Date.now(), message: 'Cobrança excluída e saldos recalculados.', onUndo: async () => {
          const { error: undoError } = await supabase.rpc('gmg_desfazer_exclusao_abastecimento_v1', { p_exclusao_id: exclusionId });
          if (undoError) throw new Error(undoError.message);
          await refreshCharges();
        } });
      },
    });
  };
  const executePendingConfirmation = async () => {
    if (!pendingConfirmation || confirmExecuting) return;
    setConfirmExecuting(true);
    try { await pendingConfirmation.onConfirm(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível excluir a cobrança.'); }
    finally { setPendingConfirmation(null); setConfirmExecuting(false); }
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchAllRowsReadOnly<EmpresaRow>('empresas', 'id,nome,posto,apelidos,credito,debito'),
      fetchAllRowsReadOnly<CobrancaRow>('cobrancas', 'id,empresa_id,data_cobranca,litros_s10,litros_s500,litros_arla,valor_total,valor_liquido,status,created_at,excluida'),
    ]).then(([firmRows, chargeRows]) => { if (active) { setCompanies(firmRows); setCharges(chargeRows); } })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Não foi possível carregar o histórico.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => { setAnalysisOpen(false); setFiles([]); setFuelings([]); setOpenCharge(null); }, [selectedPosto]);
  useEffect(() => { setPage(1); }, [selectedPosto, query, fromDate, toDate, status, fuel, minValue, maxValue, minLiters, maxLiters]);
  useEffect(() => {
    if (!analysisOpen || analysisCharges) return;
    let active = true;
    setAnalysisLoading(true);
    fetchAllRowsReadOnly<CobrancaRow>('cobrancas', DETAIL_COLUMNS)
      .then((rows) => { if (active) setAnalysisCharges(rows); })
      .catch((cause) => { if (active) setAnalysisError(cause instanceof Error ? cause.message : 'Falha ao carregar detalhes da análise.'); })
      .finally(() => { if (active) setAnalysisLoading(false); });
    return () => { active = false; };
  }, [analysisOpen, analysisCharges]);
  const visibleCompanies = useMemo(() => companies.filter((company) => ['ambos', 'ambas', selectedPosto.toLocaleLowerCase('pt-BR')].includes((company.posto || 'Tupaciguara').trim().toLocaleLowerCase('pt-BR'))), [companies, selectedPosto]);
  const byCompany = useMemo(() => new Map(visibleCompanies.map((company) => [company.id, company])), [visibleCompanies]);
  const visibleCharges = useMemo(() => charges.filter((charge) => !charge.excluida && byCompany.has(charge.empresa_id)).sort((a, b) => b.data_cobranca.localeCompare(a.data_cobranca) || (b.created_at || '').localeCompare(a.created_at || '')), [charges, byCompany]);
  const visibleAnalysisCharges = useMemo(() => (analysisCharges || []).filter((charge) => !charge.excluida && byCompany.has(charge.empresa_id)).sort((a, b) => b.data_cobranca.localeCompare(a.data_cobranca) || (b.created_at || '').localeCompare(a.created_at || '')), [analysisCharges, byCompany]);
  const filtered = visibleCharges.filter((charge) => {
    const values = totals(charge);
    const liters = values.S10 + values.S500 + values.ARLA;
    const amount = Number(charge.valor_liquido ?? charge.valor_total ?? 0);
    const q = query.trim().toLocaleLowerCase('pt-BR');
    return (!q || (byCompany.get(charge.empresa_id)?.nome || '').toLocaleLowerCase('pt-BR').includes(q))
      && (!fromDate || charge.data_cobranca >= fromDate) && (!toDate || charge.data_cobranca <= toDate)
      && (status === 'todos' || charge.status === status)
      && (fuel === 'todos' || values[fuel] > 0)
      && (!minLiters || liters >= Number(minLiters.replace(',', '.')))
      && (!maxLiters || liters <= Number(maxLiters.replace(',', '.')))
      && (!minValue || amount >= Number(minValue.replace(',', '.')))
      && (!maxValue || amount <= Number(maxValue.replace(',', '.')));
  });
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageCharges = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const openDetails = async (id: string) => {
    setDetailLoading(true); setError('');
    const { data, error: detailError } = await supabase.from('cobrancas').select(DETAIL_COLUMNS).eq('id', id).single();
    if (detailError) setError(`Não foi possível abrir a planilha: ${detailError.message}`);
    else setOpenCharge(data as CobrancaRow);
    setDetailLoading(false);
  };
  const analysisRows = useMemo((): AnalysisRow[] => {
    if (!analysisCharges) return [];
    const groups = new Map<string, AnalysisRow>();
    for (const item of fuelings) {
      const matched = findIpirangaCompanies([item.empresa], visibleCompanies);
      const firm = matched.length === 1 ? matched[0] : null;
      const day = fuelingDate(item.data_hora);
      const key = `${firm?.id || `sem:${item.empresa}`}|${day}`;
      const latest = firm ? visibleAnalysisCharges.find((charge) => charge.empresa_id === firm.id)?.data_cobranca || '' : '';
      const row = groups.get(key) || { sourceNames: [], company: firm, liters: 0, fuelings: 0, date: day, status: firm ? 'Cobrar' : 'Sem vínculo', latest, items: [] };
      if (!row.sourceNames.includes(item.empresa)) row.sourceNames.push(item.empresa);
      row.liters += item.litros; row.fuelings += 1; row.items.push(item); groups.set(key, row);
    }
    const signature = (item: { placa?: string; data_hora?: string; tipo_combustivel?: string; litros?: number }) =>
      [item.placa?.trim().toUpperCase(), item.data_hora?.trim(), item.tipo_combustivel?.trim().toUpperCase(), Number(item.litros || 0).toFixed(2)].join('|');
    for (const row of groups.values()) {
      if (!row.company) continue;
      const companyCharges = visibleAnalysisCharges.filter((charge) => charge.empresa_id === row.company?.id);
      const saved = new Set(companyCharges.flatMap((charge) => Array.isArray(charge.itens_json) ? charge.itens_json.filter((item) => !item.excluido).map(signature) : []));
      if (row.items.every((item) => saved.has(signature(item)))) row.status = 'Já cobrado';
      else if (companyCharges.some((charge) => charge.data_cobranca === row.date)) row.status = 'Conferir';
    }
    return [...groups.values()].sort((a, b) => a.sourceNames[0].localeCompare(b.sourceNames[0], 'pt-BR', { sensitivity: 'base', numeric: true }) || a.date.localeCompare(b.date));
  }, [fuelings, visibleCompanies, visibleAnalysisCharges, analysisCharges]);
  const addFile = async (file: File | null) => {
    if (!file) return;
    setAnalysisError(''); setParsing(true);
    try {
      if (files.some((previous) => previous.name === file.name && previous.size === file.size && previous.lastModified === file.lastModified)) throw new Error('Esse arquivo já foi adicionado à análise.');
      const result = await parseIpirangaFile(file);
      if (result.warnings.length) throw new Error(`${result.warnings.length} linha(s) inválida(s). Confira o arquivo antes de analisar.`);
      setFuelings((previous) => [...previous, ...result.items]); setFiles((previous) => [...previous, file]);
    } catch (cause) { setAnalysisError(cause instanceof Error ? cause.message : 'Não foi possível ler o arquivo.'); }
    finally { setParsing(false); }
  };
  const exportAnalysis = () => {
    const rows = analysisRows.map((row) => ({ 'Empresa no Excel': safeCell(row.sourceNames.join(', ')), 'Empresa no sistema': safeCell(row.company?.nome || 'Sem vínculo'), 'Status sugerido': row.status === 'Cobrar' ? 'COBRAR (Abasteceu no dia)' : row.status, 'Saldo devedor': Number(row.company?.debito || 0), Crédito: Number(row.company?.credito || 0), 'Última cobrança': row.latest ? dateBR(row.latest) : '', 'Data do abastecimento': dateBR(row.date), 'Litros no arquivo': row.liters, Abastecimentos: row.fuelings }));
    exportStyledBook(`analise-cobrancas-${selectedPosto.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.xlsx`, [{ title: 'Análise de Cobranças', rows, widths: [34, 28, 30, 18, 18, 19, 24, 19, 16] }]);
  };
  const selectedItems = Array.isArray(openCharge?.itens_json) ? openCharge.itens_json.filter((item) => !item.excluido) : [];
  const selectedCompany = openCharge ? byCompany.get(openCharge.empresa_id) : null;
  const statusOptions: CustomSelectOption<StatusFilter>[] = [{ value: 'todos', label: 'Todos os status' }, { value: 'Pendente', label: 'Pendente' }, { value: 'Pago', label: 'Pago' }];
  const fuelOptions: CustomSelectOption<FuelFilter>[] = [{ value: 'todos', label: 'Todos os combustíveis' }, { value: 'S10', label: 'S10' }, { value: 'S500', label: 'S500' }, { value: 'ARLA', label: 'Arla' }];

  if (loading) return <LoadingSkeleton kind="table" label="Carregando histórico de cobranças" />;

  return <div className="mx-auto max-w-7xl space-y-5">
    <ConfirmActionModal confirmation={pendingConfirmation} loading={confirmExecuting}
      onCancel={() => { if (!confirmExecuting) setPendingConfirmation(null); }} onExecute={executePendingConfirmation} />
    <TimedUndoToast notification={undoToast} onClose={() => setUndoToast(null)}
      onUndoSuccess={(message) => setUndoToast({ id: Date.now(), message })} />
    {!analysisOpen ? <>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-extrabold text-slate-900">Histórico de Cobranças</h1><p className="text-sm text-slate-500">{visibleCharges.length} cobranças registradas · {selectedPosto}</p></div><button onClick={() => setAnalysisOpen(true)} className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white cursor-pointer"><FileSpreadsheet className="mr-2 inline w-4 h-4" />Análise Inteligente de Planilha</button></div>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {detailLoading && <p role="status" className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm text-blue-700">Abrindo planilha da cobrança...</p>}
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 xl:grid-cols-6"><label className="relative xl:col-span-2"><Search className="absolute left-3 top-3 w-4 h-4 text-slate-400" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Pesquisar empresa" className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm" /></label><input type="date" aria-label="Data inicial" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="rounded-xl border border-slate-200 px-2 text-sm" /><input type="date" aria-label="Data final" value={toDate} onChange={(event) => setToDate(event.target.value)} className="rounded-xl border border-slate-200 px-2 text-sm" /><CustomSelect value={status} onChange={setStatus} options={statusOptions} /><CustomSelect value={fuel} onChange={setFuel} options={fuelOptions} /><input inputMode="decimal" value={minLiters} onChange={(event) => setMinLiters(event.target.value)} placeholder="Litros mínimos" className="rounded-xl border border-slate-200 px-3 py-2 text-sm" /><input inputMode="decimal" value={maxLiters} onChange={(event) => setMaxLiters(event.target.value)} placeholder="Litros máximos" className="rounded-xl border border-slate-200 px-3 py-2 text-sm" /><input inputMode="decimal" value={minValue} onChange={(event) => setMinValue(event.target.value)} placeholder="Valor mínimo R$" className="rounded-xl border border-slate-200 px-3 py-2 text-sm" /><input inputMode="decimal" value={maxValue} onChange={(event) => setMaxValue(event.target.value)} placeholder="Valor máximo R$" className="rounded-xl border border-slate-200 px-3 py-2 text-sm" /></div>
      <div id="historico-lista" className="overflow-x-auto rounded-2xl border border-slate-200 bg-white"><table className="w-full min-w-[920px] text-left text-sm"><thead className="bg-slate-900 text-white"><tr>{['Data', 'Empresa', 'Consumo', 'Valor bruto', 'Valor a cobrar', 'Status', 'Ações'].map((label) => <th key={label} className="px-4 py-3">{label}</th>)}</tr></thead><tbody>{pageCharges.map((charge) => { const t = totals(charge); return <tr key={charge.id} className="border-b border-slate-100"><td className="px-4 py-3">{dateBR(charge.data_cobranca)}</td><td className="px-4 py-3 font-bold">{byCompany.get(charge.empresa_id)?.nome || 'Empresa'}</td><td className="px-4 py-3 text-xs">{Object.entries(t).filter(([, liters]) => liters > 0).map(([kind, liters]) => `${kind}: ${volume(liters)} L`).join(' · ') || '—'}</td><td className="px-4 py-3">{money(Number(charge.valor_total || 0))}</td><td className="px-4 py-3 font-bold">{money(Number(charge.valor_liquido ?? charge.valor_total ?? 0))}</td><td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-xs font-bold ${charge.status === 'Pago' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{charge.status}</span></td><td className="px-4 py-3"><div className="flex gap-2"><button onClick={() => void openDetails(charge.id)} title="Abrir planilha da cobrança" className="rounded-lg p-2 text-blue-700 hover:bg-blue-50 cursor-pointer"><FileSpreadsheet size={18} /></button><button onClick={() => requestDeleteCharge(charge)} title="Excluir cobrança e recalcular saldos" aria-label={`Excluir cobrança de ${byCompany.get(charge.empresa_id)?.nome || 'empresa'}`} className="rounded-lg p-2 text-red-600 hover:bg-red-50 cursor-pointer"><Trash2 size={18} /></button></div></td></tr>; })}</tbody></table>{!loading && !filtered.length && <p className="p-8 text-center text-sm text-slate-500">Nenhuma cobrança encontrada.</p>}{loading && <p className="p-8 text-center text-sm text-slate-500">Carregando cobranças...</p>}</div>
      <Pagination page={safePage} totalItems={filtered.length} pageSize={PAGE_SIZE} onPageChange={(next) => { setPage(next); document.getElementById("historico-lista")?.scrollIntoView({ behavior: "smooth", block: "start" }); }} label="cobranças" />
    </> : <>
      <div className="flex flex-wrap items-center gap-3"><button onClick={() => setAnalysisOpen(false)} className="rounded-xl border border-slate-200 p-2 cursor-pointer"><ArrowLeft size={18} /></button><div><h1 className="text-2xl font-extrabold">Análise Inteligente de Cobranças</h1><p className="text-sm text-slate-500">Cruze os abastecimentos do arquivo com empresas e cobranças registradas.</p></div></div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5"><div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="font-bold">Resultado da análise ({selectedPosto})</h2><p className="text-xs text-slate-500">{fuelings.length} abastecimentos · {analysisRows.length} empresa(s)/dia · {files.length} arquivo(s)</p></div><div className="flex gap-2"><button disabled={!analysisRows.length || analysisLoading} onClick={exportAnalysis} className="rounded-xl bg-blue-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-40 cursor-pointer"><Download className="mr-1 inline w-4 h-4" />Exportar relatório</button><button onClick={() => { setFiles([]); setFuelings([]); }} className="rounded-xl border border-red-200 px-3 py-2 text-sm font-bold text-red-600 cursor-pointer">Limpar tudo</button></div></div><div className="mt-4 max-w-md"><CustomFileInput key={files.length} value={null} onChange={(file) => void addFile(file)} accept=".xls,.xlsx,.txt,.csv" placeholder="Arraste ou selecione a planilha do dia" /></div>{analysisLoading && <p role="status" className="mt-2 text-sm text-slate-500">Carregando cobranças detalhadas para análise...</p>}{parsing && <p className="mt-2 text-sm text-slate-500">Analisando arquivo...</p>}{analysisError && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{analysisError}</p>}</div>
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white"><table className="w-full min-w-[1000px] text-left text-xs"><thead className="bg-indigo-600 text-white"><tr>{['Empresa no arquivo', 'Empresa no sistema', 'Status sugerido', 'Saldo devedor', 'Crédito', 'Última cobrança', 'Consumo no dia'].map((label) => <th key={label} className="px-3 py-3">{label}</th>)}</tr></thead><tbody>{analysisRows.map((row, index) => <tr key={`${row.company?.id || 'sem'}-${row.date}-${index}`} className="border-b border-slate-100"><td className="px-3 py-3">{row.sourceNames.join(', ')}</td><td className="px-3 py-3 font-bold text-blue-700">{row.company?.nome || 'Sem vínculo'}</td><td className="px-3 py-3"><span className={`rounded-lg px-2 py-1 font-bold ${row.status === 'Cobrar' ? 'bg-amber-100 text-amber-800' : row.status === 'Já cobrado' ? 'bg-emerald-100 text-emerald-800' : row.status === 'Conferir' ? 'bg-orange-100 text-orange-800' : 'bg-red-100 text-red-700'}`}>{row.status === 'Cobrar' ? 'COBRAR (Abasteceu no dia)' : row.status}</span></td><td className="px-3 py-3 text-red-700">{row.company ? money(Number(row.company.debito || 0)) : '—'}</td><td className="px-3 py-3 text-emerald-700">{row.company ? money(Number(row.company.credito || 0)) : '—'}</td><td className="px-3 py-3">{dateBR(row.latest)}</td><td className="px-3 py-3">{volume(row.liters)} L · {row.fuelings} abastecimento(s)</td></tr>)}</tbody></table>{!analysisRows.length && <p className="p-8 text-center text-sm text-slate-500"><Upload className="mx-auto mb-2" />Importe a planilha para ver quem precisa ser cobrado.</p>}</div>
    </>}
    {openCharge && <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/60 p-4"><div id="gmg-historico-planilha" className="gmg-printable-report flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"><div className="gmg-no-print flex justify-end gap-2 border-b p-3"><button onClick={() => printFullReportElement('gmg-historico-planilha', 'Planilha de Cobrança')} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white cursor-pointer">Imprimir / PDF</button><button onClick={() => setOpenCharge(null)} className="rounded-lg bg-slate-100 px-3 py-2 text-xs cursor-pointer">Fechar</button></div><div className="gmg-printable-scroll-body overflow-auto p-6"><h2 className="text-xl font-extrabold text-blue-900">Planilha de Cobrança · {selectedCompany?.nome}</h2><p className="mb-5 text-xs text-slate-500">{dateBR(openCharge.data_cobranca)} · {openCharge.status}</p><table className="w-full min-w-[700px] text-left text-xs"><thead className="bg-slate-900 text-white"><tr>{['Data/Hora', 'Empresa Ipiranga', 'Placa', 'Combustível', 'Litros', 'Frentista', 'Preço Unit.', 'Valor Total'].map((label) => <th key={label} className="p-2">{label}</th>)}</tr></thead><tbody>{selectedItems.map((item, index) => <tr key={index} className="border-b"><td className="p-2">{item.data_hora || '—'}</td><td>{item.empresa || selectedCompany?.nome}</td><td>{item.placa || '—'}</td><td>{item.tipo_combustivel || '—'}</td><td>{volume(Number(item.litros || 0))} L</td><td>{item.frentista || '—'}</td><td>{money(itemUnitPrice(openCharge, item))}</td><td className="font-bold">{money3(Number(item.litros || 0) * itemUnitPrice(openCharge, item))}</td></tr>)}</tbody></table>{!selectedItems.length && <p className="py-3 text-xs text-slate-500">Cobrança antiga sem linhas individuais salvas. Consumo total: {Object.entries(totals(openCharge)).map(([kind, liters]) => `${kind} ${volume(liters)} L`).join(' · ')}.</p>}<div className="mt-4 flex justify-end gap-6 font-bold"><span>Bruto: {money(Number(openCharge.valor_total || 0))}</span><span>A cobrar: {money(Number(openCharge.valor_liquido ?? openCharge.valor_total ?? 0))}</span></div></div></div></div>}
  </div>;
};
