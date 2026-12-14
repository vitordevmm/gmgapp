import React, { useEffect, useMemo, useState } from 'react';
import Pagination from './Pagination';
import LoadingSkeleton from './LoadingSkeleton';
import { AlertCircle, CheckCircle2, Clock3, Download, Loader2, Search } from 'lucide-react';
import { fetchAllRowsReadOnly, supabase } from '../lib/supabase';
import type { EmpresaRow, PagamentoRow, PostoName } from '../types/database';
import { CustomCheckbox, CustomSelect, type CustomSelectOption } from './CustomUI';
import { RangeDatePicker } from './CustomCalendar';
import {
  ConfirmActionModal,
  TimedUndoToast,
  type PendingConfirmation,
  type UndoNotification,
} from './SafetyConfirmAndUndo';

type ChequeStatus = 'Aguardando Depósito' | 'Depositado' | 'Devolvido';
type StatusFilter = ChequeStatus | 'Todos';

const STATUS_OPTIONS: CustomSelectOption<StatusFilter>[] = [
  { value: 'Todos', label: 'Todos os status' },
  { value: 'Aguardando Depósito', label: 'Aguardando depósito' },
  { value: 'Depositado', label: 'Depositados' },
  { value: 'Devolvido', label: 'Devolvidos' },
];
const ACTION_OPTIONS: CustomSelectOption<ChequeStatus>[] = STATUS_OPTIONS.slice(1) as CustomSelectOption<ChequeStatus>[];
const brl = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
const dateBR = (value: string | null | undefined) => {
  if (!value) return '—';
  const [year, month, day] = value.slice(0, 10).split('-');
  return year && month && day ? `${day}/${month}/${year}` : '—';
};
const localISODate = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const statusOf = (value: string | null): ChequeStatus => {
  const normalized = (value || '').toLocaleLowerCase('pt-BR').trim();
  if (['depositado', 'debitado', 'compensado', 'cheque debitado'].includes(normalized)) return 'Depositado';
  if (['devolvido', 'voltado', 'cheque voltado'].includes(normalized)) return 'Devolvido';
  return 'Aguardando Depósito';
};
const csvCell = (value: string | number) => {
  const raw = String(value);
  const safe = /^[\s\t\r\n]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};

interface ChequesGmgProps {
  selectedPosto: PostoName;
}

export const ChequesGmg: React.FC<ChequesGmgProps> = ({ selectedPosto }) => {
  const [empresas, setEmpresas] = useState<EmpresaRow[]>([]);
  const [pagamentos, setPagamentos] = useState<PagamentoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('Todos');
  const [startDate, setStartDate] = useState<string | null>(null);
  const [endDate, setEndDate] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [targetStatus, setTargetStatus] = useState<ChequeStatus>('Depositado');
  const [confirmation, setConfirmation] = useState<PendingConfirmation | null>(null);
  const [saving, setSaving] = useState(false);
  const [page, setPage] = useState(1);
  const [toast, setToast] = useState<UndoNotification | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [companyRows, paymentRows] = await Promise.all([
        fetchAllRowsReadOnly<EmpresaRow>('empresas', 'id,nome,posto'),
        fetchAllRowsReadOnly<PagamentoRow>(
          'pagamentos',
          'id,empresa_id,valor,data_pagamento,metodo_pagamento,cheque_numero,cheque_status,cheque_data_bom_para,cheque_data_deposito,cheque_url_comprovante,cheque_observacao,url_comprovante',
          (q) => q.eq('metodo_pagamento', 'Cheque').order('data_pagamento', { ascending: false }).order('id', { ascending: false })
        ),
      ]);
      setEmpresas(companyRows);
      setPagamentos(paymentRows);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível carregar os cheques.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const companyById = useMemo(() => new Map(empresas.map((e) => [e.id, e])), [empresas]);
  const cheques = useMemo(() => pagamentos.filter((p) => {
    const posto = (companyById.get(p.empresa_id)?.posto || 'Tupaciguara').trim();
    return posto.toLocaleLowerCase('pt-BR') === selectedPosto.toLocaleLowerCase('pt-BR');
  }), [pagamentos, companyById, selectedPosto]);

  const totals = useMemo(() => {
    const result: Record<ChequeStatus, number> = { 'Aguardando Depósito': 0, Depositado: 0, Devolvido: 0 };
    for (const cheque of cheques) result[statusOf(cheque.cheque_status)] += Number(cheque.valor || 0);
    return result;
  }, [cheques]);

  const filtered = useMemo(() => {
    const search = query.trim().toLocaleLowerCase('pt-BR');
    return cheques.filter((p) => {
      if (statusFilter !== 'Todos' && statusOf(p.cheque_status) !== statusFilter) return false;
      const paymentDate = p.data_pagamento?.slice(0, 10) || '';
      if (startDate && paymentDate < startDate) return false;
      if (endDate && paymentDate > endDate) return false;
      if (!search) return true;
      const amount = Number(p.valor || 0);
      const searchable = [companyById.get(p.empresa_id)?.nome || '', p.cheque_numero || '',
        String(amount), amount.toFixed(2).replace('.', ','), brl(amount)]
        .join(' ').toLocaleLowerCase('pt-BR');
      return searchable.includes(search);
    });
  }, [cheques, companyById, query, statusFilter, startDate, endDate]);

  useEffect(() => { setSelectedIds([]); setPage(1); }, [selectedPosto, query, statusFilter, startDate, endDate]);
  const safePage = Math.min(page, Math.max(1, Math.ceil(filtered.length / 20)));
  const pageCheques = filtered.slice((safePage - 1) * 20, safePage * 20);

  const allSelected = filtered.length > 0 && filtered.every((p) => selectedIds.includes(p.id));
  const someSelected = filtered.some((p) => selectedIds.includes(p.id));
  const eligible = filtered.filter((p) => selectedIds.includes(p.id) && statusOf(p.cheque_status) !== targetStatus);
  const toggleAll = () => {
    const visibleIds = filtered.map((p) => p.id);
    setSelectedIds(allSelected ? selectedIds.filter((id) => !visibleIds.includes(id))
      : Array.from(new Set([...selectedIds, ...visibleIds])));
  };

  const requestStatusChange = () => {
    if (!eligible.length || saving) return;
    const snapshots = eligible.map((p) => ({
      id: p.id, status: p.cheque_status, depositDate: p.cheque_data_deposito,
    }));
    const ids = snapshots.map((p) => p.id);
    setConfirmation({
      title: `Alterar ${ids.length} cheque${ids.length === 1 ? '' : 's'}?`,
      description: `Os ${ids.length} cheque${ids.length === 1 ? '' : 's'} selecionado${ids.length === 1 ? '' : 's'} passarão para “${targetStatus}”.`,
      confirmLabel: 'Confirmar alteração',
      variant: 'edit',
      onConfirm: async () => {
        const { data: currentRows, error: checkError } = await supabase.from('pagamentos')
          .select('id,metodo_pagamento,cheque_status,cheque_data_deposito').in('id', ids);
        if (checkError) throw checkError;
        const currentById = new Map((currentRows || []).map((row) => [row.id, row]));
        if (snapshots.some((snapshot) => {
          const current = currentById.get(snapshot.id);
          return !current || current.metodo_pagamento !== 'Cheque'
            || current.cheque_status !== snapshot.status
            || current.cheque_data_deposito !== snapshot.depositDate;
        })) {
          await load();
          throw new Error('Um cheque mudou desde a seleção. A lista foi atualizada; confira os registros antes de tentar novamente.');
        }
        const depositDate = targetStatus === 'Depositado' ? localISODate() : null;
        const patch = targetStatus === 'Devolvido'
          ? { cheque_status: targetStatus }
          : { cheque_status: targetStatus, cheque_data_deposito: depositDate };
        const { data, error: updateError } = await supabase.from('pagamentos')
          .update(patch)
          .eq('metodo_pagamento', 'Cheque').in('id', ids).select('id');
        if (updateError) throw updateError;
        if (data?.length !== ids.length) {
          await load();
          throw new Error('Alguns cheques mudaram desde a seleção. A lista foi atualizada; confira os registros antes de tentar novamente.');
        }
        setPagamentos((prev) => prev.map((p) => ids.includes(p.id) ? {
          ...p, cheque_status: targetStatus,
          cheque_data_deposito: targetStatus === 'Devolvido' ? p.cheque_data_deposito : depositDate,
        } : p));
        setSelectedIds([]);
        setToast({
          id: Date.now(),
          message: `${ids.length} cheque${ids.length === 1 ? '' : 's'} atualizado${ids.length === 1 ? '' : 's'} para “${targetStatus}”.`,
          onUndo: async () => {
            // Cada cheque pode ter vindo de um estado diferente; restaura os valores originais.
            for (const snapshot of snapshots) {
              const { data: reverted, error: revertError } = await supabase.from('pagamentos')
                .update({ cheque_status: snapshot.status, cheque_data_deposito: snapshot.depositDate })
                .eq('metodo_pagamento', 'Cheque').eq('id', snapshot.id)
                .eq('cheque_status', targetStatus).select('id');
              if (revertError) { await load(); throw revertError; }
              if (reverted?.length !== 1) {
                await load();
                throw new Error('O status do cheque mudou novamente e a reversão foi interrompida. Confira os registros atualizados.');
              }
            }
            setPagamentos((prev) => prev.map((p) => {
              const old = snapshots.find((s) => s.id === p.id);
              return old ? { ...p, cheque_status: old.status, cheque_data_deposito: old.depositDate } : p;
            }));
          },
        });
      },
    });
  };

  const exportCSV = () => {
    const header = ['Empresa', 'Valor (R$)', 'Data do pagamento', 'Número do cheque', 'Bom para', 'Status', 'Data do depósito', 'Observação'];
    const rows = filtered.map((p) => [companyById.get(p.empresa_id)?.nome || 'Empresa não encontrada',
      Number(p.valor || 0).toFixed(2).replace('.', ','), dateBR(p.data_pagamento), p.cheque_numero || '',
      dateBR(p.cheque_data_bom_para), statusOf(p.cheque_status), dateBR(p.cheque_data_deposito), p.cheque_observacao || '']);
    const csv = '\uFEFF' + [header, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `cheques-gmg-${selectedPosto.toLocaleLowerCase('pt-BR').replace(/ /g, '-')}-${localISODate()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <LoadingSkeleton kind="cards" label="Carregando cheques" />;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <ConfirmActionModal confirmation={confirmation} loading={saving}
        onCancel={() => { if (!saving) setConfirmation(null); }}
        onExecute={async () => {
          if (!confirmation || saving) return;
          setSaving(true);
          try { await confirmation.onConfirm(); setConfirmation(null); setError(null); }
          catch (cause) { setConfirmation(null); setError(cause instanceof Error ? cause.message : 'Não foi possível atualizar os cheques.'); }
          finally { setSaving(false); }
        }} />
      <TimedUndoToast notification={toast} onClose={() => setToast(null)}
        onUndoSuccess={(message) => setToast({ id: Date.now(), message })} />

      <div>
        <h1 className="text-2xl sm:text-[26px] font-extrabold tracking-tight text-slate-900">Cheques GMG</h1>
        <p className="text-sm text-slate-500 mt-1">Acompanhe os cheques recebidos em pagamentos de {selectedPosto}.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {([
          { status: 'Aguardando Depósito', title: 'Aguardando depósito', detail: 'Cheques em mãos', icon: Clock3, color: 'amber' },
          { status: 'Depositado', title: 'Depositados', detail: 'Valor compensado / na conta', icon: CheckCircle2, color: 'emerald' },
          { status: 'Devolvido', title: 'Devolvidos', detail: 'Requerem atenção', icon: AlertCircle, color: 'red' },
        ] as const).map(({ status, title, detail, icon: Icon, color }) => (
          <div key={status} className={`rounded-2xl border p-5 ${color === 'amber' ? 'bg-amber-50 border-amber-200 text-amber-700' : color === 'emerald' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-red-50 border-red-200 text-red-700'}`}>
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide"><Icon className="w-4 h-4" />{title}</div>
            <div className="text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums mt-6">{brl(totals[status])}</div>
            <div className="text-xs font-semibold mt-1">{detail}</div>
          </div>
        ))}
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-200 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <h2 className="font-extrabold text-slate-900">Todos os cheques</h2>
              <p className="text-xs text-slate-500 mt-1">{filtered.length} de {cheques.length} cheque{cheques.length === 1 ? '' : 's'} exibido{cheques.length === 1 ? '' : 's'}</p>
            </div>
            <button type="button" onClick={exportCSV} disabled={!filtered.length}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B1120] text-white text-sm font-bold hover:bg-slate-800 disabled:opacity-50 cursor-pointer">
              <Download className="w-4 h-4" /> Exportar CSV
            </button>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(230px,1fr)_auto_220px] gap-3 items-center">
            <label className="relative block">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <span className="sr-only">Pesquisar por empresa, valor ou número do cheque</span>
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Pesquisar empresa, valor ou cheque"
                className="w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500" />
            </label>
            <RangeDatePicker startDate={startDate} endDate={endDate}
              onChangeRange={(start, end) => { setStartDate(start); setEndDate(end); }} />
            <CustomSelect value={statusFilter} onChange={setStatusFilter} options={STATUS_OPTIONS} />
          </div>
          {selectedIds.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl bg-blue-50 border border-blue-200 p-3">
              <strong className="text-sm text-blue-900">{selectedIds.length} selecionado{selectedIds.length === 1 ? '' : 's'}</strong>
              <div className="w-full sm:w-52"><CustomSelect value={targetStatus} onChange={setTargetStatus} options={ACTION_OPTIONS} /></div>
              <button type="button" onClick={requestStatusChange} disabled={!eligible.length || saving}
                className="rounded-xl bg-[#1D63FF] text-white px-4 py-2.5 text-sm font-bold hover:bg-blue-700 disabled:opacity-50 cursor-pointer">
                Alterar status{eligible.length ? ` (${eligible.length})` : ''}
              </button>
              <button type="button" onClick={() => setSelectedIds([])} className="text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer">Limpar seleção</button>
            </div>
          )}
        </div>

        {error && <div role="alert" className="m-5 rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-700">{error}</div>}
        {loading ? <div className="flex items-center justify-center gap-2 p-12 text-slate-500"><Loader2 className="w-5 h-5 animate-spin" /> Carregando cheques...</div> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3 w-12"><CustomCheckbox checked={allSelected} indeterminate={!allSelected && someSelected}
                    onChange={toggleAll} label="Selecionar todos os cheques filtrados" hideLabel /></th>
                  <th className="px-4 py-3">Empresa</th><th className="px-4 py-3">Valor</th><th className="px-4 py-3">Pagamento</th>
                  <th className="px-4 py-3">Cheque / Bom para</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Depósito</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pageCheques.map((p) => {
                  const status = statusOf(p.cheque_status);
                  return <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3"><CustomCheckbox checked={selectedIds.includes(p.id)}
                      onChange={() => setSelectedIds((prev) => prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id])}
                      label={`Selecionar cheque de ${companyById.get(p.empresa_id)?.nome || 'empresa não encontrada'}`} hideLabel /></td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{companyById.get(p.empresa_id)?.nome || 'Empresa não encontrada'}</td>
                    <td className="px-4 py-3 font-extrabold tabular-nums text-slate-900">{brl(Number(p.valor || 0))}</td>
                    <td className="px-4 py-3 text-slate-600">{dateBR(p.data_pagamento)}</td>
                    <td className="px-4 py-3 text-slate-600">{p.cheque_numero || '—'}<div className="text-xs text-slate-400">Bom para: {dateBR(p.cheque_data_bom_para)}</div></td>
                    <td className="px-4 py-3"><span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-bold ${status === 'Depositado' ? 'bg-emerald-100 text-emerald-800' : status === 'Devolvido' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>{status}</span></td>
                    <td className="px-4 py-3 text-slate-600">{dateBR(p.cheque_data_deposito)}</td>
                  </tr>;
                })}
              </tbody>
            </table>
            {!filtered.length && <div className="text-center p-12 text-sm text-slate-500">Nenhum cheque encontrado para os filtros escolhidos.</div>}
            <Pagination page={safePage} totalItems={filtered.length} pageSize={20} onPageChange={setPage} label="cheques" />
          </div>
        )}
      </section>
    </div>
  );
};
