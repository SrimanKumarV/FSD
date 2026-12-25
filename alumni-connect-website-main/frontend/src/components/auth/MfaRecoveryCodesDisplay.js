import React, { useState } from 'react';
import { Copy, Download, Check, ShieldAlert, Share2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { downloadTextFile, shareDownloadedFile } from '../../utils/fileDownload';

const MfaRecoveryCodesDisplay = ({ codes = [], email = '', onDone, confirmLabel = 'I have saved these codes' }) => {
  const [copied, setCopied] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [lastSavedFile, setLastSavedFile] = useState(null);

  const formattedText = [
    'Alumnex Connect — Single-Use MFA Recovery Codes',
    email ? `Account: ${email}` : '',
    `Generated: ${new Date().toISOString()}`,
    '',
    'Store these codes somewhere safe offline. Each code can only be used once.',
    '',
    ...codes.map((c, i) => `${String(i + 1).padStart(2, '0')}. ${c}`)
  ].filter(Boolean).join('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setCopied(true);
      toast.success('Recovery codes copied to clipboard');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error('Could not copy automatically. Please select and copy the codes manually.');
    }
  };

  const handleDownload = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    try {
      const result = await downloadTextFile({
        content: formattedText,
        filename: 'alumnex-connect-recovery-codes.txt',
        mimeType: 'text/plain',
        requiredExt: '.txt'
      });
      setLastSavedFile(result);
      toast.success(
        result.method === 'mediastore-downloads' || result.method === 'app-external-downloads'
          ? `Saved to ${result.displayPath}`
          : 'Recovery codes downloaded'
      );
    } catch (err) {
      if (err?.code === 'DOWNLOAD_CANCELLED') {
        toast('Download cancelled');
      } else {
        toast.error(err?.message || 'Could not download recovery codes.');
      }
    } finally {
      setIsDownloading(false);
    }
  };

  const handleShare = async () => {
    if (!lastSavedFile) return;
    try {
      await shareDownloadedFile(lastSavedFile, formattedText);
    } catch (err) {
      toast.error(err?.message || 'Could not open share dialog.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/60">
        <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
        <div className="text-xs sm:text-sm text-amber-900 dark:text-amber-200">
          <p className="font-semibold">Save these recovery codes now — they will only be shown once.</p>
          <p className="mt-0.5 opacity-90">
            Each code works once if you lose access to your authenticator app. Never share them with anyone.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 p-4 rounded-xl bg-gray-50 dark:bg-gray-900/70 border border-gray-200 dark:border-gray-700 font-mono text-xs sm:text-sm">
        {codes.map((code) => (
          <div
            key={code}
            className="px-2.5 py-2 rounded-lg bg-white dark:bg-gray-800 border border-gray-200/80 dark:border-gray-700 text-center font-semibold tracking-wider text-gray-900 dark:text-gray-100 select-all"
          >
            {code}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleCopy}
          className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 text-sm font-semibold text-gray-800 dark:text-gray-100 transition-colors"
        >
          {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
          {copied ? 'Copied' : 'Copy all codes'}
        </button>
        <button
          type="button"
          onClick={handleDownload}
          disabled={isDownloading}
          className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-60 text-sm font-semibold text-gray-800 dark:text-gray-100 transition-colors"
        >
          <Download className="w-4 h-4" />
          {isDownloading ? 'Saving...' : 'Download (.txt)'}
        </button>
        {lastSavedFile?.canShare && (
          <button
            type="button"
            onClick={handleShare}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-primary-300 dark:border-primary-700 bg-primary-50 dark:bg-primary-900/30 text-sm font-semibold text-primary-700 dark:text-primary-300 transition-colors"
          >
            <Share2 className="w-4 h-4" />
            Share
          </button>
        )}
      </div>

      {onDone && (
        <div className="space-y-3 pt-2 border-t border-gray-200 dark:border-gray-700">
          <label className="flex items-center gap-2.5 text-xs sm:text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              className="rounded border-gray-300 text-primary-600 focus:ring-primary-500"
            />
            <span>I have stored these recovery codes in a safe place.</span>
          </label>
          <button
            type="button"
            disabled={!acknowledged}
            onClick={onDone}
            className="w-full py-2.5 px-4 rounded-xl bg-primary-600 hover:bg-primary-700 disabled:bg-gray-300 dark:disabled:bg-gray-700 disabled:text-gray-500 text-white text-sm font-bold transition-colors"
          >
            {confirmLabel}
          </button>
        </div>
      )}
    </div>
  );
};

export default MfaRecoveryCodesDisplay;
