import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  ShieldOff,
  KeyRound,
  Laptop,
  History,
  LogOut,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  X
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../utils/api';
import { useAuth } from '../../contexts/AuthContext';
import notify from '../../utils/notify';
import MfaEnrollmentWizard from '../auth/MfaEnrollmentWizard';
import MfaRecoveryCodesDisplay from '../auth/MfaRecoveryCodesDisplay';

const formatDate = (dateStr) => {
  if (!dateStr) return '—';
  try {
    return new Date(dateStr).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short'
    });
  } catch {
    return String(dateStr);
  }
};

const EVENT_LABELS = {
  LOGIN_SUCCESS: 'Successful login',
  LOGIN_FAILED: 'Failed login attempt',
  MFA_CHALLENGE_CREATED: 'Two-step challenge issued',
  OAUTH_MFA_REQUIRED: 'OAuth two-step challenge issued',
  MFA_VERIFIED: 'Two-step code verified',
  MFA_FAILED: 'Failed MFA verification',
  MFA_ENABLED: 'Authenticator app enabled',
  MFA_DISABLED: 'Two-factor authentication disabled',
  MFA_REPLACED: 'Authenticator app replaced',
  MFA_SETUP_FAILED: 'MFA setup attempt failed',
  RECOVERY_CODES_GENERATED: 'Recovery codes generated',
  RECOVERY_CODE_USED: 'Recovery code consumed',
  RECOVERY_CODE_FAILED: 'Invalid recovery code attempt',
  PASSWORD_RESET_REQUESTED: 'Password reset requested',
  PASSWORD_RESET_COMPLETED: 'Password reset completed',
  PASSWORD_CHANGED: 'Password changed',
  TRUSTED_DEVICE_ADDED: 'Trusted device registered',
  TRUSTED_DEVICE_REVOKED: 'Trusted device revoked',
  ALL_TRUSTED_DEVICES_REVOKED: 'All trusted devices revoked',
  SESSION_REVOKED: 'Session signed out',
  ALL_SESSIONS_REVOKED: 'All sessions signed out',
  RECOVERY_REQUESTED: 'Account recovery initiated',
  RECOVERY_EMAIL_VERIFIED: 'Recovery email verified',
  RECOVERY_APPROVED: 'Account recovery approved',
  RECOVERY_DENIED: 'Account recovery denied',
  RECOVERY_COMPLETED: 'Account recovery completed',
  ADMIN_MFA_ENFORCED: 'Admin MFA enforcement triggered'
};

const SecurityMfaCard = () => {
  const { user, setAuthUser, completeSession, logout } = useAuth();
  const navigate = useNavigate();

  const [status, setStatus] = useState(null);
  const [devices, setDevices] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);

  const [activeModal, setActiveModal] = useState(null); // null | 'enroll' | 'replace-auth' | 'replace-scan' | 'disable' | 'regen-auth' | 'regen-show'
  const [replaceSetupData, setReplaceSetupData] = useState(null);
  const [newRecoveryCodes, setNewRecoveryCodes] = useState([]);
  const [reauthCode, setReauthCode] = useState('');
  const [reauthPassword, setReauthPassword] = useState('');
  const [modalError, setModalError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [statusRes, devRes, sessRes, evtRes] = await Promise.all([
        api.get('/mfa/status'),
        api.get('/mfa/trusted-devices'),
        api.get('/mfa/sessions'),
        api.get('/mfa/security-events?limit=20')
      ]);
      setStatus(statusRes.data);
      setDevices(devRes.data?.devices || []);
      setSessions(sessRes.data?.sessions || []);
      setEvents(evtRes.data?.events || []);
    } catch (err) {
      notify.fromError(err, 'Failed to load security settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const closeModal = () => {
    setActiveModal(null);
    setReauthCode('');
    setReauthPassword('');
    setModalError('');
    setReplaceSetupData(null);
  };

  const handleStartReplace = async (e) => {
    e.preventDefault();
    setModalError('');
    setBusy(true);
    try {
      const res = await api.post('/mfa/replace/start', {
        currentCode: reauthCode.trim(),
        password: reauthPassword || undefined
      });
      setReplaceSetupData(res.data);
      setReauthCode('');
      setReauthPassword('');
      setActiveModal('replace-scan');
    } catch (err) {
      setModalError(err.response?.data?.message || 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerateCodes = async (e) => {
    e.preventDefault();
    setModalError('');
    setBusy(true);
    try {
      const res = await api.post('/mfa/recovery-codes/regenerate', {
        code: reauthCode.trim(),
        password: reauthPassword || undefined
      });
      setNewRecoveryCodes(res.data?.recoveryCodes || []);
      setReauthCode('');
      setReauthPassword('');
      setActiveModal('regen-show');
      loadAll();
    } catch (err) {
      setModalError(err.response?.data?.message || 'Could not regenerate recovery codes.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisableMfa = async (e) => {
    e.preventDefault();
    setModalError('');
    setBusy(true);
    try {
      const isRecoveryInput = /[A-Za-z]/.test(reauthCode);
      const res = await api.post('/mfa/disable', {
        code: !isRecoveryInput ? reauthCode.trim() : undefined,
        recoveryCode: isRecoveryInput ? reauthCode.trim() : undefined,
        password: reauthPassword || undefined
      });
      if (res.data?.user && setAuthUser) setAuthUser(res.data.user);
      notify.success('Two-factor authentication disabled.');
      closeModal();
      loadAll();
    } catch (err) {
      setModalError(err.response?.data?.message || 'Could not disable MFA.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeDevice = async (deviceId) => {
    try {
      await api.delete(`/mfa/trusted-devices/${deviceId}`);
      notify.success('Trusted device revoked.');
      loadAll();
    } catch (err) {
      notify.fromError(err, 'Failed to revoke device.');
    }
  };

  const handleRevokeAllDevices = async () => {
    try {
      await api.delete('/mfa/trusted-devices');
      notify.success('All trusted devices revoked.');
      loadAll();
    } catch (err) {
      notify.fromError(err, 'Failed to revoke trusted devices.');
    }
  };

  const handleRevokeSession = async (sessionId, isCurrent) => {
    try {
      await api.delete(`/mfa/sessions/${sessionId}`);
      notify.success('Session signed out.');
      if (isCurrent) {
        await logout();
        navigate('/login');
      } else {
        loadAll();
      }
    } catch (err) {
      notify.fromError(err, 'Failed to revoke session.');
    }
  };

  const handleRevokeAllSessions = async () => {
    try {
      await api.post('/mfa/sessions/revoke-all', { includeTrustedDevices: true });
      notify.success('Signed out from all devices.');
      await logout();
      navigate('/login');
    } catch (err) {
      notify.fromError(err, 'Failed to sign out from all devices.');
    }
  };

  if (loading && !status) {
    return (
      <div className="p-6 rounded-xl bg-gray-50 dark:bg-gray-800/50 border border-gray-200/60 dark:border-gray-700/60 flex items-center gap-3 text-sm text-gray-500">
        <RefreshCw className="w-4 h-4 animate-spin text-primary-500" />
        Loading two-factor authentication & security settings...
      </div>
    );
  }

  const totpEnabled = Boolean(status?.totpEnabled);
  const mandatoryByRole = Boolean(status?.mandatoryByRole || user?.role === 'admin');

  return (
    <div className="space-y-5">
      {/* 1. Authenticator App Status */}
      <div className="p-4 sm:p-5 bg-gray-50 dark:bg-gray-800/50 rounded-xl border border-gray-200/60 dark:border-gray-700/60 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
              totpEnabled
                ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400'
                : 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
            }`}>
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="font-semibold text-gray-900 dark:text-white">
                  Two-Factor Authentication (Authenticator App)
                </h4>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  totpEnabled
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                }`}>
                  {totpEnabled ? 'Enabled' : 'Disabled'}
                </span>
                {mandatoryByRole && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300">
                    Required for Admin
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-1">
                {totpEnabled
                  ? `Protected with RFC 6238 TOTP authenticator app${status?.enrolledAt ? ` • Enrolled ${formatDate(status.enrolledAt)}` : ''}.`
                  : 'Add an extra layer of security with Google Authenticator, Microsoft Authenticator, 2FAS, or any TOTP app.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {!totpEnabled ? (
              <button
                type="button"
                onClick={() => setActiveModal('enroll')}
                className="px-4 py-2 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs sm:text-sm font-bold shadow-sm transition-colors whitespace-nowrap"
              >
                Enable Authenticator App
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setActiveModal('replace-auth')}
                  className="px-3.5 py-2 rounded-xl bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-600 text-xs sm:text-sm font-semibold text-gray-800 dark:text-gray-100 transition-colors"
                >
                  Replace Authenticator
                </button>
                {!mandatoryByRole && (
                  <button
                    type="button"
                    onClick={() => setActiveModal('disable')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-900/20 hover:bg-red-100 dark:hover:bg-red-900/30 text-xs sm:text-sm font-semibold text-red-700 dark:text-red-300 transition-colors"
                  >
                    <ShieldOff className="w-3.5 h-3.5" />
                    Disable
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* 2. Recovery Codes */}
        {totpEnabled && (
          <div className="pt-4 border-t border-gray-200/70 dark:border-gray-700/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <KeyRound className="w-4 h-4 text-primary-500 mt-0.5 flex-shrink-0" />
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-white flex flex-wrap items-center gap-2">
                  Recovery Codes
                  <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                    status?.lowCodesWarning
                      ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                      : 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200'
                  }`}>
                    {status?.remainingRecoveryCodes ?? 0} remaining
                  </span>
                </p>
                {status?.lowCodesWarning ? (
                  <p className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1 mt-0.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Low recovery codes remaining. Regenerate a fresh set soon.
                  </p>
                ) : (
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Single-use backup codes for account access if you lose your authenticator app.
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveModal('regen-auth')}
              className="px-3.5 py-2 rounded-xl bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-600 text-xs font-semibold text-gray-800 dark:text-gray-100 whitespace-nowrap"
            >
              Regenerate Codes
            </button>
          </div>
        )}
      </div>

      {/* 3. Trusted Devices */}
      <div className="p-4 sm:p-5 bg-gray-50 dark:bg-gray-800/50 rounded-xl border border-gray-200/60 dark:border-gray-700/60 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2 text-sm sm:text-base">
              <Laptop className="w-4 h-4 text-primary-500" />
              Trusted Devices (30 days)
            </h4>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Devices allowed to skip the login code. Sensitive changes always require fresh verification.
            </p>
          </div>
          {devices.length > 0 && (
            <button
              type="button"
              onClick={handleRevokeAllDevices}
              className="text-xs font-semibold text-red-600 hover:text-red-700 dark:text-red-400 whitespace-nowrap"
            >
              Revoke all
            </button>
          )}
        </div>

        {devices.length === 0 ? (
          <p className="text-xs text-gray-500 dark:text-gray-400 py-2">No trusted devices remembered.</p>
        ) : (
          <div className="divide-y divide-gray-200 dark:divide-gray-700">
            {devices.map((d) => (
              <div key={d._id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 dark:text-white flex items-center gap-2">
                    <span className="truncate">{d.deviceLabel}</span>
                    {d.isCurrent && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 text-[10px] font-bold">
                        This device
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {d.ipPrefix || 'Unknown network'} • Last used {formatDate(d.lastUsedAt)} • Expires {formatDate(d.expiresAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRevokeDevice(d._id)}
                  className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 flex-shrink-0"
                  aria-label="Revoke trusted device"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 4. Active Sessions */}
      <div className="p-4 sm:p-5 bg-gray-50 dark:bg-gray-800/50 rounded-xl border border-gray-200/60 dark:border-gray-700/60 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2 text-sm sm:text-base">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              Active Sessions
            </h4>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Sign out of devices you no longer recognize.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRevokeAllSessions}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-800/60 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 self-start sm:self-center"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out all devices
          </button>
        </div>

        {sessions.length === 0 ? (
          <p className="text-xs text-gray-500 dark:text-gray-400 py-2">No tracked sessions yet. New logins will appear here.</p>
        ) : (
          <div className="divide-y divide-gray-200 dark:divide-gray-700">
            {sessions.map((s) => (
              <div key={s.sessionId} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 dark:text-white flex items-center gap-2">
                    <span className="truncate">{s.deviceLabel}</span>
                    {s.isCurrent && (
                      <span className="px-1.5 py-0.5 rounded bg-primary-100 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300 text-[10px] font-bold">
                        Current
                      </span>
                    )}
                    {s.mfaVerified && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 text-[10px] font-bold">
                        MFA
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {s.ipPrefix || 'Unknown network'} • Method: {s.authMethod} • Active {formatDate(s.lastActiveAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRevokeSession(s.sessionId, s.isCurrent)}
                  className="text-xs font-semibold text-red-600 hover:underline flex-shrink-0"
                >
                  Sign out
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 5. Security Activity Log */}
      <div className="p-4 sm:p-5 bg-gray-50 dark:bg-gray-800/50 rounded-xl border border-gray-200/60 dark:border-gray-700/60 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2 text-sm sm:text-base">
            <History className="w-4 h-4 text-primary-500" />
            Recent Security Activity
          </h4>
          <button
            type="button"
            onClick={loadAll}
            className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-200/70 dark:hover:bg-gray-700"
            aria-label="Refresh security activity"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {events.length === 0 ? (
          <p className="text-xs text-gray-500 dark:text-gray-400 py-2">No security events recorded yet.</p>
        ) : (
          <div className="divide-y divide-gray-200 dark:divide-gray-700 max-h-72 overflow-y-auto pr-1">
            {events.map((ev) => (
              <div key={ev._id} className="py-2.5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-medium text-gray-900 dark:text-white flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full flex-shrink-0 ${
                      ev.severity === 'critical' ? 'bg-red-500' : ev.severity === 'warning' ? 'bg-amber-500' : 'bg-emerald-500'
                    }`} />
                    <span>{EVENT_LABELS[ev.eventType] || ev.eventType}</span>
                  </p>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 pl-4">
                    {ev.deviceLabel || 'Web'} {ev.ipPrefix ? `• ${ev.ipPrefix}` : ''}
                  </p>
                </div>
                <span className="text-[11px] text-gray-400 whitespace-nowrap">{formatDate(ev.createdAt)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal Overlay */}
      {activeModal && (
        <div className="fixed inset-0 z-[1000] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                {activeModal === 'enroll' && 'Enable Authenticator App'}
                {activeModal === 'replace-auth' && 'Verify Current Authenticator'}
                {activeModal === 'replace-scan' && 'Set Up Replacement Authenticator'}
                {activeModal === 'disable' && 'Disable Two-Factor Authentication'}
                {activeModal === 'regen-auth' && 'Regenerate Recovery Codes'}
                {activeModal === 'regen-show' && 'Your New Recovery Codes'}
              </h3>
              <button type="button" onClick={closeModal} className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Close modal">
                <X className="w-5 h-5" />
              </button>
            </div>

            {activeModal === 'enroll' && (
              <MfaEnrollmentWizard
                mode="enroll"
                onCompleteSession={(payload) => {
                  if (completeSession && payload?.token && payload?.user) {
                    completeSession(payload.user, payload.token);
                  }
                }}
                onSuccess={() => {
                  closeModal();
                  loadAll();
                }}
                onCancel={closeModal}
              />
            )}

            {activeModal === 'replace-scan' && (
              <MfaEnrollmentWizard
                mode="replace"
                initialSetupData={replaceSetupData}
                onSuccess={() => {
                  closeModal();
                  loadAll();
                }}
                onCancel={closeModal}
              />
            )}

            {activeModal === 'regen-show' && (
              <MfaRecoveryCodesDisplay
                codes={newRecoveryCodes}
                email={user?.email || ''}
                onDone={closeModal}
              />
            )}

            {(activeModal === 'replace-auth' || activeModal === 'regen-auth' || activeModal === 'disable') && (
              <form
                onSubmit={
                  activeModal === 'replace-auth'
                    ? handleStartReplace
                    : activeModal === 'regen-auth'
                      ? handleRegenerateCodes
                      : handleDisableMfa
                }
                className="space-y-4"
              >
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  {activeModal === 'disable'
                    ? 'Enter your current password and a 6-digit authenticator code (or recovery code) to turn off MFA.'
                    : 'Confirm your identity with your current 6-digit authenticator code to continue.'}
                </p>

                <div>
                  <label htmlFor="mfa-reauth-code" className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                    {activeModal === 'disable' ? 'Authenticator Code or Recovery Code' : 'Current 6-Digit Authenticator Code'}
                  </label>
                  <input
                    id="mfa-reauth-code"
                    type="text"
                    required
                    value={reauthCode}
                    onChange={(e) => setReauthCode(e.target.value)}
                    placeholder={activeModal === 'disable' ? '123456 or XXXX-XXXX-XXXX' : '123456'}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white font-mono text-sm outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>

                <div>
                  <label htmlFor="mfa-reauth-pwd" className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                    Account Password {activeModal === 'disable' ? '(if set)' : '(optional)'}
                  </label>
                  <input
                    id="mfa-reauth-pwd"
                    type="password"
                    value={reauthPassword}
                    onChange={(e) => setReauthPassword(e.target.value)}
                    placeholder="Enter current password"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>

                {modalError && (
                  <p className="text-xs font-medium text-red-600 dark:text-red-400">{modalError}</p>
                )}

                <div className="flex gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="flex-1 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 text-sm font-semibold text-gray-700 dark:text-gray-200"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy || !reauthCode.trim()}
                    className={`flex-1 py-2.5 rounded-xl text-sm font-bold text-white disabled:opacity-50 ${
                      activeModal === 'disable' ? 'bg-red-600 hover:bg-red-700' : 'bg-primary-600 hover:bg-primary-700'
                    }`}
                  >
                    {busy ? 'Verifying...' : activeModal === 'disable' ? 'Disable MFA' : 'Continue'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default SecurityMfaCard;
