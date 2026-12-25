const mongoose = require('mongoose');

const mfaRecoveryRequestSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  email: {
    type: String,
    required: true,
    lowercase: true,
    trim: true,
    index: true
  },
  status: {
    type: String,
    enum: ['pending_email', 'pending_review', 'approved', 'denied', 'completed', 'expired'],
    default: 'pending_email',
    index: true
  },
  riskLevel: {
    type: String,
    enum: ['standard', 'high'],
    default: 'standard'
  },
  emailOtpHash: {
    type: String,
    select: false
  },
  emailOtpExpiresAt: {
    type: Date,
    select: false
  },
  emailOtpAttempts: {
    type: Number,
    default: 0,
    select: false
  },
  emailVerifiedAt: {
    type: Date,
    default: null
  },
  reason: {
    type: String,
    default: '',
    maxlength: 500
  },
  additionalVerificationNote: {
    type: String,
    default: '',
    maxlength: 500
  },
  reviewNote: {
    type: String,
    default: '',
    maxlength: 500
  },
  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  reviewedAt: {
    type: Date,
    default: null
  },
  completionTokenHash: {
    type: String,
    select: false
  },
  completionTokenExpiresAt: {
    type: Date,
    select: false
  },
  completedAt: {
    type: Date,
    default: null
  },
  cooldownUntil: {
    type: Date,
    default: null
  },
  ipPrefix: {
    type: String,
    default: ''
  },
  deviceLabel: {
    type: String,
    default: ''
  },
  expiresAt: {
    type: Date,
    required: true
  }
}, {
  timestamps: true
});

mfaRecoveryRequestSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
mfaRecoveryRequestSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('MfaRecoveryRequest', mfaRecoveryRequestSchema);
