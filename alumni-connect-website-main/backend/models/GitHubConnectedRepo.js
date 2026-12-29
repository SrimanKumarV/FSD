const mongoose = require('mongoose');

const githubConnectedRepoSchema = new mongoose.Schema({
  project: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceProject',
    required: true
  },
  connectedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  connection: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'GitHubConnection',
    required: true
  },
  githubRepoId: {
    type: String,
    required: true,
    trim: true,
    maxlength: 64
  },
  owner: {
    type: String,
    required: true,
    trim: true,
    maxlength: 120
  },
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 120
  },
  fullName: {
    type: String,
    required: true,
    trim: true,
    maxlength: 250
  },
  description: {
    type: String,
    default: '',
    maxlength: 1000
  },
  htmlUrl: {
    type: String,
    default: '',
    trim: true,
    maxlength: 1000
  },
  isPrivate: {
    type: Boolean,
    default: false
  },
  defaultBranch: {
    type: String,
    default: 'main',
    trim: true,
    maxlength: 120
  },
  language: {
    type: String,
    default: '',
    trim: true,
    maxlength: 80
  },
  openIssuesCount: {
    type: Number,
    default: 0,
    min: 0
  },
  stargazersCount: {
    type: Number,
    default: 0,
    min: 0
  },
  forksCount: {
    type: Number,
    default: 0,
    min: 0
  },
  webhookId: {
    type: String,
    default: null,
    maxlength: 64
  },
  webhookStatus: {
    type: String,
    enum: ['none', 'active', 'error'],
    default: 'none'
  },
  syncStatus: {
    type: String,
    enum: ['idle', 'syncing', 'synced', 'error'],
    default: 'idle'
  },
  lastSyncedAt: {
    type: Date,
    default: null
  },
  lastSyncError: {
    type: String,
    default: null,
    maxlength: 500
  },
  rateLimitRemaining: {
    type: Number,
    default: null
  },
  rateLimitResetAt: {
    type: Date,
    default: null
  },
  syncConfig: {
    commits: { type: Boolean, default: true },
    issues: { type: Boolean, default: true },
    pullRequests: { type: Boolean, default: true },
    releases: { type: Boolean, default: true },
    workflows: { type: Boolean, default: true }
  }
}, {
  timestamps: true,
  collection: 'github_connected_repos'
});

githubConnectedRepoSchema.index({ project: 1, githubRepoId: 1 }, { unique: true });
githubConnectedRepoSchema.index({ githubRepoId: 1 });
githubConnectedRepoSchema.index({ fullName: 1 });

module.exports = mongoose.model('GitHubConnectedRepo', githubConnectedRepoSchema);
