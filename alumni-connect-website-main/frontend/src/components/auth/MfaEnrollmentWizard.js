import React, { useState, useEffect, useCallback } from 'react';
import { Copy, Check, ShieldCheck, RefreshCw, KeyRound, Smartphone } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '../../utils/api';
import AnimatedOTP from '../AnimatedOTP';
import { FormError } from '../ui/FormField';
import MfaRecoveryCodesDisplay from './MfaRecoveryCodesDisplay';

/**
 * Reusable TOTP Enrollment & Verification Wizard
 * mode: 'enroll' | 'replace' | 'required'
 */
const MfaEnrollmentWizard = ({
  mode = 'enroll',
  mfaChallengeToken = null,
  initialSetupData = null,
  onSuccess,
  onCancel,
  onCompleteSession
}) => {
  const [step, setStep] = useState(initialSetupData ? 'scan' : 'loading'); // 'loading' | 'scan' | 'codes'
  const [setupData, setSetupData] = useState(initialSetupData);
  const [showManualKey, setShowManualKey] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpStatus, setOtpStatus] = useState('idle');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [completionPayload, setCompletionPayload] = useState(null);

  const loadSetup = useCallback(async () => {
    setStep('loading');
    setError('');
    try {
      let res;
      if (mode === 'required') {
        res = await api.post('/mfa/setup-required/start', { mfaChallengeToken });
      } else if (mode === 'enroll') {
        res = await api.post('/mfa/enroll/start');
      } else {
        // 'replace' receives initialSetupData after reauthentication
        setStep('scan');
        return;
      }
      setSetupData(res.data);
      setStep('scan');
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to start authenticator setup.');
      setStep('scan');
    }
  }, [mode, mfaChallengeToken]);

  useEffect(() => {
    if (!initialSetupData && mode !== 'replace') {
      loadSetup();
    }
  }, [initialSetupData, mode, loadSetup]);

  const handleCopyKey = async () => {
    const rawKey = (setupData?.manualEntryKey || '').replace(/\s+/g, '');
    if (!rawKey) return;
    try {
      await navigator.clipboard.writeText(rawKey);
      setCopiedKey(true);
      toast.success('Setup key copied');
      setTimeout(() => setCopiedKey(false), 2000);
    } catch {
      toast.error('Please copy the key manually.');
    }
  };

  const handleVerify = async (e) => {
    if (e) e.preventDefault();
    if (submitting) return;
    setError('');

    if (otp.length !== 6) {
      setError('Enter the 6-digit code shown in your authenticator app.');
      return;
    }

    setSubmitting(true);
    setOtpStatus('loading');
    try {
      let res;
      if (mode === 'required') {
        res = await api.post('/mfa/setup-required/confirm', {
          mfaChallengeToken,
          code: otp
        });
      } else if (mode === 'replace') {
        res = await api.post('/mfa/replace/confirm', { code: otp });
      } else {
        res = await api.post('/mfa/enroll/confirm', { code: otp });
      }

      setOtpStatus('success');
      toast.success(
        mode === 'replace'
          ? 'Authenticator app replaced successfully!'
          : 'Two-factor authentication enabled!'
      );

      if (mode === 'replace') {
        if (onSuccess) onSuccess(res.data);
        return;
      }

      const codes = res.data?.recoveryCodes || [];
      setRecoveryCodes(codes);
      setCompletionPayload(res.data);
      setTimeout(() => setStep('codes'), 450);
    } catch (err) {
      setOtpStatus('error');
      setError(err.response?.data?.message || 'Invalid verification code. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (step === 'loading') {
    return (
      <div className="py-10 flex flex-col items-center justify-center gap-3 text-gray-500 dark:text-gray-400">
        <RefreshCw className="w-6 h-6 animate-spin text-primary-500" />
        <p className="text-sm font-medium">Generating secure authenticator secret...</p>
      </div>
    );
  }

  if (step === 'codes') {
    return (
      <MfaRecoveryCodesDisplay
        codes={recoveryCodes}
        email={setupData?.accountLabel || ''}
        confirmLabel={mode === 'required' ? 'Continue to Admin Dashboard' : 'Finish Setup'}
        onDone={() => {
          if (onCompleteSession && completionPayload) onCompleteSession(completionPayload);
          if (onSuccess && completionPayload) onSuccess(completionPayload);
        }}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3 p-3.5 rounded-xl bg-primary-50/70 dark:bg-primary-900/20 border border-primary-100 dark:border-primary-800/50">
        <Smartphone className="w-5 h-5 text-primary-600 dark:text-primary-400 flex-shrink-0 mt-0.5" />
        <div className="text-xs sm:text-sm text-gray-700 dark:text-gray-200">
          <p className="font-semibold">Scan with any TOTP authenticator app</p>
          <p className="text-gray-500 dark:text-gray-400 mt-0.5">
            Compatible with Google Authenticator, Microsoft Authenticator, 2FAS, Authy, and other standard RFC 6238 apps.
          </p>
        </div>
      </div>

      {setupData?.qrCodeDataUrl && (
        <div className="flex flex-col items-center gap-3">
          <div className="p-3 bg-white rounded-2xl border border-gray-200 shadow-sm">
            <img
              src={setupData.qrCodeDataUrl}
              alt="Scan this QR code with your authenticator app"
              className="w-48 h-48 sm:w-52 sm:h-52 block"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowManualKey((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary-600 dark:text-primary-400 hover:underline"
          >
            <KeyRound className="w-3.5 h-3.5" />
            {showManualKey ? 'Hide manual setup key' : "Can't scan? Enter setup key manually"}
          </button>

          {showManualKey && (
            <div className="w-full p-3 rounded-xl bg-gray-50 dark:bg-gray-900/70 border border-gray-200 dark:border-gray-700 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] uppercase tracking-wider font-semibold text-gray-500 dark:text-gray-400">
                  Manual Setup Key (TOTP • 6 digits • 30s)
                </p>
                <p className="font-mono text-sm font-bold text-gray-900 dark:text-white tracking-widest break-all mt-0.5 select-all">
                  {setupData.manualEntryKey}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyKey}
                className="p-2 rounded-lg border border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-700 dark:text-gray-200 flex-shrink-0"
                aria-label="Copy setup key"
              >
                {copiedKey ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
          )}
        </div>
      )}

      <form onSubmit={handleVerify} className="space-y-4 pt-2 border-t border-gray-200 dark:border-gray-700">
        <div className="text-center">
          <p className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-3">
            Enter the 6-digit code from your authenticator app to confirm
          </p>
          <AnimatedOTP
            status={otpStatus}
            onChange={(val) => {
              setOtp(val);
              if (otpStatus === 'error') setOtpStatus('idle');
              if (error) setError('');
            }}
            onClear={() => setOtp('')}
          />
          <FormError error={error} className="justify-center mt-2" />
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          {onCancel && mode !== 'required' && (
            <button
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className="sm:flex-1 py-2.5 px-4 rounded-xl border border-gray-300 dark:border-gray-600 text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={submitting || otp.length !== 6}
            className="sm:flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-primary-600 hover:bg-primary-700 disabled:bg-gray-300 dark:disabled:bg-gray-700 disabled:text-gray-500 text-white text-sm font-bold shadow-sm transition-colors"
          >
            <ShieldCheck className="w-4 h-4" />
            {submitting
              ? 'Verifying...'
              : mode === 'replace'
                ? 'Confirm New Authenticator'
                : 'Verify & Enable MFA'}
          </button>
        </div>
      </form>
    </div>
  );
};

export default MfaEnrollmentWizard;
