import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';

export interface PendingConfirmation {
  title: string;
  description: string;
  confirmLabel?: string;
  variant?: 'edit' | 'delete';
  onConfirm: () => Promise<void>;
}

export interface UndoNotification {
  id: number;
  message: string;
  onUndo?: () => Promise<void>;
}

/* ============================================================================
   1. POP-UP DE CONFIRMAÇÃO DE EDIÇÃO OU EXCLUSÃO
   ============================================================================ */
interface ConfirmActionModalProps {
  confirmation: PendingConfirmation | null;
  loading: boolean;
  onCancel: () => void;
  onExecute: () => void;
}

export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = ({
  confirmation,
  loading,
  onCancel,
  onExecute,
}) => {
  if (!confirmation) return null;
  const isDelete = confirmation.variant === 'delete';

  return (
    <div className="fixed inset-0 z-[70] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div
          className={`px-6 py-4 text-white flex items-center justify-between ${
            isDelete ? 'bg-red-700' : 'bg-[#0B1120]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {isDelete ? (
              <AlertTriangle className="w-5 h-5 text-red-200" />
            ) : (
              <ShieldCheck className="w-5 h-5 text-blue-400" />
            )}
            <h3 className="text-base font-extrabold tracking-tight">
              {confirmation.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-black/20 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            {confirmation.description}
          </p>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px] text-slate-500">
            Após confirmar, você terá <strong>5 segundos</strong> na notificação para clicar em{' '}
            <strong>Reverter</strong> caso deseje desfazer a alteração.
          </div>
        </div>

        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-100 transition cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onExecute}
            disabled={loading}
            className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-white text-xs font-extrabold shadow-xs transition cursor-pointer ${
              isDelete
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-[#1D63FF] hover:bg-blue-700'
            }`}
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {confirmation.confirmLabel ||
              (isDelete ? 'Confirmar Exclusão' : 'Confirmar Alteração')}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
   2. NOTIFICAÇÃO TEMPORIZADA DE 5 SEGUNDOS COM BOTÃO "REVERTER" E "X"
   ============================================================================ */
interface TimedUndoToastProps {
  notification: UndoNotification | null;
  onClose: () => void;
  onUndoSuccess: (revertedMessage: string) => void;
}

const DURATION_MS = 5000;

export const TimedUndoToast: React.FC<TimedUndoToastProps> = ({
  notification,
  onClose,
  onUndoSuccess,
}) => {
  const [remainingMs, setRemainingMs] = useState<number>(DURATION_MS);
  const [reverting, setReverting] = useState<boolean>(false);
  const [revertError, setRevertError] = useState<string | null>(null);

  useEffect(() => {
    if (!notification) return;
    setRemainingMs(DURATION_MS);
    setReverting(false);
    setRevertError(null);

    const startTime = Date.now();
    const interval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const left = Math.max(0, DURATION_MS - elapsed);
      setRemainingMs(left);
      if (left <= 0) {
        clearInterval(interval);
        onClose();
      }
    }, 50);

    return () => clearInterval(interval);
  }, [notification?.id]);

  if (!notification) return null;

  const progressPercent = Math.max(0, Math.min(100, (remainingMs / DURATION_MS) * 100));
  const secondsLeft = Math.ceil(remainingMs / 1000);

  const handleRevertClick = async () => {
    if (!notification.onUndo || reverting) return;
    setReverting(true);
    setRevertError(null);
    try {
      await notification.onUndo();
      onUndoSuccess('Ação revertida com sucesso! Os dados voltaram ao estado anterior.');
    } catch (err: any) {
      setRevertError(err?.message || 'Não foi possível reverter a ação.');
      setReverting(false);
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-5 right-5 z-[80] max-w-md w-full bg-[#0B1120] text-white rounded-2xl border border-slate-700/90 shadow-2xl overflow-hidden"
    >
      <div className="p-4 flex items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold text-white leading-snug">
              {notification.message}
            </p>
            {notification.onUndo && !reverting && (
              <p className="text-[11px] text-slate-400 mt-0.5">
                Fechando em {secondsLeft}s...
              </p>
            )}
            {revertError && (
              <p className="text-[11px] text-red-400 mt-1">{revertError}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {notification.onUndo && (
            <button
              type="button"
              onClick={handleRevertClick}
              disabled={reverting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold shadow-xs transition cursor-pointer"
            >
              {reverting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" />
              )}
              {reverting ? 'Revertendo...' : 'Reverter'}
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            disabled={reverting}
            title="Fechar notificação"
            aria-label="Fechar notificação"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Barra de contagem regressiva de 5 segundos */}
      <div className="h-1 w-full bg-slate-800">
        <div
          style={{ width: `${progressPercent}%` }}
          className="h-full bg-amber-400 transition-all duration-75"
        />
      </div>
    </div>
  );
};
