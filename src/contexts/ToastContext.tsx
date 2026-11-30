import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Info,
  X,
  AlertTriangle,
  ShieldAlert,
  ArrowRight,
  BellRing,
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
  success: 'Proses Berhasil',
  error: 'Terjadi Kendala',
  warning: 'Peringatan Sistem',
  info: 'Notifikasi Layanan',
};

const DEFAULT_DURATION_MS: Record<ToastType, number> = {
  success: 4800,
  info: 5000,
  warning: 6000,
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

function ToastCard({
  item,
  onDismiss,
}: {
  item: ToastItem;
  onDismiss: (id: string) => void;
}) {
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(item.durationMs);
  const startedAtRef = useRef(Date.now());
  const timerRef = useRef<number | null>(null);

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

  const themeMap: Record<
    ToastType,
    {
      topBar: string;
      border: string;
      iconWrap: string;
      titleColor: string;
      progressBar: string;
      label: string;
      Icon: React.ElementType;
    }
  > = {
    success: {
      topBar: 'from-emerald-500 via-teal-500 to-emerald-600',
      border: 'border-emerald-200/90 dark:border-emerald-800/70',
      iconWrap:
        'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 border-emerald-200/80 dark:border-emerald-800/60',
      titleColor: 'text-emerald-800 dark:text-emerald-300',
      progressBar: 'bg-emerald-500',
      label: 'Sukses',
      Icon: CheckCircle2,
    },
    error: {
      topBar: 'from-rose-500 via-orange-500 to-rose-600',
      border: 'border-rose-200/90 dark:border-rose-800/70',
      iconWrap:
        'bg-rose-50 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 border-rose-200/80 dark:border-rose-800/60',
      titleColor: 'text-rose-800 dark:text-rose-300',
      progressBar: 'bg-rose-500',
      label: 'Gangguan',
      Icon: AlertCircle,
    },
    warning: {
      topBar: 'from-[#F97316] via-amber-500 to-[#EA580C]',
      border: 'border-orange-200/90 dark:border-orange-800/70',
      iconWrap:
        'bg-orange-50 dark:bg-orange-950/70 text-[#EA580C] dark:text-orange-400 border-orange-200/80 dark:border-orange-800/60',
      titleColor: 'text-orange-800 dark:text-orange-300',
      progressBar: 'bg-[#F97316]',
      label: 'Peringatan',
      Icon: AlertTriangle,
    },
    info: {
      topBar: 'from-[#033EDD] via-[#2563EB] to-[#F97316]',
      border: 'border-blue-200/90 dark:border-blue-800/70',
      iconWrap:
        'bg-blue-50 dark:bg-blue-950/70 text-[#033EDD] dark:text-blue-400 border-blue-200/80 dark:border-blue-800/60',
      titleColor: 'text-[#033EDD] dark:text-blue-300',
      progressBar: 'bg-gradient-to-r from-[#033EDD] to-[#F97316]',
      label: 'Sistem',
      Icon: Info,
    },
  };

  const ui = themeMap[item.type];
  const Icon = ui.Icon;

  return (
    <div
      role={item.type === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`pointer-events-auto animate-toast-in relative overflow-hidden bg-white/95 dark:bg-[#081333]/95 backdrop-blur-xl border ${ui.border} rounded-2xl shadow-2xl shadow-[#020B2B]/20 dark:shadow-black/50`}
    >
      {/* Top gradient accent hairline */}
      <div aria-hidden="true" className={`h-[3px] w-full bg-gradient-to-r ${ui.topBar}`} />

      <div className="p-4">
        <div className="flex items-start gap-3.5">
          <div
            className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${ui.iconWrap}`}
          >
            <Icon className="w-5 h-5" />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h4 className={`text-xs sm:text-[13px] font-bold font-display truncate ${ui.titleColor}`}>
                  {item.title}
                </h4>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400 dark:text-slate-400 mt-0.5 tabular-nums">
                  <span>{ui.label}</span>
                  <span aria-hidden="true">·</span>
                  <span>{item.timestamp}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onDismiss(item.id)}
                className="p-1.5 -mt-1 -mr-1 rounded-lg text-slate-400 hover:text-[#041954] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-blue-950/60 transition-colors shrink-0"
                aria-label="Tutup notifikasi"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="mt-2 text-xs sm:text-[13px] font-medium text-[#041954] dark:text-slate-100 leading-relaxed break-words">
              {item.message}
            </p>

            {item.actionLabel && item.onAction && (
              <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-blue-900/50 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => {
                    item.onAction?.();
                    onDismiss(item.id);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#033EDD] dark:text-blue-400 hover:text-[#EA580C] dark:hover:text-orange-400 transition-colors"
                >
                  <span>{item.actionLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Smooth auto-dismiss countdown progress bar */}
      <div className="h-[2.5px] w-full bg-slate-100 dark:bg-blue-950/80 overflow-hidden">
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
      setToasts((prev) => [...prev.slice(-3), item]);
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

  return (
    <ToastContext.Provider value={{ showToast, confirmAction }}>
      {children}

      {/* Enterprise System Notification Center */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed top-3 sm:top-5 inset-x-3 sm:inset-x-auto sm:right-5 z-[110] flex flex-col gap-2.5 sm:w-[410px] max-w-full pointer-events-none"
        >
          {toasts.length > 1 && (
            <div className="pointer-events-auto flex items-center justify-between px-3 py-1.5 rounded-xl bg-[#041954]/92 text-white text-[11px] font-medium shadow-lg backdrop-blur-md border border-blue-800/60">
              <span className="inline-flex items-center gap-1.5">
                <BellRing className="w-3.5 h-3.5 text-[#FB923C]" />
                <span>{toasts.length} Notifikasi Sistem</span>
              </span>
              <button
                type="button"
                onClick={() => setToasts([])}
                className="text-orange-300 hover:text-white font-semibold transition-colors"
              >
                Tutup Semua
              </button>
            </div>
          )}

          {toasts.map((t) => (
            <ToastCard key={t.id} item={t} onDismiss={dismissToast} />
          ))}
        </div>
      )}

      {/* Professional Confirmation Modal */}
      {confirmState && (
        <div
          className="fixed inset-0 z-[105] bg-[#020B2B]/70 backdrop-blur-md flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleConfirmClose(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="animate-modal-in bg-white dark:bg-[#091536] border border-slate-200/90 dark:border-blue-800/60 rounded-2xl max-w-md w-full shadow-2xl shadow-[#020B2B]/40 overflow-hidden"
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
