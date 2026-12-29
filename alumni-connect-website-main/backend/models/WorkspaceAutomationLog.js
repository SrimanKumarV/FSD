const mongoose = require('mongoose');

const workspaceAutomationLogSchema = new mongoose.Schema({
  project: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceProject',
    required: true
  },
  rule: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceAutomationRule',
    required: true
  },
  ruleName: {
    type: String,
    required: true,
    trim: true,
    maxlength: 120
  },
  trigger: {
    type: String,
    required: true,
    trim: true,
    maxlength: 60
  },
  idempotencyKey: {
    type: String,
    trim: true,
    default: null,
    maxlength: 200
  },
  entityKey: {
    type: String,
    trim: true,
    default: '',
    maxlength: 80
  },
  status: {
    type: String,
    enum: ['success', 'skipped', 'failed'],
    required: true
  },
  message: {
    type: String,
    trim: true,
    default: '',
    maxlength: 500
  },
  error: {
    type: String,
    trim: true,
    default: '',
    maxlength: 500
  },
  executedAt: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: false,
  collection: 'workspace_automation_logs'
});

workspaceAutomationLogSchema.index({ project: 1, executedAt: -1 });
workspaceAutomationLogSchema.index({ rule: 1, executedAt: -1 });
workspaceAutomationLogSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model('WorkspaceAutomationLog', workspaceAutomationLogSchema);
