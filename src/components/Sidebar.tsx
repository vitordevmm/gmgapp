import React from 'react';
import {
  Home,
  Users,
  Building2,
  DollarSign,
  CreditCard,
  FileText,
  BookOpen,
  Settings,
  BarChart2,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from 'lucide-react';
import type { NavSectionId, PostoName } from '../types/database';

interface SidebarProps {
  selectedPosto: PostoName;
  activeSection: NavSectionId;
  onSelectSection: (section: NavSectionId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSignOut: () => void;
}

interface NavItemConfig {
  id: NavSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const NAV_ITEMS_TUPACIGUARA: NavItemConfig[] = [
  { id: 'dashboard', label: 'Dashboard', icon: Home },
  { id: 'clientes-veiculos', label: 'Clientes & Veículos', icon: Users },
  { id: 'pagamento-gmg', label: 'Pagamento GMG', icon: DollarSign },
  { id: 'cheques-gmg', label: 'Cheques GMG', icon: CreditCard },
  { id: 'nova-cobranca', label: 'Nova Cobrança', icon: FileText },
  { id: 'livro-caixa', label: 'Livro de Caixa', icon: BookOpen },
  { id: 'historico', label: 'Histórico', icon: Settings },
  { id: 'analytics', label: 'Analytics', icon: BarChart2 },
];

export const NAV_ITEMS_RIO_VERDE: NavItemConfig[] = [
  { id: 'dashboard', label: 'Dashboard', icon: Home },
  { id: 'clientes-veiculos', label: 'Clientes & Veículos', icon: Users },
  { id: 'estoque', label: 'Estoque', icon: Building2 },
  { id: 'nova-cobranca', label: 'Nova Cobrança', icon: FileText },
  { id: 'historico', label: 'Histórico', icon: Settings },
  { id: 'analytics', label: 'Analytics', icon: BarChart2 },
];

export const Sidebar: React.FC<SidebarProps> = ({
  selectedPosto,
  activeSection,
  onSelectSection,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  onSignOut,
}) => {
  const navItems =
    selectedPosto === 'Rio Verde' ? NAV_ITEMS_RIO_VERDE : NAV_ITEMS_TUPACIGUARA;

  const handleItemClick = (id: NavSectionId) => {
    onSelectSection(id);
    onCloseMobile();
  };

  return (
    <>
      {/* Backdrop mobile */}
      {mobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs z-40 lg:hidden transition-opacity"
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Menu Lateral Principal"
        className={`fixed lg:static inset-y-0 left-0 z-50 h-screen overflow-hidden shrink-0 flex flex-col justify-between bg-[#0B1120] text-slate-300 border-r border-slate-800/80 transition-all duration-300 ease-in-out select-none ${
          collapsed ? 'lg:w-20' : 'lg:w-64'
        } w-64 ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Topo Estático: Botão de Recolher (Modo Apenas Ícones) + Logo GMG App */}
        <div className="shrink-0">
          <div
            className={`pt-5 pb-4 px-4 border-b border-slate-800/80 flex flex-col items-center relative ${
              collapsed ? 'gap-3' : ''
            }`}
          >
            {/* Botão Mobile Fechar */}
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Fechar menu lateral"
              className="lg:hidden absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Botão Desktop para Fechar/Abrir o Menu (Mostrar Apenas os Ícones) */}
            <div
              className={`hidden lg:flex w-full ${
                collapsed ? 'justify-center' : 'justify-end'
              }`}
            >
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label={
                  collapsed ? 'Expandir menu lateral' : 'Recolher menu para mostrar apenas ícones'
                }
                title={
                  collapsed ? 'Expandir menu' : 'Fechar menu (mostrar apenas ícones)'
                }
                className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/80 border border-transparent hover:border-slate-700/70 transition cursor-pointer"
              >
                {collapsed ? (
                  <PanelLeftOpen className="w-5 h-5" />
                ) : (
                  <PanelLeftClose className="w-5 h-5" />
                )}
              </button>
            </div>

            {/* Logo Oficial GMG Transportes */}
            <div
              className={`rounded-2xl bg-white/95 p-1 shadow-md border border-slate-700/60 transition-all ${
                collapsed ? 'w-11 h-11' : 'w-14 h-14 -mt-2'
              }`}
            >
              <img
                src="/gmg-logo.jpg"
                alt="Logo GMG App"
                className="w-full h-full object-contain rounded-xl"
              />
            </div>

            {!collapsed && (
              <div className="mt-2.5 text-center">
                <div className="text-base font-extrabold text-white tracking-tight leading-tight">
                  GMG App
                </div>
                <div className="text-[10px] font-semibold tracking-widest text-slate-400 mt-0.5">
                  PAINEL ADMINISTRATIVO
                </div>
              </div>
            )}
          </div>

          {/* Lista de Navegação 100% Estática (Sem Scroll) */}
          <nav className="px-3 py-4 space-y-1 overflow-hidden">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleItemClick(item.id)}
                  title={collapsed ? item.label : undefined}
                  aria-label={item.label}
                  className={`w-full flex items-center rounded-xl text-sm font-medium transition-all cursor-pointer ${
                    collapsed ? 'justify-center py-3 px-0' : 'gap-3 px-3.5 py-2.5'
                  } ${
                    isActive
                      ? 'bg-[#1D63FF] text-white font-semibold shadow-sm'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                  }`}
                >
                  <Icon
                    className={`w-5 h-5 shrink-0 ${
                      isActive ? 'text-white' : 'text-slate-400'
                    }`}
                  />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Rodapé Estático: Sair da Conta */}
        <div className="p-3 border-t border-slate-800/80 shrink-0">
          <button
            type="button"
            onClick={onSignOut}
            title={collapsed ? 'Sair da Conta' : undefined}
            aria-label="Sair da Conta"
            className={`w-full flex items-center rounded-xl text-sm font-semibold text-red-400 hover:text-red-300 hover:bg-red-500/10 transition cursor-pointer ${
              collapsed ? 'justify-center py-3 px-0' : 'gap-3 px-3.5 py-2.5'
            }`}
          >
            <LogOut className="w-5 h-5 shrink-0" />
            {!collapsed && <span>Sair da Conta</span>}
          </button>
        </div>
      </aside>
    </>
  );
};
