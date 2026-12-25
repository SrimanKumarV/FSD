import React, { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ShieldAlert, Mail, CheckCircle2, ArrowLeft, Clock } from 'lucide-react';
import { api } from '../../utils/api';
import toast from 'react-hot-toast';
import AnimatedOTP from '../../components/AnimatedOTP';
import { FormError } from '../../components/ui/FormField';

const AccountRecovery = () => {
  const [searchParams] = useSearchParams();
  const initialStep = searchParams.get('step') === 'complete' && searchParams.get('token')
    ? 'complete'
    : 'initiate';

  const [step, setStep] = useState(initialStep); // 'initiate' | 'verify' | 'pending_review' | 'complete' | 'done'
  const [email, setEmail] = useState('');
  const [reason, setReason] = useState('');
  const [otp, setOtp] = useState('');
  const [additionalNote, setAdditionalNote] = useState('');
  const [completionToken, setCompletionToken] = useState(searchParams.get('token') || '');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [resultMessage, setResultMessage] = useState('');

  useEffect(() => {
    const tokenParam = searchParams.get('token');
    if (searchParams.get('step') === 'complete' && tokenParam) {
      setCompletionToken(tokenParam);
      setStep('complete');
    }
  }, [searchParams]);

  const handleInitiate = async (e) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      const res = await api.post('/mfa/recovery/initiate', { email, reason });
      toast.success(res.data?.message || 'If an account matches, a verification code has been sent.');
      setStep('verify');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not start account recovery.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyEmail = async (e) => {
    e.preventDefault();
    setError('');
    if (otp.length !== 6) {
      setError('Please enter the 6-digit verification code sent to your email.');
      return;
    }
    setIsLoading(true);
    try {
      const res = await api.post('/mfa/recovery/verify-email', {
        email,
        otp,
        additionalVerificationNote: additionalNote
      });
      setResultMessage(res.data?.message || 'Your recovery request is queued for security review.');
      setStep('pending_review');
    } catch (err) {
      setError(err.response?.data?.message || 'Invalid or expired verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleComplete = async (e) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      const res = await api.post('/mfa/recovery/complete', { token: completionToken });
      setResultMessage(res.data?.message || 'Account recovery completed.');
      setStep('done');
    } catch (err) {
      setError(err.response?.data?.message || 'Invalid or expired recovery completion token.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-md w-full space-y-6 glass-card bg-white/90 dark:bg-gray-900/90 p-7 sm:p-9 shadow-2xl rounded-3xl border border-gray-200/70 dark:border-gray-700/70"
      >
        <div className="text-center">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 flex items-center justify-center mb-4">
            {step === 'done' ? <CheckCircle2 className="w-8 h-8 text-emerald-500" /> : step === 'pending_review' ? <Clock className="w-8 h-8" /> : <ShieldAlert className="w-8 h-8" />}
          </div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
            MFA Account Recovery
          </h1>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
            {step === 'initiate' && 'Lost both your authenticator app and recovery codes? Start a secure identity review.'}
            {step === 'verify' && 'Verify ownership of your registered email address to submit your recovery request.'}
            {step === 'pending_review' && 'Your request has been submitted for manual security review.'}
            {step === 'complete' && 'Finalize your approved account recovery and sign out old sessions.'}
            {step === 'done' && 'Your account recovery is complete.'}
          </p>
        </div>

        {step === 'initiate' && (
          <form onSubmit={handleInitiate} className="space-y-4">
            <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800/60 text-xs text-blue-900 dark:text-blue-200">
              For your security, email verification alone does <strong>not</strong> disable MFA. Verified requests require approval from the Alumnex Connect security team.
            </div>
            <div>
              <label htmlFor="rec-email" className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                Registered Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="rec-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>
            </div>
            <div>
              <label htmlFor="rec-reason" className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                What happened? (optional)
              </label>
              <textarea
                id="rec-reason"
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Lost phone and no backup codes saved..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>
            <FormError error={error} />
            <button
              type="submit"
              disabled={isLoading || !email}
              className="w-full py-3 rounded-xl bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-bold transition-colors"
            >
              {isLoading ? 'Submitting...' : 'Send Email Verification Code'}
            </button>
          </form>
        )}

        {step === 'verify' && (
          <form onSubmit={handleVerifyEmail} className="space-y-4">
            <AnimatedOTP status="idle" onChange={(v) => setOtp(v)} onClear={() => setOtp('')} />
            <div>
              <label htmlFor="rec-note" className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                Additional identity verification note (department, graduation year, or recent activity)
              </label>
              <textarea
                id="rec-note"
                rows={2}
                maxLength={500}
                value={additionalNote}
                onChange={(e) => setAdditionalNote(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>
            <FormError error={error} />
            <button
              type="submit"
              disabled={isLoading || otp.length !== 6}
              className="w-full py-3 rounded-xl bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-bold transition-colors"
            >
              {isLoading ? 'Verifying...' : 'Submit for Security Review'}
            </button>
          </form>
        )}

        {step === 'pending_review' && (
          <div className="space-y-4 text-center">
            <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed">{resultMessage}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              You will receive an email at <strong>{email}</strong> once our security team completes the review. Your MFA protection remains active in the meantime.
            </p>
          </div>
        )}

        {step === 'complete' && (
          <form onSubmit={handleComplete} className="space-y-4">
            <p className="text-xs text-gray-600 dark:text-gray-400">
              Completing recovery will clear your old authenticator configuration, revoke all active sessions and trusted devices, and let you re-enroll fresh MFA.
            </p>
            <FormError error={error} />
            <button
              type="submit"
              disabled={isLoading || !completionToken}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold transition-colors"
            >
              {isLoading ? 'Finalizing...' : 'Complete Recovery & Revoke Old Sessions'}
            </button>
          </form>
        )}

        {step === 'done' && (
          <div className="space-y-4 text-center">
            <p className="text-sm text-gray-700 dark:text-gray-300">{resultMessage}</p>
            <Link
              to="/login"
              className="inline-flex w-full justify-center py-3 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-sm font-bold"
            >
              Go to Login
            </Link>
          </div>
        )}

        <div className="pt-3 border-t border-gray-200 dark:border-gray-700 text-center">
          <Link to="/login" className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-gray-700 dark:text-gray-400">
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to login
          </Link>
        </div>
      </motion.div>
    </div>
  );
};

export default AccountRecovery;
