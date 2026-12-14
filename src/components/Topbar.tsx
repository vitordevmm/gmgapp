import React, { useEffect, useRef, useState } from 'react';
import { Menu, Home, LogOut, ChevronDown } from 'lucide-react';
import type { PostoName } from '../types/database';

interface TopbarProps {
  selectedPosto: PostoName;
  onSelectPosto: (posto: PostoName) => void;
  userEmail: string | null | undefined;
  onOpenMobileMenu: () => void;
  onGoHome: () => void;
  onSignOut: () => void;
}

const POSTOS: PostoName[] = ['Tupaciguara', 'Rio Verde'];

export const Topbar: React.FC<TopbarProps> = ({
  selectedPosto,
  onSelectPosto,
  userEmail,
  onOpenMobileMenu,
  onGoHome,
  onSignOut,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const userInitial = (userEmail?.trim()?.[0] || 'G').toUpperCase();

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  return (
    <header className="h-16 bg-white border-b border-slate-200/80 px-4 sm:px-8 flex items-center justify-between shrink-0">
      <div className="flex items-center gap-4">
        {/* Botão para abrir o Menu Slide em telas menores */}
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Abrir menu lateral"
          className="lg:hidden p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>

        <span className="text-base sm:text-lg font-bold text-slate-800 tracking-tight">
          Painel de Controle
        </span>

        {/* Seletor de Posto: Tupaciguara | Rio Verde */}
        <div
          role="tablist"
          aria-label="Unidade do Posto"
          className="inline-flex items-center bg-slate-100 p-1 rounded-full border border-slate-200/70"
        >
          {POSTOS.map((posto) => {
            const active = selectedPosto === posto;
            return (
              <button
                key={posto}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectPosto(posto)}
                className={`px-3.5 py-1 rounded-full text-xs font-bold transition-all cursor-pointer ${
                  active
                    ? 'bg-[#1D63FF] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {posto}
              </button>
            );
          })}
        </div>
      </div>

      {/* Menu do Funcionário Logado (Clicável: Voltar ao Menu Inicial e Sair da Conta) */}
      <div className="relative" ref={dropdownRef}>
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          className="flex items-center gap-2.5 py-1.5 px-2.5 rounded-full hover:bg-slate-100 transition cursor-pointer"
        >
          <span className="hidden sm:inline-block text-xs font-medium text-slate-600">
            {userEmail}
          </span>
          <div className="w-9 h-9 rounded-full bg-[#1D63FF] text-white font-bold text-sm flex items-center justify-center shadow-xs">
            {userInitial}
          </div>
          <ChevronDown
            className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
              menuOpen ? 'rotate-180 text-slate-700' : ''
            }`}
          />
        </button>

        {menuOpen && (
          <div
            role="menu"
            className="absolute right-0 mt-2 w-56 rounded-2xl bg-white border border-slate-200/90 shadow-lg py-1.5 z-50"
          >
            <div className="px-4 py-2.5 border-b border-slate-100">
              <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                Conta Conectada
              </p>
              <p className="text-xs font-semibold text-slate-800 truncate mt-0.5">
                {userEmail}
              </p>
            </div>

            <div className="py-1 px-1.5 space-y-0.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onGoHome();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition cursor-pointer"
              >
                <Home className="w-4 h-4 text-blue-600 shrink-0" />
                <span>Voltar ao Menu Inicial</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onSignOut();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-red-600 hover:bg-red-50 transition cursor-pointer"
              >
                <LogOut className="w-4 h-4 text-red-500 shrink-0" />
                <span>Sair da Conta</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </header>
  );
};
