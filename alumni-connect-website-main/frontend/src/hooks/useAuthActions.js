import api, { mobileTokenStore } from '../utils/api';
import { getUserSafeErrorMessage } from '../utils/userSafeError';
import toast from 'react-hot-toast';

export const AUTH_ACTIONS = {
  LOGIN_START: 'LOGIN_START',
  LOGIN_SUCCESS: 'LOGIN_SUCCESS',
  LOGIN_FAILURE: 'LOGIN_FAILURE',
  REGISTER_START: 'REGISTER_START',
  REGISTER_SUCCESS: 'REGISTER_SUCCESS',
  REGISTER_FAILURE: 'REGISTER_FAILURE',
  LOGOUT: 'LOGOUT',
  UPDATE_USER: 'UPDATE_USER',
  CLEAR_ERROR: 'CLEAR_ERROR',
  SET_LOADING: 'SET_LOADING'
};

export function formatAuthErrorMessage(error, fallback = 'Login failed') {
  const status = error?.response?.status;
  const code = error?.response?.data?.code;
  const rawMessage = String(error?.response?.data?.message || '');

  if (
    status === 503 ||
    code === 'DB_UNAVAILABLE' ||
    /buffering timed out|server selection|topology is closed|mongonetwork/i.test(rawMessage)
  ) {
    return 'Service is temporarily unavailable while connecting to the database. Your data is safe—please try again in a moment.';
  }

  if (!error?.response || status >= 500 || status === 502 || status === 504) {
    return getUserSafeErrorMessage(error, 'Unable to reach the authentication service right now. Please try again in a moment.');
  }

  return rawMessage || fallback;
}

export const useAuthActions = (dispatch) => {
  const login = async (email, password) => {
    try {
      dispatch({ type: AUTH_ACTIONS.LOGIN_START });
      const response = await api.post('/auth/login', { email, password }, { timeout: 15000 });
      const { user, token, requires2FA, availableMethods, methodSent, message } = response.data;
      
      if (requires2FA) {
        dispatch({ type: AUTH_ACTIONS.LOGOUT });
        if (response.data.methodSent && response.data.methodSent !== 'totp' && response.data.methodSent !== 'totp_setup') {
          toast.success(message || 'OTP sent successfully!');
        }
        return {
          success: true,
          requires2FA: true,
          email: response.data.email || email,
          provider: response.data.provider || 'password',
          mfaChallengeToken: response.data.mfaChallengeToken || null,
          preAuthChallenge: response.data.preAuthChallenge || null,
          challengeExpiresAt: response.data.challengeExpiresAt || null,
          mfaMethods: response.data.mfaMethods || availableMethods || ['totp'],
          availableMethods: availableMethods || ['totp'],
          preferredMethod: response.data.preferredMethod || methodSent || 'totp',
          methodSent,
          requiresMfaSetup: Boolean(response.data.requiresMfaSetup),
          mandatoryByRole: Boolean(response.data.mandatoryByRole)
        };
      }
      
      dispatch({ type: AUTH_ACTIONS.LOGIN_SUCCESS, payload: { user, token } });
      toast.success('Login successful!');
      return { success: true };
    } catch (error) {
      const isCsrf = error.response?.status === 403 &&
        ((typeof error.response?.data?.message === 'string' &&
          error.response.data.message.toLowerCase().includes('csrf')) ||
         error.response?.data?.code === 'CSRF_MISMATCH');

      let finalError = error;
      if (isCsrf) {
        // Silently retry login once with refreshed CSRF credentials
        try {
          const retryRes = await api.post('/auth/login', { email, password }, { timeout: 15000 });
          const { user, token, requires2FA, availableMethods, methodSent, message } = retryRes.data;

          if (requires2FA) {
            dispatch({ type: AUTH_ACTIONS.LOGOUT });
            if (methodSent && methodSent !== 'totp' && methodSent !== 'totp_setup') {
              toast.success(message || 'OTP sent successfully!');
            }
            return {
              success: true,
              requires2FA: true,
              email: retryRes.data.email || email,
              provider: retryRes.data.provider || 'password',
              mfaChallengeToken: retryRes.data.mfaChallengeToken || null,
              preAuthChallenge: retryRes.data.preAuthChallenge || null,
              challengeExpiresAt: retryRes.data.challengeExpiresAt || null,
              mfaMethods: retryRes.data.mfaMethods || availableMethods || ['totp'],
              availableMethods: availableMethods || ['totp'],
              preferredMethod: retryRes.data.preferredMethod || methodSent || 'totp',
              methodSent,
              requiresMfaSetup: Boolean(retryRes.data.requiresMfaSetup),
              mandatoryByRole: Boolean(retryRes.data.mandatoryByRole)
            };
          }

          dispatch({ type: AUTH_ACTIONS.LOGIN_SUCCESS, payload: { user, token } });
          toast.success('Login successful!');
          return { success: true };
        } catch (retryErr) {
          finalError = retryErr;
        }
      }

      const message = formatAuthErrorMessage(finalError, 'Login failed');
      const requiresVerification = finalError.response?.data?.requiresVerification;
      dispatch({ type: AUTH_ACTIONS.LOGIN_FAILURE, payload: message });
      if (!requiresVerification && !finalError._userNotified) {
        toast.error(message);
      }
      return {
        success: false,
        error: message,
        code: finalError.response?.data?.code || null,
        requiresVerification,
        email: finalError.response?.data?.email || email
      };
    }
  };

  const loginWithGoogle = async (credential) => {
    try {
      dispatch({ type: AUTH_ACTIONS.LOGIN_START });
      const response = await api.post('/auth/google', { credential }, { timeout: 15000 });
      const { user, token, isNewUser, requiresRoleSelection, tempToken, requires2FA, availableMethods, methodSent, message } = response.data;
      
      if (requiresRoleSelection) {
        dispatch({ type: AUTH_ACTIONS.SET_LOADING, payload: false });
        return { success: true, requiresRoleSelection: true, tempToken };
      }

      if (requires2FA) {
        dispatch({ type: AUTH_ACTIONS.LOGOUT });
        return {
          success: true,
          requires2FA: true,
          email: response.data.email || user?.email,
          provider: response.data.provider || 'google',
          mfaChallengeToken: response.data.mfaChallengeToken || null,
          preAuthChallenge: response.data.preAuthChallenge || null,
          challengeExpiresAt: response.data.challengeExpiresAt || null,
          mfaMethods: response.data.mfaMethods || availableMethods || ['totp'],
          availableMethods: availableMethods || ['totp'],
          preferredMethod: response.data.preferredMethod || methodSent || 'totp',
          methodSent,
          requiresMfaSetup: Boolean(response.data.requiresMfaSetup),
          mandatoryByRole: Boolean(response.data.mandatoryByRole)
        };
      }
      
      dispatch({ type: AUTH_ACTIONS.LOGIN_SUCCESS, payload: { user, token } });
      toast.success(message || 'Google Login successful!');
      return { success: true, isNewUser };
    } catch (error) {
      const message = formatAuthErrorMessage(error, 'Google Login failed');
      dispatch({ type: AUTH_ACTIONS.LOGIN_FAILURE, payload: message });
      if (!error._userNotified) toast.error(message);
      return { success: false, error: message };
    }
  };

  const loginWithGithub = async (code) => {
    try {
      dispatch({ type: AUTH_ACTIONS.LOGIN_START });
      const response = await api.post('/auth/github', { code, clientId: process.env.REACT_APP_GITHUB_CLIENT_ID }, { timeout: 15000 });
      const { user, token, isNewUser, requiresRoleSelection, tempToken, requires2FA, availableMethods, methodSent, message } = response.data;
      
      if (requiresRoleSelection) {
        dispatch({ type: AUTH_ACTIONS.SET_LOADING, payload: false });
        return { success: true, requiresRoleSelection: true, tempToken };
      }

      if (requires2FA) {
        dispatch({ type: AUTH_ACTIONS.LOGOUT });
        return {
          success: true,
          requires2FA: true,
          email: response.data.email || user?.email,
          provider: response.data.provider || 'github',
          mfaChallengeToken: response.data.mfaChallengeToken || null,
          preAuthChallenge: response.data.preAuthChallenge || null,
          challengeExpiresAt: response.data.challengeExpiresAt || null,
          mfaMethods: response.data.mfaMethods || availableMethods || ['totp'],
          availableMethods: availableMethods || ['totp'],
          preferredMethod: response.data.preferredMethod || methodSent || 'totp',
          methodSent,
          requiresMfaSetup: Boolean(response.data.requiresMfaSetup),
          mandatoryByRole: Boolean(response.data.mandatoryByRole)
        };
      }
      
      dispatch({ type: AUTH_ACTIONS.LOGIN_SUCCESS, payload: { user, token } });
      toast.success(message || 'GitHub Login successful!');
      return { success: true, isNewUser };
    } catch (error) {
      const message = formatAuthErrorMessage(error, 'GitHub Login failed');
      dispatch({ type: AUTH_ACTIONS.LOGIN_FAILURE, payload: message });
      if (!error._userNotified) toast.error(message);
      return { success: false, error: message };
    }
  };

  const completeOAuthLogin = async (tempToken, role, additionalData = {}) => {
    try {
      dispatch({ type: AUTH_ACTIONS.LOGIN_START });
      const response = await api.post('/auth/oauth-complete', { tempToken, role, ...additionalData }, { timeout: 15000 });
      const { user, token, message } = response.data;
      
      dispatch({ type: AUTH_ACTIONS.LOGIN_SUCCESS, payload: { user, token } });
      toast.success(message || 'Login successful!');
      return { success: true };
    } catch (error) {
      const message = formatAuthErrorMessage(error, 'Failed to complete registration');
      dispatch({ type: AUTH_ACTIONS.LOGIN_FAILURE, payload: message });
      if (!error._userNotified) toast.error(message);
      return { success: false, error: message };
    }
  };

  const register = async (userData) => {
    try {
      dispatch({ type: AUTH_ACTIONS.REGISTER_START });
      const response = await api.post('/auth/register', userData);
      const { user, token, message, requiresVerification } = response.data;
      
      if (requiresVerification) {
        dispatch({ type: AUTH_ACTIONS.LOGOUT });
        toast.success(message || 'Registration successful!');
        return { success: true, requiresVerification: true, email: user.email };
      }
      
      dispatch({ type: AUTH_ACTIONS.REGISTER_SUCCESS, payload: { user, token } });
      toast.success(message || 'Registration successful!');
      return { success: true };
    } catch (error) {
      let message = error.response?.data?.message;
      if (error.response?.status === 429) {
        message = 'Too many attempts. Please try again later.';
      } else if (!message && error.response?.data?.errors && error.response.data.errors.length > 0) {
        const firstError = error.response.data.errors[0];
        const fieldName = firstError.path || firstError.param || 'Field';
        message = `${fieldName}: ${firstError.msg || firstError.message || 'Invalid value'}`;
      }
      message = message || 'Registration failed';
      
      dispatch({ type: AUTH_ACTIONS.REGISTER_FAILURE, payload: message });
      toast.error(message);
      return { success: false, error: message };
    }
  };

  const logout = async () => {
    try {
      const deviceId = localStorage.getItem('alumnex_device_id');
      if (deviceId) {
        await api.post('/notifications/devices/unregister', { deviceId }).catch(() => {});
      }
      await api.post('/auth/logout');
    } catch (error) {
      console.error('Logout API failed:', error);
    }
    dispatch({ type: AUTH_ACTIONS.LOGOUT });
    toast.success('Logged out successfully');
  };

  const changePassword = async (currentPassword, newPassword) => {
    try {
      const response = await api.post('/auth/change-password', { currentPassword, newPassword });
      toast.success(response.data.message);
      return { success: true };
    } catch (error) {
      const message = error.response?.data?.message || 'Password change failed';
      toast.error(message);
      return { success: false, error: message };
    }
  };

  const forgotPassword = async (email) => {
    try {
      const response = await api.post('/auth/forgot-password', { email });
      toast.success(response.data.message);
      return { success: true };
    } catch (error) {
      const message = error.response?.data?.message || 'Password reset failed';
      toast.error(message);
      return { success: false, error: message };
    }
  };

  const resetPassword = async (email, otp, newPassword) => {
    try {
      const response = await api.post('/auth/reset-password', { email, otp, newPassword });
      toast.success(response.data.message);
      return { success: true };
    } catch (error) {
      const message = error.response?.data?.message || 'Password reset failed';
      toast.error(message);
      return { success: false, error: message };
    }
  };

  const verifyEmail = async (email, otp) => {
    try {
      const response = await api.post('/auth/verify-email', { email, otp });
      const { user, token, message, inviteMfaSetup } = response.data;
      dispatch({ type: AUTH_ACTIONS.LOGIN_SUCCESS, payload: { user, token } });
      toast.success(message);
      return { success: true, inviteMfaSetup: Boolean(inviteMfaSetup), user };
    } catch (error) {
      const message = error.response?.data?.message || 'Email verification failed';
      toast.error(message);
      return { success: false, error: message };
    }
  };

  const resendVerification = async () => {
    try {
      const response = await api.post('/auth/resend-verification');
      toast.success(response.data.message);
      return { success: true };
    } catch (error) {
      const message = error.response?.data?.message || 'Failed to resend verification';
      toast.error(message);
      return { success: false, error: message };
    }
  };

  const send2FA = async (email, method, preAuthChallenge) => {
    try {
      const response = await api.post('/auth/send-2fa', { email, method, preAuthChallenge });
      toast.success(response.data.message);
      return { success: true };
    } catch (error) {
      const message = error.response?.data?.message || 'Failed to send OTP';
      toast.error(message);
      return { success: false, error: message };
    }
  };

  const verify2FA = async (email, otp, preAuthChallenge) => {
    try {
      const response = await api.post('/auth/verify-2fa', { email, otp, preAuthChallenge });
      const { user, token, message } = response.data;
      dispatch({ type: AUTH_ACTIONS.LOGIN_SUCCESS, payload: { user, token } });
      toast.success(message || 'Login successful');
      return { success: true };
    } catch (error) {
      const message = error.response?.data?.message || '2FA Verification failed';
      toast.error(message);
      return { success: false, error: message, code: error.response?.data?.code };
    }
  };

  const verifyTotp = async (code, mfaChallengeToken, trustDevice = false) => {
    try {
      const response = await api.post('/mfa/verify', {
        code,
        mfaChallengeToken,
        trustDevice: Boolean(trustDevice)
      });
      const { user, token, message } = response.data;
      dispatch({ type: AUTH_ACTIONS.LOGIN_SUCCESS, payload: { user, token } });
      toast.success(message || 'Login successful');
      return { success: true, user };
    } catch (error) {
      const message = error.response?.data?.message || 'Invalid authenticator code';
      return { success: false, error: message, code: error.response?.data?.code };
    }
  };

  const verifyRecoveryCode = async (recoveryCode, mfaChallengeToken) => {
    try {
      const response = await api.post('/mfa/recovery-code', {
        recoveryCode,
        mfaChallengeToken
      });
      const { user, token, message, remainingRecoveryCodes, lowCodesWarning } = response.data;
      dispatch({ type: AUTH_ACTIONS.LOGIN_SUCCESS, payload: { user, token } });
      toast.success(message || 'Signed in with recovery code');
      return { success: true, user, remainingRecoveryCodes, lowCodesWarning };
    } catch (error) {
      const message = error.response?.data?.message || 'Invalid or already used recovery code';
      return { success: false, error: message, code: error.response?.data?.code };
    }
  };

  const completeSession = (user, token) => {
    if (user && token) {
      dispatch({ type: AUTH_ACTIONS.LOGIN_SUCCESS, payload: { user, token } });
    }
  };

  const loginWithToken = async (token) => {
    try {
      dispatch({ type: AUTH_ACTIONS.LOGIN_START });
      mobileTokenStore.set(token);
      const response = await api.get('/auth/me', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const user = response.data.user;
      dispatch({ type: AUTH_ACTIONS.LOGIN_SUCCESS, payload: { user, token } });
      toast.success('Google Login successful!');
      return { success: true, user };
    } catch (error) {
      mobileTokenStore.clear();
      const message = error.response?.data?.message || 'Authentication failed';
      dispatch({ type: AUTH_ACTIONS.LOGIN_FAILURE, payload: message });
      toast.error(message);
      return { success: false, error: message };
    }
  };

  const setAuthUser = (user) => {
    dispatch({ type: AUTH_ACTIONS.UPDATE_USER, payload: user });
  };

  const clearError = () => {
    dispatch({ type: AUTH_ACTIONS.CLEAR_ERROR });
  };

  return {
    login,
    loginWithGoogle,
    loginWithGithub,
    completeOAuthLogin,
    loginWithToken,
    register,
    logout,
    changePassword,
    forgotPassword,
    resetPassword,
    verifyEmail,
    resendVerification,
    send2FA,
    verify2FA,
    verifyTotp,
    verifyRecoveryCode,
    completeSession,
    setAuthUser,
    clearError
  };
};
