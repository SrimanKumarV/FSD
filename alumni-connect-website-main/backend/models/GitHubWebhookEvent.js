const mongoose = require('mongoose');

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

const githubWebhookEventSchema = new mongoose.Schema({
  deliveryId: {
    type: String,
    required: true,
    trim: true,
    maxlength: 120
  },
  eventName: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80
  },
  action: {
    type: String,
    default: '',
    trim: true,
    maxlength: 80
  },
  repoFullName: {
    type: String,
    default: '',
    trim: true,
    maxlength: 250
  },
  githubRepoId: {
    type: String,
    default: '',
    trim: true,
    maxlength: 64
  },
  status: {
    type: String,
    enum: ['received', 'processed', 'ignored', 'failed'],
    default: 'received'
  },
  error: {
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
    default: () => new Date(Date.now() + THIRTY_DAYS_MS)
  }
}, {
  timestamps: true,
  collection: 'github_webhook_events'
});

githubWebhookEventSchema.index({ deliveryId: 1 }, { unique: true });
githubWebhookEventSchema.index({ githubRepoId: 1, createdAt: -1 });
githubWebhookEventSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('GitHubWebhookEvent', githubWebhookEventSchema);
