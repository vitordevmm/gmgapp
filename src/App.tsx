import React, { useEffect, useState } from 'react';
import LoadingSkeleton from './components/LoadingSkeleton';
import { Loader2, ShieldAlert } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoginScreen } from './components/LoginScreen';
import {
  Sidebar,
  NAV_ITEMS_RIO_VERDE,
  NAV_ITEMS_TUPACIGUARA,
} from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { DashboardHome } from './components/DashboardHome';
import { ClientesVeiculos } from './components/ClientesVeiculos';
import { PagamentoGmg } from './components/PagamentoGmg';
import { ChequesGmg } from './components/ChequesGmg';
import type { NavSectionId, PostoName } from './types/database';

const NovaCobranca = React.lazy(() => import('./components/NovaCobranca').then((module) => ({ default: module.NovaCobranca })));
const LivroCaixa = React.lazy(() => import('./components/LivroCaixa').then((module) => ({ default: module.LivroCaixa })));
const HistoricoCobrancas = React.lazy(() => import('./components/HistoricoCobrancas').then((module) => ({ default: module.HistoricoCobrancas })));
const Analytics = React.lazy(() => import('./components/Analytics').then((module) => ({ default: module.Analytics })));
const EstoqueRioVerde = React.lazy(() => import('./components/EstoqueRioVerde').then((module) => ({ default: module.EstoqueRioVerde })));

const SECTION_TITLES: Record<NavSectionId, string> = {
  dashboard: 'Dashboard',
  'clientes-veiculos': 'Clientes & Veículos',
  estoque: 'Estoque',
  'pagamento-gmg': 'Pagamento GMG',
  'cheques-gmg': 'Cheques GMG',
  'nova-cobranca': 'Nova Cobrança',
  'livro-caixa': 'Livro de Caixa',
  historico: 'Histórico',
  analytics: 'Analytics',
};

const ProtectedShell: React.FC = () => {
  const { session, user, loading, signOut } = useAuth();
  const [activeSection, setActiveSection] = useState<NavSectionId>('dashboard');
  const [selectedPosto, setSelectedPosto] = useState<PostoName>('Tupaciguara');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  // Sincroniza o atributo data-posto no documento inteiro para aplicar o tema Azul (Tupaciguara) ou Verde (Rio Verde)
  // e garante que a aba ativa pertença às abas disponíveis no posto selecionado
  useEffect(() => {
    document.documentElement.setAttribute('data-posto', selectedPosto);
    document.body.setAttribute('data-posto', selectedPosto);

    const allowedIds = (
      selectedPosto === 'Rio Verde' ? NAV_ITEMS_RIO_VERDE : NAV_ITEMS_TUPACIGUARA
    ).map((i) => i.id);

    if (!allowedIds.includes(activeSection)) {
      setActiveSection('dashboard');
    }
  }, [selectedPosto, activeSection]);

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#0B1120] text-white gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
        <span className="text-sm font-semibold text-slate-300">
          Verificando credenciais de segurança do GMG App...
        </span>
      </div>
    );
  }

  // PROTEÇÃO TOTAL: Se não estiver logado, o site não pode ser acessado — exibe apenas a Tela de Login
  if (!session || !user) {
    return <LoginScreen />;
  }

  return (
    <div
      data-posto={selectedPosto}
      className="h-screen overflow-hidden flex bg-[#F8FAFC] text-slate-900"
    >
      <Sidebar
        selectedPosto={selectedPosto}
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onSignOut={signOut}
      />

      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
        <Topbar
          selectedPosto={selectedPosto}
          onSelectPosto={setSelectedPosto}
          userEmail={user.email}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onGoHome={() => setActiveSection('dashboard')}
          onSignOut={signOut}
        />

        <main className="flex-1 p-4 sm:p-8 overflow-y-auto">
          {activeSection === 'dashboard' ? (
            <DashboardHome selectedPosto={selectedPosto} />
          ) : activeSection === 'clientes-veiculos' ? (
            <ClientesVeiculos selectedPosto={selectedPosto} />
          ) : activeSection === 'pagamento-gmg' ? (
            <PagamentoGmg selectedPosto={selectedPosto} />
          ) : activeSection === 'cheques-gmg' ? (
            <ChequesGmg selectedPosto={selectedPosto} />
          ) : activeSection === 'nova-cobranca' ? (
            <React.Suspense fallback={<LoadingSkeleton kind="form" label="Abrindo Nova Cobrança" />}>
              <NovaCobranca selectedPosto={selectedPosto} />
            </React.Suspense>
          ) : activeSection === 'livro-caixa' ? (
            <React.Suspense fallback={<LoadingSkeleton kind="cards" label="Abrindo Livro de Caixa" />}>
              <LivroCaixa />
            </React.Suspense>
          ) : activeSection === 'historico' ? (
            <React.Suspense fallback={<LoadingSkeleton kind="table" label="Abrindo Histórico" />}>
              <HistoricoCobrancas selectedPosto={selectedPosto} />
            </React.Suspense>
          ) : activeSection === 'analytics' ? (
            <React.Suspense fallback={<LoadingSkeleton kind="dashboard" label="Abrindo Analytics" />}>
              <Analytics selectedPosto={selectedPosto} />
            </React.Suspense>
          ) : activeSection === 'estoque' ? (
            <React.Suspense fallback={<LoadingSkeleton kind="table" label="Abrindo Estoque" />}>
              <EstoqueRioVerde />
            </React.Suspense>
          ) : (
            <div className="max-w-4xl mx-auto bg-white rounded-2xl border border-slate-200/80 p-8 shadow-2xs">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-bold mb-3">
                <ShieldAlert className="w-4 h-4" />
                Módulo Protegido • Posto {selectedPosto}
              </div>
              <h2 className="text-2xl font-extrabold text-slate-900">
                {SECTION_TITLES[activeSection]}
              </h2>
              <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                O sistema de proteção por login e a estrutura base do <strong>GMG App</strong> já
                estão ativos. Este módulo ({SECTION_TITLES[activeSection]}) será construído na
                próxima etapa conforme as suas instruções, mantendo 100% dos dados existentes no
                Supabase intactos.
              </p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export function App() {
  return (
    <AuthProvider>
      <ProtectedShell />
    </AuthProvider>
  );
}

export default App;
