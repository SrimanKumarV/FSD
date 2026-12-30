import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { motion } from 'framer-motion';
import { Eye, EyeOff, Mail, Lock, AlertCircle, X, User, GraduationCap } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import toast from 'react-hot-toast';
import { useGoogleLogin } from '@react-oauth/google';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import Select from 'react-select';
import AsyncSelect from 'react-select/async';
import CreatableSelect from 'react-select/creatable';
import api, { getActiveBackendUrl } from '../../utils/api';
import { useTheme } from '../../contexts/ThemeContext';

const COUNTRIES = [
  { code: 'IN', name: 'India', flag: '🇮🇳' },
  { code: 'US', name: 'United States', flag: '🇺🇸' },
  { code: 'GB', name: 'United Kingdom', flag: '🇬🇧' },
  { code: 'CA', name: 'Canada', flag: '🇨🇦' },
  { code: 'AU', name: 'Australia', flag: '🇦🇺' },
  { code: 'SG', name: 'Singapore', flag: '🇸🇬' },
  { code: 'DE', name: 'Germany', flag: '🇩🇪' },
  { code: 'FR', name: 'France', flag: '🇫🇷' },
  { code: 'JP', name: 'Japan', flag: '🇯🇵' },
  { code: 'CN', name: 'China', flag: '🇨🇳' },
  { code: 'AE', name: 'United Arab Emirates', flag: '🇦🇪' },
  { code: 'NL', name: 'Netherlands', flag: '🇳🇱' },
  { code: 'SE', name: 'Sweden', flag: '🇸🇪' },
  { code: 'NZ', name: 'New Zealand', flag: '🇳🇿' },
  { code: 'MY', name: 'Malaysia', flag: '🇲🇾' },
  { code: 'LK', name: 'Sri Lanka', flag: '🇱🇰' },
  { code: 'BD', name: 'Bangladesh', flag: '🇧🇩' },
  { code: 'PK', name: 'Pakistan', flag: '🇵🇰' },
  { code: 'NG', name: 'Nigeria', flag: '🇳🇬' },
  { code: 'ZA', name: 'South Africa', flag: '🇿🇦' },
];
const Login = () => {
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [oauthTempToken, setOauthTempToken] = useState(null);
  const [oauthRole, setOauthRole] = useState(null);
  const [oauthData, setOauthData] = useState({
    country: '',
    college: '',
    department: '',
    interests: []
  });
  const [departments, setDepartments] = useState([]);
  const { login, loginWithGoogle, loginWithGithub, completeOAuthLogin, loginWithToken, isAuthenticated, isLoading: authLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { isDark } = useTheme();

  const selectStyles = {
    control: (base) => ({
      ...base,
      borderRadius: '0.75rem',
      padding: '0.25rem',
      backgroundColor: isDark ? '#1f2937' : 'rgba(255, 255, 255, 0.5)',
      borderColor: isDark ? '#4b5563' : 'rgba(229, 231, 235, 0.5)',
      color: isDark ? '#fff' : '#111'
    }),
    menu: (base) => ({
      ...base,
      backgroundColor: isDark ? '#1f2937' : '#fff',
      color: isDark ? '#e5e7eb' : '#111',
      zIndex: 999
    }),
    option: (base, state) => ({
      ...base,
      backgroundColor: state.isFocused
        ? isDark ? '#374151' : '#f3f4f6'
        : isDark ? '#1f2937' : '#fff',
      color: isDark ? '#e5e7eb' : '#111'
    }),
    singleValue: (base) => ({
      ...base,
      color: isDark ? '#fff' : '#111'
    }),
    input: (base) => ({
      ...base,
      color: isDark ? '#fff' : '#111'
    }),
    placeholder: (base) => ({
      ...base,
      color: isDark ? '#9ca3af' : '#6b7280'
    }),
    menuPortal: (base) => ({
      ...base,
      zIndex: 9999
    })
  };

  useEffect(() => {
    if (oauthData.college) {
      api.get(`/institutions/departments?college=${encodeURIComponent(oauthData.college)}`)
        .then(res => {
          setDepartments(res.data.map(d => ({ value: d, label: d })));
        })
        .catch(err => {
          console.error("Failed to fetch departments:", err);
          setDepartments([]);
        });
    } else {
      setDepartments([]);
    }
  }, [oauthData.college]);

  const loadUniversities = async (inputValue) => {
    if (!oauthData.country) return [];
    
    try {
      const countryObj = COUNTRIES.find(c => c.name === oauthData.country);
      const searchName = countryObj ? countryObj.name : oauthData.country;
      const { data } = await api.get('/institutions/search', {
        params: { country: searchName, name: inputValue }
      });
      return data.map(name => ({ value: name, label: name }));
    } catch (error) {
      console.error("Failed to fetch universities:", error);
      return [];
    }
  };

  const handleGoogleLoginSuccess = async (tokenResponse) => {
    try {
      setIsLoading(true);
      const result = await loginWithGoogle(tokenResponse.credential || tokenResponse.access_token);
      if (result.requiresRoleSelection) {
        setOauthTempToken(result.tempToken);
        setShowRoleModal(true);
      } else if (result.requires2FA) {
        navigate('/verify-2fa', { state: { ...result } });
      } else if (result.success) {
        navigate(from, { replace: true });
      }
    } catch (error) {
      console.error('Google login error:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const googleLogin = useGoogleLogin({
    onSuccess: handleGoogleLoginSuccess,
    onError: () => toast.error('Google Login Failed'),
    flow: 'implicit'
  });

  const hasProcessedCode = React.useRef(false);

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const code = urlParams.get('code');
    const oauthState = urlParams.get('state') || '';
    const oauthError = urlParams.get('error');
    const oauthErrorDesc = urlParams.get('error_description');

    if (oauthState.startsWith('collab_') && !hasProcessedCode.current) {
      hasProcessedCode.current = true;
      setIsLoading(true);
      api.post('/github/oauth/complete', {
        code,
        state: oauthState,
        error: oauthError,
        errorDescription: oauthErrorDesc
      })
        .then((res) => {
          navigate(res.data?.redirectPath || '/project-collaboration?github=connected', { replace: true });
        })
        .catch((err) => {
          const reason = encodeURIComponent(err.response?.data?.code || err.response?.data?.message || 'oauth_failed');
          navigate(`/project-collaboration?github=error&reason=${reason}`, { replace: true });
        })
        .finally(() => {
          setIsLoading(false);
        });
      return;
    }

    if (code && !hasProcessedCode.current) {
      hasProcessedCode.current = true;
      handleGithubCallback(code);
    }
    
    // Setup deep link listener for native app oauth
    let appUrlListener = null;
    if (Capacitor.isNativePlatform()) {
      App.addListener('appUrlOpen', async (event) => {
        try {
          if (!event?.url) return;
          console.log('[Mobile DeepLink] Received event.url:', event.url);
          
          try {
            await Browser.close();
          } catch (e) {}

          const rawUrl = event.url;
          if (rawUrl.startsWith('com.alumnex.connect:')) {
            const url = new URL(rawUrl);
            const path = (url.pathname || '') + (url.host ? `/${url.host}` : '');
            const isGoogle = rawUrl.includes('/oauth/google') || url.host === 'oauth';
            const isGithub = rawUrl.includes('/oauth/github');

            if (isGithub) {
              const mobileCode = url.searchParams.get('code');
              if (mobileCode) handleGithubCallback(mobileCode);
            } else if (isGoogle) {
              const token = url.searchParams.get('token');
              const credential = url.searchParams.get('credential');
              const requiresRoleSelection = url.searchParams.get('requiresRoleSelection') === 'true';
              const tempToken = url.searchParams.get('tempToken');
              const requires2FA = url.searchParams.get('requires2FA') === 'true';
              const email = url.searchParams.get('email');
              const mfaChallengeToken = url.searchParams.get('mfaChallengeToken');
              const preAuthChallenge = url.searchParams.get('preAuthChallenge');
              const requiresMfaSetup = url.searchParams.get('requiresMfaSetup') === 'true';
              const error = url.searchParams.get('error');

              if (error) {
                toast.error(decodeURIComponent(error));
              } else if (requiresRoleSelection && tempToken) {
                setOauthTempToken(tempToken);
                setShowRoleModal(true);
              } else if (requires2FA && (email || mfaChallengeToken)) {
                navigate('/verify-2fa', {
                  state: {
                    email,
                    mfaChallengeToken,
                    preAuthChallenge,
                    requiresMfaSetup,
                    mandatoryByRole: requiresMfaSetup,
                    mfaMethods: mfaChallengeToken ? ['totp', 'recovery_code'] : ['email']
                  }
                });
              } else if (token) {
                const res = await loginWithToken(token);
                if (res.success) {
                  window.location.replace('/dashboard');
                }
              } else if (credential) {
                handleGoogleLoginSuccess({ credential });
              }
            }
          }
        } catch (err) {
          console.error('Deep link error:', err);
        }
      }).then(listener => {
        appUrlListener = listener;
      });
    }

    return () => {
      if (appUrlListener) {
        appUrlListener.remove();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleGithubCallback = async (code) => {
    setIsLoading(true);
    try {
      const result = await loginWithGithub(code);
      if (result.requiresRoleSelection) {
        setOauthTempToken(result.tempToken);
        setShowRoleModal(true);
      } else if (result.requires2FA) {
        navigate('/verify-2fa', { state: { ...result } });
      } else if (result.success) {
        navigate(from, { replace: true });
      } else {
        toast.error(result.error || 'GitHub login failed');
      }
    } catch (error) {
      console.error('GitHub login error:', error);
    } finally {
      setIsLoading(false);
      // Clean up the URL
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  };

  const initiateGithubLogin = async () => {
    if (Capacitor.isNativePlatform()) {
      const backendUrl = getActiveBackendUrl().replace(/\/api\/?$/, '');
      await Browser.open({ url: `${backendUrl}/api/auth/mobile/github` });
    } else {
      const clientId = process.env.REACT_APP_GITHUB_CLIENT_ID;
      const redirectUri = window.location.origin + '/login';
      window.location.href = `https://github.com/login/oauth/authorize?client_id=${clientId}&redirect_uri=${redirectUri}&scope=user:email`;
    }
  };

  const handleGoogleClick = async () => {
    if (Capacitor.isNativePlatform()) {
      const backendUrl = getActiveBackendUrl().replace(/\/api\/?$/, '');
      await Browser.open({ url: `${backendUrl}/api/auth/mobile/google` });
    } else {
      googleLogin();
    }
  };

  // Get the intended destination from location state or default to dashboard
  const from = location.state?.from?.pathname || '/dashboard';

  // If already authenticated, redirect to destination immediately (unless finishing Project Collaboration GitHub OAuth)
  useEffect(() => {
    const params = new URLSearchParams(location.search || '');
    const isCollabGithubReturn = (params.get('state') || '').startsWith('collab_');
    if (!authLoading && isAuthenticated && !isCollabGithubReturn) {
      navigate(from, { replace: true });
    }
  }, [isAuthenticated, authLoading, navigate, from, location.search]);

  const {
    register,
    handleSubmit,
    formState: { errors },
    setError,
    clearErrors
  } = useForm();

  const onSubmit = async (data) => {
    if (isLoading) return;
    clearErrors('root');
    setIsLoading(true);

    try {
      const result = await login(data.email, data.password);
      if (result.requires2FA) {
        navigate('/verify-2fa', { state: { ...result } });
      } else if (result.requiresVerification) {
        navigate('/verify-email', { state: { email: result.email } });
      } else if (result.success) {
        navigate(from, { replace: true });
      } else {
        setError('root', {
          type: 'manual',
          message: result.error
        });
      }
    } catch (error) {
      setError('root', {
        type: 'manual',
        message: 'An unexpected error occurred. Please try again.'
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleRoleSelection = async (role) => {
    setOauthRole(role);
  };

  const handleFinalSubmit = async () => {
    setIsLoading(true);
    setShowRoleModal(false);
    try {
      const result = await completeOAuthLogin(oauthTempToken, oauthRole, oauthData);
      if (result.success) {
        navigate(from, { replace: true });
      } else {
        toast.error(result.error || 'Failed to complete registration');
      }
    } catch (error) {
      console.error('Role selection error:', error);
      toast.error('An unexpected error occurred.');
    } finally {
      setIsLoading(false);
      setOauthTempToken(null);
      setOauthRole(null);
      setOauthData({ country: '', college: '', department: '', interests: [] });
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8 relative overflow-hidden transition-colors duration-300">
      {/* Animated Background Elements */}
      <div className="absolute top-[-10%] left-[-10%] w-96 h-96 bg-primary-400/20 dark:bg-primary-500/10 rounded-full blur-3xl animate-pulse"></div>
      <div className="absolute bottom-[-10%] right-[-10%] w-96 h-96 bg-alumni-400/20 dark:bg-alumni-500/10 rounded-full blur-3xl animate-pulse" style={{ animationDelay: '2s' }}></div>

      <div className="max-w-md w-full space-y-8 relative z-10">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="text-center"
        >
          <Link to="/" className="inline-flex items-center gap-3">
            <img loading="lazy" src="/logo.png" alt="Logo" className="w-12 h-12 rounded-full shadow-md" />
            <h1 className="text-4xl font-bold bg-gradient-to-r from-primary-600 to-alumni-600 bg-clip-text text-transparent drop-shadow-sm">
              Alumnex Connect
            </h1>
          </Link>
          <h2 className="mt-6 text-3xl font-bold text-gray-900 dark:text-white">
            Welcome back
          </h2>
          <p className="mt-2 text-sm font-medium text-gray-600 dark:text-gray-400">
            Sign in to your account to continue
          </p>
        </motion.div>

        {/* Login Form */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.2 }}
          className="glass-card bg-white/80 dark:bg-gray-900/80 py-8 px-6 sm:px-10 shadow-2xl rounded-3xl"
        >
          <form className="space-y-6" onSubmit={handleSubmit(onSubmit)}>
            {/* Email Field */}
            <div>
              <label htmlFor="email" className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                Email Address
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <Mail className="h-5 w-5 text-gray-500" />
                </div>
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  {...register('email', {
                    required: 'Email is required',
                    pattern: {
                      value: /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i,
                      message: 'Please enter a valid email address'
                    }
                  })}
                  className={`glass-input block w-full pl-11 pr-4 py-3 rounded-xl focus:outline-none transition-all ${errors.email ? 'border-red-400 ring-1 ring-red-400' : ''
                    }`}
                  placeholder="Enter your email"
                />
              </div>
              {errors.email && (
                <motion.p
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-2 text-sm text-red-600 flex items-center"
                >
                  <AlertCircle className="w-4 h-4 mr-1" />
                  {errors.email.message}
                </motion.p>
              )}
            </div>

            {/* Password Field */}
            <div>
              <label htmlFor="password" className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                Password
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <Lock className="h-5 w-5 text-gray-500" />
                </div>
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  {...register('password', {
                    required: 'Password is required',
                    minLength: {
                      value: 6,
                      message: 'Password must be at least 6 characters'
                    }
                  })}
                  className={`glass-input block w-full pl-11 pr-12 py-3 rounded-xl focus:outline-none transition-all ${errors.password ? 'border-red-400 ring-1 ring-red-400' : ''
                    }`}
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  className="absolute inset-y-0 right-0 pr-3 flex items-center"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? (
                    <EyeOff className="h-5 w-5 text-gray-500 hover:text-gray-600" />
                  ) : (
                    <Eye className="h-5 w-5 text-gray-500 hover:text-gray-600" />
                  )}
                </button>
              </div>
              {errors.password && (
                <motion.p
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-2 text-sm text-red-600 flex items-center"
                >
                  <AlertCircle className="w-4 h-4 mr-1" />
                  {errors.password.message}
                </motion.p>
              )}
            </div>

            {/* Remember Me & Forgot Password */}
            <div className="flex items-center justify-between">
              <div className="flex items-center">
                <input
                  id="remember-me"
                  name="remember-me"
                  type="checkbox"
                  className="h-4 w-4 text-primary-600 focus:ring-primary-500 border-gray-300 rounded cursor-pointer"
                />
                <label htmlFor="remember-me" className="ml-2 block text-sm font-medium text-gray-700 dark:text-gray-300 cursor-pointer">
                  Remember me
                </label>
              </div>
              <div className="text-sm">
                <Link
                  to="/forgot-password"
                  className="font-bold text-primary-600 hover:text-primary-500 dark:text-primary-400 dark:hover:text-primary-300 transition-colors"
                >
                  Forgot your password?
                </Link>
              </div>
            </div>

            {/* Root Error */}
            {errors.root && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-red-50 border border-red-200 rounded-lg p-4"
              >
                <div className="flex">
                  <AlertCircle className="h-5 w-5 text-red-400 mr-2" />
                  <p className="text-sm text-red-600">
                    {errors.root.message}
                  </p>
                </div>
              </motion.div>
            )}

            {/* Submit Button */}
            <motion.div whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}>
              <button
                type="submit"
                disabled={isLoading}
                className={`w-full flex justify-center py-3.5 px-4 rounded-xl text-sm font-bold text-white shadow-lg transition-all duration-300 ${isLoading
                  ? 'bg-gray-400 cursor-not-allowed'
                  : 'bg-gradient-to-r from-primary-600 to-alumni-600 hover:from-primary-500 hover:to-alumni-500'
                  }`}
              >
                {isLoading ? (
                  <div className="flex items-center">
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                    Signing in...
                  </div>
                ) : (
                  'Sign in'
                )}
              </button>
            </motion.div>
          </form>

          {/* Divider */}
          <div className="mt-8">
            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-gray-200/50 dark:border-gray-700/50" />
              </div>
              <div className="relative flex justify-center text-sm">
                <span className="px-4 bg-white dark:bg-gray-900 text-gray-500 font-medium">Or continue with</span>
              </div>
            </div>
          </div>

          {/* Social Login Buttons */}
          <div className="mt-6 grid grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => handleGoogleClick()}
              disabled={isLoading}
              className="w-full inline-flex justify-center py-2.5 px-4 rounded-xl shadow-sm bg-gray-50 dark:bg-gray-800 text-sm font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors border border-gray-200 dark:border-gray-700 disabled:opacity-50"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
              <span className="ml-2">Google</span>
            </button>

            <button
              type="button"
              onClick={initiateGithubLogin}
              disabled={isLoading}
              className="w-full inline-flex justify-center py-2.5 px-4 rounded-xl shadow-sm bg-gray-50 dark:bg-gray-800 text-sm font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors border border-gray-200 dark:border-gray-700 disabled:opacity-50"
            >
              <svg className="w-5 h-5 text-gray-900 dark:text-white" viewBox="0 0 24 24">
                <path fill="currentColor" d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"/>
              </svg>
              <span className="ml-2">GitHub</span>
            </button>
          </div>
        </motion.div>

        {/* Sign Up Link */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.6, delay: 0.4 }}
          className="text-center relative z-10"
        >
          <p className="text-sm font-medium text-gray-600 dark:text-gray-400">
            Don't have an account?{' '}
            <Link
              to="/register"
              className="font-bold text-primary-600 hover:text-primary-500 dark:text-primary-400 dark:hover:text-primary-300 transition-colors"
            >
              Sign up here
            </Link>
          </p>
        </motion.div>
      </div>

      {/* Role Selection Modal */}
      {showRoleModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl w-full max-w-md overflow-visible"
          >
            <div className="p-6 relative">
              <button
                onClick={() => {
                  setShowRoleModal(false);
                  setOauthTempToken(null);
                  setOauthRole(null);
                  setOauthData({ country: '', college: '', department: '', interests: [] });
                }}
                className="absolute top-4 right-4 p-2 text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
              
              {!oauthRole ? (
                <>
                  <h3 className="text-2xl font-bold text-gray-900 dark:text-white mb-2 text-center">
                    Select Your Role
                  </h3>
                  <p className="text-gray-600 dark:text-gray-400 text-center mb-6 text-sm">
                    Please let us know if you are joining as a student or an alumni.
                  </p>

                  <div className="space-y-4">
                    <button
                      onClick={() => handleRoleSelection('student')}
                      disabled={isLoading}
                      className="w-full group flex items-center p-4 border-2 border-gray-200 dark:border-gray-700 rounded-xl hover:border-primary-500 dark:hover:border-primary-500 transition-colors bg-gray-50 dark:bg-gray-800/50 hover:bg-primary-50 dark:hover:bg-primary-900/20"
                    >
                      <div className="flex-shrink-0 w-12 h-12 bg-primary-100 dark:bg-primary-900/30 rounded-full flex items-center justify-center group-hover:scale-110 transition-transform">
                        <User className="w-6 h-6 text-primary-600 dark:text-primary-400" />
                      </div>
                      <div className="ml-4 text-left">
                        <h4 className="text-lg font-bold text-gray-900 dark:text-white group-hover:text-primary-600 dark:group-hover:text-primary-400 transition-colors">
                          Student
                        </h4>
                        <p className="text-sm text-gray-500 dark:text-gray-400">
                          I am currently studying.
                        </p>
                      </div>
                    </button>

                    <button
                      onClick={() => handleRoleSelection('alumni')}
                      disabled={isLoading}
                      className="w-full group flex items-center p-4 border-2 border-gray-200 dark:border-gray-700 rounded-xl hover:border-alumni-500 dark:hover:border-alumni-500 transition-colors bg-gray-50 dark:bg-gray-800/50 hover:bg-alumni-50 dark:hover:bg-alumni-900/20"
                    >
                      <div className="flex-shrink-0 w-12 h-12 bg-alumni-100 dark:bg-alumni-900/30 rounded-full flex items-center justify-center group-hover:scale-110 transition-transform">
                        <GraduationCap className="w-6 h-6 text-alumni-600 dark:text-alumni-400" />
                      </div>
                      <div className="ml-4 text-left">
                        <h4 className="text-lg font-bold text-gray-900 dark:text-white group-hover:text-alumni-600 dark:group-hover:text-alumni-400 transition-colors">
                          Alumni
                        </h4>
                        <p className="text-sm text-gray-500 dark:text-gray-400">
                          I have already graduated.
                        </p>
                      </div>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <h3 className="text-2xl font-bold text-gray-900 dark:text-white mb-2 text-center">
                    Additional Information
                  </h3>
                  <p className="text-gray-600 dark:text-gray-400 text-center mb-6 text-sm">
                    Complete your profile setup.
                  </p>

                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                        Country
                      </label>
                      <Select
                        options={COUNTRIES.map(c => ({ value: c.name, label: `${c.flag} ${c.name}` }))}
                        className="basic-single"
                        classNamePrefix="select"
                        onChange={(selected) => {
                          setOauthData(prev => ({ ...prev, country: selected?.value || '', college: '', department: '' }));
                        }}
                        placeholder="Select Country..."
                        styles={selectStyles}
                        menuPortalTarget={document.body}
                        value={oauthData.country ? { value: oauthData.country, label: oauthData.country } : null}
                      />
                    </div>
                    
                    <div>
                      <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                        College / University
                      </label>
                      <AsyncSelect
                        loadOptions={loadUniversities}
                        defaultOptions
                        cacheOptions
                        isDisabled={!oauthData.country}
                        className="basic-single"
                        classNamePrefix="select"
                        onChange={(selected) => {
                          setOauthData(prev => ({ ...prev, college: selected?.value || '', department: '' }));
                        }}
                        placeholder={oauthData.country ? "Search College..." : "Select Country First"}
                        styles={selectStyles}
                        menuPortalTarget={document.body}
                        value={oauthData.college ? { value: oauthData.college, label: oauthData.college } : null}
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                        Department
                      </label>
                      <CreatableSelect
                        options={departments}
                        isDisabled={!oauthData.college}
                        className="basic-single"
                        classNamePrefix="select"
                        onChange={(selected) => {
                          setOauthData(prev => ({ ...prev, department: selected?.value || '' }));
                        }}
                        placeholder={oauthData.college ? (departments.length > 0 ? "Select Department..." : "Type/Select Department...") : "Select College First"}
                        styles={selectStyles}
                        menuPortalTarget={document.body}
                        value={oauthData.department ? { value: oauthData.department, label: oauthData.department } : null}
                        formatCreateLabel={(inputValue) => `Add "${inputValue}"`}
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                        {oauthRole === 'alumni' ? 'Domain Interest' : 'Area of Interest'}
                      </label>
                      <CreatableSelect
                        isMulti
                        options={[]}
                        className="basic-multi-select"
                        classNamePrefix="select"
                        onChange={(selected) => {
                          setOauthData(prev => ({ ...prev, interests: selected ? selected.map(s => s.value) : [] }));
                        }}
                        placeholder={oauthRole === 'alumni' ? "e.g. AI, Management..." : "e.g. Web Dev, Machine Learning..."}
                        styles={selectStyles}
                        menuPortalTarget={document.body}
                        value={oauthData.interests ? oauthData.interests.map(i => ({ value: i, label: i })) : []}
                        formatCreateLabel={(inputValue) => `Add "${inputValue}"`}
                      />
                    </div>
                    
                    <button
                      onClick={handleFinalSubmit}
                      disabled={isLoading}
                      className={`w-full flex justify-center py-3 px-4 mt-6 rounded-xl text-sm font-bold text-white shadow-lg transition-all duration-300 ${
                        isLoading
                          ? 'bg-gray-400 cursor-not-allowed'
                          : 'bg-gradient-to-r from-primary-600 to-alumni-600 hover:from-primary-500 hover:to-alumni-500'
                      }`}
                    >
                      {isLoading ? 'Completing Setup...' : 'Complete Registration'}
                    </button>
                    <button
                      onClick={() => setOauthRole(null)}
                      className="w-full text-center text-sm text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 mt-2"
                    >
                      Back
                    </button>
                  </div>
                </>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
};

export default Login;
