import React, { createContext, useCallback, useContext, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastTone = 'success' | 'info' | 'error';

interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  notify: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue>({
  notify: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, tone: ToastTone = 'success') => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    [],
  );

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="fixed bottom-5 right-5 z-[60] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2.5rem)] pointer-events-none print:hidden"
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast) => {
            const toneStyles =
              toast.tone === 'error'
                ? 'bg-red-50 border-red-200 text-red-900'
                : toast.tone === 'info'
                  ? 'bg-slate-900 border-slate-800 text-white'
                  : 'bg-white border-teal-200 text-slate-900 shadow-lg shadow-slate-900/10';
            const iconColor =
              toast.tone === 'error'
                ? 'text-red-600'
                : toast.tone === 'info'
                  ? 'text-teal-300'
                  : 'text-teal-700';

            return (
              <motion.div
                key={toast.id}
                layout
                initial={{ opacity: 0, y: 12, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.97 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className={`pointer-events-auto rounded-xl border px-4 py-3 flex items-start gap-2.5 text-xs font-medium ${toneStyles}`}
              >
                {toast.tone === 'error' ? (
                  <AlertCircle className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
                ) : toast.tone === 'info' ? (
                  <Info className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
                ) : (
                  <CheckCircle2 className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
                )}
                <span className="flex-1 leading-relaxed">{toast.message}</span>
                <button
                  type="button"
                  onClick={() => dismiss(toast.id)}
                  className="p-0.5 opacity-60 hover:opacity-100 rounded transition-opacity"
                  aria-label="Dismiss notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
