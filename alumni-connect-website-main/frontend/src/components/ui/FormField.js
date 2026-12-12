import React, { useId } from 'react';
import { AlertCircle } from 'lucide-react';

export const FormError = ({ error, id, className = '' }) => {
  if (!error) return null;
  return (
    <p
      id={id}
      role="alert"
      className={`mt-1.5 text-xs sm:text-sm font-medium text-red-600 dark:text-red-400 flex items-center gap-1.5 ${className}`}
    >
      <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
      <span>{error}</span>
    </p>
  );
};

export const FormField = ({
  label,
  htmlFor,
  required = false,
  error = '',
  hint = '',
  children,
  className = '',
}) => {
  const autoId = useId();
  const fieldId = htmlFor || autoId;
  const errorId = `${fieldId}-error`;
  const hintId = `${fieldId}-hint`;

  return (
    <div className={`flex flex-col w-full ${className}`}>
      {label && (
        <label
          htmlFor={fieldId}
          className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5"
        >
          {label}
          {required && (
            <span className="text-red-500 ml-1" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}

      {typeof children === 'function'
        ? children({
            id: fieldId,
            errorId: error ? errorId : undefined,
            hintId: hint ? hintId : undefined,
            'aria-invalid': error ? 'true' : 'false',
            'aria-describedby':
              [error ? errorId : null, hint ? hintId : null]
                .filter(Boolean)
                .join(' ') || undefined,
          })
        : children}

      {hint && !error && (
        <p id={hintId} className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
          {hint}
        </p>
      )}

      <FormError error={error} id={errorId} />
    </div>
  );
};

export default FormField;
