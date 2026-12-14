export default function Pagination({ page, totalItems, pageSize, onPageChange, label = 'registros' }: { page: number; totalItems: number; pageSize: number; onPageChange: (page: number) => void; label?: string }) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) return null;
  const pages = Array.from(new Set([1, totalPages, page - 1, page, page + 1].filter((value) => value >= 1 && value <= totalPages))).sort((a, b) => a - b);
  const change = (next: number) => { if (next !== page) onPageChange(next); };
  return <nav aria-label={`Páginas de ${label}`} className="flex flex-wrap items-center justify-between gap-3 rounded-b-2xl border-t border-slate-200 bg-white px-4 py-3 text-sm">
    <p className="text-slate-500">Exibindo {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, totalItems)} de {totalItems} {label}</p>
    <div className="flex items-center gap-1">
      <button type="button" onClick={() => change(page - 1)} disabled={page <= 1} className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 disabled:opacity-40">Anterior</button>
      {pages.map((value, index) => <span key={value} className="flex items-center gap-1">{index > 0 && value - pages[index - 1] > 1 && <span aria-hidden="true" className="px-1 text-slate-400">…</span>}<button type="button" onClick={() => change(value)} aria-current={value === page ? 'page' : undefined} className={`min-w-9 rounded-lg px-2 py-1.5 font-bold ${value === page ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{value}</button></span>)}
      <button type="button" onClick={() => change(page + 1)} disabled={page >= totalPages} className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 disabled:opacity-40">Próxima</button>
    </div>
  </nav>;
}
