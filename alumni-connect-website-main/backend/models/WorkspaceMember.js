const mongoose = require('mongoose');
const { WORKSPACE_ROLES } = require('../constants/projectTemplates');

const workspaceMemberSchema = new mongoose.Schema({
  project: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceProject',
    required: true
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  role: {
    type: String,
    enum: WORKSPACE_ROLES,
    default: 'contributor'
  },
  starred: {
    type: Boolean,
    default: false
  },
  lastViewedAt: {
    type: Date,
    default: null
  },
  invitedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  joinedAt: {
    type: Date,
    default: Date.now
  },
  preferences: {
    sidebarCollapsed: { type: Boolean, default: false },
    defaultView: { type: String, default: null, maxlength: 30 }
  }
}, {
  timestamps: true,
  collection: 'workspace_members'
});

workspaceMemberSchema.index({ project: 1, user: 1 }, { unique: true });
workspaceMemberSchema.index({ user: 1, starred: 1 });
workspaceMemberSchema.index({ user: 1, lastViewedAt: -1 });
workspaceMemberSchema.index({ project: 1, role: 1 });

module.exports = mongoose.model('WorkspaceMember', workspaceMemberSchema);
