import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../../contexts/AuthContext';
import {
  ShieldCheck,
  Mail,
  Smartphone,
  ArrowRight,
  CheckCircle,
  KeyRound,
  AlertTriangle,
  ArrowLeft
} from 'lucide-react';
import AnimatedOTP from '../../components/AnimatedOTP';
import { FormError } from '../../components/ui/FormField';
import MfaEnrollmentWizard from '../../components/auth/MfaEnrollmentWizard';

const Verify2FA = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { verify2FA, send2FA, verifyTotp, verifyRecoveryCode, completeSession } = useAuth();

  const email = location.state?.email;
  const mfaChallengeToken = location.state?.mfaChallengeToken || null;
  const preAuthChallenge = location.state?.preAuthChallenge || null;
  const requiresMfaSetup = Boolean(location.state?.requiresMfaSetup);
  const mandatoryByRole = Boolean(location.state?.mandatoryByRole);
  const challengeExpiresAt = location.state?.challengeExpiresAt || null;
  const availableMethods = location.state?.mfaMethods || location.state?.availableMethods || ['totp'];
  const initialMethodSent = location.state?.preferredMethod || location.state?.methodSent || '';

  const isTotpFlow = Boolean(
    mfaChallengeToken ||
    availableMethods.includes('totp') ||
    requiresMfaSetup
  );

  const [mode, setMode] = useState(() => {
    if (requiresMfaSetup) return 'setup_required';
    if (isTotpFlow) return 'totp';
    return initialMethodSent || 'choose';
  });

  const [otp, setOtp] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [trustDevice, setTrustDevice] = useState(false);
  const [otpError, setOtpError] = useState('');
  const [status, setStatus] = useState('idle'); // 'idle', 'loading', 'success', 'error'
  const [isLoading, setIsLoading] = useState(false);
  const [expired, setExpired] = useState(false);
  const [recoveryWarning, setRecoveryWarning] = useState(null);

  useEffect(() => {
    if (!email && !mfaChallengeToken) {
      navigate('/login', { replace: true });
    }
  }, [email, mfaChallengeToken, navigate]);

  useEffect(() => {
    if (!challengeExpiresAt) return;
    const msLeft = new Date(challengeExpiresAt).getTime() - Date.now();
    if (msLeft <= 0) {
      setExpired(true);
      return;
    }
    const timer = setTimeout(() => setExpired(true), msLeft);
    return () => clearTimeout(timer);
  }, [challengeExpiresAt]);

  const handleSendLegacyOtp = async (method) => {
    if (isLoading) return;
    setOtpError('');
    setIsLoading(true);
    try {
      const result = await send2FA(email, method, preAuthChallenge);
      if (result.success) {
        setMode(method);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyTotp = async (e) => {
    e.preventDefault();
    if (isLoading || expired) return;
    setOtpError('');

    if (otp.length !== 6) {
      setOtpError('Please enter the 6-digit verification code.');
      return;
    }

    setIsLoading(true);
    setStatus('loading');
    try {
      const result = isTotpFlow
        ? await verifyTotp(otp, mfaChallengeToken, trustDevice)
        : await verify2FA(email, otp, preAuthChallenge);

      if (result && result.success) {
        setStatus('success');
        setTimeout(() => {
          navigate('/dashboard', { replace: true });
        }, 700);
      } else {
        setStatus('error');
        if (result?.code === 'MFA_CHALLENGE_EXPIRED' || result?.code === 'MFA_CHALLENGE_INVALIDATED') {
          setExpired(true);
        }
        setOtpError(result?.error || 'Invalid or expired verification code.');
      }
    } catch {
      setStatus('error');
      setOtpError('Verification failed. Please check the code and try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyRecoveryCode = async (e) => {
    e.preventDefault();
    if (isLoading || expired) return;
    setOtpError('');

    const cleaned = recoveryCode.trim();
    if (cleaned.length < 8) {
      setOtpError('Enter one of your 12-character recovery codes (e.g. ABCD-EFGH-JKLM).');
      return;
    }

    setIsLoading(true);
    setStatus('loading');
    try {
      const result = await verifyRecoveryCode(cleaned, mfaChallengeToken);
      if (result && result.success) {
        setStatus('success');
        setRecoveryWarning({
          remaining: result.remainingRecoveryCodes,
          low: result.lowCodesWarning
        });
        setTimeout(() => {
          navigate('/dashboard', { replace: true });
        }, 1600);
      } else {
        setStatus('error');
        if (result?.code === 'MFA_CHALLENGE_EXPIRED' || result?.code === 'MFA_CHALLENGE_INVALIDATED') {
          setExpired(true);
        }
        setOtpError(result?.error || 'Invalid or already used recovery code.');
      }
    } catch {
      setStatus('error');
      setOtpError('Could not verify recovery code. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  // Mandatory Administrator MFA Enrollment Flow
  if (mode === 'setup_required') {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center py-10 px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-lg w-full space-y-6 glass-card bg-white/90 dark:bg-gray-900/90 p-6 sm:p-8 shadow-2xl rounded-3xl border border-gray-200/70 dark:border-gray-700/70"
        >
          <div className="text-center">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 flex items-center justify-center mb-4">
              <ShieldCheck className="w-8 h-8" />
            </div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
              Set up required administrator MFA
            </h1>
            <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
              {mandatoryByRole
                ? 'Administrator accounts must enable an authenticator app before accessing the portal.'
                : 'Complete authenticator app setup to protect your account.'}
            </p>
          </div>

          <MfaEnrollmentWizard
            mode="required"
            mfaChallengeToken={mfaChallengeToken}
            onCompleteSession={(payload) => {
              if (completeSession && payload?.token && payload?.user) {
                completeSession(payload.user, payload.token);
              }
              navigate('/dashboard', { replace: true });
            }}
          />

          <div className="text-center pt-2">
            <Link to="/login" className="text-sm font-medium text-gray-500 hover:text-gray-700 dark:text-gray-400">
              Back to login
            </Link>
          </div>
        </motion.div>
      </div>
    );
  }

  // Expired Challenge View
  if (expired) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full space-y-6 glass-card bg-white/90 dark:bg-gray-900/90 p-8 shadow-2xl rounded-3xl text-center"
        >
          <div className="mx-auto w-14 h-14 rounded-2xl bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 flex items-center justify-center">
            <AlertTriangle className="w-8 h-8" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Verification session expired</h1>
            <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
              For your protection, two-step verification challenges expire after 10 minutes or after multiple failed attempts. Please sign in again.
            </p>
          </div>
          <Link
            to="/login"
            className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-sm font-bold shadow-sm transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to login
          </Link>
        </motion.div>
      </div>
    );
  }

  // Legacy method selector (only for email/SMS 2FA accounts without TOTP)
  if (!isTotpFlow && mode === 'choose') {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full space-y-8 glass-card bg-white/80 dark:bg-gray-900/80 py-8 px-6 sm:px-10 shadow-2xl rounded-3xl text-center"
        >
          <ShieldCheck className="mx-auto h-14 w-14 text-primary-500" />
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Choose verification method</h1>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Select where to receive your one-time verification code.
          </p>
          <div className="space-y-3">
            {availableMethods.includes('sms') && (
              <button
                type="button"
                onClick={() => handleSendLegacyOtp('sms')}
                disabled={isLoading}
                className="w-full flex items-center justify-between p-4 border border-gray-200 dark:border-gray-700 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
              >
                <span className="flex items-center text-gray-800 dark:text-gray-200 font-semibold">
                  <Smartphone className="w-5 h-5 mr-3 text-primary-500" />
                  Send via SMS
                </span>
                <ArrowRight className="w-4 h-4 text-gray-500" />
              </button>
            )}
            {availableMethods.includes('email') && (
              <button
                type="button"
                onClick={() => handleSendLegacyOtp('email')}
                disabled={isLoading}
                className="w-full flex items-center justify-between p-4 border border-gray-200 dark:border-gray-700 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
              >
                <span className="flex items-center text-gray-800 dark:text-gray-200 font-semibold">
                  <Mail className="w-5 h-5 mr-3 text-primary-500" />
                  Send via Email
                </span>
                <ArrowRight className="w-4 h-4 text-gray-500" />
              </button>
            )}
          </div>
          <Link to="/login" className="block text-sm font-medium text-primary-600 hover:text-primary-500">
            Back to login
          </Link>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8 relative overflow-hidden">
      <div className="absolute top-[-10%] left-[-10%] w-80 h-80 bg-primary-400/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-[-10%] right-[-10%] w-80 h-80 bg-indigo-400/15 rounded-full blur-3xl pointer-events-none" />

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative z-10 max-w-md w-full space-y-6 glass-card bg-white/90 dark:bg-gray-900/90 py-8 px-6 sm:px-9 shadow-2xl rounded-3xl border border-gray-200/70 dark:border-gray-700/70"
      >
        <div className="text-center">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-primary-100 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400 flex items-center justify-center mb-4">
            {mode === 'recovery' ? <KeyRound className="w-7 h-7" /> : <ShieldCheck className="w-7 h-7" />}
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white">
            Two-step verification
          </h1>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
            {mode === 'recovery'
              ? 'Enter one of your unused single-use recovery codes.'
              : isTotpFlow
                ? 'Enter the 6-digit code from your authenticator app.'
                : `Enter the 6-digit code sent via ${mode === 'sms' ? 'SMS' : 'email'}.`}
          </p>
        </div>

        {recoveryWarning && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 text-center">
            Signed in with recovery code. {recoveryWarning.remaining} code(s) remaining.
            {recoveryWarning.low ? ' Please generate new codes in Settings → Security.' : ''}
          </div>
        )}

        {mode === 'recovery' ? (
          <form className="space-y-5" onSubmit={handleVerifyRecoveryCode}>
            <div>
              <label htmlFor="recoveryCode" className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                Recovery Code
              </label>
              <input
                id="recoveryCode"
                type="text"
                autoFocus
                autoComplete="one-time-code"
                value={recoveryCode}
                onChange={(e) => {
                  setRecoveryCode(e.target.value.toUpperCase());
                  if (otpError) setOtpError('');
                  if (status === 'error') setStatus('idle');
                }}
                placeholder="XXXX-XXXX-XXXX"
                className="w-full px-4 py-3 text-center font-mono text-lg tracking-widest rounded-xl border-2 border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white focus:border-primary-500 focus:ring-4 focus:ring-primary-500/20 outline-none transition-all"
              />
              <FormError error={otpError} className="justify-center mt-2" />
            </div>

            <button
              type="submit"
              disabled={isLoading || recoveryCode.trim().length < 8}
              className="w-full flex items-center justify-center py-3.5 px-4 rounded-xl text-sm font-bold text-white bg-primary-600 hover:bg-primary-700 disabled:bg-gray-300 dark:disabled:bg-gray-700 disabled:text-gray-500 shadow-lg transition-all"
            >
              {isLoading ? 'Verifying...' : 'Verify recovery code'}
            </button>
          </form>
        ) : (
          <form className="space-y-5" onSubmit={handleVerifyTotp}>
            <div>
              <AnimatedOTP
                status={status}
                onChange={(val) => {
                  setOtp(val);
                  if (status === 'error') setStatus('idle');
                  if (otpError) setOtpError('');
                }}
                onClear={() => setOtp('')}
              />
              <FormError error={otpError} className="justify-center mt-2" />
            </div>

            {isTotpFlow && (
              <label className="flex items-center justify-center gap-2 text-xs sm:text-sm text-gray-600 dark:text-gray-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={trustDevice}
                  onChange={(e) => setTrustDevice(e.target.checked)}
                  className="rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                />
                <span>Trust this device for 30 days</span>
              </label>
            )}

            <AnimatePresence mode="wait">
              {status === 'success' ? (
                <motion.div
                  key="success"
                  initial={{ scale: 0.9, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  className="w-full flex justify-center py-3.5 px-4 rounded-xl text-sm font-bold text-white bg-emerald-500 shadow-lg"
                >
                  <CheckCircle className="w-5 h-5 mr-2" />
                  Verified! Redirecting...
                </motion.div>
              ) : (
                <motion.button
                  key="submit"
                  type="submit"
                  disabled={isLoading || otp.length !== 6}
                  whileHover={otp.length === 6 ? { scale: 1.01 } : {}}
                  whileTap={otp.length === 6 ? { scale: 0.99 } : {}}
                  className={`w-full flex justify-center py-3.5 px-4 rounded-xl text-sm font-bold text-white shadow-lg transition-all ${
                    isLoading || otp.length !== 6
                      ? 'bg-gray-300 dark:bg-gray-700 cursor-not-allowed text-gray-500 dark:text-gray-400'
                      : 'bg-gradient-to-r from-primary-600 to-alumni-600 hover:from-primary-500 hover:to-alumni-500'
                  }`}
                >
                  {isLoading ? 'Verifying...' : 'Verify and continue'}
                </motion.button>
              )}
            </AnimatePresence>
          </form>
        )}

        <div className="flex flex-col space-y-2.5 text-center text-sm border-t border-gray-200/70 dark:border-gray-800 pt-5">
          {isTotpFlow ? (
            <>
              <button
                type="button"
                disabled={isLoading || status === 'success'}
                onClick={() => {
                  setOtpError('');
                  setStatus('idle');
                  setMode(mode === 'recovery' ? 'totp' : 'recovery');
                }}
                className="font-semibold text-primary-600 hover:text-primary-500 dark:text-primary-400 disabled:opacity-50"
              >
                {mode === 'recovery' ? 'Use authenticator app code instead' : 'Use a recovery code'}
              </button>
              <Link
                to="/account-recovery"
                className="text-xs font-medium text-gray-500 hover:text-gray-700 dark:text-gray-400"
              >
                Lost both your authenticator app and recovery codes?
              </Link>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => handleSendLegacyOtp(mode)}
                disabled={isLoading || status === 'success'}
                className="font-semibold text-primary-600 hover:text-primary-500 dark:text-primary-400 disabled:opacity-50"
              >
                Didn&apos;t receive the code? Resend
              </button>
              {availableMethods.length > 1 && (
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => setMode('choose')}
                  className="font-medium text-gray-500 hover:text-gray-700 dark:text-gray-400"
                >
                  Try another way
                </button>
              )}
            </>
          )}

          <Link to="/login" className="inline-flex items-center justify-center gap-1.5 font-medium text-gray-500 hover:text-gray-700 dark:text-gray-400 pt-1">
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to login
          </Link>
        </div>
      </motion.div>
    </div>
  );
};

export default Verify2FA;
