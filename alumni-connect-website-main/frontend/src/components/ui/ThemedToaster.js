import React, { useEffect } from 'react';
import toast, { Toaster, useToasterStore } from 'react-hot-toast';
import {
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Info,
  Loader2,
  X,
} from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import { clearToastMeta, getToastMeta } from '../../utils/notify';

const MAX_VISIBLE_TOASTS = 3;

export function getThemePalette(theme = 'light') {
  const isDark = theme === 'dark' || theme === 'stitch';
  return isDark
    ? {
        mode: theme === 'stitch' ? 'stitch' : 'dark',
        background: theme === 'stitch' ? 'rgba(17, 21, 40, 0.96)' : 'rgba(17, 24, 39, 0.96)',
        color: '#f8fafc',
        muted: '#94a3b8',
        border: 'rgba(255, 255, 255, 0.12)',
        closeHover: 'hover:bg-white/10 text-slate-400 hover:text-white',
        shadow: '0 16px 36px -8px rgba(0, 0, 0, 0.55), 0 4px 12px rgba(0, 0, 0, 0.35)',
        successAccent: '#34d399',
        successSoft: 'rgba(16, 185, 129, 0.16)',
        errorAccent: '#fb7185',
        errorSoft: 'rgba(244, 63, 94, 0.16)',
        warningAccent: '#fbbf24',
        warningSoft: 'rgba(245, 158, 11, 0.16)',
        infoAccent: '#60a5fa',
        infoSoft: 'rgba(59, 130, 246, 0.16)',
        loadingAccent: '#818cf8',
        loadingSoft: 'rgba(99, 102, 241, 0.16)',
      }
    : {
        mode: 'light',
        background: 'rgba(255, 255, 255, 0.98)',
        color: '#0f172a',
        muted: '#475569',
        border: 'rgba(15, 23, 42, 0.1)',
        closeHover: 'hover:bg-slate-100 text-slate-400 hover:text-slate-700',
        shadow: '0 16px 36px -10px rgba(15, 23, 42, 0.14), 0 4px 12px rgba(15, 23, 42, 0.06)',
        successAccent: '#059669',
        successSoft: 'rgba(16, 185, 129, 0.12)',
        errorAccent: '#e11d48',
        errorSoft: 'rgba(244, 63, 94, 0.12)',
        warningAccent: '#d97706',
        warningSoft: 'rgba(245, 158, 11, 0.14)',
        infoAccent: '#2563eb',
        infoSoft: 'rgba(37, 99, 235, 0.12)',
        loadingAccent: '#4f46e5',
        loadingSoft: 'rgba(79, 70, 229, 0.12)',
      };
}

function resolveVariant(t, meta) {
  if (meta?.variant) return meta.variant;
  if (t.type === 'success') return 'success';
  if (t.type === 'error') return 'error';
  if (t.type === 'loading') return 'loading';
  return 'info';
}

function VariantIcon({ variant, palette }) {
  const iconProps = { className: 'w-4 h-4 flex-shrink-0', strokeWidth: 2.2 };
  switch (variant) {
    case 'success':
      return (
        <span
          className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
          style={{ background: palette.successSoft, color: palette.successAccent }}
        >
          <CheckCircle2 {...iconProps} />
        </span>
      );
    case 'error':
      return (
        <span
          className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
          style={{ background: palette.errorSoft, color: palette.errorAccent }}
        >
          <AlertCircle {...iconProps} />
        </span>
      );
    case 'warning':
      return (
        <span
          className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
          style={{ background: palette.warningSoft, color: palette.warningAccent }}
        >
          <AlertTriangle {...iconProps} />
        </span>
      );
    case 'loading':
      return (
        <span
          className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
          style={{ background: palette.loadingSoft, color: palette.loadingAccent }}
        >
          <Loader2 className="w-4 h-4 animate-spin flex-shrink-0" strokeWidth={2.2} />
        </span>
      );
    case 'info':
    default:
      return (
        <span
          className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
          style={{ background: palette.infoSoft, color: palette.infoAccent }}
        >
          <Info {...iconProps} />
        </span>
      );
  }
}

const ThemedToaster = () => {
  const { theme } = useTheme();
  const palette = getThemePalette(theme);
  const { toasts } = useToasterStore();

  // Enforce a calm maximum stack size of visible toasts so alerts never flood the screen
  useEffect(() => {
    const visibleToasts = toasts.filter((t) => t.visible);
    if (visibleToasts.length <= MAX_VISIBLE_TOASTS) return;

    const excess = visibleToasts
      .slice(MAX_VISIBLE_TOASTS)
      .filter((t) => t.type !== 'loading');

    excess.forEach((t) => {
      clearToastMeta(t.id);
      toast.dismiss(t.id);
    });
  }, [toasts]);

  return (
    <Toaster
      position="top-right"
      gutter={10}
      containerStyle={{
        top: 'max(1rem, calc(var(--alumnex-safe-top, 0px) + 0.75rem))',
        right: '1rem',
        left: '1rem',
        zIndex: 1300,
        pointerEvents: 'none',
      }}
    >
      {(t) => {
        const meta = getToastMeta(t.id);
        const variant = resolveVariant(t, meta);
        const messageText =
          typeof t.message === 'function' ? t.message(t) : t.message;
        const isAssertive = variant === 'error' || variant === 'warning';

        return (
          <div
            data-testid="toast-item"
            data-toast-variant={variant}
            data-theme-mode={palette.mode}
            role={isAssertive ? 'alert' : 'status'}
            aria-live={isAssertive ? 'assertive' : 'polite'}
            style={{
              background: palette.background,
              color: palette.color,
              border: `1px solid ${palette.border}`,
              boxShadow: palette.shadow,
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
              opacity: t.visible ? 1 : 0,
              transform: t.visible ? 'translate3d(0, 0, 0)' : 'translate3d(12px, -4px, 0)',
              transition: 'opacity 180ms ease, transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
              pointerEvents: 'auto',
            }}
            className="alumnex-toast-card w-full sm:w-auto sm:min-w-[300px] max-w-[min(25rem,calc(100vw-2rem))] rounded-2xl px-3.5 py-3 flex items-start gap-3"
          >
            <VariantIcon variant={variant} palette={palette} />

            <div className="flex-1 min-w-0 pt-0.5">
              {meta?.title && (
                <p className="text-xs font-bold tracking-tight mb-0.5 leading-snug">
                  {meta.title}
                </p>
              )}
              <div className="text-[13px] font-medium leading-snug break-words">
                {messageText}
              </div>
              {meta?.actionLabel && meta?.onAction && (
                <button
                  type="button"
                  onClick={() => {
                    meta.onAction();
                    clearToastMeta(t.id);
                    toast.dismiss(t.id);
                  }}
                  className="mt-1.5 text-xs font-semibold text-primary-600 dark:text-primary-400 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 rounded"
                >
                  {meta.actionLabel}
                </button>
              )}
            </div>

            {variant !== 'loading' && (
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => {
                  clearToastMeta(t.id);
                  toast.dismiss(t.id);
                }}
                className={`p-1 -mr-1 -mt-0.5 rounded-lg transition-colors flex-shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${palette.closeHover}`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        );
      }}
    </Toaster>
  );
};

export default ThemedToaster;
