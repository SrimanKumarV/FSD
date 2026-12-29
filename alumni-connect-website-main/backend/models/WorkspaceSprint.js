const mongoose = require('mongoose');

const completedSummarySchema = new mongoose.Schema({
  totalIssues: { type: Number, default: 0 },
  completedIssues: { type: Number, default: 0 },
  unfinishedIssues: { type: Number, default: 0 },
  addedAfterStart: { type: Number, default: 0 },
  removedAfterStart: { type: Number, default: 0 },
  committedPoints: { type: Number, default: 0 },
  completedPoints: { type: Number, default: 0 },
  movedTo: { type: String, default: 'backlog' },
  movedToSprintId: { type: mongoose.Schema.Types.ObjectId, ref: 'WorkspaceSprint', default: null },
  allIssueIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'WorkspaceIssue' }],
  completedIssueKeys: [{ type: String }],
  unfinishedIssueKeys: [{ type: String }]
}, { _id: false });

const workspaceSprintSchema = new mongoose.Schema({
  project: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceProject',
    required: true
  },
  name: {
    type: String,
    required: [true, 'Sprint name is required'],
    trim: true,
    minlength: [2, 'Sprint name must be at least 2 characters'],
    maxlength: [120, 'Sprint name cannot exceed 120 characters']
  },
  goal: {
    type: String,
    default: '',
    trim: true,
    maxlength: [1000, 'Sprint goal cannot exceed 1000 characters']
  },
  status: {
    type: String,
    enum: ['planned', 'active', 'completed'],
    default: 'planned'
  },
  startDate: { type: Date, default: null },
  endDate: { type: Date, default: null },
  startedAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },
  committedPoints: { type: Number, default: 0, min: 0 },
  completedPoints: { type: Number, default: 0, min: 0 },
  initialIssueIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'WorkspaceIssue' }],
  removedIssueIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'WorkspaceIssue' }],
  completedSummary: { type: completedSummarySchema, default: null },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }
}, {
  timestamps: true,
  collection: 'workspace_sprints'
});

workspaceSprintSchema.index({ project: 1, status: 1 });
workspaceSprintSchema.index({ project: 1, startDate: -1 });

module.exports = mongoose.model('WorkspaceSprint', workspaceSprintSchema);
