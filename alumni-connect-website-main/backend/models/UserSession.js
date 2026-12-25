const mongoose = require('mongoose');

const userSessionSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  sessionId: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  deviceLabel: {
    type: String,
    default: 'Unknown device',
    maxlength: 120
  },
  browser: {
    type: String,
    default: 'Unknown browser',
    maxlength: 60
  },
  os: {
    type: String,
    default: 'Unknown OS',
    maxlength: 60
  },
  ipPrefix: {
    type: String,
    default: '',
    maxlength: 64
  },
  authMethod: {
    type: String,
    enum: ['password', 'google', 'github', 'mobile_google', 'mobile_github', 'totp', 'recovery_code', 'trusted_device', 'legacy_otp', 'email_verify', 'oauth_signup'],
    default: 'password'
  },
  mfaVerified: {
    type: Boolean,
    default: false
  },
  lastActiveAt: {
    type: Date,
    default: Date.now
  },
  expiresAt: {
    type: Date,
    required: true
  },
  revokedAt: {
    type: Date,
    default: null
  }
}, {
  timestamps: true
});

userSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
userSessionSchema.index({ userId: 1, revokedAt: 1, expiresAt: 1 });

module.exports = mongoose.model('UserSession', userSessionSchema);
