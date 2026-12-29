const mongoose = require('mongoose');

const DEFAULT_OUTBOX_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

const notificationOutboxSchema = new mongoose.Schema({
  // Idempotency key preventing duplicate durable event records
  eventKey: {
    type: String,
    required: [true, 'eventKey is required'],
    trim: true,
    maxlength: 200
  },

  // Optional link to the in-app Notification document
  notificationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Notification',
    default: null
  },

  recipient: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'recipient is required']
  },

  type: {
    type: String,
    required: [true, 'type is required'],
    trim: true,
    maxlength: 80
  },

  payload: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },

  channels: {
    type: [String],
    enum: ['in-app', 'email', 'webPush', 'androidPush'],
    default: ['webPush', 'androidPush']
  },

  status: {
    type: String,
    enum: ['pending', 'processing', 'sent', 'failed', 'dead'],
    default: 'pending'
  },

  attempts: {
    type: Number,
    default: 0,
    min: 0
  },

  maxAttempts: {
    type: Number,
    default: 5,
    min: 1,
    max: 10
  },

  nextAttemptAt: {
    type: Date,
    default: Date.now
  },

  lockedAt: {
    type: Date,
    default: null
  },

  lockedBy: {
    type: String,
    default: null,
    maxlength: 120
  },

  lastError: {
    type: String,
    default: null,
    maxlength: 500
  },

  processedAt: {
    type: Date,
    default: null
  },

  expiresAt: {
    type: Date,
    default: () => new Date(Date.now() + DEFAULT_OUTBOX_TTL_MS)
  }
}, {
  timestamps: true
});

// Unique idempotency constraint
notificationOutboxSchema.index({ eventKey: 1 }, { unique: true });

// ESR index for bounded worker polling
notificationOutboxSchema.index({ status: 1, nextAttemptAt: 1 });

// Stale-lock recovery index after crash/restart
notificationOutboxSchema.index({ status: 1, lockedAt: 1 });

// Automatic Atlas TTL cleanup for old records
notificationOutboxSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('NotificationOutbox', notificationOutboxSchema);
