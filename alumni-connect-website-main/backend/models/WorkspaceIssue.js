const mongoose = require('mongoose');

const attachmentSchema = new mongoose.Schema({
  url: { type: String, required: true, trim: true, maxlength: 2000 },
  publicId: { type: String, default: null, trim: true, maxlength: 300 },
  fileName: { type: String, required: true, trim: true, maxlength: 255 },
  fileSize: { type: Number, default: 0, min: 0 },
  mimeType: { type: String, default: '', trim: true, maxlength: 120 },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  uploadedAt: { type: Date, default: Date.now }
});

const issueLinkSchema = new mongoose.Schema({
  type: {
    type: String,
    enum: ['blocks', 'is_blocked_by', 'relates_to', 'duplicates', 'is_duplicated_by'],
    required: true
  },
  target: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceIssue',
    required: true
  },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, default: Date.now }
});

const worklogSchema = new mongoose.Schema({
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  timeSpentMinutes: { type: Number, required: true, min: 1, max: 100000 },
  startedAt: { type: Date, default: Date.now },
  description: { type: String, default: '', trim: true, maxlength: 1000 },
  createdAt: { type: Date, default: Date.now }
});

const transitionHistorySchema = new mongoose.Schema({
  fromStatus: { type: String, required: true, trim: true, maxlength: 40 },
  toStatus: { type: String, required: true, trim: true, maxlength: 40 },
  changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  comment: { type: String, default: '', trim: true, maxlength: 1000 },
  changedAt: { type: Date, default: Date.now }
}, { _id: false });

const workspaceIssueSchema = new mongoose.Schema({
  project: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceProject',
    required: true
  },
  projectKey: {
    type: String,
    required: true,
    uppercase: true,
    trim: true
  },
  issueNumber: {
    type: Number,
    required: true,
    min: 1
  },
  key: {
    type: String,
    required: true,
    uppercase: true,
    trim: true
  },
  summary: {
    type: String,
    required: [true, 'Issue summary is required'],
    trim: true,
    minlength: [2, 'Summary must be at least 2 characters'],
    maxlength: [255, 'Summary cannot exceed 255 characters']
  },
  description: {
    type: String,
    default: '',
    maxlength: [25000, 'Description cannot exceed 25000 characters']
  },
  issueType: {
    type: String,
    default: 'task',
    trim: true,
    maxlength: 40
  },
  status: {
    type: String,
    default: 'todo',
    trim: true,
    maxlength: 40
  },
  statusCategory: {
    type: String,
    enum: ['todo', 'in_progress', 'done'],
    default: 'todo'
  },
  priority: {
    type: String,
    enum: ['lowest', 'low', 'medium', 'high', 'highest'],
    default: 'medium'
  },
  assignee: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  reporter: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  parent: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceIssue',
    default: null
  },
  epic: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceIssue',
    default: null
  },
  sprint: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceSprint',
    default: null
  },
  labels: [{ type: String, trim: true, maxlength: 40 }],
  components: [{ type: String, trim: true, maxlength: 60 }],
  fixVersions: [{ type: String, trim: true, maxlength: 60 }],
  affectedVersions: [{ type: String, trim: true, maxlength: 60 }],
  storyPoints: { type: Number, default: null, min: 0, max: 500 },
  originalEstimateMinutes: { type: Number, default: null, min: 0, max: 500000 },
  remainingEstimateMinutes: { type: Number, default: null, min: 0, max: 500000 },
  timeSpentMinutes: { type: Number, default: 0, min: 0 },
  startDate: { type: Date, default: null },
  dueDate: { type: Date, default: null },
  resolution: { type: String, default: null, trim: true, maxlength: 60 },
  resolvedAt: { type: Date, default: null },
  rank: { type: Number, default: 0 },
  watchers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  attachments: { type: [attachmentSchema], default: [] },
  links: { type: [issueLinkSchema], default: [] },
  worklogs: { type: [worklogSchema], default: [] },
  transitionHistory: { type: [transitionHistorySchema], default: [] },
  customFields: { type: mongoose.Schema.Types.Mixed, default: {} },
  version: { type: Number, default: 1, min: 1 }
}, {
  timestamps: true,
  collection: 'workspace_issues'
});

workspaceIssueSchema.index({ key: 1 }, { unique: true });
workspaceIssueSchema.index({ project: 1, issueNumber: 1 }, { unique: true });
workspaceIssueSchema.index({ project: 1, status: 1 });
workspaceIssueSchema.index({ project: 1, statusCategory: 1 });
workspaceIssueSchema.index({ project: 1, priority: 1 });
workspaceIssueSchema.index({ project: 1, issueType: 1 });
workspaceIssueSchema.index({ project: 1, assignee: 1 });
workspaceIssueSchema.index({ project: 1, reporter: 1 });
workspaceIssueSchema.index({ project: 1, sprint: 1, rank: 1 });
workspaceIssueSchema.index({ project: 1, epic: 1 });
workspaceIssueSchema.index({ project: 1, parent: 1 });
workspaceIssueSchema.index({ project: 1, dueDate: 1 });

module.exports = mongoose.model('WorkspaceIssue', workspaceIssueSchema);
