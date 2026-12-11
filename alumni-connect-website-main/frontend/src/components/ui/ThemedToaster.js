import React, { useEffect, useRef, useState, useCallback } from 'react';
import toast, { Toaster } from 'react-hot-toast';
import { CheckCircle2, AlertCircle, Info, Loader2, X } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';

const ANCHOR_MAX_AGE_MS = 8000;
const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, [role="switch"], [role="tab"], [role="button"], form';

const getThemePalette = (theme, isDark) => {
  const darkActive = isDark || theme === 'stitch';
  if (!darkActive) {
    return {
      isDarkMode: false,
      style: {
        background: 'rgba(255, 255, 255, 0.96)',
        color: '#0f172a',
        border: '1px solid rgba(203, 213, 225, 0.92)',
        boxShadow: '0 12px 32px rgba(15, 23, 42, 0.12)',
        backdropFilter: 'blur(16px)',
        borderRadius: '14px',
        padding: '10px 14px',
        fontSize: '13px',
        fontWeight: 500
      },
      successIconTheme: { primary: '#16a34a', secondary: '#ffffff' },
      errorIconTheme: { primary: '#dc2626', secondary: '#ffffff' },
      variantBorder: {
        success: '1px solid rgba(134, 239, 172, 0.95)',
        error: '1px solid rgba(252, 165, 165, 0.95)',
        info: '1px solid rgba(147, 197, 253, 0.95)',
        loading: '1px solid rgba(203, 213, 225, 0.95)'
      },
      variantIconColor: {
        success: '#16a34a',
        error: '#dc2626',
        info: '#2563eb',
        loading: '#4f46e5'
      }
    };
  }

  const darkBg =
    theme === 'cyber-neon'
      ? 'rgba(18, 10, 36, 0.95)'
      : theme === 'minimalist-dark'
      ? 'rgba(30, 30, 30, 0.96)'
      : 'rgba(15, 23, 42, 0.95)';

  const baseBorder =
    theme === 'cyber-neon'
      ? '1px solid rgba(217, 70, 239, 0.35)'
      : '1px solid rgba(255, 255, 255, 0.14)';

  return {
    isDarkMode: true,
    style: {
      background: darkBg,
      color: '#f8fafc',
      border: baseBorder,
      boxShadow: '0 16px 36px rgba(0, 0, 0, 0.45)',
      backdropFilter: 'blur(16px)',
      borderRadius: '14px',
      padding: '10px 14px',
      fontSize: '13px',
      fontWeight: 500
    },
    successIconTheme: { primary: '#22c55e', secondary: '#0f172a' },
    errorIconTheme: { primary: '#ef4444', secondary: '#0f172a' },
    variantBorder: {
      success: '1px solid rgba(34, 197, 94, 0.42)',
      error: '1px solid rgba(239, 68, 68, 0.45)',
      info: '1px solid rgba(96, 165, 250, 0.4)',
      loading: baseBorder
    },
    variantIconColor: {
      success: '#4ade80',
      error: '#f87171',
      info: '#60a5fa',
      loading: '#818cf8'
    }
  };
};

const computeAnchoredPosition = (rect) => {
  if (typeof window === 'undefined' || !rect) {
    return { top: 20, right: 20, placement: 'bottom' };
  }

  const vw = window.innerWidth || 1024;
  const vh = window.innerHeight || 768;
  const estWidth = Math.min(340, vw - 24);
  const estHeight = 56;
  const gap = 8;

  // Prefer placing right below the target field/button; flip above if near bottom edge
  const spaceBelow = vh - rect.bottom;
  const placeAbove = spaceBelow < estHeight + gap + 12 && rect.top > estHeight + gap + 12;

  const rawTop = placeAbove ? rect.top - estHeight - gap : rect.bottom + gap;
  const top = Math.max(12, Math.min(rawTop, vh - estHeight - 12));

  // Center horizontally around anchor and clamp safely inside viewport
  const centerX = rect.left + rect.width / 2;
  const rawLeft = centerX - estWidth / 2;
  const left = Math.max(12, Math.min(rawLeft, vw - estWidth - 12));

  return {
    top,
    left,
    maxWidth: estWidth,
    placement: placeAbove ? 'top' : 'bottom'
  };
};

const renderMessageText = (msg) => {
  if (typeof msg === 'string' || typeof msg === 'number') return String(msg);
  if (React.isValidElement(msg)) return msg;
  return String(msg ?? '');
};

const ThemedToaster = () => {
  const { theme, isDark } = useTheme();
  const palette = getThemePalette(theme, isDark);

  const lastAnchorRef = useRef(null);
  const timersRef = useRef(new Map());
  const [anchoredItems, setAnchoredItems] = useState([]);

  const dismissAnchored = useCallback((id) => {
    const t = timersRef.current.get(id);
    if (t) {
      clearTimeout(t);
      timersRef.current.delete(id);
    }
    setAnchoredItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // Track the most recent interactive field/button/form clicked or focused
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;

    const recordTarget = (el) => {
      if (!el || typeof el.closest !== 'function') return;
      // Ignore clicks inside our own anchored notice dismiss buttons
      if (el.closest('[data-anchored-feedback="true"]')) return;
      const target = el.closest(INTERACTIVE_SELECTOR) || el;
      if (!target || typeof target.getBoundingClientRect !== 'function') return;
      const rect = target.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      lastAnchorRef.current = {
        element: target,
        rect: {
          top: rect.top,
          bottom: rect.bottom,
          left: rect.left,
          right: rect.right,
          width: rect.width,
          height: rect.height
        },
        timestamp: Date.now()
      };
    };

    const handlePointerDown = (e) => recordTarget(e.target);
    const handleFocusIn = (e) => recordTarget(e.target);
    const handleSubmit = (e) => recordTarget(e.target);
    const handleKeyDown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        recordTarget(document.activeElement);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('submit', handleSubmit, true);
    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('submit', handleSubmit, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, []);

  // Route interactive toast calls to a field-anchored confirmation bubble when an active anchor exists
  useEffect(() => {
    const origSuccess = toast.success.bind(toast);
    const origError = toast.error.bind(toast);
    const origLoading = toast.loading.bind(toast);
    const origDismiss = toast.dismiss.bind(toast);

    const tryShowAnchored = (type, message, options = {}) => {
      // Respect explicit global / positioned pushes (e.g. Socket.IO new-notification at top-right)
      if (options?.position || options?.isGlobal || options?.global) {
        return null;
      }
      const anchor = lastAnchorRef.current;
      if (!anchor || Date.now() - anchor.timestamp > ANCHOR_MAX_AGE_MS) {
        return null;
      }

      let activeRect = anchor.rect;
      if (anchor.element && anchor.element.isConnected) {
        const liveRect = anchor.element.getBoundingClientRect();
        if (liveRect.width > 0 || liveRect.height > 0) {
          activeRect = liveRect;
        }
      }

      const id = options?.id || `anchored_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const pos = computeAnchoredPosition(activeRect);
      const duration = options?.duration ?? (type === 'error' ? 4500 : 3400);

      setAnchoredItems((prev) => {
        // Keep at most 2 anchored confirmations near the current interaction area so they don't pile up
        const filtered = prev.filter((item) => item.id !== id).slice(-1);
        return [
          ...filtered,
          {
            id,
            type,
            message: renderMessageText(message),
            icon: options?.icon || null,
            position: pos
          }
        ];
      });

      if (type !== 'loading' && duration !== Infinity) {
        const prevTimer = timersRef.current.get(id);
        if (prevTimer) clearTimeout(prevTimer);
        const timer = setTimeout(() => {
          dismissAnchored(id);
        }, duration);
        timersRef.current.set(id, timer);
      }

      return id;
    };

    toast.success = (message, options) => {
      const anchoredId = tryShowAnchored('success', message, options);
      if (anchoredId) return anchoredId;
      return origSuccess(message, options);
    };

    toast.error = (message, options) => {
      const anchoredId = tryShowAnchored('error', message, options);
      if (anchoredId) return anchoredId;
      return origError(message, options);
    };

    toast.loading = (message, options) => {
      const anchoredId = tryShowAnchored('loading', message, options);
      if (anchoredId) return anchoredId;
      return origLoading(message, options);
    };

    toast.dismiss = (toastId) => {
      if (toastId) {
        dismissAnchored(toastId);
      } else {
        setAnchoredItems([]);
      }
      return origDismiss(toastId);
    };

    const timersMap = timersRef.current;
    return () => {
      toast.success = origSuccess;
      toast.error = origError;
      toast.loading = origLoading;
      toast.dismiss = origDismiss;
      timersMap.forEach((t) => clearTimeout(t));
      timersMap.clear();
    };
  }, [dismissAnchored]);

  return (
    <>
      {/* Field-Anchored Contextual Confirmations */}
      {anchoredItems.length > 0 && (
        <div className="pointer-events-none fixed inset-0 z-[10050]" data-anchored-feedback="true">
          {anchoredItems.map((item) => {
            const IconComponent =
              item.type === 'error'
                ? AlertCircle
                : item.type === 'loading'
                ? Loader2
                : item.type === 'info'
                ? Info
                : CheckCircle2;

            return (
              <div
                key={item.id}
                role="status"
                aria-live="polite"
                data-theme-mode={palette.isDarkMode ? 'dark' : 'light'}
                style={{
                  ...palette.style,
                  position: 'fixed',
                  top: `${item.position.top}px`,
                  left: `${item.position.left}px`,
                  maxWidth: `${item.position.maxWidth}px`,
                  border: palette.variantBorder[item.type] || palette.style.border
                }}
                className="pointer-events-auto flex items-center gap-2.5 transition-all duration-150"
              >
                {item.icon ? (
                  <span className="flex-shrink-0 text-sm">{item.icon}</span>
                ) : (
                  <IconComponent
                    style={{ color: palette.variantIconColor[item.type] || palette.variantIconColor.success }}
                    className={`w-4 h-4 flex-shrink-0 ${item.type === 'loading' ? 'animate-spin' : ''}`}
                  />
                )}
                <span className="leading-snug break-words flex-1">{item.message}</span>
                <button
                  type="button"
                  onClick={() => dismissAnchored(item.id)}
                  aria-label="Close notification"
                  className="p-0.5 rounded-lg opacity-60 hover:opacity-100 transition-opacity flex-shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Global Themed Toaster Fallback (Light/Dark aware) */}
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 4000,
          style: palette.style,
          success: {
            duration: 3200,
            style: {
              ...palette.style,
              border: palette.variantBorder.success
            },
            iconTheme: palette.successIconTheme
          },
          error: {
            duration: 5000,
            style: {
              ...palette.style,
              border: palette.variantBorder.error
            },
            iconTheme: palette.errorIconTheme
          }
        }}
      />
    </>
  );
};

export default ThemedToaster;
