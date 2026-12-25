import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, X, ArrowRight } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../utils/api';

const STORAGE_KEY = 'alumnex_mfa_reminder_snoozed_until';

const MfaSecurityReminderBanner = () => {
  const { user } = useAuth();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!user?._id) return;
    if (user?.mfa?.enabled || user?.twoFactorEnabled) {
      setVisible(false);
      return;
    }
    if (user?.mfa?.setupReminderDismissedAt) {
      setVisible(false);
      return;
    }
    if (user?.mfa?.setupReminderSnoozedUntil && new Date(user.mfa.setupReminderSnoozedUntil).getTime() > Date.now()) {
      setVisible(false);
      return;
    }
    try {
      const localSnooze = Number(localStorage.getItem(`${STORAGE_KEY}_${user._id}`) || 0);
      if (localSnooze > Date.now()) {
        setVisible(false);
        return;
      }
    } catch { /* ignore */ }
    setVisible(true);
  }, [user]);

  const handleDismiss = async () => {
    setVisible(false);
    try {
      localStorage.setItem(`${STORAGE_KEY}_${user._id}`, String(Date.now() + 14 * 24 * 60 * 60 * 1000));
    } catch { /* ignore */ }
    api.post('/mfa/enroll/dismiss-reminder', { mode: 'snooze' }).catch(() => {});
  };

  if (!visible) return null;

  return (
    <div className="mb-5 p-4 rounded-2xl border border-primary-200/80 dark:border-primary-800/60 bg-primary-50/70 dark:bg-primary-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-primary-600 text-white flex items-center justify-center flex-shrink-0">
          <ShieldCheck className="w-5 h-5" />
        </div>
        <div>
          <p className="text-sm font-semibold text-gray-900 dark:text-white">
            Protect your account with an authenticator app
          </p>
          <p className="text-xs text-gray-600 dark:text-gray-400 mt-0.5">
            Add optional two-factor authentication (TOTP) in under a minute for stronger security.
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 self-end sm:self-center flex-shrink-0">
        <Link
          to="/settings?tab=security"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold transition-colors whitespace-nowrap"
        >
          Enable MFA
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Remind me later"
          className="p-2 rounded-xl text-gray-500 hover:text-gray-700 hover:bg-white/60 dark:hover:bg-gray-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

export default MfaSecurityReminderBanner;
