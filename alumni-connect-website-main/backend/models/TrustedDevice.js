const mongoose = require('mongoose');

const trustedDeviceSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  tokenHash: {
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
  lastUsedAt: {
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

trustedDeviceSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
trustedDeviceSchema.index({ userId: 1, revokedAt: 1, expiresAt: 1 });

module.exports = mongoose.model('TrustedDevice', trustedDeviceSchema);
