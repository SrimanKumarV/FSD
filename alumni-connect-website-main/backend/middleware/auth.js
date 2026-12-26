const jwt = require('jsonwebtoken');
const User = require('../models/User');
const UserSession = require('../models/UserSession');
const { isDatabaseOperationalForRequest, isDatabaseError, sendDatabaseUnavailable } = require('./dbReady');

const SESSION_TOUCH_THROTTLE_MS = Math.max(30000, Number(process.env.SESSION_TOUCH_THROTTLE_MS || 3 * 60 * 1000));
const sessionTouchCache = new Map();

// Helper: reject any restricted/challenge/OAuth temp token from being used as a session token
const isRestrictedToken = (decoded) => Boolean(!decoded || !decoded.id || decoded.type || decoded.provider);

// Middleware to protect routes
const protect = async (req, res, next) => {
  // Collect candidate tokens: prefer Authorization Bearer header, fallback to cookie
  const headerToken = req.headers.authorization && req.headers.authorization.startsWith('Bearer')
    ? req.headers.authorization.split(' ')[1]
    : null;
  const cookieToken = req.cookies?.token || null;

  const candidateTokens = [headerToken, cookieToken].filter(Boolean);

  if (candidateTokens.length === 0) {
    return res.status(401).json({ message: 'Not authorized, no token provided', code: 'NO_TOKEN' });
  }

  let lastError = null;

  for (const token of candidateTokens) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
      if (isRestrictedToken(decoded)) {
        return res.status(401).json({ message: 'Restricted token cannot access protected resources', code: 'INVALID_TOKEN_TYPE' });
      }
      if (!isDatabaseOperationalForRequest(User)) {
        return sendDatabaseUnavailable(res, 5);
      }
      const user = await User.findById(decoded.id).select('-password');

      if (!user) {
        return res.status(401).json({ message: 'User not found', code: 'USER_NOT_FOUND' });
      }

      if (!user.isActive) {
        return res.status(401).json({ message: 'User account is deactivated', code: 'ACCOUNT_DEACTIVATED' });
      }
      if (user.isSuspended) {
        return res.status(403).json({ message: 'User account is suspended', code: 'ACCOUNT_SUSPENDED' });
      }

      // Enforce global session revocation (password reset, logout-all, MFA recovery)
      if (decoded.sv !== undefined && Number(decoded.sv) < Number(user.sessionVersion || 0)) {
        return res.status(401).json({ message: 'Session has been revoked. Please sign in again.', code: 'SESSION_REVOKED' });
      }

      // Enforce individual session revocation when token carries a session ID
      if (decoded.sid && UserSession && typeof UserSession.findOne === 'function') {
        try {
          const session = await UserSession.findOne({ sessionId: decoded.sid, userId: user._id }).select('revokedAt expiresAt');
          if (session && (session.revokedAt || new Date(session.expiresAt).getTime() <= Date.now())) {
            return res.status(401).json({ message: 'This session has been signed out. Please sign in again.', code: 'SESSION_REVOKED' });
          }
          if (session) {
            const sessionKey = String(session._id);
            const nowMs = Date.now();
            const lastTouch = sessionTouchCache.get(sessionKey) || (session.lastActiveAt ? new Date(session.lastActiveAt).getTime() : 0);
            if (!lastTouch || (nowMs - lastTouch) >= SESSION_TOUCH_THROTTLE_MS) {
              if (sessionTouchCache.size >= 2000) {
                const oldestKey = sessionTouchCache.keys().next().value;
                if (oldestKey !== undefined) sessionTouchCache.delete(oldestKey);
              }
              sessionTouchCache.set(sessionKey, nowMs);
              UserSession.updateOne({ _id: session._id }, { $set: { lastActiveAt: new Date(nowMs) } }).catch(() => {});
            }
          }
        } catch {
          // Graceful fallback in isolated unit tests without UserSession collection mocked
        }
      }

      req.user = user;
      req.sessionId = decoded.sid || null;
      req.tokenClaims = decoded;
      // Update last active in background
      user.updateLastActive().catch(() => { });
      return next();
    } catch (err) {
      if (isDatabaseError(err)) {
        return sendDatabaseUnavailable(res, 5);
      }
      lastError = err;
    }
  }

  const isExpired = lastError?.name === 'TokenExpiredError';
  return res.status(401).json({
    message: isExpired ? 'Session expired, please refresh' : 'Not authorized, token failed',
    code: isExpired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN'
  });
};

// Middleware for optional authentication (populates req.user if valid token present, never rejects)
const optionalAuth = async (req, res, next) => {
  const headerToken = req.headers.authorization && req.headers.authorization.startsWith('Bearer')
    ? req.headers.authorization.split(' ')[1]
    : null;
  const cookieToken = req.cookies?.token || null;
  const candidateTokens = [headerToken, cookieToken].filter(Boolean);

  if (candidateTokens.length === 0) {
    return next();
  }

  for (const token of candidateTokens) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
      if (isRestrictedToken(decoded)) continue;
      const user = await User.findById(decoded.id).select('-password');
      if (user && user.isActive && !user.isSuspended) {
        if (decoded.sv !== undefined && Number(decoded.sv) < Number(user.sessionVersion || 0)) {
          continue;
        }
        req.user = user;
        req.sessionId = decoded.sid || null;
        req.tokenClaims = decoded;
        user.updateLastActive().catch(() => { });
        return next();
      }
    } catch (err) {
      // Continue to next candidate or proceed as unauthenticated guest
    }
  }

  return next();
};

// Middleware to check if user is admin (enforces mandatory MFA claim when token carries mfa flag)
const admin = (req, res, next) => {
  if (req.user && req.user.role === 'admin') {
    if (req.tokenClaims && req.tokenClaims.mfa === false) {
      return res.status(403).json({
        message: 'Multi-factor authentication is required for administrator access.',
        code: 'ADMIN_MFA_REQUIRED'
      });
    }
    next();
  } else {
    return res.status(403).json({ message: 'Not authorized as admin' });
  }
};

// Middleware to check if user is alumni
const alumni = (req, res, next) => {
  if (req.user && req.user.role === 'alumni') {
    next();
  } else {
    return res.status(403).json({ message: 'Not authorized as alumni' });
  }
};

// Middleware to check if user is student
const student = (req, res, next) => {
  if (req.user && req.user.role === 'student') {
    next();
  } else {
    return res.status(403).json({ message: 'Not authorized as student' });
  }
};

// Middleware to check if user is alumni or admin
const alumniOrAdmin = (req, res, next) => {
  if (req.user && (req.user.role === 'alumni' || req.user.role === 'admin')) {
    next();
  } else {
    return res.status(403).json({ message: 'Not authorized as alumni or admin' });
  }
};

// Middleware to check if user is student or admin
const studentOrAdmin = (req, res, next) => {
  if (req.user && (req.user.role === 'student' || req.user.role === 'admin')) {
    next();
  } else {
    return res.status(403).json({ message: 'Not authorized as student or admin' });
  }
};

// Middleware to check if user is verified
const verified = (req, res, next) => {
  if (req.user && req.user.isVerified) {
    next();
  } else {
    return res.status(403).json({ message: 'Account not verified' });
  }
};

// Middleware to check if user is approved (for alumni)
const approved = (req, res, next) => {
  if (req.user && req.user.isApproved) {
    next();
  } else {
    return res.status(403).json({ message: 'Account not approved' });
  }
};

// Middleware to check if user can access resource
const canAccessResource = (resourceField = 'userId') => {
  return (req, res, next) => {
    const resourceUserId = req.params[resourceField] || req.body[resourceField];

    if (!resourceUserId) {
      return res.status(400).json({ message: 'Resource user ID not provided' });
    }

    // Admin can access any resource
    if (req.user.role === 'admin') {
      return next();
    }

    // User can access their own resource
    if (req.user._id.toString() === resourceUserId.toString()) {
      return next();
    }

    return res.status(403).json({ message: 'Not authorized to access this resource' });
  };
};

// Middleware to check if user is resource owner
const isResourceOwner = (resourceField = 'userId') => {
  return (req, res, next) => {
    const resourceUserId = req.params[resourceField] || req.body[resourceField];

    if (!resourceUserId) {
      return res.status(400).json({ message: 'Resource user ID not provided' });
    }

    // Admin can access any resource
    if (req.user.role === 'admin') {
      return next();
    }

    // User can only access their own resource
    if (req.user._id.toString() === resourceUserId.toString()) {
      return next();
    }

    return res.status(403).json({ message: 'Not authorized to access this resource' });
  };
};

// Middleware to check if user can moderate content
const canModerate = (req, res, next) => {
  if (req.user && (req.user.role === 'admin' || req.user.role === 'alumni')) {
    next();
  } else {
    return res.status(403).json({ message: 'Not authorized to moderate content' });
  }
};

// Middleware to check if user can create contests
const canCreateContest = (req, res, next) => {
  if (req.user && (req.user.role === 'admin' || req.user.role === 'alumni')) {
    next();
  } else {
    return res.status(403).json({ message: 'Not authorized to create contests' });
  }
};

// Middleware to check if user can post jobs
const canPostJob = (req, res, next) => {
  if (req.user && (req.user.role === 'admin' || req.user.role === 'alumni')) {
    next();
  } else {
    return res.status(403).json({ message: 'Not authorized to post jobs' });
  }
};

// Middleware to check if user can create events
const canCreateEvent = (req, res, next) => {
  if (req.user && (req.user.role === 'admin' || req.user.role === 'alumni')) {
    next();
  } else {
    return res.status(403).json({ message: 'Not authorized to create events' });
  }
};

// Middleware to check if user can send messages
const canSendMessage = (req, res, next) => {
  if (req.user && req.user.isActive) {
    next();
  } else {
    return res.status(403).json({ message: 'Not authorized to send messages' });
  }
};

// Middleware to check if user can request mentorship
const canRequestMentorship = (req, res, next) => {
  if (req.user && req.user.role === 'student' && req.user.isActive) {
    next();
  } else {
    return res.status(403).json({ message: 'Not authorized to request mentorship' });
  }
};

// Middleware to check if user can be a mentor
const canBeMentor = (req, res, next) => {
  if (req.user && req.user.role === 'alumni' && req.user.isActive && req.user.isApproved) {
    next();
  } else {
    return res.status(403).json({ message: 'Not authorized to be a mentor' });
  }
};

// Middleware to check if user can participate in contests
const canParticipateInContest = (req, res, next) => {
  if (req.user && req.user.isActive) {
    next();
  } else {
    return res.status(403).json({ message: 'Not authorized to participate in contests' });
  }
};

// Middleware to check if user can post in forum
const canPostInForum = (req, res, next) => {
  if (req.user && req.user.isActive && req.user.isVerified) {
    next();
  } else {
    return res.status(403).json({ message: 'Not authorized to post in forum' });
  }
};

// Middleware to check if user can edit their own content
const canEditOwnContent = (contentField = 'author') => {
  return (req, res, next) => {
    const contentAuthorId = req.params[contentField] || req.body[contentField];

    if (!contentAuthorId) {
      return res.status(400).json({ message: 'Content author ID not provided' });
    }

    // Admin can edit any content
    if (req.user.role === 'admin') {
      return next();
    }

    // User can only edit their own content
    if (req.user._id.toString() === contentAuthorId.toString()) {
      return next();
    }

    return res.status(403).json({ message: 'Not authorized to edit this content' });
  };
};

// Middleware to check if user can delete their own content
const canDeleteOwnContent = (contentField = 'author') => {
  return (req, res, next) => {
    const contentAuthorId = req.params[contentField] || req.body[contentField];

    if (!contentAuthorId) {
      return res.status(400).json({ message: 'Content author ID not provided' });
    }

    // Admin can delete any content
    if (req.user.role === 'admin') {
      return next();
    }

    // User can only delete their own content
    if (req.user._id.toString() === contentAuthorId.toString()) {
      return next();
    }

    return res.status(403).json({ message: 'Not authorized to delete this content' });
  };
};

module.exports = {
  protect,
  optionalAuth,
  admin,
  alumni,
  student,
  alumniOrAdmin,
  studentOrAdmin,
  verified,
  approved,
  canAccessResource,
  isResourceOwner,
  canModerate,
  canCreateContest,
  canPostJob,
  canCreateEvent,
  canSendMessage,
  canRequestMentorship,
  canBeMentor,
  canParticipateInContest,
  canPostInForum,
  canEditOwnContent,
  canDeleteOwnContent
};
