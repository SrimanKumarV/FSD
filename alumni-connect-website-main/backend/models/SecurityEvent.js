const mongoose = require('mongoose');

const securityEventSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    index: true,
    default: null
  },
  email: {
    type: String,
    lowercase: true,
    trim: true,
    default: ''
  },
  eventType: {
    type: String,
    required: true,
    index: true
  },
  severity: {
    type: String,
    enum: ['info', 'warning', 'critical'],
    default: 'info'
  },
  description: {
    type: String,
    default: '',
    maxlength: 300
  },
  ipPrefix: {
    type: String,
    default: '',
    maxlength: 64
  },
  deviceLabel: {
    type: String,
    default: '',
    maxlength: 120
  },
  instanceId: {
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

securityEventSchema.index({ userId: 1, createdAt: -1 });
securityEventSchema.index({ createdAt: -1 });
// Retain security audit logs for 365 days automatically
securityEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 365 * 24 * 60 * 60 });

module.exports = mongoose.model('SecurityEvent', securityEventSchema);
