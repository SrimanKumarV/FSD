import React, { useState, useEffect } from 'react';
import { X, Globe, Loader2, AlertCircle, CheckCircle2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '../../utils/api';

const AddCustomPlatformModal = ({ isOpen, onClose, onSuccess }) => {
  const [platformName, setPlatformName] = useState('');
  const [profileUrl, setProfileUrl] = useState('');
  const [allowManualFallback, setAllowManualFallback] = useState(true);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setError('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const validateInputs = () => {
    const cleanName = platformName.trim();
    const cleanUrl = profileUrl.trim();
    if (!cleanName) {
      return 'Platform name is required.';
    }
    if (!cleanUrl) {
      return 'Profile or feed URL is required.';
    }
    try {
      const parsed = new URL(cleanUrl);
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        return 'URL must start with http:// or https://.';
      }
    } catch {
      return 'Please enter a valid http:// or https:// URL.';
    }
    return '';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const validationError = validateInputs();
    if (validationError) {
      setError(validationError);
      return;
    }

    setError('');
    setIsSubmitting(true);

    try {
      const res = await api.post('/integrations/custom', {
        platformName: platformName.trim(),
        profileUrl: profileUrl.trim(),
        allowManualFallback
      });

      const connectorType = res.data?.integration?.connectorType;
      const modeLabel = connectorType === 'rss'
        ? 'RSS Sync enabled'
        : connectorType === 'og_profile'
        ? 'Profile Linked'
        : 'Manual Logging enabled';

      toast.success(`${platformName.trim()} connected (${modeLabel})`);
      setPlatformName('');
      setProfileUrl('');
      setAllowManualFallback(true);
      if (typeof onSuccess === 'function') {
        await onSuccess(res.data);
      }
      onClose();
    } catch (err) {
      const msg = err?.response?.data?.message || 'Unable to connect this platform right now.';
      setError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-custom-platform-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700/80 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <h3 id="add-custom-platform-title" className="text-base font-bold text-gray-900 dark:text-white">
                Connect Custom Platform
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Add any coding, writing, or portfolio platform
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label htmlFor="custom-platform-name" className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
              Platform Name <span className="text-red-500">*</span>
            </label>
            <input
              id="custom-platform-name"
              type="text"
              value={platformName}
              onChange={(e) => setPlatformName(e.target.value)}
              placeholder="e.g. Codeberg, Substack, Kaggle"
              maxLength={80}
              className="w-full px-3.5 py-2.5 text-sm bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label htmlFor="custom-platform-url" className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
              Profile or Feed URL <span className="text-red-500">*</span>
            </label>
            <input
              id="custom-platform-url"
              type="url"
              value={profileUrl}
              onChange={(e) => setProfileUrl(e.target.value)}
              placeholder="https://codeberg.org/username"
              className="w-full px-3.5 py-2.5 text-sm bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <label className="flex items-start gap-2.5 cursor-pointer select-none pt-1">
            <input
              type="checkbox"
              checked={allowManualFallback}
              onChange={(e) => setAllowManualFallback(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-gray-300 dark:border-gray-600 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
              Allow manual activity logging if automatic sync is blocked
            </span>
          </label>

          {error && (
            <div role="alert" className="flex items-start gap-2 p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-gray-100 dark:border-gray-800">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm disabled:opacity-60 transition-colors"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Resolving URL...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Connect Platform</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default AddCustomPlatformModal;
