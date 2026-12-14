type SkeletonKind = 'dashboard' | 'cards' | 'table' | 'form' | 'detail';

function Bar({ width = 'w-full', height = 'h-4' }: { width?: string; height?: string }) {
  return <div aria-hidden="true" className={`${width} ${height} rounded-lg bg-slate-200/80 motion-safe:animate-pulse`} />;
}

export default function LoadingSkeleton({ kind = 'table', label = 'Carregando informações...' }: { kind?: SkeletonKind; label?: string }) {
  return <div role="status" aria-live="polite" aria-busy="true" className="mx-auto max-w-7xl space-y-5">
    <span className="sr-only">{label}</span>
    <div className="flex items-center justify-between gap-4 py-1"><div className="space-y-3"><Bar width="w-56" height="h-8" /><Bar width="w-72 max-w-full" /></div><Bar width="w-32" height="h-10" /></div>
    {(kind === 'dashboard' || kind === 'cards' || kind === 'detail') && <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: kind === 'detail' ? 2 : 3 }, (_, index) => <div key={index} className="h-40 space-y-5 rounded-2xl border border-slate-200 bg-white p-6"><Bar width="w-1/2" /><Bar width="w-2/3" height="h-9" /><Bar width="w-3/4" height="h-3" /></div>)}</div>}
    {(kind === 'form' || kind === 'detail') && <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]"><div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6"><Bar width="w-44" height="h-6" />{Array.from({ length: 4 }, (_, index) => <div key={index} className="space-y-2"><Bar width="w-28" height="h-3" /><Bar height="h-12" /></div>)}</div><div className="h-72 space-y-5 rounded-2xl border border-slate-200 bg-white p-6"><Bar width="w-40" height="h-6" /><Bar height="h-16" /><Bar height="h-16" /></div></div>}
    {(kind === 'table' || kind === 'cards') && <div className="rounded-2xl border border-slate-200 bg-white p-5"><div className="mb-5 flex gap-3"><Bar width="w-64" height="h-10" /><Bar width="w-36" height="h-10" /></div>{Array.from({ length: 6 }, (_, index) => <div key={index} className="flex gap-4 border-t border-slate-100 py-4"><Bar width="w-1/4" /><Bar width="w-1/3" /><Bar width="w-1/5" /><Bar width="w-1/6" /></div>)}</div>}
    {kind === 'dashboard' && <div className="h-72 rounded-2xl border border-slate-200 bg-white p-6"><Bar width="w-64" height="h-6" /><div className="mt-10 flex h-44 items-end justify-around gap-4">{Array.from({ length: 6 }, (_, index) => <Bar key={index} width="w-12" height={`${[30, 40, 28, 36, 44, 32][index]}%`} />)}</div></div>}
  </div>;
}
