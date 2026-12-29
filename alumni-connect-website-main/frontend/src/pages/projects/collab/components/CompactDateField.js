import React, { useRef } from 'react';
import { Calendar, X } from 'lucide-react';

const formatReadable = (iso) => {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

/**
 * Clean enterprise date selector that eliminates raw browser `dd-mm-yyyy`
 * placeholder clutter while preserving native picker accessibility.
 */
const CompactDateField = ({
  id,
  name,
  value = '',
  onChange,
  placeholder = 'Set date',
  ariaLabel,
  disabled = false,
  required = false,
  allowClear = true,
  className = ''
}) => {
  const inputRef = useRef(null);
  const formatted = formatReadable(value);

  const openPicker = () => {
    if (disabled || !inputRef.current) return;
    if (typeof inputRef.current.showPicker === 'function') {
      try {
        inputRef.current.showPicker();
        return;
      } catch {
        // Fallback to focus for browsers that restrict programmatic showPicker
      }
    }
    inputRef.current.focus();
    inputRef.current.click();
  };

  return (
    <div className={`relative inline-flex items-center group ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={openPicker}
        className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-[11px] font-medium transition-colors ${
          formatted
            ? 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-primary-400'
            : 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 hover:border-slate-400'
        } disabled:opacity-60 disabled:cursor-not-allowed`}
      >
        <Calendar className="w-3 h-3 shrink-0 opacity-75" />
        <span className="whitespace-nowrap">{formatted || placeholder}</span>
      </button>

      {allowClear && formatted && !disabled && !required && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label={`Clear ${ariaLabel || placeholder}`}
          className="ml-0.5 p-0.5 rounded text-slate-400 hover:text-red-500 transition-colors"
        >
          <X className="w-3 h-3" />
        </button>
      )}

      <input
        ref={inputRef}
        id={id}
        name={name || id}
        type="date"
        required={required}
        disabled={disabled}
        aria-label={ariaLabel || placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="sr-only"
      />
    </div>
  );
};

export default CompactDateField;
