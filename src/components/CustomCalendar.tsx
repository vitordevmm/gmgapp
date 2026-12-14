import React, { useEffect, useRef, useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X } from 'lucide-react';

const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function toISODateString(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function formatISODateBR(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function getCalendarGrid(year: number, month: number): (string | null)[] {
  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = [];

  for (let i = 0; i < firstDayOfWeek; i++) {
    cells.push(null);
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const mm = String(month + 1).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    cells.push(`${year}-${mm}-${dd}`);
  }
  return cells;
}

/* ============================================================================
   1. SINGLE DATE PICKER (Calendário Customizado para Data de Pagamento / Bom Para)
   ============================================================================ */
interface SingleDatePickerProps {
  value: string; // YYYY-MM-DD ou ''
  onChange: (isoDate: string) => void;
  placeholder?: string;
  allowClear?: boolean;
}

export const SingleDatePicker: React.FC<SingleDatePickerProps> = ({
  value,
  onChange,
  placeholder = 'Selecionar data',
  allowClear = false,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const initialDate = value ? new Date(`${value}T12:00:00`) : new Date();
  const [viewYear, setViewYear] = useState<number>(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(initialDate.getMonth());

  useEffect(() => {
    if (value) {
      const d = new Date(`${value}T12:00:00`);
      if (!Number.isNaN(d.getTime())) {
        setViewYear(d.getFullYear());
        setViewMonth(d.getMonth());
      }
    }
  }, [value]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const cells = getCalendarGrid(viewYear, viewMonth);
  const todayISO = toISODateString(new Date());

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:border-blue-500 text-sm font-semibold text-slate-900 transition cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <CalendarIcon className="w-4 h-4 text-blue-600 shrink-0" />
            <span className={value ? 'text-slate-900' : 'text-slate-400 font-normal'}>
              {value ? formatISODateBR(value) : placeholder}
            </span>
          </span>
        </button>

        {allowClear && value && (
          <button
            type="button"
            onClick={() => onChange('')}
            title="Limpar data"
            className="p-2 rounded-xl border border-slate-200 text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute left-0 mt-2 w-72 rounded-2xl bg-white border border-slate-200 shadow-2xl p-4 z-50 select-none">
          {/* Cabeçalho Mês/Ano */}
          <div className="flex items-center justify-between mb-3">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-extrabold text-slate-900">
              {MONTH_NAMES[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              onClick={handleNextMonth}
              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Dias da Semana */}
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400 mb-1">
            {WEEKDAYS.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>

          {/* Grade de Dias */}
          <div className="grid grid-cols-7 gap-1">
            {cells.map((iso, idx) => {
              if (!iso) {
                return <div key={`empty-${idx}`} className="h-8" />;
              }
              const dayNum = Number(iso.slice(8, 10));
              const isSelected = iso === value;
              const isToday = iso === todayISO;

              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => {
                    onChange(iso);
                    setOpen(false);
                  }}
                  className={`h-8 rounded-lg text-xs font-bold transition flex items-center justify-center cursor-pointer ${
                    isSelected
                      ? 'bg-[#1D63FF] text-white shadow-xs'
                      : isToday
                      ? 'border border-blue-500 text-blue-600 hover:bg-blue-50'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {dayNum}
                </button>
              );
            })}
          </div>

          <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                onChange(todayISO);
                setOpen(false);
              }}
              className="text-[11px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
            >
              Hoje ({formatISODateBR(todayISO)})
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-[11px] font-semibold text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
   2. RANGE DATE PICKER (Calendário de Período: 2 dias diferentes = intervalo;
      2 cliques no mesmo dia = apenas aquele dia)
   ============================================================================ */
interface RangeDatePickerProps {
  startDate: string | null;
  endDate: string | null;
  onChangeRange: (start: string | null, end: string | null) => void;
}

export const RangeDatePicker: React.FC<RangeDatePickerProps> = ({
  startDate,
  endDate,
  onChangeRange,
}) => {
  const [open, setOpen] = useState(false);
  // pendingStart guarda o 1º clique enquanto o usuário escolhe o 2º dia
  const [pendingStart, setPendingStart] = useState<string | null>(null);
  const [hoverDate, setHoverDate] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const now = new Date();
  const [viewYear, setViewYear] = useState<number>(now.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(now.getMonth());

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setPendingStart(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const cells = getCalendarGrid(viewYear, viewMonth);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleDayClick = (iso: string) => {
    // 1º Clique: inicia a seleção do período
    if (!pendingStart) {
      setPendingStart(iso);
      onChangeRange(iso, null);
      return;
    }

    // 2º Clique no MESMO dia: seleciona apenas aquele único dia!
    if (pendingStart === iso) {
      onChangeRange(iso, iso);
      setPendingStart(null);
      setOpen(false);
      return;
    }

    // 2º Clique em dia DIFERENTE: ordena início e fim e fecha
    if (iso < pendingStart) {
      onChangeRange(iso, pendingStart);
    } else {
      onChangeRange(pendingStart, iso);
    }
    setPendingStart(null);
    setOpen(false);
  };

  const activeStart = pendingStart || startDate;
  const activeEnd = pendingStart ? hoverDate || pendingStart : endDate;

  const minRange =
    activeStart && activeEnd
      ? activeStart <= activeEnd
        ? activeStart
        : activeEnd
      : activeStart;
  const maxRange =
    activeStart && activeEnd
      ? activeStart <= activeEnd
        ? activeEnd
        : activeStart
      : activeStart;

  const getLabel = () => {
    if (!startDate && !endDate) return 'Filtrar por período (Calendário)';
    if (startDate && (!endDate || startDate === endDate)) {
      return `Dia: ${formatISODateBR(startDate)}`;
    }
    return `${formatISODateBR(startDate)} até ${formatISODateBR(endDate)}`;
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="inline-flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            setOpen((prev) => !prev);
            setPendingStart(null);
          }}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
            startDate
              ? 'bg-blue-50 border-blue-300 text-blue-800'
              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <CalendarIcon className="w-4 h-4 text-blue-600 shrink-0" />
          <span>{getLabel()}</span>
        </button>

        {startDate && (
          <button
            type="button"
            onClick={() => {
              setPendingStart(null);
              onChangeRange(null, null);
            }}
            title="Limpar filtro de data"
            className="p-2 rounded-xl bg-white border border-slate-200 text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute right-0 mt-2 w-80 rounded-2xl bg-white border border-slate-200 shadow-2xl p-4 z-50 select-none">
          <div className="mb-2.5 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200/70 text-[11px] text-slate-600 leading-tight">
            {pendingStart ? (
              <span>
                <strong>1º dia: {formatISODateBR(pendingStart)}.</strong> Clique em outro dia para
                período, ou <strong>clique novamente no mesmo dia</strong> para filtrar só ele.
              </span>
            ) : (
              <span>
                Clique em <strong>2 dias diferentes</strong> para um período, ou{' '}
                <strong>2x no mesmo dia</strong> para um único dia.
              </span>
            )}
          </div>

          <div className="flex items-center justify-between mb-3">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-extrabold text-slate-900">
              {MONTH_NAMES[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              onClick={handleNextMonth}
              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400 mb-1">
            {WEEKDAYS.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {cells.map((iso, idx) => {
              if (!iso) {
                return <div key={`empty-r-${idx}`} className="h-8" />;
              }
              const dayNum = Number(iso.slice(8, 10));
              const isEdge = iso === minRange || iso === maxRange;
              const isBetween =
                minRange && maxRange && iso > minRange && iso < maxRange;

              return (
                <button
                  key={iso}
                  type="button"
                  onMouseEnter={() => setHoverDate(iso)}
                  onMouseLeave={() => setHoverDate(null)}
                  onClick={() => handleDayClick(iso)}
                  className={`h-8 rounded-lg text-xs font-bold transition flex items-center justify-center cursor-pointer ${
                    isEdge
                      ? 'bg-[#1D63FF] text-white shadow-xs'
                      : isBetween
                      ? 'bg-blue-100 text-blue-900'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {dayNum}
                </button>
              );
            })}
          </div>

          <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setPendingStart(null);
                onChangeRange(null, null);
                setOpen(false);
              }}
              className="text-[11px] font-bold text-red-600 hover:text-red-800 cursor-pointer"
            >
              Limpar Período
            </button>
            <button
              type="button"
              onClick={() => {
                setPendingStart(null);
                setOpen(false);
              }}
              className="text-[11px] font-semibold text-slate-500 hover:text-slate-700 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
