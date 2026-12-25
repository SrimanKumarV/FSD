import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Mail, CheckCircle, RefreshCw, AlertCircle, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import notify from '../../utils/notify';
import { api } from '../../utils/api';
import AnimatedOTP from '../../components/AnimatedOTP';
import { FormError } from '../../components/ui/FormField';
import MfaEnrollmentWizard from '../../components/auth/MfaEnrollmentWizard';

const VerifyEmail = () => {
  const [otp, setOtp] = useState('');
  const [otpError, setOtpError] = useState('');
  const [status, setStatus] = useState('idle'); // 'idle', 'loading', 'success', 'error'
  const [isResending, setIsResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [inviteStep, setInviteStep] = useState('otp'); // 'otp' | 'invite' | 'enroll'
  
  const location = useLocation();
  const navigate = useNavigate();
  const { verifyEmail, completeSession } = useAuth();
  
  const email = location.state?.email || '';

  useEffect(() => {
    if (!email) {
      navigate('/login', { replace: true });
    }
  }, [email, navigate]);

  useEffect(() => {
    let timer;
    if (resendCooldown > 0) {
      timer = setTimeout(() => setResendCooldown((prev) => prev - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  if (!email) {
    return null;
  }

  const handleSkipMfa = () => {
    api.post('/mfa/enroll/dismiss-reminder', { mode: 'snooze' }).catch(() => {});
    navigate('/dashboard', { replace: true });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (status === 'loading' || status === 'success') return;
    setOtpError('');
    if (otp.length < 6) {
      setOtpError('Please enter the 6-digit verification code.');
      return;
    }

    setStatus('loading');
    try {
      const result = await verifyEmail(email, otp);
      if (result && result.success) {
        setStatus('success');
        setTimeout(() => {
          if (result.inviteMfaSetup) {
            setInviteStep('invite');
          } else {
            navigate('/dashboard', { replace: true });
          }
        }, 750);
      } else {
        setStatus('error');
        setOtpError(result?.error || 'Invalid or expired verification code.');
      }
    } catch (error) {
      setStatus('error');
      setOtpError('Verification failed. Please try again.');
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0 || isResending) return;
    
    setIsResending(true);
    try {
      const response = await api.post('/auth/resend-verification', { email });
      if (response.data.success) {
        notify.success('A new verification code has been sent to your email.');
        setResendCooldown(60);
      }
    } catch (error) {
      notify.fromError(error, 'Failed to resend verification code.');
    } finally {
      setIsResending(false);
    }
  };

  const isFull = otp.length === 6;

  if (inviteStep === 'invite' || inviteStep === 'enroll') {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8 relative overflow-hidden">
        <div className="max-w-lg w-full relative z-10 glass-card bg-white/90 dark:bg-gray-900/90 py-8 px-6 sm:px-8 shadow-2xl rounded-3xl border border-gray-200/70 dark:border-gray-700/70 space-y-6">
          <div className="text-center">
            <div className="mx-auto w-14 h-14 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center mb-4">
              <ShieldCheck className="w-8 h-8" />
            </div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
              Secure your Alumnex Connect account
            </h1>
            <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
              Add an extra layer of protection using an authenticator app.
            </p>
          </div>

          {inviteStep === 'invite' ? (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setInviteStep('enroll')}
                className="w-full py-3 px-4 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-sm font-bold shadow-sm transition-colors"
              >
                Set up authenticator now
              </button>
              <button
                type="button"
                onClick={handleSkipMfa}
                className="w-full py-3 px-4 rounded-xl border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 text-sm font-semibold transition-colors"
              >
                Remind me later
              </button>
              <p className="text-[11px] text-center text-gray-500 dark:text-gray-400 pt-1">
                Optional — you can always enable or manage MFA later in Settings → Security.
              </p>
            </div>
          ) : (
            <MfaEnrollmentWizard
              mode="enroll"
              onCompleteSession={(payload) => {
                if (completeSession && payload?.token && payload?.user) {
                  completeSession(payload.user, payload.token);
                }
              }}
              onSuccess={() => navigate('/dashboard', { replace: true })}
              onCancel={handleSkipMfa}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8 relative overflow-hidden transition-colors duration-300">
      <div className="absolute top-[-10%] left-[-10%] w-96 h-96 bg-primary-400/20 dark:bg-primary-500/10 rounded-full blur-3xl animate-pulse"></div>
      <div className="absolute bottom-[-10%] right-[-10%] w-96 h-96 bg-alumni-400/20 dark:bg-alumni-500/10 rounded-full blur-3xl animate-pulse delay-700"></div>
      
      <div className="max-w-md w-full space-y-8 relative z-10">
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center"
        >
          <div className="mx-auto w-16 h-16 bg-primary-100 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400 rounded-full flex items-center justify-center mb-6 shadow-inner border border-primary-200 dark:border-primary-800">
            <Mail className="w-8 h-8" />
          </div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">
            Verify your email
          </h1>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            We've sent a 6-digit verification code to <br />
            <strong className="text-gray-900 dark:text-white">{email}</strong>
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="glass-card bg-white/80 dark:bg-gray-900/80 py-8 px-6 sm:px-8 shadow-2xl rounded-3xl border border-gray-100 dark:border-gray-800 backdrop-blur-xl"
        >
          <form className="space-y-8" onSubmit={handleSubmit}>
            <div>
              <div className="flex justify-between items-center mb-3">
                <span id="verify-email-otp-label" className="block text-sm font-semibold text-gray-700 dark:text-gray-300">
                  Verification Code
                </span>
                <AnimatePresence>
                  {status === 'error' && (
                    <motion.span 
                      initial={{ opacity: 0, x: -10 }} 
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0 }}
                      className="text-xs font-bold text-red-500 flex items-center gap-1"
                    >
                      <AlertCircle className="w-3 h-3" /> Wrong Code
                    </motion.span>
                  )}
                </AnimatePresence>
              </div>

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

            <div className="relative">
              <AnimatePresence mode="wait">
                {status === 'success' ? (
                  <motion.div
                    key="success"
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className="w-full flex justify-center py-3.5 px-4 rounded-xl text-sm font-bold text-white bg-emerald-500 shadow-lg shadow-emerald-500/30"
                  >
                    <CheckCircle className="w-5 h-5 mr-2" />
                    Verified Successfully!
                  </motion.div>
                ) : (
                  <motion.button
                    key="submit"
                    type="submit"
                    disabled={status === 'loading' || !isFull}
                    whileHover={isFull ? { scale: 1.02 } : {}}
                    whileTap={isFull ? { scale: 0.98 } : {}}
                    className={`w-full flex justify-center py-3.5 px-4 rounded-xl text-sm font-bold text-white shadow-lg transition-all duration-300 ${
                      status === 'loading' || !isFull
                        ? 'bg-gray-300 dark:bg-gray-700 cursor-not-allowed text-gray-500 dark:text-gray-400'
                        : 'bg-gradient-to-r from-primary-600 to-alumni-600 hover:from-primary-500 hover:to-alumni-500 shadow-primary-500/25'
                    }`}
                  >
                    {status === 'loading' ? (
                      <div className="flex items-center">
                        <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> Verifying...
                      </div>
                    ) : (
                      'Verify & Continue'
                    )}
                  </motion.button>
                )}
              </AnimatePresence>
            </div>
          </form>
          
          <div className="mt-8 pt-6 border-t border-gray-100 dark:border-gray-800 flex flex-col items-center space-y-4">
            <p className="text-sm text-gray-500 dark:text-gray-400 font-medium">Didn't receive the code?</p>
            
            <button
              type="button"
              onClick={handleResend}
              disabled={isResending || resendCooldown > 0 || status === 'success'}
              className={`inline-flex items-center justify-center px-6 py-2.5 rounded-full text-sm font-bold transition-all duration-300 ${
                isResending || resendCooldown > 0 || status === 'success'
                  ? 'bg-gray-100 dark:bg-gray-800 text-gray-400 cursor-not-allowed border border-gray-200 dark:border-gray-700'
                  : 'bg-primary-50 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400 hover:bg-primary-100 dark:hover:bg-primary-900/50 border border-primary-200 dark:border-primary-800'
              }`}
            >
              {resendCooldown > 0 ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-orange-400 animate-pulse mr-2" />
                  Resend available in <span className="w-6 text-center tabular-nums font-black ml-1">{resendCooldown}s</span>
                </>
              ) : isResending ? (
                <>
                  <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> Sending...
                </>
              ) : (
                'Resend Verification Code'
              )}
            </button>
            
            <Link to="/login" className="text-sm font-bold text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition-colors mt-2">
              Back to Login
            </Link>
          </div>
        </motion.div>
      </div>
    </div>
  );
};

export default VerifyEmail;

