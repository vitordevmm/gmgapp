import React, { useEffect, useMemo, useState } from 'react';
import LoadingSkeleton from './LoadingSkeleton';
import Pagination from './Pagination';
import * as XLSX from 'xlsx';
import { ArrowDownCircle, ArrowUpCircle, Download, Eye, Paperclip, Plus, Wallet, X } from 'lucide-react';
import { fetchAllRowsReadOnly, supabase } from '../lib/supabase';
import type { EmpresaRow, PagamentoRow } from '../types/database';
import { CustomFileInput } from './CustomUI';
import { printFullReportElement } from '../lib/printReport';

interface CaixaRow { id: string; tipo: 'ENTRADA' | 'SAIDA'; categoria: string | null; valor: number; observacao: string | null; data_movimento: string; anexo_url: string | null; created_at: string | null }
interface Movement { id: string; tipo: 'ENTRADA' | 'SAIDA'; origem: 'Manual' | 'Pagamento em dinheiro'; descricao: string; retiradoPor: string; valor: number; data: string; anexo: string | null }
// Marco definido pelo usuário para reiniciar o controle do cofre em 11/12/2026.
const CASH_START_AT = '2026-12-11T18:45:07Z';
const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dateLabel = (value: string) => new Date(value).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const amountFromText = (value: string) => Number(value.trim().replace(/\s/g, '').replace(/\./g, '').replace(',', '.'));
const safeText = (value: string) => /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
const withdrawal = (text: string) => {
  const match = text.match(/^Retirado por: ([^\n]+)(?:\n|$)/);
  return { person: match?.[1] || '', note: match ? text.slice(match[0].length).replace(/^Observação: /, '') : text };
};

export const LivroCaixa: React.FC = () => {
  const [cashRows, setCashRows] = useState<CaixaRow[]>([]);
  const [payments, setPayments] = useState<PagamentoRow[]>([]);
  const [companies, setCompanies] = useState<EmpresaRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [kind, setKind] = useState<'ENTRADA' | 'SAIDA'>('ENTRADA');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [person, setPerson] = useState('');
  const [date, setDate] = useState(localToday);
  const [file, setFile] = useState<File | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [undoId, setUndoId] = useState('');

  const refresh = async () => {
    const [cash, paid, firms] = await Promise.all([
      fetchAllRowsReadOnly<CaixaRow>('caixa_movimentacoes', 'id,tipo,categoria,valor,observacao,data_movimento,anexo_url,created_at', (q) => q.gte('created_at', CASH_START_AT)),
      fetchAllRowsReadOnly<PagamentoRow>('pagamentos', 'id,empresa_id,valor,data_pagamento,created_at,url_comprovante,metodo_pagamento,cheque_observacao', (q) => q.eq('metodo_pagamento', 'Dinheiro').gte('created_at', CASH_START_AT)),
      fetchAllRowsReadOnly<EmpresaRow>('empresas', 'id,nome,posto'),
    ]);
    setCashRows(cash); setPayments(paid); setCompanies(firms);
  };
  useEffect(() => { let active = true; refresh().catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Falha ao carregar o caixa.'); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, []);

  const movements = useMemo(() => {
    const byId = new Map(companies.map((company) => [company.id, company]));
    const manual: Movement[] = cashRows.filter((row) => row.tipo === 'ENTRADA' || row.tipo === 'SAIDA').map((row) => {
      const parsed = withdrawal(row.observacao || '');
      return { id: `caixa:${row.id}`, tipo: row.tipo, origem: 'Manual', descricao: parsed.note || row.categoria || 'Movimentação manual', retiradoPor: parsed.person, valor: Number(row.valor), data: row.data_movimento, anexo: row.anexo_url };
    });
    const automatic: Movement[] = payments.filter((payment) => {
      const company = byId.get(payment.empresa_id);
      return company && ['tupaciguara', 'ambos', 'ambas'].includes((company.posto || 'Tupaciguara').trim().toLocaleLowerCase('pt-BR'));
    }).map((payment) => ({
      id: `pagamento:${payment.id}`, tipo: 'ENTRADA', origem: 'Pagamento em dinheiro',
      descricao: payment.cheque_observacao?.startsWith('Pagamento em dinheiro de ')
        ? payment.cheque_observacao
        : `Pagamento de diesel · ${byId.get(payment.empresa_id)?.nome || 'Empresa'}${payment.cheque_observacao ? ` · ${payment.cheque_observacao}` : ' · Litros não informados no registro'}`,
      retiradoPor: '', valor: Number(payment.valor), data: `${payment.data_pagamento.slice(0, 10)}T12:00:00`, anexo: payment.url_comprovante,
    }));
    return [...manual, ...automatic].sort((a, b) => b.data.localeCompare(a.data) || b.id.localeCompare(a.id));
  }, [cashRows, payments, companies]);
  const filtered = movements.filter((row) => `${row.descricao} ${row.retiradoPor} ${row.origem} ${row.valor}`.toLocaleLowerCase('pt-BR').includes(query.toLocaleLowerCase('pt-BR')));
  useEffect(() => { setPage(1); }, [query]);
  const safePage = Math.min(page, Math.max(1, Math.ceil(filtered.length / 20)));
  const pageMovements = filtered.slice((safePage - 1) * 20, safePage * 20);
  const entrances = movements.filter((row) => row.tipo === 'ENTRADA').reduce((sum, row) => sum + row.valor, 0);
  const exits = movements.filter((row) => row.tipo === 'SAIDA').reduce((sum, row) => sum + row.valor, 0);
  const filteredEntrances = filtered.filter((row) => row.tipo === 'ENTRADA').reduce((sum, row) => sum + row.valor, 0);
  const filteredExits = filtered.filter((row) => row.tipo === 'SAIDA').reduce((sum, row) => sum + row.valor, 0);
  const validAmount = amountFromText(amount);
  const canSubmit = Number.isFinite(validAmount) && validAmount > 0 && Math.abs(Math.round(validAmount * 100) - validAmount * 100) < 0.000001 && Boolean(date) && (kind === 'ENTRADA' || Boolean(person.trim()));

  const save = async () => {
    if (!canSubmit || saving) return;
    setSaving(true); setError('');
    try {
      let attachment: string | null = null;
      if (file) {
        if (file.size > 10 * 1024 * 1024 || !['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Anexe PDF ou imagem de até 10 MB.');
        const ext = file.name.split('.').pop()?.toLowerCase() || 'pdf';
        const path = `livro-caixa/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await supabase.storage.from('comprovantes').upload(path, file, { upsert: false });
        if (uploadError) throw uploadError;
        attachment = supabase.storage.from('comprovantes').getPublicUrl(path).data.publicUrl;
      }
      const observation = kind === 'SAIDA' ? `Retirado por: ${person.trim().replace(/\s+/g, ' ')}\nObservação: ${note.trim()}` : note.trim();
      const { data: inserted, error: insertError } = await supabase.from('caixa_movimentacoes').insert({
        tipo: kind, categoria: kind === 'ENTRADA' ? 'Entrada manual' : 'Saída manual', valor: validAmount,
        observacao: observation, data_movimento: new Date(`${date}T12:00:00`).toISOString(), anexo_url: attachment, created_at: new Date().toISOString(),
      }).select('id').single();
      if (insertError) throw insertError;
      setUndoId(inserted.id); setNotice(`${kind === 'ENTRADA' ? 'Entrada' : 'Saída'} registrada. Você pode reverter por 5 segundos.`);
      window.setTimeout(() => setUndoId((current) => current === inserted.id ? '' : current), 5000);
      setAmount(''); setNote(''); setPerson(''); setFile(null); setConfirm(false);
      try { await refresh(); } catch { setNotice('Movimentação registrada. Atualize a página para consultar o saldo novo.'); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível registrar a movimentação.'); }
    finally { setSaving(false); }
  };
  const undo = async () => {
    if (!undoId) return;
    const id = undoId; setUndoId('');
    const { error: undoError } = await supabase.from('caixa_movimentacoes').delete().eq('id', id);
    if (undoError) { setError(`Não foi possível reverter: ${undoError.message}`); return; }
    setNotice('Movimentação revertida.'); await refresh();
  };
  const exportExcel = () => {
    const rows = filtered.map((row) => ({ Data: dateLabel(row.data), Tipo: row.tipo, Origem: row.origem, Descrição: safeText(row.descricao), 'Quem retirou': safeText(row.retiradoPor), Entrada: row.tipo === 'ENTRADA' ? row.valor : 0, Saída: row.tipo === 'SAIDA' ? row.valor : 0, Anexo: safeText(row.anexo || '') }));
    const sheet = XLSX.utils.json_to_sheet(rows); sheet['!cols'] = [14, 13, 24, 55, 24, 16, 16, 48].map((wch) => ({ wch }));
    const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, sheet, 'Livro de Caixa'); XLSX.writeFile(workbook, `livro-caixa-${localToday()}.xlsx`);
  };

  if (loading) return <LoadingSkeleton kind="cards" label="Carregando livro de caixa" />;

  return <div className="max-w-7xl mx-auto space-y-6">
    <div className="flex flex-wrap justify-between gap-3 items-start"><div><h1 className="text-2xl font-extrabold text-slate-900">Livro de Caixa</h1><p className="text-sm text-slate-500">Dinheiro vivo no cofre · Tupaciguara</p></div><div className="flex gap-2"><button onClick={() => setReportOpen(true)} className="rounded-xl border border-blue-200 px-3 py-2 text-sm font-bold text-blue-700 cursor-pointer"><Eye className="inline w-4 h-4 mr-1" /> Ver planilha</button><button onClick={exportExcel} disabled={!filtered.length} className="rounded-xl bg-blue-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-40 cursor-pointer"><Download className="inline w-4 h-4 mr-1" /> Exportar Excel</button></div></div>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {notice && <div role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice} {undoId && <button onClick={() => void undo()} className="ml-2 font-bold underline cursor-pointer">Reverter</button>}</div>}
    <p className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs text-blue-800">Controle iniciado em 11/12/2026 com saldo zero. Registre o valor contado no cofre como entrada inicial; pagamentos em dinheiro registrados depois do início entram automaticamente.</p>
    <div className="grid gap-4 sm:grid-cols-3"><div className="rounded-2xl border border-emerald-200 bg-white p-5"><ArrowUpCircle className="text-emerald-600" /><p className="mt-2 text-xs font-bold text-slate-500">TOTAL DE ENTRADAS</p><strong className="text-2xl text-emerald-700 tabular-nums">{money(entrances)}</strong></div><div className="rounded-2xl border border-red-200 bg-white p-5"><ArrowDownCircle className="text-red-600" /><p className="mt-2 text-xs font-bold text-slate-500">TOTAL DE SAÍDAS</p><strong className="text-2xl text-red-700 tabular-nums">{money(exits)}</strong></div><div className="rounded-2xl bg-blue-600 p-5 text-white"><Wallet /><p className="mt-2 text-xs font-bold text-blue-100">SALDO EM DINHEIRO</p><strong className="text-2xl tabular-nums">{money(entrances - exits)}</strong></div></div>
    <div className="grid gap-5 lg:grid-cols-[350px_1fr] items-start"><section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4"><h2 className="font-extrabold">Registrar movimentação</h2><div className="flex rounded-xl bg-slate-100 p-1"><button onClick={() => setKind('ENTRADA')} className={`flex-1 rounded-lg py-2 text-sm font-bold cursor-pointer ${kind === 'ENTRADA' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}>Entrada</button><button onClick={() => setKind('SAIDA')} className={`flex-1 rounded-lg py-2 text-sm font-bold cursor-pointer ${kind === 'SAIDA' ? 'bg-red-600 text-white' : 'text-slate-600'}`}>Saída</button></div><label className="block text-xs font-bold">Valor (R$)<input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0,00" className="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm" /></label><label className="block text-xs font-bold">Data<input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm" /></label>{kind === 'SAIDA' && <label className="block text-xs font-bold">Quem retirou<input value={person} onChange={(e) => setPerson(e.target.value)} placeholder="Nome da pessoa" className="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm" /></label>}<label className="block text-xs font-bold">Observação<textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm" /></label><CustomFileInput value={file} onChange={setFile} accept=".pdf,.jpg,.jpeg,.png,.webp" placeholder="Anexo opcional" /><button disabled={!canSubmit || saving} onClick={() => setConfirm(true)} className="w-full rounded-xl bg-blue-600 py-3 text-sm font-extrabold text-white disabled:opacity-40 cursor-pointer"><Plus className="inline w-4 h-4 mr-1" /> Registrar {kind === 'ENTRADA' ? 'entrada' : 'saída'}</button></section>
    <section className="rounded-2xl border border-slate-200 bg-white p-5"><div className="flex flex-wrap items-center justify-between gap-3 mb-4"><h2 className="font-extrabold">Histórico de movimentações</h2><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Pesquisar movimentações" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" /></div>{loading ? <p className="text-sm text-slate-500">Carregando...</p> : <div className="space-y-2 max-h-[680px] overflow-y-auto">{filtered.length ? pageMovements.map((row) => <div key={row.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-100 p-3"><div className={`rounded-full p-2 ${row.tipo === 'ENTRADA' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{row.tipo === 'ENTRADA' ? <ArrowUpCircle size={18} /> : <ArrowDownCircle size={18} />}</div><div className="min-w-0 flex-1"><p className="text-sm font-bold text-slate-900">{row.descricao}</p><p className="text-xs text-slate-500">{dateLabel(row.data)} · {row.origem}{row.retiradoPor && ` · Retirado por ${row.retiradoPor}`}</p></div><strong className={`text-sm tabular-nums ${row.tipo === 'ENTRADA' ? 'text-emerald-700' : 'text-red-700'}`}>{row.tipo === 'ENTRADA' ? '+' : '−'} {money(row.valor)}</strong>{row.anexo && <a href={row.anexo} target="_blank" rel="noopener noreferrer" className="text-blue-700" title="Abrir anexo"><Paperclip size={17} /></a>}</div>) : <p className="py-8 text-center text-sm text-slate-500">Nenhuma movimentação encontrada.</p>}</div>}<Pagination page={safePage} totalItems={filtered.length} pageSize={20} onPageChange={setPage} label="movimentações" /></section></div>
    {confirm && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4"><div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"><h2 className="text-lg font-extrabold">Confirmar {kind === 'ENTRADA' ? 'entrada' : 'saída'}</h2><p className="mt-3 text-sm text-slate-600">{money(validAmount)} em {date.split('-').reverse().join('/')}{kind === 'SAIDA' ? ` · retirado por ${person.trim()}` : ''}.</p><div className="mt-6 flex justify-end gap-2"><button onClick={() => setConfirm(false)} disabled={saving} className="rounded-xl border px-4 py-2 text-sm cursor-pointer">Cancelar</button><button onClick={() => void save()} disabled={saving} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white cursor-pointer">{saving ? 'Salvando...' : 'Confirmar e salvar'}</button></div></div></div>}
    {reportOpen && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4"><div id="gmg-livro-caixa-planilha" className="gmg-printable-report flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"><div className="gmg-no-print flex justify-end gap-2 border-b p-3"><button onClick={() => printFullReportElement('gmg-livro-caixa-planilha', 'Livro de Caixa')} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white cursor-pointer">Imprimir / PDF</button><button onClick={() => setReportOpen(false)} className="rounded-lg bg-slate-100 px-3 py-2 text-xs cursor-pointer"><X className="inline w-4 h-4" /> Fechar</button></div><div className="gmg-printable-scroll-body overflow-auto p-6"><h2 className="mb-4 text-xl font-extrabold">Livro de Caixa · Tupaciguara</h2><table className="w-full min-w-[750px] text-left text-xs"><thead className="bg-slate-900 text-white"><tr>{['Data', 'Tipo', 'Origem', 'Descrição', 'Quem retirou', 'Entrada', 'Saída'].map((x) => <th key={x} className="p-2">{x}</th>)}</tr></thead><tbody>{filtered.map((row) => <tr key={row.id} className="border-b"><td className="p-2">{dateLabel(row.data)}</td><td>{row.tipo}</td><td>{row.origem}</td><td>{row.descricao}</td><td>{row.retiradoPor}</td><td className="text-emerald-700">{row.tipo === 'ENTRADA' ? money(row.valor) : ''}</td><td className="text-red-700">{row.tipo === 'SAIDA' ? money(row.valor) : ''}</td></tr>)}</tbody></table><div className="mt-5 flex justify-end gap-6 text-sm font-bold"><span>Entradas {money(filteredEntrances)}</span><span>Saídas {money(filteredExits)}</span><span>Saldo {money(filteredEntrances - filteredExits)}</span></div></div></div></div>}
  </div>;
};

