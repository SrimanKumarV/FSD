const mongoose = require('mongoose');

const githubObjectMappingSchema = new mongoose.Schema({
  project: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceProject',
    required: true
  },
  repo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'GitHubConnectedRepo',
    required: true
  },
  objectType: {
    type: String,
    enum: ['issue', 'pull_request', 'commit', 'release', 'workflow_run', 'contributor'],
    required: true
  },
  githubId: {
    type: String,
    required: true,
    trim: true,
    maxlength: 120
  },
  githubNumber: {
    type: Number,
    default: null
  },
  commitSha: {
    type: String,
    default: null,
    trim: true,
    maxlength: 64
  },
  htmlUrl: {
    type: String,
    default: '',
    trim: true,
    maxlength: 1200
  },
  title: {
    type: String,
    default: '',
    maxlength: 500
  },
  state: {
    type: String,
    default: '',
    trim: true,
    maxlength: 60
  },
  authorLogin: {
    type: String,
    default: '',
    trim: true,
    maxlength: 120
  },
  authorAvatar: {
    type: String,
    default: '',
    trim: true,
    maxlength: 1000
  },
  branch: {
    type: String,
    default: '',
    trim: true,
    maxlength: 160
  },
  labels: {
    type: [String],
    default: []
  },
  eventTimestamp: {
    type: Date,
    default: Date.now
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  workspaceIssue: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceIssue',
    default: null
  },
  // Loop-prevention origin flag for bidirectional sync
  lastOrigin: {
    type: String,
    enum: ['alumnex', 'github'],
    default: 'github'
  },
  lastSyncedAt: {
    type: Date,
    default: Date.now
  },
  syncError: {
    type: String,
    default: null,
    maxlength: 500
  }
}, {
  timestamps: true,
  collection: 'github_object_mappings'
});

githubObjectMappingSchema.index({ repo: 1, objectType: 1, githubId: 1 }, { unique: true });
githubObjectMappingSchema.index({ project: 1, objectType: 1, eventTimestamp: -1 });
githubObjectMappingSchema.index(
  { workspaceIssue: 1 },
  { partialFilterExpression: { workspaceIssue: { $type: 'objectId' } } }
);

module.exports = mongoose.model('GitHubObjectMapping', githubObjectMappingSchema);
