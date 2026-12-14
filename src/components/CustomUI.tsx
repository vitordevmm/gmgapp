import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Minus,
  Paperclip,
  Upload,
  FileText,
  Image,
  FileCheck,
  X,
} from 'lucide-react';

export interface CustomSelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  icon?: React.ReactNode;
  badgeColor?: string;
}

/* ============================================================================
   1. CUSTOM SELECT (Dropdown 100% Personalizado do GMG App — Sem <select> nativo)
   ============================================================================ */
interface CustomSelectProps<T extends string = string> {
  value: T;
  onChange: (value: T) => void;
  options: CustomSelectOption<T>[];
  placeholder?: string;
  disabled?: boolean;
}

export function CustomSelect<T extends string = string>({
  value,
  onChange,
  options,
  placeholder = 'Selecione uma opção',
  disabled = false,
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState<number>(() =>
    Math.max(
      0,
      options.findIndex((o) => o.value === value)
    )
  );
  const containerRef = useRef<HTMLDivElement>(null);

  const selectedOption = options.find((o) => o.value === value);

  useEffect(() => {
    const idx = options.findIndex((o) => o.value === value);
    if (idx >= 0) setHighlightedIdx(idx);
  }, [value, options]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setHighlightedIdx((prev) => (prev + 1) % options.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setHighlightedIdx((prev) => (prev - 1 < 0 ? options.length - 1 : prev - 1));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else if (options[highlightedIdx]) {
        onChange(options[highlightedIdx].value);
        setOpen(false);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative select-none">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border bg-white text-sm font-bold text-slate-900 transition-all cursor-pointer ${
          open
            ? 'border-[#1D63FF] ring-2 ring-blue-500/20 shadow-xs'
            : 'border-slate-300 hover:border-slate-400'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
      >
        <span className="flex items-center gap-2.5 min-w-0 truncate">
          {selectedOption?.icon && (
            <span className="shrink-0 flex items-center justify-center">
              {selectedOption.icon}
            </span>
          )}
          <span className={selectedOption ? 'text-slate-900' : 'text-slate-400 font-normal'}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>

        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
            open ? 'rotate-180 text-[#1D63FF]' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 mt-1.5 bg-white rounded-2xl border border-slate-200/90 shadow-xl py-1.5 z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150"
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isHighlighted = idx === highlightedIdx;

            return (
              <div
                key={opt.value}
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setHighlightedIdx(idx)}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`mx-1.5 px-3 py-2.5 rounded-xl flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-blue-600 text-white font-extrabold'
                    : isHighlighted
                    ? 'bg-slate-100 text-slate-900 font-bold'
                    : 'text-slate-700 font-semibold hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {opt.icon && (
                    <span
                      className={`shrink-0 ${
                        isSelected ? 'text-white' : 'text-slate-500'
                      }`}
                    >
                      {opt.icon}
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm leading-tight truncate">
                      {opt.label}
                    </div>
                    {opt.description && (
                      <div
                        className={`text-[11px] font-medium truncate mt-0.5 ${
                          isSelected ? 'text-blue-100' : 'text-slate-400'
                        }`}
                      >
                        {opt.description}
                      </div>
                    )}
                  </div>
                </div>

                {isSelected && <Check className="w-4 h-4 text-white shrink-0" />}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   2. CUSTOM CHECKBOX (Checkbox 100% Personalizado do GMG App)
   ============================================================================ */
interface CustomCheckboxProps {
  checked: boolean;
  indeterminate?: boolean;
  onChange?: (checked: boolean) => void;
  label?: string;
  hideLabel?: boolean;
  sublabel?: string;
  disabled?: boolean;
}

export const CustomCheckbox: React.FC<CustomCheckboxProps> = ({
  checked,
  indeterminate = false,
  onChange,
  label,
  hideLabel = false,
  sublabel,
  disabled = false,
}) => {
  const isActive = checked || indeterminate;

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : checked}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled && onChange) {
          onChange(!checked);
        }
      }}
      className={`group inline-flex items-center gap-2.5 text-left select-none transition cursor-pointer ${
        disabled ? 'opacity-50 cursor-not-allowed' : ''
      }`}
    >
      <span
        className={`w-5 h-5 rounded-lg flex items-center justify-center border transition-all duration-150 shrink-0 ${
          isActive
            ? 'bg-[#1D63FF] border-[#1D63FF] text-white shadow-xs shadow-blue-500/25'
            : 'bg-white border-slate-300 group-hover:border-blue-500 text-transparent'
        }`}
      >
        {indeterminate && !checked ? (
          <Minus className="w-3.5 h-3.5 text-white stroke-[3]" />
        ) : (
          <Check
            className={`w-3.5 h-3.5 stroke-[3] transition-transform duration-150 ${
              checked ? 'scale-100 text-white' : 'scale-0'
            }`}
          />
        )}
      </span>

      {(label || sublabel) && (
        <span className={hideLabel ? 'sr-only' : 'min-w-0'}>
          {label && (
            <span className="block text-xs font-bold text-slate-800 group-hover:text-slate-950 leading-tight">
              {label}
            </span>
          )}
          {sublabel && (
            <span className="block text-[11px] text-slate-500 leading-tight mt-0.5">
              {sublabel}
            </span>
          )}
        </span>
      )}
    </button>
  );
};

/* ============================================================================
   3. CUSTOM PLATE FILTER (Filtro de Placa com Dropdown Autocomplete Customizado)
   ============================================================================ */
interface CustomPlateFilterProps {
  value: string;
  onChange: (placa: string) => void;
  placas: string[];
  placeholder?: string;
}

export const CustomPlateFilter: React.FC<CustomPlateFilterProps> = ({
  value,
  onChange,
  placas,
  placeholder = 'Filtrar por placa...',
}) => {
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const filteredPlacas = placas.filter((p) =>
    p.toUpperCase().includes(value.trim().toUpperCase())
  );

  useEffect(() => {
    setHighlightIdx(0);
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

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (filteredPlacas.length > 0) {
        setHighlightIdx((prev) => (prev + 1) % filteredPlacas.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (filteredPlacas.length > 0) {
        setHighlightIdx((prev) =>
          prev - 1 < 0 ? filteredPlacas.length - 1 : prev - 1
        );
      }
    } else if (e.key === 'Enter') {
      if (open && filteredPlacas[highlightIdx]) {
        e.preventDefault();
        onChange(filteredPlacas[highlightIdx]);
        setOpen(false);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative min-w-[230px] flex-1 max-w-xs">
      <div
        className={`flex items-center bg-white rounded-xl border px-3 py-1.5 transition-all ${
          open
            ? 'border-[#1D63FF] ring-2 ring-blue-500/20'
            : 'border-slate-200 hover:border-slate-300'
        }`}
      >
        <input
          type="text"
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="w-full text-xs font-bold text-slate-900 placeholder:text-slate-400 placeholder:font-medium bg-transparent focus:outline-none py-0.5"
        />
        {value ? (
          <button
            type="button"
            onClick={() => {
              onChange('');
              setOpen(false);
            }}
            className="text-slate-400 hover:text-slate-700 text-xs font-extrabold px-1 cursor-pointer"
          >
            ✕
          </button>
        ) : (
          <ChevronDown
            onClick={() => setOpen((p) => !p)}
            className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform cursor-pointer ${
              open ? 'rotate-180 text-[#1D63FF]' : ''
            }`}
          />
        )}
      </div>

      {open && placas.length > 0 && (
        <div className="absolute left-0 right-0 mt-1.5 bg-white rounded-2xl border border-slate-200 shadow-xl py-1.5 z-50 max-h-56 overflow-y-auto">
          <div
            onClick={() => {
              onChange('');
              setOpen(false);
            }}
            className="mx-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer flex items-center justify-between"
          >
            <span>Todas as placas ({placas.length})</span>
            {!value && <Check className="w-3.5 h-3.5 text-blue-600" />}
          </div>
          {filteredPlacas.map((p, idx) => {
            const isSelected = value.trim().toUpperCase() === p;
            const isHigh = idx === highlightIdx;
            return (
              <div
                key={p}
                onMouseEnter={() => setHighlightIdx(idx)}
                onClick={() => {
                  onChange(p);
                  setOpen(false);
                }}
                className={`mx-1.5 px-3 py-2 rounded-xl text-xs font-extrabold cursor-pointer flex items-center justify-between transition-colors ${
                  isSelected
                    ? 'bg-blue-600 text-white'
                    : isHigh
                    ? 'bg-blue-50 text-blue-950'
                    : 'text-slate-800 hover:bg-slate-50'
                }`}
              >
                <span>{p}</span>
                {isSelected && <Check className="w-3.5 h-3.5 text-white" />}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
   4. CUSTOM FILE INPUT (Upload de Arquivo com Clique e Arraste / Drag & Drop)
   ============================================================================ */
function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface CustomFileInputProps {
  value: File | null;
  onChange: (file: File | null) => void;
  accept?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

export const CustomFileInput: React.FC<CustomFileInputProps> = ({
  value,
  onChange,
  accept = 'image/*,.pdf',
  placeholder = 'Clique para anexar ou arraste o arquivo aqui...',
  disabled = false,
  className = '',
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const dragCounter = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    dragCounter.current += 1;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) {
      setIsDragging(false);
      dragCounter.current = 0;
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    if (!isDragging) setIsDragging(true);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    dragCounter.current = 0;
    if (disabled) return;

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const file = e.dataTransfer.files[0];
      onChange(file);
      e.dataTransfer.clearData();
    }
  };

  const handleClick = () => {
    if (disabled) return;
    inputRef.current?.click();
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange(null);
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      inputRef.current?.click();
    }
  };

  const isImage = value?.type.startsWith('image/');
  const isPdf =
    value?.type === 'application/pdf' ||
    value?.name.toLowerCase().endsWith('.pdf');

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      className={`relative w-full rounded-xl border border-dashed transition-all duration-150 select-none cursor-pointer outline-none ${
        disabled
          ? 'opacity-50 cursor-not-allowed bg-slate-50 border-slate-200'
          : isDragging
          ? 'border-[#1D63FF] bg-blue-50/80 ring-2 ring-blue-500/25 scale-[1.01]'
          : value
          ? 'border-blue-400/80 bg-blue-50/30 hover:bg-blue-50/60'
          : 'border-slate-300 hover:border-blue-500 bg-slate-50/70 hover:bg-blue-50/30'
      } ${className}`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0] || null;
          onChange(file);
        }}
        className="hidden"
      />

      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {/* Ícone contextual */}
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
              isDragging
                ? 'bg-[#1D63FF] text-white shadow-xs'
                : value
                ? isImage
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-blue-100 text-blue-700'
                : 'bg-white border border-slate-200 text-blue-600'
            }`}
          >
            {isDragging ? (
              <Upload className="w-4 h-4 animate-bounce" />
            ) : value ? (
              isImage ? (
                <Image className="w-4 h-4" />
              ) : isPdf ? (
                <FileText className="w-4 h-4" />
              ) : (
                <FileCheck className="w-4 h-4" />
              )
            ) : (
              <Paperclip className="w-4 h-4" />
            )}
          </div>

          {/* Textos com indicação clara de clique ou arraste */}
          <div className="min-w-0 flex-1">
            {isDragging ? (
              <span className="text-xs font-extrabold text-[#1D63FF] block truncate">
                Solte o arquivo para anexar aqui...
              </span>
            ) : value ? (
              <div className="flex flex-col min-w-0">
                <span
                  className="text-xs font-bold text-slate-900 truncate"
                  title={value.name}
                >
                  {value.name}
                </span>
                <span className="text-[10px] font-semibold text-slate-500 tabular-nums">
                  {formatFileSize(value.size)} • Clique ou arraste outro para alterar
                </span>
              </div>
            ) : (
              <div className="flex flex-col min-w-0">
                <span className="text-xs font-semibold text-slate-600 truncate">
                  {placeholder}
                </span>
                <span className="text-[10px] text-slate-400">
                  Clique para selecionar ou arraste o arquivo aqui
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Botão de remoção rápida */}
        {value && !disabled && (
          <button
            type="button"
            onClick={handleClear}
            title="Remover anexo"
            aria-label="Remover anexo"
            className="p-1 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};
