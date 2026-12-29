const mongoose = require('mongoose');

const githubConnectionSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  githubUserId: {
    type: String,
    required: true,
    trim: true,
    maxlength: 64
  },
  githubLogin: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100
  },
  displayName: {
    type: String,
    default: '',
    trim: true,
    maxlength: 160
  },
  avatarUrl: {
    type: String,
    default: '',
    trim: true,
    maxlength: 1000
  },
  profileUrl: {
    type: String,
    default: '',
    trim: true,
    maxlength: 1000
  },
  // Stored exclusively as AES-256-GCM ciphertext (`iv:authTag:encryptedHex`).
  // select: false guarantees it is never returned by normal queries.
  encryptedAccessToken: {
    type: String,
    required: true,
    select: false
  },
  tokenType: {
    type: String,
    default: 'bearer',
    trim: true,
    maxlength: 40
  },
  scopes: {
    type: [String],
    default: []
  },
  status: {
    type: String,
    enum: ['connected', 'expired', 'revoked', 'disconnected'],
    default: 'connected'
  },
  lastError: {
    type: String,
    default: null,
    maxlength: 500
  },
  connectedAt: {
    type: Date,
    default: Date.now
  },
  lastVerifiedAt: {
    type: Date,
    default: Date.now
  },
  disconnectedAt: {
    type: Date,
    default: null
  }
}, {
  timestamps: true,
  collection: 'github_connections'
});

githubConnectionSchema.index({ user: 1 }, { unique: true });
githubConnectionSchema.index({ githubUserId: 1 });

module.exports = mongoose.model('GitHubConnection', githubConnectionSchema);
