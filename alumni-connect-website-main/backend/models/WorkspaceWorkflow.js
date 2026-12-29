const mongoose = require('mongoose');
const { WORKSPACE_ROLES } = require('../constants/projectTemplates');

const workflowStatusSchema = new mongoose.Schema({
  id: { type: String, required: true, trim: true, maxlength: 40 },
  name: { type: String, required: true, trim: true, maxlength: 40 },
  category: { type: String, enum: ['todo', 'in_progress', 'done'], default: 'todo' },
  color: { type: String, default: '#64748b', maxlength: 20 },
  order: { type: Number, default: 0 }
}, { _id: false });

const workflowTransitionSchema = new mongoose.Schema({
  from: { type: String, required: true, trim: true, maxlength: 40 },
  to: { type: String, required: true, trim: true, maxlength: 40 },
  allowedRoles: [{ type: String, enum: WORKSPACE_ROLES }],
  requireComment: { type: Boolean, default: false }
}, { _id: false });

const workspaceWorkflowSchema = new mongoose.Schema({
  project: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceProject',
    required: true
  },
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100
  },
  isDefault: {
    type: Boolean,
    default: true
  },
  statuses: {
    type: [workflowStatusSchema],
    default: []
  },
  transitions: {
    type: [workflowTransitionSchema],
    default: []
  }
}, {
  timestamps: true,
  collection: 'workspace_workflows'
});

workspaceWorkflowSchema.index({ project: 1, isDefault: 1 });

module.exports = mongoose.model('WorkspaceWorkflow', workspaceWorkflowSchema);
