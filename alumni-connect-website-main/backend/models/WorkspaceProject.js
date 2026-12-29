const mongoose = require('mongoose');
const {
  PROJECT_CATEGORIES,
  PROJECT_VISIBILITIES,
  TEMPLATE_IDS
} = require('../constants/projectTemplates');

const statusSchema = new mongoose.Schema({
  id: { type: String, required: true, trim: true, maxlength: 40 },
  name: { type: String, required: true, trim: true, maxlength: 40 },
  category: { type: String, enum: ['todo', 'in_progress', 'done'], default: 'todo' },
  color: { type: String, default: '#64748b', maxlength: 20 },
  order: { type: Number, default: 0 }
}, { _id: false });

const boardColumnSchema = new mongoose.Schema({
  id: { type: String, required: true, trim: true, maxlength: 40 },
  name: { type: String, required: true, trim: true, maxlength: 50 },
  statusIds: [{ type: String, trim: true }],
  statusCategory: { type: String, enum: ['todo', 'in_progress', 'done'], default: 'todo' },
  wipLimit: { type: Number, default: null, min: 1, max: 500 },
  order: { type: Number, default: 0 }
}, { _id: false });

const issueTypeSchema = new mongoose.Schema({
  id: { type: String, required: true, trim: true, maxlength: 40 },
  name: { type: String, required: true, trim: true, maxlength: 40 },
  color: { type: String, default: '#2563eb', maxlength: 20 },
  icon: { type: String, default: 'check-square', maxlength: 40 },
  isSubtask: { type: Boolean, default: false }
}, { _id: false });

const workspaceProjectSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Project name is required'],
    trim: true,
    minlength: [2, 'Project name must be at least 2 characters'],
    maxlength: [100, 'Project name cannot exceed 100 characters']
  },
  key: {
    type: String,
    required: [true, 'Project key is required'],
    uppercase: true,
    trim: true,
    match: [/^[A-Z][A-Z0-9]{1,9}$/, 'Project key must be 2–10 uppercase alphanumeric characters starting with a letter']
  },
  description: {
    type: String,
    trim: true,
    default: '',
    maxlength: [5000, 'Description cannot exceed 5000 characters']
  },
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  lead: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  category: {
    type: String,
    enum: PROJECT_CATEGORIES,
    default: 'software'
  },
  visibility: {
    type: String,
    enum: PROJECT_VISIBILITIES,
    default: 'team'
  },
  template: {
    type: String,
    enum: TEMPLATE_IDS,
    default: 'scrum'
  },
  defaultView: {
    type: String,
    enum: ['overview', 'board', 'backlog', 'issues', 'timeline'],
    default: 'overview'
  },
  icon: {
    type: String,
    trim: true,
    default: 'rocket',
    maxlength: 40
  },
  color: {
    type: String,
    trim: true,
    default: '#2563eb',
    maxlength: 20
  },
  startDate: {
    type: Date,
    default: null
  },
  targetDate: {
    type: Date,
    default: null
  },
  status: {
    type: String,
    enum: ['active', 'archived'],
    default: 'active'
  },
  issueCounter: {
    type: Number,
    default: 0,
    min: 0
  },
  defaultIssueType: {
    type: String,
    trim: true,
    default: 'task',
    maxlength: 40
  },
  defaultAssignee: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  statuses: {
    type: [statusSchema],
    default: []
  },
  boardColumns: {
    type: [boardColumnSchema],
    default: []
  },
  issueTypes: {
    type: [issueTypeSchema],
    default: []
  },
  legacyShowcaseProject: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Project',
    default: null
  }
}, {
  timestamps: true,
  collection: 'workspace_projects'
});

workspaceProjectSchema.index({ key: 1 }, { unique: true });
workspaceProjectSchema.index({ owner: 1, status: 1 });
workspaceProjectSchema.index({ visibility: 1, status: 1, updatedAt: -1 });
workspaceProjectSchema.index({ status: 1, category: 1, updatedAt: -1 });

module.exports = mongoose.model('WorkspaceProject', workspaceProjectSchema);
