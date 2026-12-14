import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Mail, ShieldCheck, AlertCircle, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const LoginScreen: React.FC = () => {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);

    try {
      const { error } = await signIn(email, password);
      if (error) {
        setErrorMsg(error);
      }
    } catch {
      setErrorMsg('Não foi possível conectar ao servidor de autenticação. Tente novamente.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#0B1120] text-white">
      {/* Coluna Institucional GMG Transportes */}
      <div className="lg:w-1/2 relative overflow-hidden flex flex-col justify-between p-8 lg:p-14 bg-gradient-to-br from-[#0B1120] via-[#111E36] to-[#0D1527] border-b lg:border-b-0 lg:border-r border-slate-800/80">
        <div className="flex items-center gap-3.5">
          <img
            src="/gmg-logo.jpg"
            alt="Logo GMG Transportes"
            className="w-12 h-12 rounded-xl object-cover border border-slate-700/80 shadow-md"
          />
          <div>
            <span className="text-lg font-extrabold tracking-tight text-white block leading-none">
              GMG App
            </span>
            <span className="text-xs font-medium text-slate-400 tracking-wide mt-1 block">
              GMG Transportes • Painel Administrativo
            </span>
          </div>
        </div>

        <div className="my-10 lg:my-0 max-w-lg">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-blue-500/10 border border-blue-500/20 text-blue-400 text-xs font-semibold mb-6">
            <ShieldCheck className="w-4 h-4" />
            Ambiente Corporativo Protegido
          </div>

          <h1 className="text-3xl lg:text-4xl font-extrabold tracking-tight text-white leading-tight">
            Controle de postos e gestão financeira em um só lugar.
          </h1>
          <p className="mt-4 text-slate-300 text-sm lg:text-base leading-relaxed">
            Acesso exclusivo para colaboradores autorizados da GMG Transportes. Acompanhe
            abastecimentos, cobranças, recebimentos, cheques e livro de caixa dos postos de
            Tupaciguara e Rio Verde com precisão e segurança.
          </p>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-400 pt-4 border-t border-slate-800/80">
          <span>Unidades: Tupaciguara & Rio Verde</span>
          <span>Acesso restrito a funcionários</span>
        </div>
      </div>

      {/* Coluna de Login Exclusivo (Sem Opção de Auto-Cadastro) */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-12 bg-[#F8FAFC] text-slate-900">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200/90 shadow-sm p-8 sm:p-10">
          <div className="flex flex-col items-center text-center mb-8">
            <div className="w-20 h-20 rounded-2xl bg-slate-900 p-1.5 shadow-md mb-4 border border-slate-200">
              <img
                src="/gmg-logo.jpg"
                alt="GMG Transportes"
                className="w-full h-full object-contain rounded-xl bg-white"
              />
            </div>
            <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">
              Entrar no GMG App
            </h2>
            <p className="text-sm text-slate-500 mt-1.5">
              Utilize suas credenciais corporativas cadastradas pela administração.
            </p>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="mb-6 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2.5"
            >
              <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <div>
              <label
                htmlFor="gmg-email"
                className="block text-sm font-semibold text-slate-700 mb-1.5"
              >
                E-mail do Funcionário
              </label>
              <div className="relative">
                <Mail className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="gmg-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Digite seu e-mail"
                  className="w-full pl-11 pr-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="gmg-password"
                className="block text-sm font-semibold text-slate-700 mb-1.5"
              >
                Senha de Acesso
              </label>
              <div className="relative">
                <Lock className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="gmg-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-11 pr-11 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 rounded-lg transition cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 px-4 rounded-xl bg-[#1D63FF] hover:bg-blue-700 active:bg-blue-800 disabled:opacity-60 text-white font-bold text-sm shadow-sm transition flex items-center justify-center gap-2 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Autenticando acesso...
                </>
              ) : (
                'Acessar Painel Administrativo'
              )}
            </button>
          </form>

          <div className="mt-7 pt-5 border-t border-slate-100 text-center">
            <p className="text-xs text-slate-500 leading-relaxed">
              O cadastro de novos acessos é realizado exclusivamente de forma manual pela
              administração da <strong>GMG Transportes</strong>.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
