const mongoose = require('mongoose');

const activityEventSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  integrationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PlatformIntegration',
    required: true,
    index: true
  },
  surface: {
    type: String,
    enum: ['devpulse', 'activity_hub', 'both'],
    default: 'both'
  },
  kind: {
    type: String,
    enum: ['profile_linked', 'post', 'submission', 'manual_log'],
    required: true
  },
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 240
  },
  url: {
    type: String,
    default: null,
    trim: true
  },
  sourceType: {
    type: String,
    enum: ['auto', 'self_reported'],
    default: 'auto'
  },
  occurredAt: {
    type: Date,
    default: Date.now,
    index: true
  }
}, {
  timestamps: true
});

activityEventSchema.index({ userId: 1, occurredAt: -1 });

module.exports = mongoose.model('ActivityEvent', activityEventSchema);
