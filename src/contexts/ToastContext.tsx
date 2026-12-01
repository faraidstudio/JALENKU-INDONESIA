import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Info,
  X,
  AlertTriangle,
  ShieldAlert,
  ArrowRight,
} from 'lucide-react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastOptions {
  title?: string;
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  message: string;
  timestamp: string;
  durationMs: number;
  actionLabel?: string;
  onAction?: () => void;
}

interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface ToastContextValue {
  showToast: (message: string, type?: ToastType, options?: ToastOptions) => void;
  confirmAction: (opts: ConfirmOptions) => Promise<boolean>;
}

const DEFAULT_TITLES: Record<ToastType, string> = {
  success: 'Berhasil Diproses',
  error: 'Terjadi Kendala',
  warning: 'Peringatan Sistem',
  info: 'Informasi Layanan',
};

const DEFAULT_DURATION_MS: Record<ToastType, number> = {
  success: 4200,
  info: 4600,
  warning: 5800,
  error: 6800,
};

function formatWibClock(): string {
  try {
    return (
      new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date()) + ' WIB'
    );
  } catch {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} WIB`;
  }
}

const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
  confirmAction: async () => false,
});

function CenteredNotificationModal({
  item,
  queueCount,
  onDismiss,
  onDismissAll,
}: {
  item: ToastItem;
  queueCount: number;
  onDismiss: (id: string) => void;
  onDismissAll: () => void;
}) {
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(item.durationMs);
  const startedAtRef = useRef(Date.now());
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    remainingRef.current = item.durationMs;
  }, [item.id, item.durationMs]);

  useEffect(() => {
    if (paused) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(400, remainingRef.current - elapsed);
      return;
    }

    startedAtRef.current = Date.now();
    timerRef.current = window.setTimeout(() => {
      onDismiss(item.id);
    }, remainingRef.current);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [paused, item.id, onDismiss]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        onDismiss(item.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item.id, onDismiss]);

  const themeMap: Record<
    ToastType,
    {
      topBar: string;
      glowBg: string;
      iconOuter: string;
      iconInner: string;
      buttonBg: string;
      progressBar: string;
      statusLabel: string;
      statusTextColor: string;
      Icon: React.ElementType;
    }
  > = {
    success: {
      topBar: 'from-emerald-500 via-teal-500 to-emerald-600',
      glowBg: 'from-emerald-500/12 via-teal-400/5 to-transparent',
      iconOuter: 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200/80 dark:border-emerald-800/70',
      iconInner: 'bg-emerald-600 text-white shadow-lg shadow-emerald-600/25',
      buttonBg:
        'bg-gradient-to-r from-[#033EDD] to-[#041954] hover:from-[#0334BE] hover:to-[#021244] text-white',
      progressBar: 'bg-gradient-to-r from-emerald-500 to-teal-500',
      statusLabel: 'Sukses',
      statusTextColor: 'text-emerald-700 dark:text-emerald-400',
      Icon: CheckCircle2,
    },
    error: {
      topBar: 'from-rose-500 via-[#F97316] to-rose-600',
      glowBg: 'from-rose-500/12 via-orange-400/5 to-transparent',
      iconOuter: 'bg-rose-50 dark:bg-rose-950/60 border-rose-200/80 dark:border-rose-800/70',
      iconInner: 'bg-rose-600 text-white shadow-lg shadow-rose-600/25',
      buttonBg: 'bg-rose-600 hover:bg-rose-700 text-white',
      progressBar: 'bg-gradient-to-r from-rose-500 to-[#F97316]',
      statusLabel: 'Gangguan Sistem',
      statusTextColor: 'text-rose-700 dark:text-rose-400',
      Icon: AlertCircle,
    },
    warning: {
      topBar: 'from-[#F97316] via-amber-500 to-[#EA580C]',
      glowBg: 'from-orange-500/12 via-amber-400/5 to-transparent',
      iconOuter: 'bg-orange-50 dark:bg-orange-950/60 border-orange-200/80 dark:border-orange-800/70',
      iconInner: 'bg-[#F97316] text-white shadow-lg shadow-orange-500/25',
      buttonBg: 'bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white',
      progressBar: 'bg-gradient-to-r from-[#F97316] to-amber-500',
      statusLabel: 'Peringatan',
      statusTextColor: 'text-[#EA580C] dark:text-orange-400',
      Icon: AlertTriangle,
    },
    info: {
      topBar: 'from-[#033EDD] via-[#2563EB] to-[#F97316]',
      glowBg: 'from-[#033EDD]/12 via-orange-400/5 to-transparent',
      iconOuter: 'bg-blue-50 dark:bg-blue-950/60 border-blue-200/80 dark:border-blue-800/70',
      iconInner: 'bg-gradient-to-br from-[#033EDD] to-[#041954] text-white shadow-lg shadow-blue-900/25',
      buttonBg:
        'bg-gradient-to-r from-[#033EDD] to-[#041954] hover:from-[#0334BE] hover:to-[#021244] text-white',
      progressBar: 'bg-gradient-to-r from-[#033EDD] to-[#F97316]',
      statusLabel: 'Informasi Sistem',
      statusTextColor: 'text-[#033EDD] dark:text-blue-400',
      Icon: Info,
    },
  };

  const ui = themeMap[item.type];
  const Icon = ui.Icon;

  return (
    <div
      className="fixed inset-0 z-[115] bg-[#020B2B]/55 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onDismiss(item.id);
      }}
    >
      <div
        key={item.id}
        role={item.type === 'error' ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        className="animate-toast-in relative w-full max-w-[420px] bg-white dark:bg-[#091536] border border-slate-200/90 dark:border-blue-800/60 rounded-3xl shadow-2xl shadow-[#020B2B]/40 overflow-hidden"
      >
        {/* Top gradient hairline */}
        <div aria-hidden="true" className={`h-1 w-full bg-gradient-to-r ${ui.topBar}`} />

        {/* Subtle centered top atmospheric glow */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b ${ui.glowBg}`}
        />

        {/* Top Bar Meta + Close */}
        <div className="relative px-6 pt-4 pb-1 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[11px] font-medium text-slate-500 dark:text-blue-200/70 tabular-nums min-w-0">
            <span className="font-bold tracking-wide text-[#041954] dark:text-white truncate">
              JALENKU INDONESIA
            </span>
            <span aria-hidden="true">·</span>
            <span className={`font-semibold ${ui.statusTextColor}`}>{ui.statusLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="shrink-0">{item.timestamp}</span>
          </div>

          <button
            type="button"
            onClick={() => onDismiss(item.id)}
            aria-label="Tutup notifikasi"
            className="p-1.5 -mr-1.5 rounded-xl text-slate-400 hover:text-[#041954] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-blue-950/70 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Centered Hero Body */}
        <div className="relative px-6 pt-4 pb-6 text-center">
          <div
            className={`mx-auto w-16 h-16 rounded-2xl border ${ui.iconOuter} flex items-center justify-center mb-4`}
          >
            <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${ui.iconInner}`}>
              <Icon className="w-6 h-6" />
            </div>
          </div>

          <h3 className="text-lg sm:text-xl font-extrabold text-[#041954] dark:text-white font-display leading-snug">
            {item.title}
          </h3>

          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed break-words">
            {item.message}
          </p>

          {/* Action Buttons */}
          <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-2.5">
            {item.actionLabel && item.onAction ? (
              <>
                <button
                  type="button"
                  onClick={() => onDismiss(item.id)}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#050C24] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-blue-950/60 text-xs sm:text-sm font-semibold transition-colors"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    item.onAction?.();
                    onDismiss(item.id);
                  }}
                  className={`w-full sm:flex-1 inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold shadow-md transition-all ${ui.buttonBg}`}
                >
                  <span>{item.actionLabel}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onDismiss(item.id)}
                className={`w-full sm:min-w-[160px] sm:w-auto px-6 py-2.5 rounded-xl text-xs sm:text-sm font-semibold shadow-md transition-all ${ui.buttonBg}`}
              >
                Mengerti
              </button>
            )}
          </div>

          {queueCount > 1 && (
            <div className="mt-3 flex items-center justify-center gap-3 text-[11px] text-slate-400 dark:text-slate-400">
              <span>1 dari {queueCount} notifikasi</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onDismissAll}
                className="font-semibold text-[#033EDD] dark:text-blue-400 hover:text-[#F97316] transition-colors"
              >
                Tutup semua
              </button>
            </div>
          )}
        </div>

        {/* Auto-dismiss countdown hairline */}
        <div className="h-[3px] w-full bg-slate-100 dark:bg-blue-950/80 overflow-hidden">
          <div
            aria-hidden="true"
            className={`h-full w-full ${ui.progressBar}`}
            style={{
              transformOrigin: 'left center',
              animation: `jalenku-toast-progress ${item.durationMs}ms linear forwards`,
              animationPlayState: paused ? 'paused' : 'running',
            }}
          />
        </div>
      </div>
    </div>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<{
    opts: ConfirmOptions;
    resolve: (val: boolean) => void;
  } | null>(null);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, type: ToastType = 'info', options?: ToastOptions) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const item: ToastItem = {
        id,
        type,
        title: options?.title || DEFAULT_TITLES[type],
        message,
        timestamp: formatWibClock(),
        durationMs: options?.durationMs || DEFAULT_DURATION_MS[type],
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
      };
      setToasts((prev) => {
        const deduped = prev.filter((t) => t.message !== message);
        return [...deduped.slice(-3), item];
      });
    },
    []
  );

  const confirmAction = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setConfirmState({ opts, resolve });
    });
  }, []);

  const handleConfirmClose = useCallback(
    (val: boolean) => {
      if (confirmState) {
        confirmState.resolve(val);
        setConfirmState(null);
      }
    },
    [confirmState]
  );

  useEffect(() => {
    if (!confirmState) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleConfirmClose(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmState, handleConfirmClose]);

  const activeToast = toasts[0] || null;

  return (
    <ToastContext.Provider value={{ showToast, confirmAction }}>
      {children}

      {/* Centered Premium Notification Modal */}
      {activeToast && !confirmState && (
        <CenteredNotificationModal
          item={activeToast}
          queueCount={toasts.length}
          onDismiss={dismissToast}
          onDismissAll={() => setToasts([])}
        />
      )}

      {/* Professional Confirmation Modal */}
      {confirmState && (
        <div
          className="fixed inset-0 z-[120] bg-[#020B2B]/70 backdrop-blur-md flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleConfirmClose(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="animate-modal-in bg-white dark:bg-[#091536] border border-slate-200/90 dark:border-blue-800/60 rounded-3xl max-w-md w-full shadow-2xl shadow-[#020B2B]/40 overflow-hidden"
          >
            <div
              className={`h-1 w-full bg-gradient-to-r ${
                confirmState.opts.danger
                  ? 'from-rose-500 via-orange-500 to-rose-600'
                  : 'from-[#033EDD] via-[#38BDF8] to-[#F97316]'
              }`}
            />
            <div className="p-6">
              <div className="flex items-start gap-3.5">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    confirmState.opts.danger
                      ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60'
                      : 'bg-blue-50 dark:bg-blue-950/60 text-[#033EDD] dark:text-blue-400 border border-blue-200 dark:border-blue-800/60'
                  }`}
                >
                  {confirmState.opts.danger ? <AlertTriangle className="w-5 h-5" /> : <ShieldAlert className="w-5 h-5" />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-blue-300/70">
                    Konfirmasi Tindakan
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-[#041954] dark:text-white font-display mt-0.5">
                    {confirmState.opts.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => handleConfirmClose(false)}
                  aria-label="Tutup dialog"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-blue-950/60 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="mt-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {confirmState.opts.message}
              </p>
            </div>
            <div className="px-6 py-4 bg-slate-50/90 dark:bg-[#050C24]/70 border-t border-slate-100 dark:border-blue-900/50 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => handleConfirmClose(false)}
                className="px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#091536] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-blue-950/60 whitespace-nowrap transition-colors"
              >
                {confirmState.opts.cancelLabel || 'Batal'}
              </button>
              <button
                type="button"
                onClick={() => handleConfirmClose(true)}
                className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl text-white whitespace-nowrap shadow-sm transition-colors ${
                  confirmState.opts.danger
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-gradient-to-r from-[#033EDD] to-[#041954] hover:from-[#0334BE] hover:to-[#021244]'
                }`}
              >
                {confirmState.opts.confirmLabel || 'Lanjutkan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
