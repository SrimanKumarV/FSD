const mongoose = require('mongoose');

const platformIntegrationSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  platformName: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80
  },
  profileUrl: {
    type: String,
    required: true,
    trim: true
  },
  domain: {
    type: String,
    required: true,
    lowercase: true,
    trim: true,
    index: true
  },
  connectorType: {
    type: String,
    enum: ['builtin', 'rss', 'og_profile', 'webhook', 'manual'],
    default: 'og_profile'
  },
  feedUrl: {
    type: String,
    default: null
  },
  metadata: {
    handle: { type: String, default: null },
    title: { type: String, default: null },
    avatar: { type: String, default: null },
    description: { type: String, default: null },
    favicon: { type: String, default: null },
    verified: { type: Boolean, default: false }
  },
  syncStatus: {
    type: String,
    enum: ['active', 'manual_only', 'error'],
    default: 'active'
  },
  lastSyncedAt: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true
});

platformIntegrationSchema.index({ userId: 1, profileUrl: 1 }, { unique: true });

module.exports = mongoose.model('PlatformIntegration', platformIntegrationSchema);
