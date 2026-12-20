const mongoose = require('mongoose');

const callRecordSchema = new mongoose.Schema({
  callId: {
    type: String,
    required: true,
    unique: true
  },
  caller: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  callee: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  groupId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ChatGroup'
  },
  participants: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  callType: {
    type: String,
    enum: ['audio', 'video', 'group'],
    default: 'audio'
  },
  status: {
    type: String,
    enum: ['ringing', 'connecting', 'connected', 'ended', 'rejected', 'missed', 'busy', 'failed'],
    default: 'ringing'
  },
  startedAt: {
    type: Date,
    default: Date.now
  },
  answeredAt: Date,
  endedAt: Date,
  ringExpiresAt: {
    type: Date,
    default: () => new Date(Date.now() + 60 * 1000)
  },
  durationSeconds: {
    type: Number,
    default: 0
  },
  endReason: {
    type: String,
    trim: true
  },
  endedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }
}, {
  timestamps: true
});

callRecordSchema.index({ caller: 1, createdAt: -1 });
callRecordSchema.index({ callee: 1, createdAt: -1 });
callRecordSchema.index({ participants: 1, createdAt: -1 });
callRecordSchema.index({ status: 1, ringExpiresAt: 1 });

module.exports = mongoose.model('CallRecord', callRecordSchema);
