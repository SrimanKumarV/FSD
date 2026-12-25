const mongoose = require('mongoose');

const mfaChallengeSchema = new mongoose.Schema({
  challengeIdHash: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  purpose: {
    type: String,
    enum: ['login', 'oauth_login', 'mfa_setup', 'step_up', 'recovery_reset'],
    required: true
  },
  provider: {
    type: String,
    enum: ['password', 'google', 'github', 'mobile_google', 'mobile_github', 'email', 'internal'],
    default: 'password'
  },
  attempts: {
    type: Number,
    default: 0
  },
  maxAttempts: {
    type: Number,
    default: 5
  },
  consumedAt: {
    type: Date,
    default: null
  },
  expiresAt: {
    type: Date,
    required: true
  },
  ipAddress: {
    type: String,
    default: ''
  },
  userAgent: {
    type: String,
    default: ''
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  }
}, {
  timestamps: true
});

// TTL index automatically removes expired challenges across all Render instances
mfaChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
mfaChallengeSchema.index({ userId: 1, purpose: 1, consumedAt: 1 });

module.exports = mongoose.model('MfaChallenge', mfaChallengeSchema);
