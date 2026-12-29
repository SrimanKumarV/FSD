const mongoose = require('mongoose');

const workspaceActivitySchema = new mongoose.Schema({
  project: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceProject',
    required: true
  },
  issue: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceIssue',
    default: null
  },
  actor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  action: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80
  },
  entityType: {
    type: String,
    enum: ['project', 'member', 'issue', 'sprint', 'epic', 'release', 'component', 'workflow', 'comment', 'automation'],
    default: 'project'
  },
  entityId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null
  },
  summary: {
    type: String,
    required: true,
    trim: true,
    maxlength: 500
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  }
}, {
  timestamps: true,
  collection: 'workspace_activity'
});

workspaceActivitySchema.index({ project: 1, createdAt: -1 });
workspaceActivitySchema.index({ issue: 1, createdAt: -1 });
workspaceActivitySchema.index({ actor: 1, createdAt: -1 });

module.exports = mongoose.model('WorkspaceActivity', workspaceActivitySchema);
