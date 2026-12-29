const mongoose = require('mongoose');

const AUTOMATION_TRIGGERS = [
  'issue_created',
  'issue_status_changed',
  'due_date_overdue',
  'epic_children_completed',
  'sprint_completed'
];

const AUTOMATION_ACTIONS = [
  'notify_lead',
  'notify_assignee',
  'set_resolution',
  'flag_epic_ready_for_review',
  'generate_sprint_summary',
  'add_label'
];

const workspaceAutomationRuleSchema = new mongoose.Schema({
  project: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceProject',
    required: true
  },
  name: {
    type: String,
    required: [true, 'Rule name is required'],
    trim: true,
    minlength: 2,
    maxlength: 120
  },
  description: {
    type: String,
    trim: true,
    default: '',
    maxlength: 500
  },
  enabled: {
    type: Boolean,
    default: true
  },
  trigger: {
    type: String,
    enum: AUTOMATION_TRIGGERS,
    required: true
  },
  conditions: {
    priorityIn: [{ type: String, enum: ['lowest', 'low', 'medium', 'high', 'highest'] }],
    statusCategory: { type: String, enum: ['todo', 'in_progress', 'done', null], default: null },
    issueTypeIn: [{ type: String, trim: true, maxlength: 40 }]
  },
  action: {
    type: String,
    enum: AUTOMATION_ACTIONS,
    required: true
  },
  actionParams: {
    resolution: { type: String, trim: true, default: 'Done', maxlength: 60 },
    label: { type: String, trim: true, default: 'ready-for-review', maxlength: 40 },
    message: { type: String, trim: true, default: '', maxlength: 300 }
  },
  runCount: { type: Number, default: 0, min: 0 },
  lastRunAt: { type: Date, default: null },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }
}, {
  timestamps: true,
  collection: 'workspace_automation_rules'
});

workspaceAutomationRuleSchema.index({ project: 1, trigger: 1, enabled: 1 });

workspaceAutomationRuleSchema.statics.AUTOMATION_TRIGGERS = AUTOMATION_TRIGGERS;
workspaceAutomationRuleSchema.statics.AUTOMATION_ACTIONS = AUTOMATION_ACTIONS;

module.exports = mongoose.model('WorkspaceAutomationRule', workspaceAutomationRuleSchema);
