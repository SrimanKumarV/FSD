import React from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

const InlineFieldNotice = ({ notice, onDismiss, className = '' }) => {
  if (!notice || !notice.message) return null;

  const variant = notice.type === 'error' ? 'error' : notice.type === 'info' ? 'info' : 'success';

  const variantClasses = {
    success:
      'bg-emerald-50/90 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-200',
    error:
      'bg-red-50/90 dark:bg-red-950/50 border-red-200 dark:border-red-800/70 text-red-800 dark:text-red-200',
    info:
      'bg-blue-50/90 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800/70 text-blue-800 dark:text-blue-200'
  }[variant];

  const Icon = variant === 'error' ? AlertCircle : variant === 'info' ? Info : CheckCircle2;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`mt-2.5 px-3.5 py-2 rounded-xl border text-xs font-medium flex items-center justify-between gap-2.5 shadow-xs ${variantClasses} ${className}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Icon className="w-4 h-4 flex-shrink-0" />
        <span className="leading-snug break-words">{notice.message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="p-0.5 rounded-lg opacity-70 hover:opacity-100 transition-opacity flex-shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};

export default InlineFieldNotice;
