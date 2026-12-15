import { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { Download, FileText, Pencil, Plus, Trash2, X } from 'lucide-react';
import { fetchAllRowsReadOnly, supabase } from '../lib/supabase';
import LoadingSkeleton from './LoadingSkeleton';
import Pagination from './Pagination';

type Kind = 'entrada' | 'saida';
type Fuel = 'S10' | 'S500' | 'ARLA';
type Row = { id: string; empresa_id: string | null; nota_fiscal?: string | null; quantidade: number; tipo_combustivel: string; valor_litro?: number | null; data_entrada?: string; data_saida?: string; observacao: string | null; anexo_path?: string | null; deleted_at?: string | null; version?: number; created_at?: string };
type Company = { id: string; nome: string; posto: string | null };
type Form = { company: string; date: string; invoice: string; fuel: Fuel; liters: string; price: string; note: string };
const PAGE_SIZE = 20;
// Migração do estoque instalada e conferida na produção em 15/12/2026.
const writeEnabled = true;
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const emptyForm = (): Form => ({ company: '', date: today(), invoice: '', fuel: 'S10', liters: '', price: '', note: '' });
const litersLabel = (n: number) => `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 }).format(n)} L`;
const money = (n: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n);
const dateLabel = (s?: string) => s ? new Date(`${s.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR') : '—';
const numeric = (s: string) => { const raw = s.trim().replace(/\s/g, ''); return Number(raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw); };
const fuelKey = (s: string): Fuel => { const v = s.toUpperCase().replace(/\s/g, ''); return v.startsWith('ARLA') ? 'ARLA' : v as Fuel; };
const safeCell = (s: string | null | undefined) => s && /^[=+\-@\t\r]/.test(s) ? `'${s}` : (s || '');
const dateOf = (r: Row, k: Kind) => k === 'entrada' ? r.data_entrada : r.data_saida;

export function EstoqueRioVerde() {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [rows, setRows] = useState<Record<Kind, Row[]>>({ entrada: [], saida: [] });
  const [counts, setCounts] = useState<Record<Kind, number>>({ entrada: 0, saida: 0 });
  const [pages, setPages] = useState<Record<Kind, number>>({ entrada: 1, saida: 1 });
  const [totals, setTotals] = useState<Record<Fuel, { entry: number; exit: number }>>({ S10: { entry: 0, exit: 0 }, S500: { entry: 0, exit: 0 }, ARLA: { entry: 0, exit: 0 } });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editor, setEditor] = useState<{ kind: Kind; row?: Row } | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [file, setFile] = useState<File | null>(null);
  const [confirm, setConfirm] = useState<{ kind: Kind; row?: Row; action: 'save' | 'delete' } | null>(null);
  const [undo, setUndo] = useState<{ kind: Kind; row: Row; version: number } | null>(null);
  const companyNames = useMemo(() => new Map(companies.map(c => [c.id, c.nome])), [companies]);

  const load = useCallback(async () => {
    const fetchPage = async (kind: Kind) => {
      const table = kind === 'entrada' ? 'estoque_entradas' : 'estoque_saidas';
      const date = kind === 'entrada' ? 'data_entrada' : 'data_saida';
      let q = supabase.from(table).select('*', { count: 'exact' }).order(date, { ascending: false }).order('created_at', { ascending: false }).range((pages[kind] - 1) * PAGE_SIZE, pages[kind] * PAGE_SIZE - 1);
      if (writeEnabled) q = q.is('deleted_at', null);
      const { data, count, error: issue } = await q;
      if (issue) throw issue;
      return { data: (data || []) as Row[], count: count || 0 };
    };
    const [entry, exit, firms] = await Promise.all([
      fetchPage('entrada'), fetchPage('saida'), fetchAllRowsReadOnly<Company>('empresas', 'id,nome,posto'),
    ]);
    setRows({ entrada: entry.data, saida: exit.data });
    setCounts({ entrada: entry.count, saida: exit.count });
    setCompanies(firms.filter(c => ['rio verde', 'ambos', 'ambas'].includes((c.posto || '').trim().toLocaleLowerCase('pt-BR'))));
    const summary: Record<Fuel, { entry: number; exit: number }> = { S10: { entry: 0, exit: 0 }, S500: { entry: 0, exit: 0 }, ARLA: { entry: 0, exit: 0 } };
    if (writeEnabled) {
      const { data, error: issue } = await supabase.rpc('gmg_estoque_rio_verde_resumo_v1');
      if (issue) throw issue;
      for (const item of data || []) {
        const fuel = fuelKey(String(item.tipo_combustivel));
        if (summary[fuel]) summary[fuel] = { entry: Number(item.entradas_litros), exit: Number(item.saidas_litros) };
      }
    } else {
      const [allEntry, allExit] = await Promise.all([
        fetchAllRowsReadOnly<Row>('estoque_entradas', 'tipo_combustivel,quantidade'),
        fetchAllRowsReadOnly<Row>('estoque_saidas', 'tipo_combustivel,quantidade'),
      ]);
      for (const r of allEntry) { const f = fuelKey(r.tipo_combustivel); if (summary[f]) summary[f].entry += Number(r.quantidade); }
      for (const r of allExit) { const f = fuelKey(r.tipo_combustivel); if (summary[f]) summary[f].exit += Number(r.quantidade); }
    }
    setTotals(summary);
  }, [pages]);

  useEffect(() => { let current = true; setLoading(true); load().catch(e => { if (current) setError(e instanceof Error ? e.message : 'Não foi possível carregar o estoque.'); }).finally(() => { if (current) setLoading(false); }); return () => { current = false; }; }, [load]);
  useEffect(() => { if (!undo) return; const timer = window.setTimeout(() => setUndo(null), 10000); return () => window.clearTimeout(timer); }, [undo]);

  const openEditor = (kind: Kind, row?: Row) => {
    setForm(row ? { company: row.empresa_id || '', date: (dateOf(row, kind) || today()).slice(0, 10), invoice: row.nota_fiscal || '', fuel: fuelKey(row.tipo_combustivel), liters: String(row.quantidade).replace('.', ','), price: row.valor_litro == null ? '' : String(row.valor_litro).replace('.', ','), note: row.observacao || '' } : emptyForm());
    setFile(null); setEditor({ kind, row }); setError('');
  };
  const valid = () => {
    const volume = numeric(form.liters), price = form.price.trim() ? numeric(form.price) : null;
    if (!form.date || !/^\d{4}-\d{2}-\d{2}$/.test(form.date)) return 'Informe uma data válida.';
    if (!Number.isFinite(volume) || volume <= 0 || Math.round(volume * 1000) !== volume * 1000) return 'Informe volume positivo com até 3 casas decimais.';
    if (price === null || !Number.isFinite(price) || price < 0 || Math.round(price * 10000) !== price * 10000) return 'Informe preço por litro com até 4 casas decimais.';
    if (file && (file.size > 10 * 1024 * 1024 || !['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type))) return 'Anexe PDF ou imagem de até 10 MB.';
    return '';
  };
  const commit = async () => {
    if (!confirm || !writeEnabled || busy) return;
    const { kind, row, action } = confirm;
    if (action === 'save') { const issue = valid(); if (issue) { setError(issue); setConfirm(null); return; } }
    setBusy(true); setError('');
    try {
      const table = kind === 'entrada' ? 'estoque_entradas' : 'estoque_saidas';
      if (action === 'delete' && row) {
        const { data, error: issue } = await supabase.from(table).update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString(), version: (row.version || 1) + 1 }).eq('id', row.id).eq('version', row.version || 1).is('deleted_at', null).select('id').maybeSingle();
        if (issue) throw issue;
        if (!data) throw new Error('O lançamento foi alterado por outra pessoa. Atualize a lista.');
        setUndo({ kind, row, version: (row.version || 1) + 1 });
        setNotice('Lançamento excluído. Você pode desfazer por 10 segundos.');
      } else {
        let path = row?.anexo_path || null;
        if (file) {
          const ext = file.name.split('.').pop()?.toLowerCase() || 'pdf';
          path = `rio-verde/${crypto.randomUUID()}.${ext}`;
          const { error: issue } = await supabase.storage.from('gmg-estoque').upload(path, file, { upsert: false });
          if (issue) throw issue;
        }
        const payload = { empresa_id: form.company || null, nota_fiscal: form.invoice.trim() || null, quantidade: numeric(form.liters), tipo_combustivel: form.fuel, valor_litro: numeric(form.price), observacao: form.note.trim() || null, anexo_path: path, [kind === 'entrada' ? 'data_entrada' : 'data_saida']: form.date };
        if (row) {
          const { data, error: issue } = await supabase.from(table).update({ ...payload, updated_at: new Date().toISOString(), version: (row.version || 1) + 1 }).eq('id', row.id).eq('version', row.version || 1).is('deleted_at', null).select('id').maybeSingle();
          if (issue) throw issue;
          if (!data) throw new Error('O lançamento foi alterado por outra pessoa. Atualize a lista.');
          setUndo({ kind, row, version: (row.version || 1) + 1 });
        } else {
          const { error: issue } = await supabase.from(table).insert(payload);
          if (issue) throw issue;
        }
        setNotice(row ? 'Lançamento atualizado. Você pode desfazer por 10 segundos.' : 'Lançamento registrado.');
        setEditor(null); setFile(null);
      }
      setConfirm(null); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Falha ao salvar.'); setConfirm(null); }
    finally { setBusy(false); }
  };
  const undoChange = async () => {
    if (!undo || busy) return;
    setBusy(true); setError('');
    try {
      const { kind, row, version } = undo;
      const table = kind === 'entrada' ? 'estoque_entradas' : 'estoque_saidas';
      const payload = { empresa_id: row.empresa_id, nota_fiscal: row.nota_fiscal || null, quantidade: row.quantidade, tipo_combustivel: row.tipo_combustivel, valor_litro: row.valor_litro ?? null, observacao: row.observacao, anexo_path: row.anexo_path || null, deleted_at: row.deleted_at || null, [kind === 'entrada' ? 'data_entrada' : 'data_saida']: dateOf(row, kind), version: version + 1, updated_at: new Date().toISOString() };
      const { data, error: issue } = await supabase.from(table).update(payload).eq('id', row.id).eq('version', version).select('id').maybeSingle();
      if (issue) throw issue;
      if (!data) throw new Error('O lançamento mudou novamente. Não foi possível desfazer automaticamente.');
      setUndo(null); setNotice('Alteração desfeita.'); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Falha ao desfazer.'); }
    finally { setBusy(false); }
  };
  const openAttachment = async (path: string) => {
    const { data, error: issue } = await supabase.storage.from('gmg-estoque').createSignedUrl(path, 60);
    if (issue) { setError(issue.message); return; }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };
  const exportExcel = async () => {
    setBusy(true); setError('');
    try {
      const filter = writeEnabled ? (q: any) => q.is('deleted_at', null) : undefined;
      const [entries, exits] = await Promise.all([fetchAllRowsReadOnly<Row>('estoque_entradas', '*', filter), fetchAllRowsReadOnly<Row>('estoque_saidas', '*', filter)]);
      const sheetRows = (items: Row[], kind: Kind) => items.sort((a, b) => (dateOf(a, kind) || '').localeCompare(dateOf(b, kind) || '')).map(r => ({ Data: dateLabel(dateOf(r, kind)), Empresa: safeCell(companyNames.get(r.empresa_id || '') || ''), 'Nota fiscal': safeCell(r.nota_fiscal), Combustível: r.tipo_combustivel, 'Volume (L)': Number(r.quantidade), 'Preço/L (R$)': r.valor_litro == null ? '' : Number(r.valor_litro), 'Valor total (R$)': r.valor_litro == null ? '' : Number(r.quantidade) * Number(r.valor_litro), Observação: safeCell(r.observacao), Anexo: safeCell(r.anexo_path) }));
      const book = XLSX.utils.book_new();
      const summary = (['S10','S500','ARLA'] as Fuel[]).map(f => {
        const en = entries.filter(r => fuelKey(r.tipo_combustivel) === f), out = exits.filter(r => fuelKey(r.tipo_combustivel) === f);
        const entrada = en.reduce((s,r) => s + Number(r.quantidade), 0), saida = out.reduce((s,r) => s + Number(r.quantidade), 0);
        return { Combustível: f, 'Entradas (L)': entrada, 'Saídas (L)': saida, 'Saldo (L)': entrada - saida,
          'Valor entradas com preço (R$)': en.reduce((s,r) => s + (r.valor_litro == null ? 0 : Number(r.quantidade) * Number(r.valor_litro)), 0),
          'Valor saídas com preço (R$)': out.reduce((s,r) => s + (r.valor_litro == null ? 0 : Number(r.quantidade) * Number(r.valor_litro)), 0),
          'Lançamentos sem preço': [...en, ...out].filter(r => r.valor_litro == null).length };
      });
      summary.push({ Combustível: 'TOTAL' as Fuel, 'Entradas (L)': summary.reduce((s,r) => s + r['Entradas (L)'], 0), 'Saídas (L)': summary.reduce((s,r) => s + r['Saídas (L)'], 0), 'Saldo (L)': summary.reduce((s,r) => s + r['Saldo (L)'], 0), 'Valor entradas com preço (R$)': summary.reduce((s,r) => s + r['Valor entradas com preço (R$)'], 0), 'Valor saídas com preço (R$)': summary.reduce((s,r) => s + r['Valor saídas com preço (R$)'], 0), 'Lançamentos sem preço': summary.reduce((s,r) => s + r['Lançamentos sem preço'], 0) });
      for (const [name, data] of [['Resumo', summary], ['Entradas', sheetRows(entries, 'entrada')], ['Saídas', sheetRows(exits, 'saida')]] as const) { const sheet = XLSX.utils.json_to_sheet(data); sheet['!cols'] = Object.keys(data[0] || {}).map(key => ({ wch: Math.min(44, Math.max(15, key.length + 5)) })); XLSX.utils.book_append_sheet(book, sheet, name); }
      XLSX.writeFile(book, `Estoque_Rio_Verde_${today()}.xlsx`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Falha na exportação.'); }
    finally { setBusy(false); }
  };

  return <div className="mx-auto max-w-7xl space-y-6 pb-10">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-3xl font-extrabold text-slate-900">Estoque · Rio Verde</h1><p className="mt-1 text-slate-500">Controle manual das entradas e saídas de combustível.</p></div><button type="button" onClick={exportExcel} disabled={busy || loading} className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-3 font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"><Download size={18}/> Exportar planilha completa</button></header>
    {!writeEnabled && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Consulta e exportação disponíveis. Os novos lançamentos serão liberados após a configuração segura do banco.</p>}
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-700">{error}</p>}
    {notice && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-800"><span>{notice}</span>{undo && <button type="button" onClick={undoChange} className="font-bold underline">Desfazer</button>}</div>}
    {loading ? <LoadingSkeleton kind="dashboard" label="Carregando estoque"/> : <div className="grid gap-4 md:grid-cols-3">{(['S10','S500','ARLA'] as Fuel[]).map(f => { const t = totals[f], balance = t.entry - t.exit; return <article key={f} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p className="text-sm font-bold uppercase tracking-wide text-slate-500">{f === 'ARLA' ? 'ARLA 32' : `Diesel ${f}`}</p><p className={`mt-5 text-3xl font-extrabold ${balance < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{litersLabel(balance)}</p><p className="mt-3 text-sm text-slate-500">Entradas: {litersLabel(t.entry)} · Saídas: {litersLabel(t.exit)}</p></article>; })}</div>}
    <div className="grid gap-6 xl:grid-cols-2">{(['entrada','saida'] as Kind[]).map(kind => <section key={kind} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-5"><div><h2 className="text-xl font-bold text-slate-900">{kind === 'entrada' ? 'Entradas' : 'Saídas'} de combustível</h2><p className="text-sm text-slate-500">{counts[kind]} lançamentos</p></div>{writeEnabled && <button type="button" onClick={() => openEditor(kind)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700"><Plus size={17}/> Registrar {kind}</button>}</div>{loading ? <LoadingSkeleton kind="table" label={`Carregando ${kind}s`}/> : <><div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Data</th><th className="px-4 py-3">Empresa / NF</th><th className="px-4 py-3">Produto</th><th className="px-4 py-3 text-right">Volume</th><th className="px-4 py-3 text-right">Preço/L</th><th className="px-4 py-3">Ações</th></tr></thead><tbody className="divide-y divide-slate-100">{rows[kind].map(r => <tr key={r.id} className="hover:bg-slate-50"><td className="px-4 py-3 whitespace-nowrap">{dateLabel(dateOf(r,kind))}</td><td className="px-4 py-3"><b>{companyNames.get(r.empresa_id || '') || 'Sem empresa'}</b><span className="block text-xs text-slate-500">NF: {r.nota_fiscal || '—'}</span>{r.observacao && <span className="block max-w-44 truncate text-xs text-slate-500" title={r.observacao}>{r.observacao}</span>}</td><td className="px-4 py-3 font-semibold">{r.tipo_combustivel}</td><td className="px-4 py-3 text-right font-bold">{litersLabel(Number(r.quantidade))}</td><td className="px-4 py-3 text-right">{r.valor_litro == null ? '—' : money(Number(r.valor_litro))}</td><td className="px-4 py-3"><div className="flex items-center gap-2">{r.anexo_path && <button type="button" title="Abrir anexo" onClick={() => openAttachment(r.anexo_path!)} className="text-blue-600"><FileText size={17}/></button>}{writeEnabled && <><button type="button" title="Editar" onClick={() => openEditor(kind,r)} className="text-slate-600"><Pencil size={17}/></button><button type="button" title="Excluir" onClick={() => setConfirm({kind,row:r,action:'delete'})} className="text-red-600"><Trash2 size={17}/></button></>}</div></td></tr>)}</tbody></table>{rows[kind].length === 0 && <p className="p-8 text-center text-slate-500">Nenhum lançamento.</p>}</div><Pagination page={pages[kind]} totalItems={counts[kind]} pageSize={PAGE_SIZE} onPageChange={p => setPages(prev => ({...prev,[kind]:p}))} label="lançamentos"/></>}</section>)}</div>
    {editor && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"><div role="dialog" aria-modal="true" aria-label="Lançamento de estoque" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"><div className="mb-5 flex items-center justify-between"><h2 className="text-xl font-bold">{editor.row ? 'Editar' : 'Registrar'} {editor.kind}</h2><button type="button" onClick={() => setEditor(null)} aria-label="Fechar"><X/></button></div><div className="grid gap-4 sm:grid-cols-2"><label className="text-sm font-semibold">Data<input type="date" value={form.date} onChange={e => setForm({...form,date:e.target.value})} className="mt-1 w-full rounded-xl border border-slate-300 p-3"/></label><label className="text-sm font-semibold">Empresa (opcional)<select value={form.company} onChange={e => setForm({...form,company:e.target.value})} className="mt-1 w-full rounded-xl border border-slate-300 p-3"><option value="">Sem empresa</option>{companies.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></label><label className="text-sm font-semibold">Nota fiscal<input value={form.invoice} onChange={e => setForm({...form,invoice:e.target.value})} className="mt-1 w-full rounded-xl border border-slate-300 p-3"/></label><label className="text-sm font-semibold">Combustível<select value={form.fuel} onChange={e => setForm({...form,fuel:e.target.value as Fuel})} className="mt-1 w-full rounded-xl border border-slate-300 p-3"><option>S10</option><option>S500</option><option>ARLA</option></select></label><label className="text-sm font-semibold">Volume (L)<input inputMode="decimal" value={form.liters} onChange={e => setForm({...form,liters:e.target.value})} placeholder="0,000" className="mt-1 w-full rounded-xl border border-slate-300 p-3"/></label><label className="text-sm font-semibold">Preço por litro (R$)<input inputMode="decimal" value={form.price} onChange={e => setForm({...form,price:e.target.value})} placeholder="0,00" className="mt-1 w-full rounded-xl border border-slate-300 p-3"/></label></div><label className="mt-4 block text-sm font-semibold">Observação<textarea value={form.note} onChange={e => setForm({...form,note:e.target.value})} className="mt-1 w-full rounded-xl border border-slate-300 p-3" rows={3}/></label><label className="mt-4 block text-sm font-semibold">Anexo (opcional, PDF ou imagem até 10 MB)<input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={e => setFile(e.target.files?.[0] || null)} className="mt-1 block w-full text-sm"/></label><button type="button" disabled={busy} onClick={() => { const issue = valid(); if (issue) setError(issue); else { setError(''); setConfirm({kind:editor.kind,row:editor.row,action:'save'}); } }} className="mt-6 w-full rounded-xl bg-emerald-600 p-3 font-bold text-white disabled:opacity-50">{editor.row ? 'Salvar alterações' : 'Registrar lançamento'}</button></div></div>}
    {confirm && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4"><div role="alertdialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"><h2 className="text-xl font-bold">Confirmar {confirm.action === 'delete' ? 'exclusão' : 'lançamento'}</h2><p className="mt-2 text-slate-600">{confirm.action === 'delete' ? 'O registro ficará oculto e o saldo do estoque será recalculado.' : `Confirme os dados de ${confirm.kind} antes de salvar.`}</p><div className="mt-6 flex justify-end gap-3"><button type="button" onClick={() => setConfirm(null)} className="rounded-xl border px-4 py-2">Cancelar</button><button type="button" disabled={busy} onClick={commit} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50">Confirmar</button></div></div></div>}
  </div>;
}
