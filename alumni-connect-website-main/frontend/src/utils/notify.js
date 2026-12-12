import toast from 'react-hot-toast';
import { getUserSafeError } from './userSafeError';

/**
 * Metadata store keyed by toast ID so ThemedToaster can render semantic
 * variants ('success' | 'error' | 'warning' | 'info' | 'loading' | 'default'),
 * optional titles, and optional inline action buttons consistently.
 */
const toastMetaRegistry = new Map();

const DEDUPE_WINDOW_MS = 2200;
const recentToastTimestamps = new Map();

const DEFAULT_DURATIONS = {
  success: 3600,
  info: 4200,
  warning: 5000,
  error: 5500,
  default: 4000,
};

function normalizeMessage(message) {
  if (typeof message === 'string') return message.trim();
  if (message == null) return '';
  return String(message);
}

function shouldSkipDuplicate(variant, message, options = {}) {
  if (options.allowDuplicate || options.id) return false;
  const text = normalizeMessage(message);
  if (!text) return true;

  const key = `${variant}:${text}`;
  const now = Date.now();
  const prev = recentToastTimestamps.get(key);
  if (prev && now - prev < DEDUPE_WINDOW_MS) {
    return true;
  }
  recentToastTimestamps.set(key, now);

  // Prevent unbounded growth of recent map
  if (recentToastTimestamps.size > 50) {
    for (const [k, ts] of recentToastTimestamps.entries()) {
      if (now - ts > DEDUPE_WINDOW_MS * 2) {
        recentToastTimestamps.delete(k);
      }
    }
  }
  return false;
}

export function getToastMeta(id) {
  return toastMetaRegistry.get(id) || null;
}

export function clearToastMeta(id) {
  toastMetaRegistry.delete(id);
}

function showToast(variant, message, options = {}) {
  const {
    title,
    actionLabel,
    onAction,
    allowDuplicate,
    duration,
    ...toastOptions
  } = options;

  const cleanMessage = normalizeMessage(message);
  if (!cleanMessage) return null;

  if (variant !== 'loading' && shouldSkipDuplicate(variant, cleanMessage, { allowDuplicate, id: toastOptions.id })) {
    return null;
  }

  const finalOptions = {
    duration: duration ?? DEFAULT_DURATIONS[variant] ?? DEFAULT_DURATIONS.default,
    ...toastOptions,
  };

  let id;
  if (variant === 'success') {
    id = toast.success(cleanMessage, finalOptions);
  } else if (variant === 'error') {
    id = toast.error(cleanMessage, finalOptions);
  } else if (variant === 'loading') {
    id = toast.loading(cleanMessage, finalOptions);
  } else {
    id = toast(cleanMessage, finalOptions);
  }

  toastMetaRegistry.set(id, {
    variant,
    title: title || null,
    actionLabel: actionLabel || null,
    onAction: typeof onAction === 'function' ? onAction : null,
  });

  return id;
}

export const notify = {
  success(message, options) {
    return showToast('success', message, options);
  },

  error(message, options) {
    return showToast('error', message, options);
  },

  warning(message, options) {
    return showToast('warning', message, options);
  },

  info(message, options) {
    return showToast('info', message, options);
  },

  loading(message, options) {
    return showToast('loading', message, options);
  },

  dismiss(toastId) {
    if (toastId) clearToastMeta(toastId);
    toast.dismiss(toastId);
  },

  /**
   * Safely converts an Axios / API / unexpected Error into a single
   * user-facing error toast without duplicating toasts already emitted
   * by the global Axios interceptor.
   */
  fromError(error, fallbackMessage = 'Something went wrong. Please try again.', options = {}) {
    if (error?._userNotified || error?.config?._toastShown) {
      return null;
    }
    const safeMsg = typeof getUserSafeError === 'function'
      ? getUserSafeError(error, fallbackMessage)
      : (error?.response?.data?.message || fallbackMessage);
    return showToast('error', safeMsg || fallbackMessage, options);
  },

  promise(promise, messages = {}, options = {}) {
    return toast.promise(
      promise,
      {
        loading: messages.loading || 'Working on it...',
        success: messages.success || 'Done.',
        error: (err) => {
          if (typeof messages.error === 'function') {
            return messages.error(err);
          }
          if (typeof messages.error === 'string') {
            return messages.error;
          }
          return typeof getUserSafeError === 'function'
            ? getUserSafeError(err, 'Something went wrong. Please try again.')
            : 'Something went wrong. Please try again.';
        },
      },
      options
    );
  },
};

export default notify;
