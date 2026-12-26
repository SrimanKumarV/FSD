const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const axios = require('axios');
const { body, validationResult } = require('express-validator');
const { protect } = require('../middleware/auth');
const User = require('../models/User');
const { createDatabaseReadyMiddleware, isDatabaseError, sendDatabaseUnavailable } = require('../middleware/dbReady');
const authService = require('../services/authService');
const {
  loginLimiter,
  registerLimiter,
  otpSendLimiter,
  otpVerifyLimiter,
  passwordResetLimiter
} = require('../middleware/rateLimiters');

const requireAuthDbReady = createDatabaseReadyMiddleware(User);

const setTokenCookie = (res, token) => {
  res.cookie('token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
};

const setChallengeCookie = (res, result) => {
  const opts = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    maxAge: 10 * 60 * 1000
  };
  if (result.mfaChallengeToken) {
    res.cookie('mfa_challenge', result.mfaChallengeToken, opts);
  }
  if (result.preAuthChallenge) {
    res.cookie('pre_auth_challenge', result.preAuthChallenge, opts);
  }
};

const getTrustedDeviceCookie = (req) => req.cookies?.alumnex_trusted_device || null;

router.post('/google', requireAuthDbReady, async (req, res) => {
  try {
    const { credential } = req.body;
    const result = await authService.processGoogleLogin(credential, {
      provider: 'google',
      req,
      trustedDeviceToken: getTrustedDeviceCookie(req)
    });
    
    if (result.requiresRoleSelection) {
      return res.json({ success: true, ...result });
    }
    if (result.requires2FA) {
      setChallengeCookie(res, result);
      return res.json({ success: true, ...result });
    }
    
    setTokenCookie(res, result.token);
    res.json({ success: true, ...result });
  } catch (error) {
    if (isDatabaseError(error)) return sendDatabaseUnavailable(res, 5);
    console.error('Google auth error:', error);
    res.status(error.status || 401).json({ message: error.message || 'Invalid Google token' });
  }
});

router.post('/github', requireAuthDbReady, async (req, res) => {
  try {
    const { code, clientId } = req.body;
    if (!code) {
      return res.status(400).json({ message: 'GitHub authorization code is required' });
    }

    const result = await authService.processGithubLogin(code, clientId, {
      provider: 'github',
      req,
      trustedDeviceToken: getTrustedDeviceCookie(req)
    });
    
    if (result.requiresRoleSelection) {
      return res.json({ success: true, ...result });
    }
    if (result.requires2FA) {
      setChallengeCookie(res, result);
      return res.json({ success: true, ...result });
    }
    
    setTokenCookie(res, result.token);
    res.json({ success: true, ...result });
  } catch (error) {
    if (isDatabaseError(error)) return sendDatabaseUnavailable(res, 5);
    console.error('GitHub auth error:', error);
    res.status(error.status || 401).json({ message: error.message || 'Invalid GitHub authentication' });
  }
});

router.post('/oauth-complete', requireAuthDbReady, [
  body('tempToken', 'Token is required').exists(),
  body('role', 'Role must be student or alumni').isIn(['student', 'alumni']),
  body('country').optional().trim(),
  body('college').optional().trim(),
  body('department').optional().trim(),
  body('interests').optional().isArray()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { tempToken, role, country, college, department, interests } = req.body;
    const result = await authService.completeOAuth(tempToken, role, { country, college, department, interests });
    
    setTokenCookie(res, result.token);
    res.json({ success: true, ...result });
  } catch (error) {
    if (isDatabaseError(error)) return sendDatabaseUnavailable(res, 5);
    console.error('OAuth complete error:', error);
    res.status(error.status || 500).json({ message: error.message || 'Server error' });
  }
});

router.post('/register', requireAuthDbReady, registerLimiter, [
  body('name', 'Name is required').notEmpty().trim().isLength({ min: 2, max: 50 }),
  body('email', 'Please include a valid email').isEmail().normalizeEmail(),
  body('password', 'Password must be at least 6 characters').isLength({ min: 6 }),
  body('role', 'Role must be student, alumni, or college').isIn(['student', 'alumni', 'college']),
  body('studentInfo.course').optional().trim(),
  body('studentInfo.year').optional().isInt({ min: 1950 }),
  body('studentInfo.university').optional().trim(),
  body('alumniInfo.graduationYear').optional().isInt({ min: 1950, max: new Date().getFullYear() }),
  body('alumniInfo.company').optional().trim(),
  body('alumniInfo.position').optional().trim(),
  body('alumniInfo.industry').optional().trim(),
  body('alumniInfo.experience').optional().isInt({ min: 0 }),
  body('skills').optional().isArray(),
  body('interests').optional().isArray(),
  body('location').optional().trim(),
  body('bio').optional().trim().isLength({ max: 500 }),
  body('collegeInfo.establishedYear').optional().isInt({ min: 1000, max: new Date().getFullYear() }),
  body('collegeInfo.accreditation').optional().trim(),
  body('collegeInfo.officialUrl').optional().isURL(),
  body('college').optional().trim(),
  body('country').optional().trim(),
  body('department').optional().trim()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const result = await authService.register(req.body);
    res.status(201).json({ success: true, ...result });
  } catch (error) {
    if (isDatabaseError(error)) return sendDatabaseUnavailable(res, 5);
    console.error('Registration error:', error);
    res.status(error.status || 500).json({ message: error.message || 'Server error during registration' });
  }
});

router.post('/login', requireAuthDbReady, loginLimiter, [
  body('email', 'Please include a valid email').isEmail().normalizeEmail(),
  body('password', 'Password is required').exists()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { email, password } = req.body;
    const result = await authService.login(email, password, {
      req,
      trustedDeviceToken: getTrustedDeviceCookie(req)
    });
    
    if (result.requires2FA) {
      setChallengeCookie(res, result);
      return res.json({ success: true, ...result });
    }
    
    setTokenCookie(res, result.token);
    res.json({ success: true, ...result });
  } catch (error) {
    if (error.requiresVerification) {
      return res.status(error.status || 403).json(error);
    }
    if (isDatabaseError(error)) {
      return sendDatabaseUnavailable(res, 5);
    }
    console.error('Login error:', error);
    res.status(error.status || 500).json({ message: error.message || 'Server error during login' });
  }
});

router.get('/me', protect, async (req, res) => {
  try {
    const user = req.user;
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json({ success: true, user: typeof user.getPrivateProfile === 'function' ? user.getPrivateProfile() : user.getPublicProfile() });
  } catch (error) {
    console.error('Get profile error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/refresh', requireAuthDbReady, async (req, res) => {
  try {
    let token = req.body?.token;
    if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1];
    } else if (!token && req.cookies && req.cookies.token) {
      token = req.cookies.token;
    }

    const { token: newToken, user } = await authService.refreshToken(token);
    setTokenCookie(res, newToken);
    res.json({ success: true, token: newToken, user });
  } catch (error) {
    if (isDatabaseError(error)) return sendDatabaseUnavailable(res, 5);
    console.error('Token refresh error:', error.message || error);
    res.status(error.status || 401).json({ message: error.message || 'Session expired', code: 'REFRESH_FAILED' });
  }
});

router.post('/change-password', [
  protect,
  body('currentPassword', 'Current password is required').exists(),
  body('newPassword', 'New password must be at least 6 characters').isLength({ min: 6 })
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { currentPassword, newPassword } = req.body;
    const result = await authService.changePassword(req.user._id, currentPassword, newPassword, { req });
    res.json({ success: true, ...result });
  } catch (error) {
    if (isDatabaseError(error)) return sendDatabaseUnavailable(res, 5);
    console.error('Change password error:', error);
    res.status(error.status || 500).json({ message: error.message || 'Server error' });
  }
});

router.post('/forgot-password', requireAuthDbReady, passwordResetLimiter, [
  body('email', 'Please include a valid email').isEmail().normalizeEmail()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { email } = req.body;
    const result = await authService.forgotPassword(email, { req });
    res.json({ success: true, ...result });
  } catch (error) {
    if (isDatabaseError(error)) return sendDatabaseUnavailable(res, 5);
    console.error('Forgot password error:', error);
    res.status(error.status || 500).json({ message: error.message || 'Server error' });
  }
});

router.post('/verify-reset-otp', requireAuthDbReady, otpVerifyLimiter, [
  body('email', 'Valid email is required').isEmail().normalizeEmail(),
  body('otp', 'OTP is required').isLength({ min: 6, max: 6 })
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { email, otp } = req.body;
    const result = await authService.verifyResetOtp(email, otp);
    res.json({ success: true, ...result });
  } catch (error) {
    if (isDatabaseError(error)) return sendDatabaseUnavailable(res, 5);
    console.error('Verify reset OTP error:', error);
    res.status(error.status || 500).json({ message: error.message || 'Server error' });
  }
});

router.post('/reset-password', requireAuthDbReady, otpVerifyLimiter, [
  body('email', 'Valid email is required').isEmail().normalizeEmail(),
  body('otp', 'OTP is required').exists(),
  body('newPassword', 'New password must be at least 6 characters').isLength({ min: 6 }),
  body('confirmPassword').optional().isString()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { email, otp, newPassword, confirmPassword } = req.body;
    const result = await authService.resetPassword(email, otp, newPassword, confirmPassword, { req });
    res.json({ success: true, ...result });
  } catch (error) {
    if (isDatabaseError(error)) return sendDatabaseUnavailable(res, 5);
    console.error('Reset password error:', error);
    res.status(error.status || 500).json({ message: error.message || 'Server error' });
  }
});

router.post('/logout', async (req, res) => {
  try {
    const headerToken = req.headers.authorization && req.headers.authorization.startsWith('Bearer')
      ? req.headers.authorization.split(' ')[1]
      : null;
    const cookieToken = req.cookies?.token || null;
    const token = headerToken || cookieToken;

    if (token && require('../config/db').isDbReady()) {
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
        await User.updateOne({ _id: decoded.id }, { $set: { lastActive: new Date() } }).catch(() => {});
        if (decoded.sid) {
          const mfaService = require('../services/mfaService');
          await mfaService.revokeSessionById(decoded.id, decoded.sid).catch(() => {});
        }
      } catch (err) {
        // Token might already be expired; proceed with clearing cookies
      }
    }

    const cookieOptions = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax'
    };
    res.clearCookie('token', cookieOptions);
    res.clearCookie('pre_auth_challenge', cookieOptions);
    res.clearCookie('mfa_challenge', cookieOptions);
    res.json({ success: true, message: 'Logged out successfully' });
  } catch (error) {
    console.error('Logout error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/verify-email', requireAuthDbReady, otpVerifyLimiter, [
  body('email', 'Valid email is required').isEmail().normalizeEmail(),
  body('otp', 'OTP is required').exists()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { email, otp } = req.body;
    const result = await authService.verifyEmail(email, otp);
    
    setTokenCookie(res, result.token);
    res.json({ success: true, ...result });
  } catch (error) {
    if (isDatabaseError(error)) return sendDatabaseUnavailable(res, 5);
    console.error('Email verification error:', error);
    res.status(error.status || 500).json({ message: error.message || 'Server error' });
  }
});

router.post('/resend-verification', requireAuthDbReady, otpSendLimiter, [
  body('email', 'Valid email is required').isEmail().normalizeEmail()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { email } = req.body;
    const result = await authService.resendVerification(email);
    res.json({ success: true, ...result });
  } catch (error) {
    if (isDatabaseError(error)) return sendDatabaseUnavailable(res, 5);
    console.error('Resend verification error:', error);
    res.status(error.status || 500).json({ message: error.message || 'Server error' });
  }
});

router.post('/send-2fa', requireAuthDbReady, otpSendLimiter, [
  body('email', 'Valid email is required').isEmail().normalizeEmail(),
  body('method', 'Method must be email or sms').isIn(['email', 'sms'])
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { email, method } = req.body;
    const preAuthChallenge = req.body.preAuthChallenge || req.headers['x-pre-auth-challenge'] || req.cookies?.pre_auth_challenge;
    const result = await authService.send2FA(email, method, preAuthChallenge);
    res.json({ success: true, ...result });
  } catch (error) {
    if (isDatabaseError(error)) return sendDatabaseUnavailable(res, 5);
    console.error('Send 2FA error:', error);
    res.status(error.status || 500).json({ message: error.message || 'Server error' });
  }
});

router.post('/verify-2fa', requireAuthDbReady, otpVerifyLimiter, [
  body('email', 'Valid email is required').isEmail().normalizeEmail(),
  body('otp', 'OTP is required').exists()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { email, otp } = req.body;
    const preAuthChallenge = req.body.preAuthChallenge || req.headers['x-pre-auth-challenge'] || req.cookies?.pre_auth_challenge;
    const result = await authService.verify2FA(email, otp, preAuthChallenge, { req });
    
    res.clearCookie('pre_auth_challenge');
    res.clearCookie('mfa_challenge');
    setTokenCookie(res, result.token);
    res.json({ success: true, ...result });
  } catch (error) {
    if (isDatabaseError(error)) return sendDatabaseUnavailable(res, 5);
    console.error('Verify 2FA error:', error);
    res.status(error.status || 500).json({ message: error.message || 'Server error' });
  }
});

// Mobile proxy routes
const escapeHtml = (str = '') => String(str)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const resolveBackendBaseUrl = (req) => {
  const configured = (process.env.BACKEND_URL || process.env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(configured)) {
    return configured;
  }
  const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : (req.protocol || 'https');
  const rawHost = String(req.get('host') || '').trim();
  const safeHost = /^[a-zA-Z0-9.-]+(:\d+)?$/.test(rawHost) ? rawHost : 'alumnex-backend-9y5t.onrender.com';
  return `${proto}://${safeHost}`;
};

router.get('/mobile/github', (req, res) => {
  const activeClientId = process.env.GITHUB_MOBILE_CLIENT_ID || process.env.GITHUB_CLIENT_ID;
  if (!activeClientId) {
    return res.status(500).json({ message: 'GitHub OAuth not configured' });
  }
  const backendUrl = resolveBackendBaseUrl(req);
  const redirectUri = `${backendUrl}/api/auth/mobile/github/callback`;
  const stateNonce = crypto.randomBytes(16).toString('hex');
  const stateToken = jwt.sign(
    { nonce: stateNonce, type: 'mobile_github_oauth' },
    process.env.JWT_SECRET,
    { expiresIn: '15m' }
  );
  res.redirect(`https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(activeClientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=user:email&state=${encodeURIComponent(stateToken)}`);
});

router.get('/mobile/github/callback', (req, res) => {
  const { code, state } = req.query;
  if (state) {
    try {
      const decoded = jwt.verify(String(state), process.env.JWT_SECRET, { algorithms: ['HS256'] });
      if (decoded.type !== 'mobile_github_oauth') {
        return res.status(403).send('Invalid OAuth state');
      }
    } catch {
      return res.status(403).send('Expired or invalid OAuth state');
    }
  }
  const rawCode = typeof code === 'string' ? code.trim() : '';
  if (!rawCode || !/^[a-zA-Z0-9_\-]+$/.test(rawCode)) {
    return res.status(400).send('Invalid or missing authentication code');
  }
  const safeCode = encodeURIComponent(rawCode);
  const githubDeepLink = `com.alumnex.connect://oauth/github?code=${safeCode}`;
  res.send(`
    <html>
      <head>
        <title>Authenticating...</title>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>
          body { font-family: sans-serif; display: flex; justify-content: center; align-items: center; height: 100vh; flex-direction: column; background: white; margin: 0; }
          a { display: inline-block; margin-top: 20px; padding: 12px 24px; background: #4f46e5; color: white; text-decoration: none; border-radius: 8px; font-weight: bold; }
        </style>
      </head>
      <body>
        <h3>Authentication Successful!</h3>
        <p>Returning to app...</p>
        <a href="${escapeHtml(githubDeepLink)}">Click here if not redirected automatically</a>
        <script>
          window.location.href = ${JSON.stringify(githubDeepLink)};
        </script>
      </body>
    </html>
  `);
});

const resolveGoogleCredentials = () => {
  let clientId = (process.env.MOBILE_GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || '').trim();
  let clientSecret = (process.env.MOBILE_GOOGLE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || '').trim();

  // Guard against swapped or misconfigured credentials
  if (clientId.startsWith('GOCSPX-')) {
    if (clientSecret && clientSecret.endsWith('.apps.googleusercontent.com')) {
      const temp = clientId;
      clientId = clientSecret;
      clientSecret = temp;
    } else {
      if (!clientSecret) clientSecret = clientId;
      if (process.env.REACT_APP_GOOGLE_CLIENT_ID && process.env.REACT_APP_GOOGLE_CLIENT_ID.endsWith('.apps.googleusercontent.com')) {
        clientId = process.env.REACT_APP_GOOGLE_CLIENT_ID.trim();
      }
    }
  }

  return { clientId, clientSecret };
};

const getGoogleRedirectUri = (req) => {
  if (process.env.MOBILE_GOOGLE_REDIRECT_URI) {
    return process.env.MOBILE_GOOGLE_REDIRECT_URI.trim();
  }
  if (process.env.GOOGLE_REDIRECT_URI) {
    return process.env.GOOGLE_REDIRECT_URI.trim();
  }
  return `${resolveBackendBaseUrl(req)}/api/auth/mobile/google/callback`;
};

router.get('/mobile/google', (req, res) => {
  const { clientId, clientSecret } = resolveGoogleCredentials();
  if (!clientId || clientId.startsWith('GOCSPX-')) {
    return res.status(500).json({ message: 'Google OAuth client ID not properly configured' });
  }
  const redirectUri = getGoogleRedirectUri(req);

  // Generate secure CSRF state token signed with JWT_SECRET (15-minute expiration)
  const stateNonce = crypto.randomBytes(24).toString('hex');
  const stateToken = jwt.sign(
    { nonce: stateNonce, type: 'mobile_google_oauth', iat: Math.floor(Date.now() / 1000) },
    process.env.JWT_SECRET,
    { expiresIn: '15m' }
  );

  res.cookie('oauth_state', stateToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'none',
    maxAge: 15 * 60 * 1000
  });

  // Prefer standard Authorization Code flow if client secret is configured; fallback to token flow
  const responseType = clientSecret ? 'code' : 'token';
  const scope = clientSecret ? 'openid email profile' : 'email profile';

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: responseType,
    scope: scope,
    state: stateToken,
    prompt: 'select_account'
  });

  if (clientSecret) {
    params.append('access_type', 'offline');
  }

  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

router.get('/mobile/google/callback', async (req, res) => {
  const renderMobileHandoff = (deepLinkUrl, title, message, isError = false) => {
    const safeTitle = escapeHtml(title);
    const safeMessage = escapeHtml(message);
    return `
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="UTF-8">
        <title>${safeTitle}</title>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            background: #0f172a;
            color: #f8fafc;
            display: flex;
            align-items: center;
            justify-content: center;
            min-height: 100vh;
            margin: 0;
            padding: 24px;
            box-sizing: border-box;
            text-align: center;
          }
          .card {
            background: rgba(30, 41, 59, 0.95);
            border: 1px solid rgba(255, 255, 255, 0.1);
            border-radius: 20px;
            padding: 36px 28px;
            max-width: 440px;
            width: 100%;
            box-shadow: 0 20px 40px rgba(0,0,0,0.5);
          }
          .icon {
            width: 52px;
            height: 52px;
            margin: 0 auto 16px auto;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            background: ${isError ? 'rgba(239, 68, 68, 0.2)' : 'rgba(56, 189, 248, 0.2)'};
            color: ${isError ? '#ef4444' : '#38bdf8'};
            font-size: 24px;
            font-weight: bold;
          }
          h2 { margin: 0 0 12px; font-size: 22px; color: ${isError ? '#f87171' : '#ffffff'}; }
          p { margin: 0 0 24px; font-size: 14px; color: #94a3b8; line-height: 1.5; }
          .btn {
            display: inline-block;
            width: 100%;
            padding: 14px 20px;
            background: linear-gradient(135deg, #4f46e5, #06b6d4);
            color: #ffffff;
            font-weight: 600;
            font-size: 15px;
            text-decoration: none;
            border-radius: 12px;
            box-sizing: border-box;
            transition: opacity 0.2s;
          }
          .btn:active { opacity: 0.85; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="icon">${isError ? '!' : '✓'}</div>
          <h2>${safeTitle}</h2>
          <p>${safeMessage}</p>
          <a class="btn" id="return-btn" href="${escapeHtml(deepLinkUrl)}">Return to Alumnex Connect</a>
        </div>
        <script>
          setTimeout(function() {
            window.location.href = ${JSON.stringify(deepLinkUrl)};
          }, 150);
        </script>
      </body>
    </html>
  `;
  };

  // 1. Check for OAuth error / cancellation in query parameters
  if (req.query.error) {
    const errorDesc = req.query.error_description || req.query.error;
    console.warn('[Mobile Google OAuth] Error received from Google:', errorDesc);
    const deepLinkUrl = `com.alumnex.connect://oauth/google?error=${encodeURIComponent(errorDesc)}`;
    return res.status(400).send(renderMobileHandoff(deepLinkUrl, 'Sign In Cancelled', 'Google sign-in was not completed. Please return to the app to try again.', true));
  }

  // 2. Authorization Code Flow (Server-side token exchange)
  if (req.query.code) {
    const { code, state } = req.query;

    // Validate CSRF state
    if (!state) {
      console.warn('[Mobile Google OAuth] Missing state in callback');
      const deepLinkUrl = `com.alumnex.connect://oauth/google?error=${encodeURIComponent('Missing OAuth security state')}`;
      return res.status(403).send(renderMobileHandoff(deepLinkUrl, 'Security Verification Failed', 'Missing OAuth state token. Please retry logging in.', true));
    }

    try {
      const decoded = jwt.verify(state, process.env.JWT_SECRET, { algorithms: ['HS256'] });
      if (decoded.type !== 'mobile_google_oauth') {
        throw new Error('Invalid state type');
      }
      if (req.cookies?.oauth_state && req.cookies.oauth_state !== state) {
        throw new Error('OAuth cookie state mismatch');
      }
      res.clearCookie('oauth_state');
    } catch (stateErr) {
      console.warn('[Mobile Google OAuth] State verification failed:', stateErr.message);
      const deepLinkUrl = `com.alumnex.connect://oauth/google?error=${encodeURIComponent('Expired or invalid OAuth state')}`;
      return res.status(403).send(renderMobileHandoff(deepLinkUrl, 'Session Expired', 'Your sign-in request expired. Please return to the app and try again.', true));
    }

    const { clientId, clientSecret } = resolveGoogleCredentials();
    const redirectUri = getGoogleRedirectUri(req);

    if (!clientSecret) {
      console.error('[Mobile Google OAuth] GOOGLE_CLIENT_SECRET not configured on server');
      const deepLinkUrl = `com.alumnex.connect://oauth/google?error=${encodeURIComponent('GOOGLE_CLIENT_SECRET not configured on backend')}`;
      return res.status(500).send(renderMobileHandoff(deepLinkUrl, 'Server Setup Required', 'GOOGLE_CLIENT_SECRET must be configured on the backend server for authorization code flow.', true));
    }

    try {
      // Exchange authorization code for tokens securely at Google token endpoint
      const tokenResponse = await axios.post('https://oauth2.googleapis.com/token', {
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      });

      const { access_token, id_token } = tokenResponse.data;
      const credential = access_token || id_token;

      // Authenticate / create the Alumnex user
      const result = await authService.processGoogleLogin(credential, {
        provider: 'mobile_google',
        req,
        trustedDeviceToken: getTrustedDeviceCookie(req)
      });

      if (result.requiresRoleSelection) {
        const deepLinkUrl = `com.alumnex.connect://oauth/google?requiresRoleSelection=true&tempToken=${encodeURIComponent(result.tempToken)}`;
        return res.send(renderMobileHandoff(deepLinkUrl, 'Welcome to Alumnex!', 'Finalizing account setup. Redirecting to select your role...'));
      }

      if (result.requires2FA) {
        setChallengeCookie(res, result);
        const challengeParam = result.mfaChallengeToken
          ? `&mfaChallengeToken=${encodeURIComponent(result.mfaChallengeToken)}`
          : (result.preAuthChallenge ? `&preAuthChallenge=${encodeURIComponent(result.preAuthChallenge)}` : '');
        const setupFlag = result.requiresMfaSetup ? '&requiresMfaSetup=true' : '';
        const deepLinkUrl = `com.alumnex.connect://oauth/google?requires2FA=true&email=${encodeURIComponent(result.email || '')}${setupFlag}${challengeParam}`;
        return res.send(renderMobileHandoff(deepLinkUrl, 'Verification Required', 'Please complete two-step verification in Alumnex Connect...'));
      }

      // Establish session cookie
      setTokenCookie(res, result.token);

      const deepLinkUrl = `com.alumnex.connect://oauth/google?token=${encodeURIComponent(result.token)}`;
      return res.send(renderMobileHandoff(deepLinkUrl, 'Authentication Successful!', 'Returning to Alumnex Connect...'));
    } catch (err) {
      console.error('[Mobile Google OAuth] Code exchange error:', err.response?.data || err.message);
      const errMsg = err.response?.data?.error_description || err.message || 'Google token exchange failed';
      const deepLinkUrl = `com.alumnex.connect://oauth/google?error=${encodeURIComponent(errMsg)}`;
      return res.status(500).send(renderMobileHandoff(deepLinkUrl, 'Sign In Error', errMsg, true));
    }
  }

  // 3. Fallback for client-side hash fragment (Implicit token grant)
  res.send(`
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="UTF-8">
        <title>Authenticating...</title>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            background: #0f172a;
            color: #f8fafc;
            display: flex;
            align-items: center;
            justify-content: center;
            min-height: 100vh;
            margin: 0;
            padding: 24px;
            box-sizing: border-box;
            text-align: center;
          }
          .card {
            background: rgba(30, 41, 59, 0.95);
            border: 1px solid rgba(255, 255, 255, 0.1);
            border-radius: 20px;
            padding: 36px 28px;
            max-width: 440px;
            width: 100%;
            box-shadow: 0 20px 40px rgba(0,0,0,0.5);
          }
          h2 { margin: 0 0 12px; font-size: 22px; color: #ffffff; }
          p { margin: 0 0 24px; font-size: 14px; color: #94a3b8; line-height: 1.5; }
          .btn {
            display: inline-block;
            width: 100%;
            padding: 14px 20px;
            background: linear-gradient(135deg, #4f46e5, #06b6d4);
            color: #ffffff;
            font-weight: 600;
            font-size: 15px;
            text-decoration: none;
            border-radius: 12px;
            box-sizing: border-box;
          }
        </style>
      </head>
      <body>
        <div class="card">
          <h2 id="status-title">Authenticating...</h2>
          <p id="status-desc">Transferring session to Alumnex Connect app...</p>
          <a class="btn" id="return-link" href="#" style="display:none;">Return to App</a>
        </div>
        <script>
          try {
            const hash = window.location.hash.substring(1);
            const params = new URLSearchParams(hash);
            const token = params.get('access_token');
            const error = params.get('error') || params.get('error_description');

            if (token) {
              const redirectUrl = 'com.alumnex.connect://oauth/google?credential=' + encodeURIComponent(token);
              document.getElementById('return-link').href = redirectUrl;
              document.getElementById('return-link').style.display = 'inline-block';
              window.location.href = redirectUrl;
            } else if (error) {
              document.getElementById('status-title').innerText = 'Authentication Failed';
              document.getElementById('status-desc').innerText = error;
              const redirectUrl = 'com.alumnex.connect://oauth/google?error=' + encodeURIComponent(error);
              document.getElementById('return-link').href = redirectUrl;
              document.getElementById('return-link').style.display = 'inline-block';
              window.location.href = redirectUrl;
            } else {
              document.getElementById('status-title').innerText = 'No Credentials Received';
              document.getElementById('status-desc').innerText = 'No authorization details received from Google. Please return to the app and retry.';
              document.getElementById('return-link').href = 'com.alumnex.connect://';
              document.getElementById('return-link').style.display = 'inline-block';
            }
          } catch (e) {
            document.getElementById('status-title').innerText = 'Processing Error';
            document.getElementById('status-desc').innerText = e.message;
          }
        </script>
      </body>
    </html>
  `);
});

/**
 * @route   GET /api/auth/csrf-token
 * @desc    Retrieve or initialize a CSRF token for the frontend client
 * @access  Public
 */
router.get('/csrf-token', (req, res) => {
  const token = req.cookies['XSRF-TOKEN'] || res.getHeader('X-CSRF-Token');
  res.json({ success: true, csrfToken: token });
});

module.exports = router;
