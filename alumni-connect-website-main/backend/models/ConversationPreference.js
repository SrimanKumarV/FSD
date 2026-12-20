const mongoose = require('mongoose');

const conversationPreferenceSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  conversationId: {
    type: String,
    required: true,
    trim: true
  },
  isMuted: {
    type: Boolean,
    default: false
  },
  mutedUntil: {
    type: Date,
    default: null
  },
  isArchived: {
    type: Boolean,
    default: false
  },
  isPinned: {
    type: Boolean,
    default: false
  },
  pinnedAt: {
    type: Date,
    default: null
  },
  disappearingSeconds: {
    type: Number,
    default: 0, // 0 = disabled, e.g. 86400 = 24h, 604800 = 7d
    min: 0
  },
  draftText: {
    type: String,
    default: '',
    maxlength: 5000
  }
}, {
  timestamps: true
});

conversationPreferenceSchema.index({ user: 1, conversationId: 1 }, { unique: true });

module.exports = mongoose.model('ConversationPreference', conversationPreferenceSchema);
