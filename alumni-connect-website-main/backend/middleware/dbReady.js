const mongoose = require('mongoose');

const DB_UNAVAILABLE_MESSAGE = 'Service is temporarily unavailable while connecting to the database. Please try again in a moment.';

function isDatabaseError(err) {
  if (!err) return false;
  const name = String(err.name || '').toLowerCase();
  const message = String(err.message || '').toLowerCase();

  return (
    name === 'mongooseserverselectionerror' ||
    name === 'mongoserverselectionerror' ||
    name === 'mongonetworkerror' ||
    name === 'mongonetworktimeouterror' ||
    name === 'mongooseerror' && message.includes('buffering timed out') ||
    message.includes('buffering timed out') ||
    message.includes('topology is closed') ||
    message.includes('client must be connected') ||
    message.includes('server selection timed out') ||
    message.includes('connection timed out') ||
    err.code === 'DB_UNAVAILABLE'
  );
}

/**
 * Checks whether Mongoose currently has an active connection (readyState === 1).
 * In isolated unit tests where Mongoose models are explicitly replaced with Jest mocks,
 * allows execution to continue unless FORCE_DB_READINESS_CHECK === 'true'.
 */
function isDatabaseOperationalForRequest(modelOrModels = null) {
  if (mongoose.connection && mongoose.connection.readyState === 1) {
    return true;
  }

  if (process.env.NODE_ENV === 'test' && process.env.FORCE_DB_READINESS_CHECK !== 'true') {
    const models = Array.isArray(modelOrModels) ? modelOrModels : [modelOrModels].filter(Boolean);
    const hasMockedModel = models.some((m) => Boolean(
      m && (
        m.findOne?._isMockFunction ||
        m.findById?._isMockFunction ||
        m.find?._isMockFunction ||
        m.create?._isMockFunction
      )
    ));
    if (hasMockedModel) {
      return true;
    }
  }

  return false;
}

function sendDatabaseUnavailable(res, retryAfterSeconds = 5) {
  if (typeof res.set === 'function') {
    res.set('Retry-After', String(retryAfterSeconds));
  }
  return res.status(503).json({
    success: false,
    code: 'DB_UNAVAILABLE',
    retryable: true,
    retryAfterSeconds,
    message: DB_UNAVAILABLE_MESSAGE
  });
}

function createDatabaseReadyMiddleware(modelOrModels = null) {
  return function databaseReadyGuard(req, res, next) {
    if (isDatabaseOperationalForRequest(modelOrModels)) {
      return next();
    }
    return sendDatabaseUnavailable(res, 5);
  };
}

/**
 * Express middleware that fast-fails database-dependent requests with HTTP 503
 * instead of letting Mongoose buffer operations for 10,000ms.
 */
function requireDatabaseReady(req, res, next) {
  if (isDatabaseOperationalForRequest()) {
    return next();
  }
  return sendDatabaseUnavailable(res, 5);
}

module.exports = {
  DB_UNAVAILABLE_MESSAGE,
  isDatabaseError,
  isDatabaseOperationalForRequest,
  sendDatabaseUnavailable,
  createDatabaseReadyMiddleware,
  requireDatabaseReady
};
