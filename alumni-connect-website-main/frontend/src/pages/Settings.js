import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { 
  Trash2, 
  ShieldAlert, 
  Globe, 
  Sparkles,
  Info,
  Smartphone,
  CheckCircle2,
  RefreshCw,
  Download,
  Lock,
  Palette,
  Code2,
  Calendar,
  Bell,
  Ban,
  ChevronRight
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useProfile } from '../contexts/ProfileContext';
import { useTheme } from '../contexts/ThemeContext';
import { api } from '../utils/api';
import notify from '../utils/notify';
import { FormError } from '../components/ui/FormField';
import { useNavigate } from 'react-router-dom';
import DevProfileSettings from '../components/profile/DevProfileSettings';
import AnimatedOTP from '../components/AnimatedOTP';
import { isAndroidApp, checkForUpdate, getCurrentAppInfo } from '../services/updateService';
import GoogleCalendarSettingsCard from '../components/settings/GoogleCalendarSettingsCard';
import NotificationSettingsCard from '../components/settings/NotificationSettingsCard';
import BlockedUsersCard from '../components/settings/BlockedUsersCard';

const Settings = () => {
  const { user, logout } = useAuth();
  const { updateProfile: updateUser } = useProfile();
  const { theme, changeTheme } = useTheme();
  const navigate = useNavigate();

  // Stitch under-development modal
  const [stitchModalOpen, setStitchModalOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState('appearance');
  const [isUpdatingPrivacy, setIsUpdatingPrivacy] = useState(false);

  const handleToggleAccountPrivacy = async (nextPrivate) => {
    if (isUpdatingPrivacy) return;
    setIsUpdatingPrivacy(true);
    try {
      await updateUser({ isPrivate: Boolean(nextPrivate) });
      notify.success(
        nextPrivate
          ? 'Account set to Private. Only followers can see your posts and details.'
          : 'Account set to Public.'
      );
    } catch (err) {
      notify.fromError(err, 'Failed to update account privacy');
    } finally {
      setIsUpdatingPrivacy(false);
    }
  };

  // App Version & Update settings
  const [appInfo, setAppInfo] = useState({ versionName: '1.0.0', versionCode: 1, platform: 'Android App', isNative: true });
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateStatus, setUpdateStatus] = useState(null);
  const [availableRelease, setAvailableRelease] = useState(null);
  const [lastCheckedTime, setLastCheckedTime] = useState(() => {
    const saved = localStorage.getItem('alumnex_last_update_check_timestamp');
    if (saved) {
      return new Date(parseInt(saved, 10)).toLocaleString('en-US', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    return null;
  });

  // Field-level & modal validation errors (general confirmations use top-right toasts)
  const [phoneError, setPhoneError] = useState('');
  const [phoneModalError, setPhoneModalError] = useState('');
  const [securityModalError, setSecurityModalError] = useState('');
  const [deleteModalError, setDeleteModalError] = useState('');

  useEffect(() => {
    getCurrentAppInfo().then(info => setAppInfo(info));
  }, []);

  const handleManualCheckUpdates = async () => {
    if (!isAndroidApp() || isCheckingUpdate) {
      return;
    }
    setIsCheckingUpdate(true);
    try {
      const res = await checkForUpdate(true);
      const nowStr = new Date().toLocaleString('en-US', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      setLastCheckedTime(nowStr);

      if (res?.hasUpdate && res.latestRelease) {
        setUpdateStatus('update-available');
        setAvailableRelease(res.latestRelease);
        notify.info(`Update available: v${res.latestRelease.versionName}`);
        window.dispatchEvent(new CustomEvent('alumnex_open_update_modal', { detail: res }));
      } else if (res?.error) {
        notify.error(res.error);
      } else {
        setUpdateStatus('up-to-date');
        notify.success(`You're using the latest version (v${appInfo.versionName}).`);
      }
    } catch (err) {
      notify.fromError(err, 'Failed to check for updates.');
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  // Phone settings
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [isUpdatingPhone, setIsUpdatingPhone] = useState(false);
  const [showPhoneModal, setShowPhoneModal] = useState(false);
  const [phoneOtp, setPhoneOtp] = useState('');
  const [phoneOtpStatus, setPhoneOtpStatus] = useState('idle');
  const [isVerifyingPhone, setIsVerifyingPhone] = useState(false);

  // Initialize phone number if it exists
  React.useEffect(() => {
    if (user?.phoneNumber) {
      if (user.phoneNumber.startsWith('+')) {
        const spaceIdx = user.phoneNumber.indexOf(' ');
        if (spaceIdx > -1) {
          setCountryCode(user.phoneNumber.substring(0, spaceIdx));
          setPhoneNumber(user.phoneNumber.substring(spaceIdx + 1));
        } else {
          // Fallback if no space
          setPhoneNumber(user.phoneNumber);
        }
      } else {
        setPhoneNumber(user.phoneNumber);
      }
    }
  }, [user]);

  const handleUpdatePhone = async () => {
    setPhoneError('');
    setPhoneModalError('');
    // Strict validation
    if (!phoneNumber || phoneNumber.length < 7 || phoneNumber.length > 15) {
      setPhoneError('Please enter a valid phone number (7-15 digits).');
      return;
    }

    const fullPhone = `${countryCode} ${phoneNumber}`;
    try {
      setIsUpdatingPhone(true);
      await updateUser({ phoneNumber: fullPhone });
      const res = await api.post('/users/profile/phone/send-otp');
      notify.success(res.data.message || 'Verification code sent to your phone.');
      setShowPhoneModal(true);
    } catch (err) {
      notify.fromError(err, 'Failed to update phone number.');
    } finally {
      setIsUpdatingPhone(false);
    }
  };

  const handleVerifyPhone = async () => {
    setPhoneModalError('');
    if (!phoneOtp || phoneOtp.length !== 6) {
      setPhoneModalError('Please enter the 6-digit verification code.');
      return;
    }
    try {
      setIsVerifyingPhone(true);
      setPhoneOtpStatus('loading');
      const res = await api.post('/users/profile/phone/verify-otp', { otp: phoneOtp });
      const verifiedMsg = res.data.message || 'Phone number verified.';
      notify.success(verifiedMsg);
      setPhoneOtpStatus('success');
      setTimeout(() => {
        setShowPhoneModal(false);
        setPhoneOtp('');
        updateUser({ smsNotifications: true });
        setPhoneOtpStatus('idle');
      }, 1000);
    } catch (err) {
      setPhoneOtpStatus('error');
      setPhoneModalError(err.response?.data?.message || 'Verification failed. Please check the code.');
    } finally {
      setIsVerifyingPhone(false);
    }
  };

  const handleToggleSms = async () => {
    if (!user?.phoneVerified) {
      setPhoneError('Verify your phone number before enabling SMS notifications.');
      notify.warning('Please verify your phone number first.');
      return;
    }
    try {
      const nextEnabled = !user?.smsNotifications;
      await updateUser({ smsNotifications: nextEnabled });
      notify.success(`SMS notifications ${nextEnabled ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      notify.fromError(err, 'Failed to update SMS preferences.');
    }
  };

  const getCookieLanguage = () => {
    const match = document.cookie.match(/googtrans=\/en\/([a-zA-Z-]+)/);
    return match ? match[1] : 'en';
  };
  const [currentLang, setCurrentLang] = useState(getCookieLanguage());
  const [isSwitchingLanguage, setIsSwitchingLanguage] = useState(false);

  const handleLanguageChange = (e) => {
    const langCode = e.target.value;
    setCurrentLang(langCode);
    setIsSwitchingLanguage(true);
    
    // Clear existing cookies to prevent conflicts across different domain scopes
    document.cookie = 'googtrans=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;';
    document.cookie = `googtrans=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/; domain=${window.location.hostname};`;
    document.cookie = `googtrans=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/; domain=.${window.location.hostname};`;

    if (langCode !== 'en') {
      // Set new cookie explicitly for stateful behavior
      document.cookie = `googtrans=/en/${langCode}; path=/;`;
      document.cookie = `googtrans=/en/${langCode}; path=/; domain=${window.location.hostname};`;
      document.cookie = `googtrans=/en/${langCode}; path=/; domain=.${window.location.hostname};`;
    }

    // The most robust way to ensure Google Translate picks up the new language
    // and translates the entire DOM instantly is to reload the page.
    setTimeout(() => {
      window.location.reload();
    }, 1200);
  };

  // State for Account Deletion
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteOtp, setDeleteOtp] = useState('');
  const [deleteOtpStatus, setDeleteOtpStatus] = useState('idle');
  const [deletingAccount, setDeletingAccount] = useState(false);

  // State for Password Change
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [recoverySecurityCode, setRecoverySecurityCode] = useState('');
  const [otpVerificationStep, setOtpVerificationStep] = useState('idle');
  const [isOtpVerifiedForPassword, setIsOtpVerifiedForPassword] = useState(false);
  const [isVerifyingResetOtp, setIsVerifyingResetOtp] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [isRequestingOtp, setIsRequestingOtp] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  const requestPasswordOtp = async () => {
    if (isRequestingOtp) return;
    setSecurityModalError('');
    setIsOtpVerifiedForPassword(false);
    setRecoverySecurityCode('');
    setNewPassword('');
    setConfirmNewPassword('');
    setOtpVerificationStep('idle');
    try {
      setIsRequestingOtp(true);
      await api.post('/auth/forgot-password', { email: user.email });
      setShowPasswordModal(true);
      notify.success('Security code sent to your email.');
    } catch (error) {
      notify.fromError(error, 'Failed to send security code.');
    } finally {
      setIsRequestingOtp(false);
    }
  };

  const verifyPasswordResetOtp = async () => {
    if (isVerifyingResetOtp) return;
    setSecurityModalError('');
    if (!recoverySecurityCode || recoverySecurityCode.length !== 6) {
      setSecurityModalError('Please enter the 6-digit security code.');
      return;
    }
    try {
      setIsVerifyingResetOtp(true);
      setOtpVerificationStep('loading');
      await api.post('/auth/verify-reset-otp', {
        email: user.email,
        otp: recoverySecurityCode
      });
      setIsOtpVerifiedForPassword(true);
      setOtpVerificationStep('success');
      notify.success('OTP verified. Enter your new password.');
    } catch (error) {
      setOtpVerificationStep('error');
      setIsOtpVerifiedForPassword(false);
      setSecurityModalError(error.response?.data?.message || 'Invalid or expired OTP.');
    } finally {
      setIsVerifyingResetOtp(false);
    }
  };

  const confirmPasswordChange = async () => {
    if (isChangingPassword) return;
    setSecurityModalError('');
    if (!isOtpVerifiedForPassword) {
      setSecurityModalError('Please verify your 6-digit OTP first.');
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      setSecurityModalError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setSecurityModalError('Passwords do not match. Please re-enter carefully.');
      return;
    }

    try {
      setIsChangingPassword(true);
      await api.post('/auth/reset-password', {
        email: user.email,
        otp: recoverySecurityCode,
        newPassword,
        confirmPassword: confirmNewPassword
      });
      notify.success('Password updated successfully.');
      setTimeout(() => {
        setShowPasswordModal(false);
        setRecoverySecurityCode('');
        setNewPassword('');
        setConfirmNewPassword('');
        setIsOtpVerifiedForPassword(false);
        setOtpVerificationStep('idle');
      }, 900);
    } catch (error) {
      setSecurityModalError(error.response?.data?.message || 'Failed to change password.');
    } finally {
      setIsChangingPassword(false);
    }
  };

  const requestDeleteAccount = async () => {
    if (deletingAccount) return;
    setDeleteModalError('');
    try {
      setDeletingAccount(true);
      await api.post('/users/delete-request');
      setShowDeleteModal(true);
      notify.info('Confirmation code sent to your email.');
    } catch (error) {
      notify.fromError(error, 'Failed to send verification code.');
    } finally {
      setDeletingAccount(false);
    }
  };

  const confirmDeleteAccount = async () => {
    if (deletingAccount) return;
    setDeleteModalError('');
    if (!deleteOtp || deleteOtp.length !== 6) {
      setDeleteModalError('Please enter the 6-digit confirmation code.');
      return;
    }
    try {
      setDeletingAccount(true);
      setDeleteOtpStatus('loading');
      await api.delete('/users/me', { data: { otp: deleteOtp } });
      notify.success('Account deleted.');
      setDeleteOtpStatus('success');
      setTimeout(() => {
        setShowDeleteModal(false);
        logout();
        navigate('/');
      }, 1000);
    } catch (error) {
      setDeleteOtpStatus('error');
      setDeleteModalError(error.response?.data?.message || 'Failed to delete account.');
      setDeletingAccount(false);
    }
  };

  return (
    <>
      {isSwitchingLanguage && (
        <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-white/80 dark:bg-slate-900/80 backdrop-blur-sm">
          <div className="animate-spin rounded-full h-16 w-16 border-t-4 border-b-4 border-indigo-600 mb-4"></div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Applying Language Preferences...</h2>
          <p className="text-slate-500 mt-2 font-medium">Please wait while we seamlessly translate the interface.</p>
        </div>
      )}
      <div className="max-w-6xl mx-auto space-y-6 px-4 sm:px-6 lg:px-8 w-full">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-card rounded-2xl overflow-hidden"
      >
        <div className="p-5 sm:p-6 border-b border-gray-200/50 dark:border-gray-700/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-white flex items-center">
              Settings & Preferences
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-0.5">
              Select a category below to manage your account, privacy, integrations, and app preferences.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] min-h-[540px]">
          {/* Categorized Navigation Rail */}
          <aside className="border-b md:border-b-0 md:border-r border-gray-200/50 dark:border-gray-700/50 bg-gray-50/60 dark:bg-gray-900/30 p-3 sm:p-4">
            <nav aria-label="Settings Categories" className="flex md:flex-col gap-1.5 overflow-x-auto md:overflow-x-visible pb-1 md:pb-0 hide-scrollbar">
              {[
                { id: 'appearance', label: 'Appearance & Language', icon: Palette },
                { id: 'privacy', label: 'Account Privacy', icon: Lock },
                { id: 'devpulse', label: 'DevPulse', icon: Code2 },
                { id: 'notifications', label: 'Notifications', icon: Bell },
                { id: 'calendar', label: 'Calendar & Sync', icon: Calendar },
                { id: 'security', label: 'Security & Phone', icon: ShieldAlert },
                { id: 'blocked', label: 'Blocked Accounts', icon: Ban },
                { id: 'about', label: 'App & Updates', icon: Smartphone },
                { id: 'danger', label: 'Danger Zone', icon: Trash2, danger: true },
              ].map((cat) => {
                const Icon = cat.icon;
                const isActive = activeCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategory(cat.id)}
                    className={`flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap flex-shrink-0 transition-all text-left ${
                      isActive
                        ? cat.danger
                          ? 'bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800/60 shadow-sm'
                          : 'bg-white dark:bg-gray-800 text-primary-600 dark:text-primary-400 border border-gray-200/80 dark:border-gray-700 shadow-sm'
                        : cat.danger
                          ? 'text-red-600 dark:text-red-400 hover:bg-red-50/70 dark:hover:bg-red-900/20'
                          : 'text-gray-600 dark:text-gray-300 hover:bg-white/70 dark:hover:bg-gray-800/50'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 flex-shrink-0" />
                      <span>{cat.label}</span>
                    </span>
                    <ChevronRight className={`w-4 h-4 hidden md:block transition-transform ${isActive ? 'opacity-100 translate-x-0.5' : 'opacity-40'}`} />
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Active Category Content Panel */}
          <div className="p-5 sm:p-6 space-y-6">
          {/* Appearance */}
          {activeCategory === 'appearance' && (
          <div>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Appearance</h3>
            <div className="p-4 bg-gray-50 dark:bg-gray-800/50 rounded-xl border border-gray-200/50 dark:border-gray-700/50">
              <div className="mb-4">
                <p className="font-medium text-gray-900 dark:text-white">Theme Preference</p>
                <p className="text-sm text-gray-500 dark:text-gray-400">Choose a style that suits you best.</p>
              </div>
              
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full">
                {/* Default Light */}
                <button
                  onClick={() => changeTheme('designcode-light')}
                  className={`p-3 rounded-xl border flex flex-col items-center justify-center space-y-2 transition-all relative ${theme === 'designcode-light' ? 'border-[#7B61FF] bg-purple-50 dark:bg-purple-900/20 ring-2 ring-[#7B61FF]/30' : 'border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700'}`}
                >
                  <div className="w-6 h-6 rounded-full shadow-sm" style={{background: 'linear-gradient(135deg, #7B61FF, #C9E4FF)'}}></div>
                  <span className="text-xs font-medium text-gray-900 dark:text-white text-center">Default Light</span>
                  <span className="absolute -top-1.5 -right-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-[#7B61FF] text-white">★</span>
                </button>
                {/* Default Dark */}
                <button
                  onClick={() => changeTheme('designcode-dark')}
                  className={`p-3 rounded-xl border flex flex-col items-center justify-center space-y-2 transition-all relative ${theme === 'designcode-dark' ? 'border-[#7B61FF] bg-purple-900/20 ring-2 ring-[#7B61FF]/30' : 'border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700'}`}
                >
                  <div className="w-6 h-6 rounded-full shadow-sm" style={{background: 'linear-gradient(135deg, #2D1B69, #7B61FF)'}}></div>
                  <span className="text-xs font-medium text-gray-900 dark:text-white text-center">Default Dark</span>
                  <span className="absolute -top-1.5 -right-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-[#7B61FF] text-white">★</span>
                </button>
                {/* Stitch */}
                <button
                  onClick={() => setStitchModalOpen(true)}
                  className={`p-3 rounded-xl border flex flex-col items-center justify-center space-y-2 transition-all relative group ${theme === 'stitch' ? 'border-amber-500 bg-amber-50 dark:bg-amber-900/20' : 'border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700'}`}
                >
                  <div className="w-6 h-6 rounded-full shadow-sm flex items-center justify-center" style={{background: 'linear-gradient(135deg, #F59E0B, #EC4899, #8B5CF6)'}}>
                    <Sparkles className="w-3.5 h-3.5 text-white" />
                  </div>
                  <span className="text-xs font-medium text-gray-900 dark:text-white text-center">Stitch</span>
                  <span className="absolute -top-1.5 -right-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full text-white" style={{background:'linear-gradient(135deg,#f59e0b,#ec4899)'}}>SOON</span>
                </button>
              </div>
            </div>

            {/* Language Switcher */}
            <div className="mt-4 flex flex-col md:flex-row md:items-center justify-between p-4 bg-gray-50 dark:bg-gray-800/50 rounded-xl border border-gray-200/50 dark:border-gray-700/50">
              <div className="mb-4 md:mb-0">
                <p translate="no" className="notranslate font-medium text-gray-900 dark:text-white flex items-center gap-2">
                  <Globe className="w-4 h-4 text-primary-500" />
                  Language
                </p>
                <p className="text-sm text-gray-500 dark:text-gray-400">Instantly translate the entire platform.</p>
              </div>
              <select
                aria-label="Language"
                translate="no"
                value={currentLang}
                onChange={handleLanguageChange}
                className="notranslate px-4 py-2.5 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-transparent text-gray-900 dark:text-white font-medium outline-none transition-all shadow-sm cursor-pointer min-w-[200px]"
              >
                <optgroup label="Global Languages" translate="no" className="notranslate">
                  <option value="en">English (Default)</option>
                  <option value="es">Español (Spanish)</option>
                  <option value="fr">Français (French)</option>
                  <option value="de">Deutsch (German)</option>
                  <option value="zh-CN">中文 (Chinese Simplified)</option>
                  <option value="ja">日本語 (Japanese)</option>
                  <option value="ar">العربية (Arabic)</option>
                  <option value="ru">Русский (Russian)</option>
                  <option value="pt">Português (Portuguese)</option>
                  <option value="it">Italiano (Italian)</option>
                  <option value="ko">한국어 (Korean)</option>
                </optgroup>
                <optgroup label="Indian Regional Languages" translate="no" className="notranslate">
                  <option value="hi">हिन्दी (Hindi)</option>
                  <option value="bn">বাংলা (Bengali)</option>
                  <option value="te">తెలుగు (Telugu)</option>
                  <option value="mr">मराठी (Marathi)</option>
                  <option value="ta">தமிழ் (Tamil)</option>
                  <option value="ur">اردو (Urdu)</option>
                  <option value="gu">ગુજરાતી (Gujarati)</option>
                  <option value="kn">ಕನ್ನಡ (Kannada)</option>
                  <option value="or">ଓଡ଼ିଆ (Odia)</option>
                  <option value="ml">മലയാളം (Malayalam)</option>
                  <option value="pa">ਪੰਜਾਬੀ (Punjabi)</option>
                  <option value="as">অসমীয়া (Assamese)</option>
                  <option value="mai">मैथिली (Maithili)</option>
                  <option value="sd">सिन्धी (Sindhi)</option>
                  <option value="ne">नेपाली (Nepali)</option>
                  <option value="sa">संस्कृतम् (Sanskrit)</option>
                  <option value="gom">कोंकणी (Konkani)</option>
                  <option value="doi">डोगरी (Dogri)</option>
                  <option value="brx">बड़ो (Bodo)</option>
                  <option value="ks">کأشُر (Kashmiri)</option>
                  <option value="sat">ᱥᱟᱱᱛᱟᱲᱤ (Santali)</option>
                </optgroup>
              </select>
            </div>
          </div>
          )}

          {/* Account Privacy (Public / Private) */}
          {activeCategory === 'privacy' && (
          <div className="space-y-4">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
              <Lock className="w-5 h-5 text-primary-500" />
              Account Privacy
            </h3>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Control who can view your full profile, projects, DevPulse stats, and follow you. Note: Your posts are always visible to your followers only.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                disabled={isUpdatingPrivacy}
                onClick={() => handleToggleAccountPrivacy(false)}
                className={`p-4 rounded-xl border text-left transition-all ${
                  !user?.isPrivate
                    ? 'border-primary-500 bg-primary-50/70 dark:bg-primary-900/20 ring-2 ring-primary-500/20'
                    : 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 hover:border-gray-300'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="inline-flex items-center gap-2 font-semibold text-gray-900 dark:text-white">
                    <Globe className="w-4 h-4 text-emerald-500" />
                    Public Account
                  </span>
                  {!user?.isPrivate && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-primary-600 text-white">Active</span>
                  )}
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Anyone on Alumnex Connect can follow you directly and view your About, DevPulse, Projects, and Network. Posts stay followers-only.
                </p>
              </button>

              <button
                type="button"
                disabled={isUpdatingPrivacy}
                onClick={() => handleToggleAccountPrivacy(true)}
                className={`p-4 rounded-xl border text-left transition-all ${
                  user?.isPrivate
                    ? 'border-primary-500 bg-primary-50/70 dark:bg-primary-900/20 ring-2 ring-primary-500/20'
                    : 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 hover:border-gray-300'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="inline-flex items-center gap-2 font-semibold text-gray-900 dark:text-white">
                    <Lock className="w-4 h-4 text-amber-500" />
                    Private Account
                  </span>
                  {user?.isPrivate && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-primary-600 text-white">Active</span>
                  )}
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  New followers must send a request for you to approve. Only approved followers can view your profile details, projects, DevPulse, and posts.
                </p>
              </button>
            </div>
          </div>
          )}

          {/* DevPulse Integrations */}
          {activeCategory === 'devpulse' && (
          <div>
            <DevProfileSettings />
          </div>
          )}

          {/* Security & Authentication */}
          {activeCategory === 'security' && (
          <div>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center">
              <ShieldAlert className="w-5 h-5 mr-2 text-primary-500" />
              Security & Communications
            </h3>
            
            <div className="space-y-4">
              {/* Phone and SMS Notifications */}
              <div className="p-4 bg-gray-50 dark:bg-gray-800/50 rounded-xl border border-gray-200/50 dark:border-gray-700/50">
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                  <div className="flex-1">
                    <p className="font-medium text-gray-900 dark:text-white">Mobile Number</p>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 mb-3">
                      Add a mobile number to receive important notifications via SMS.
                    </p>
                    <div className="flex max-w-md gap-2">
                      <select
                        value={countryCode}
                        onChange={(e) => setCountryCode(e.target.value)}
                        className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 bg-white dark:bg-gray-900 text-gray-900 dark:text-white"
                      >
                        <option value="+91">🇮🇳 +91</option>
                        <option value="+1">🇺🇸 +1</option>
                        <option value="+44">🇬🇧 +44</option>
                        <option value="+61">🇦🇺 +61</option>
                        <option value="+81">🇯🇵 +81</option>
                        <option value="+971">🇦🇪 +971</option>
                      </select>
                      <input 
                        type="tel"
                        aria-label="Mobile number"
                        aria-invalid={phoneError ? 'true' : 'false'}
                        value={phoneNumber}
                        onChange={(e) => {
                          setPhoneNumber(e.target.value.replace(/[^0-9]/g, ''));
                          if (phoneError) setPhoneError('');
                        }}
                        placeholder="10-digit number"
                        maxLength="15"
                        className={`flex-1 px-4 py-2 border rounded-lg focus:ring-2 focus:ring-primary-500 bg-white dark:bg-gray-900 text-gray-900 dark:text-white ${
                          phoneError ? 'border-red-500 dark:border-red-500' : 'border-gray-300 dark:border-gray-600'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={handleUpdatePhone}
                        disabled={isUpdatingPhone || !phoneNumber || (user?.phoneNumber === `${countryCode} ${phoneNumber}` && user?.phoneVerified)}
                        className="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:opacity-50 transition-colors whitespace-nowrap"
                      >
                        {isUpdatingPhone ? 'Sending...' : user?.phoneVerified && user?.phoneNumber === `${countryCode} ${phoneNumber}` ? 'Verified' : 'Verify'}
                      </button>
                    </div>
                    <FormError error={phoneError} />
                  </div>
                  
                  {user?.phoneVerified && (
                    <div className="flex items-center space-x-3 mt-4 md:mt-0 bg-white dark:bg-gray-700 p-3 rounded-lg border border-gray-200 dark:border-gray-600">
                      <div>
                        <p className="text-sm font-medium text-gray-900 dark:text-white">SMS Notifications</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">Forward emails to SMS</p>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input type="checkbox" checked={user?.smsNotifications || false} onChange={handleToggleSms} className="sr-only peer" />
                        <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-primary-300 dark:peer-focus:ring-primary-800 rounded-full peer dark:bg-gray-600 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-primary-600"></div>
                      </label>
                    </div>
                  )}
                </div>
              </div>

              {/* Password Change */}
              <div className="p-4 bg-gray-50 dark:bg-gray-800/50 rounded-xl border border-gray-200/50 dark:border-gray-700/50">
              <div className="flex flex-col md:flex-row md:items-center justify-between">
                <div>
                  <p className="font-medium text-gray-900 dark:text-white">Change Password</p>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                    Securely update your password. We will send a confirmation code to <strong>{user?.email}</strong>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={requestPasswordOtp}
                  disabled={isRequestingOtp}
                  className="mt-4 md:mt-0 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors disabled:opacity-50 flex items-center justify-center shadow-sm"
                >
                  {isRequestingOtp && !showPasswordModal ? 'Sending Code...' : 'Change Password'}
                </button>
              </div>
            </div>
          </div>
          </div>
          )}

          {/* Unified Notification Settings */}
          {activeCategory === 'notifications' && (
            <NotificationSettingsCard />
          )}

          {/* Google Calendar Integration */}
          {activeCategory === 'calendar' && (
            <GoogleCalendarSettingsCard />
          )}

          {/* Privacy & Blocked Accounts */}
          {activeCategory === 'blocked' && (
            <BlockedUsersCard />
          )}

          {/* About Alumnex Connect & App Updates */}
          {activeCategory === 'about' && (
          <div>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center">
              <Smartphone className="w-5 h-5 mr-2 text-primary-500" />
              About Alumnex Connect
            </h3>
            <div className="p-5 bg-gray-50 dark:bg-gray-800/50 rounded-2xl border border-gray-200/60 dark:border-gray-700/60 shadow-sm">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-primary-600 to-indigo-600 flex items-center justify-center text-white shadow-md flex-shrink-0">
                    <Sparkles className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-bold text-gray-900 dark:text-white text-base">Alumnex Connect</h4>
                      <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold bg-primary-100 text-primary-700 dark:bg-primary-950 dark:text-primary-300 border border-primary-200 dark:border-primary-800">
                        {isAndroidApp() ? `v${appInfo.versionName}` : 'Web Version'}
                      </span>
                    </div>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                      {isAndroidApp() ? (
                        <>Build Code: <span className="font-mono font-medium">{appInfo.versionCode}</span> • Platform: <span className="font-medium">Android App</span></>
                      ) : (
                        <>Cloud Web Application • <span className="font-medium text-emerald-600 dark:text-emerald-400">Always Up to Date</span></>
                      )}
                    </p>
                    {isAndroidApp() && lastCheckedTime && (
                      <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">
                        Last checked: {lastCheckedTime}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {isAndroidApp() ? (
                    <>
                      {updateStatus === 'up-to-date' && (
                        <div className="hidden sm:flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 px-3 py-1.5 rounded-xl">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Up to date
                        </div>
                      )}

                      {updateStatus === 'update-available' && availableRelease && (
                        <button
                          type="button"
                          onClick={() => {
                            window.dispatchEvent(new CustomEvent('alumnex_open_update_modal', { 
                              detail: { hasUpdate: true, latestRelease: availableRelease, currentApp: appInfo } 
                            }));
                          }}
                          className="px-4 py-2 bg-gradient-to-r from-primary-600 to-indigo-600 text-white rounded-xl text-xs font-bold shadow-md hover:from-primary-700 hover:to-indigo-700 flex items-center gap-1.5 transition-all"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Update Available — v{availableRelease.versionName}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={handleManualCheckUpdates}
                        disabled={isCheckingUpdate}
                        className="px-4 py-2.5 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-200 text-xs font-bold rounded-xl hover:bg-gray-50 dark:hover:bg-gray-600 transition-colors shadow-sm disabled:opacity-50 flex items-center gap-2"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isCheckingUpdate ? 'animate-spin text-primary-500' : ''}`} />
                        {isCheckingUpdate ? 'Checking...' : 'Check for Updates'}
                      </button>
                    </>
                  ) : (
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 px-4 py-2 rounded-xl">
                      <CheckCircle2 className="w-4 h-4" />
                      Cloud Web Version • Up to date
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
          )}

          {/* Danger Zone */}
          {activeCategory === 'danger' && (
          <div>
            <h3 className="text-lg font-semibold text-red-600 dark:text-red-400 mb-4 flex items-center">
              <Trash2 className="w-5 h-5 mr-2" />
              Danger Zone
            </h3>
            <div className="p-4 bg-red-50 dark:bg-red-900/10 rounded-xl border border-red-100 dark:border-red-900/30">
              <p className="font-medium text-gray-900 dark:text-white">Delete Account</p>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 mb-4">
                Once you delete your account, there is no going back. All your posts, messages, connections, and personal data will be permanently erased.
              </p>
              <button
                type="button"
                onClick={requestDeleteAccount}
                disabled={deletingAccount}
                className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50 flex items-center shadow-sm"
              >
                <Trash2 className="w-4 h-4 mr-2" />
                {deletingAccount && !showDeleteModal ? 'Sending OTP...' : 'Delete Account'}
              </button>
            </div>
          </div>
          )}
          </div>
        </div>
      </motion.div>

      {/* Delete Account Modal */}
      {showDeleteModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white dark:bg-gray-800 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-100 dark:border-gray-700"
          >
            <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">Confirm Account Deletion</h3>
            <p className="text-gray-600 dark:text-gray-300 mb-6 text-sm">
              We've sent an OTP to your email. Please enter it below to permanently delete your account. This action cannot be undone.
            </p>
            <div className="mb-4">
              <AnimatedOTP 
                status={deleteOtpStatus} 
                onChange={(val) => {
                  setDeleteOtp(val);
                  if (deleteOtpStatus === 'error') setDeleteOtpStatus('idle');
                  if (deleteModalError) setDeleteModalError('');
                }}
                onClear={() => setDeleteOtp('')}
              />
              <FormError error={deleteModalError} className="justify-center mt-2" />
            </div>
            <div className="flex justify-end space-x-3">
              <button
                type="button"
                onClick={() => {
                  setShowDeleteModal(false);
                  setDeleteOtp('');
                }}
                disabled={deletingAccount}
                className="px-5 py-2.5 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteAccount}
                disabled={deletingAccount || !deleteOtp || deleteOtp.length !== 6}
                className="px-5 py-2.5 bg-red-600 text-white text-sm font-medium rounded-xl hover:bg-red-700 transition-colors disabled:opacity-50 flex items-center shadow-sm"
              >
                {deletingAccount ? 'Deleting...' : 'Confirm Deletion'}
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Password Change Modal */}
      {showPasswordModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white dark:bg-gray-800 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-100 dark:border-gray-700"
          >
            <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
              {isOtpVerifiedForPassword ? 'Set New Password' : 'Verify Identity'}
            </h3>
            <p className="text-gray-600 dark:text-gray-300 mb-6 text-sm">
              {isOtpVerifiedForPassword
                ? 'OTP verified. Enter and re-enter your new password below.'
                : <>We've sent a 6-digit security code to <strong>{user?.email}</strong>. Verify it first to unlock password update.</>}
            </p>
            
            <div className="space-y-4 mb-6">
              {!isOtpVerifiedForPassword ? (
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3 text-center">Security Code (OTP)</label>
                  <AnimatedOTP
                    status={otpVerificationStep}
                    onChange={(val) => {
                      setRecoverySecurityCode(val);
                      if (otpVerificationStep === 'error') setOtpVerificationStep('idle');
                      if (securityModalError) setSecurityModalError('');
                    }}
                    onClear={() => setRecoverySecurityCode('')}
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label htmlFor="settings-new-password" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">New Password</label>
                    <input
                      id="settings-new-password"
                      type="password"
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        if (securityModalError) setSecurityModalError('');
                      }}
                      placeholder="Enter new password (min 6 chars)"
                      className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-transparent bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="settings-confirm-password" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Re-enter New Password</label>
                    <input
                      id="settings-confirm-password"
                      type="password"
                      value={confirmNewPassword}
                      onChange={(e) => {
                        setConfirmNewPassword(e.target.value);
                        if (securityModalError) setSecurityModalError('');
                      }}
                      placeholder="Re-enter new password"
                      className={`w-full px-4 py-3 border rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-transparent bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white ${
                        confirmNewPassword && confirmNewPassword !== newPassword
                          ? 'border-red-500 dark:border-red-500'
                          : confirmNewPassword && confirmNewPassword === newPassword && newPassword.length >= 6
                            ? 'border-emerald-500 dark:border-emerald-500'
                            : 'border-gray-300 dark:border-gray-600'
                      }`}
                    />
                    {confirmNewPassword && (
                      <p className={`text-xs mt-1.5 font-medium ${confirmNewPassword === newPassword ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                        {confirmNewPassword === newPassword ? 'Passwords match' : 'Passwords do not match'}
                      </p>
                    )}
                  </div>
                </>
              )}
              <FormError error={securityModalError} />
            </div>

            <div className="flex justify-end space-x-3">
              <button
                type="button"
                onClick={() => {
                  setShowPasswordModal(false);
                  setRecoverySecurityCode('');
                  setNewPassword('');
                  setConfirmNewPassword('');
                  setIsOtpVerifiedForPassword(false);
                  setOtpVerificationStep('idle');
                }}
                disabled={isChangingPassword || isVerifyingResetOtp}
                className="px-5 py-2.5 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-xl transition-colors"
              >
                Cancel
              </button>
              {!isOtpVerifiedForPassword ? (
                <button
                  type="button"
                  onClick={verifyPasswordResetOtp}
                  disabled={isVerifyingResetOtp || recoverySecurityCode.length !== 6}
                  className="px-5 py-2.5 bg-primary-600 text-white text-sm font-medium rounded-xl hover:bg-primary-700 transition-colors disabled:opacity-50 flex items-center shadow-sm"
                >
                  {isVerifyingResetOtp ? 'Verifying...' : 'Verify OTP'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={confirmPasswordChange}
                  disabled={isChangingPassword || newPassword.length < 6 || newPassword !== confirmNewPassword}
                  className="px-5 py-2.5 bg-primary-600 text-white text-sm font-medium rounded-xl hover:bg-primary-700 transition-colors disabled:opacity-50 flex items-center shadow-sm"
                >
                  {isChangingPassword ? 'Updating...' : 'Change Password'}
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}

      {/* Phone Verification Modal */}
      {showPhoneModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white dark:bg-gray-800 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-100 dark:border-gray-700"
          >
            <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">Verify Phone Number</h3>
            <p className="text-gray-600 dark:text-gray-300 mb-6 text-sm">
              We've sent a 6-digit OTP via SMS to <strong>{phoneNumber}</strong>. Please enter it below.
            </p>
            
            <div className="space-y-4 mb-6">
              <div>
                <AnimatedOTP 
                  status={phoneOtpStatus} 
                  onChange={(val) => {
                    setPhoneOtp(val);
                    if (phoneOtpStatus === 'error') setPhoneOtpStatus('idle');
                    if (phoneModalError) setPhoneModalError('');
                  }}
                  onClear={() => setPhoneOtp('')}
                />
              </div>
              <FormError error={phoneModalError} className="justify-center" />
            </div>

            <div className="flex justify-end space-x-3">
              <button
                type="button"
                onClick={() => {
                  setShowPhoneModal(false);
                  setPhoneOtp('');
                }}
                disabled={isVerifyingPhone}
                className="px-5 py-2.5 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleVerifyPhone}
                disabled={isVerifyingPhone || phoneOtp.length !== 6}
                className="px-5 py-2.5 bg-primary-600 text-white text-sm font-medium rounded-xl hover:bg-primary-700 transition-colors disabled:opacity-50 flex items-center shadow-sm"
              >
                {isVerifyingPhone ? 'Verifying...' : 'Verify Phone'}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>

      {/* ── Stitch "Under Development" Modal ─────────────────────────────── */}
      {stitchModalOpen && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(8px)' }}
          onClick={() => setStitchModalOpen(false)}
        >
          <div
            className="relative w-full max-w-md rounded-3xl p-8 text-center overflow-hidden"
            style={{
              background: 'linear-gradient(135deg, #0f0f1a 0%, #1a1035 100%)',
              border: '1px solid rgba(255,255,255,0.12)',
              boxShadow: '0 30px 80px rgba(0,0,0,0.6)',
            }}
            onClick={e => e.stopPropagation()}
          >
            {/* Glow blobs */}
            <div className="absolute top-0 left-0 w-48 h-48 rounded-full opacity-30 pointer-events-none" style={{ background: 'radial-gradient(circle, #2563eb, transparent)', transform: 'translate(-40%, -40%)' }} />
            <div className="absolute bottom-0 right-0 w-48 h-48 rounded-full opacity-25 pointer-events-none" style={{ background: 'radial-gradient(circle, #7c3aed, transparent)', transform: 'translate(40%, 40%)' }} />

            {/* Icon */}
            <div className="relative inline-flex items-center justify-center w-20 h-20 rounded-2xl mb-5 mx-auto" style={{ background: 'linear-gradient(135deg, #f59e0b, #ec4899, #8b5cf6)', boxShadow: '0 8px 30px rgba(245,158,11,0.4)' }}>
              <Sparkles className="w-10 h-10 text-white" />
            </div>

            {/* Title */}
            <h2 className="text-2xl font-bold mb-1" style={{ color: '#f1f5f9' }}>
              Stitch Theme
            </h2>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full mb-4" style={{ background: 'rgba(245,158,11,0.15)', border: '1px solid rgba(245,158,11,0.30)' }}>
              <span className="w-1.5 h-1.5 rounded-full bg-yellow-400 animate-pulse" />
              <span className="text-xs font-semibold" style={{ color: '#fbbf24' }}>Under Development</span>
            </div>

            {/* Message */}
            <p className="text-sm mb-6 leading-relaxed" style={{ color: 'rgba(241,245,249,0.65)' }}>
              We're crafting something special ✨<br />
              The <strong style={{ color: '#f1f5f9' }}>Stitch</strong> theme is currently being built with a premium dark-glass experience. It'll be ready soon!
            </p>

            {/* Feature bullets */}
            <div className="text-left mb-6 space-y-2">
              {[
                { icon: '🌑', label: 'Dark navy glassmorphism UI' },
                { icon: '⚡', label: 'Blue-to-purple gradient accents' },
                { icon: '📊', label: 'Live data across all pages' },
                { icon: '🎨', label: 'Premium animations & transitions' },
              ].map(({ icon, label }) => (
                <div key={label} className="flex items-center gap-3 px-3 py-2 rounded-xl" style={{ background: 'rgba(255,255,255,0.04)' }}>
                  <span className="text-base">{icon}</span>
                  <span className="text-sm" style={{ color: 'rgba(241,245,249,0.75)' }}>{label}</span>
                  <span className="ml-auto text-xs px-1.5 py-0.5 rounded-full" style={{ background: 'rgba(52,211,153,0.12)', color: '#34d399' }}>Coming</span>
                </div>
              ))}
            </div>

            {/* Dismiss */}
            <button
              onClick={() => setStitchModalOpen(false)}
              className="w-full py-3 rounded-xl font-semibold text-white transition-all hover:scale-[1.02] active:scale-[0.98]"
              style={{ background: 'linear-gradient(135deg, #2563eb, #7c3aed)', boxShadow: '0 4px 20px rgba(37,99,235,0.40)' }}
            >
              Got it, I'll wait! 🚀
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export default Settings;
