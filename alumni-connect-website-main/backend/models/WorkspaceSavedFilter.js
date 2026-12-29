const mongoose = require('mongoose');

const FILTER_VISIBILITIES = ['private', 'project', 'shared'];

const ALLOWED_COLUMNS = [
  'key',
  'summary',
  'issueType',
  'status',
  'priority',
  'assignee',
  'reporter',
  'storyPoints',
  'labels',
  'sprint',
  'epic',
  'dueDate',
  'createdAt',
  'updatedAt'
];

const workspaceSavedFilterSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Filter name is required'],
    trim: true,
    minlength: [2, 'Filter name must be at least 2 characters'],
    maxlength: [100, 'Filter name cannot exceed 100 characters']
  },
  description: {
    type: String,
    trim: true,
    default: '',
    maxlength: [500, 'Description cannot exceed 500 characters']
  },
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  project: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceProject',
    default: null
  },
  jql: {
    type: String,
    trim: true,
    default: '',
    maxlength: [1000, 'Query cannot exceed 1000 characters']
  },
  basicFilters: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  columns: {
    type: [String],
    default: ['key', 'summary', 'issueType', 'status', 'priority', 'assignee', 'storyPoints', 'dueDate'],
    validate: {
      validator: (arr) => Array.isArray(arr) && arr.length <= ALLOWED_COLUMNS.length && arr.every(c => ALLOWED_COLUMNS.includes(c)),
      message: 'Filter contains unsupported column identifiers.'
    }
  },
  sort: {
    type: String,
    trim: true,
    default: 'updated DESC',
    maxlength: 80
  },
  visibility: {
    type: String,
    enum: FILTER_VISIBILITIES,
    default: 'private'
  },
  starredBy: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  lastUsedAt: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true,
  collection: 'workspace_saved_filters'
});

workspaceSavedFilterSchema.index({ owner: 1, updatedAt: -1 });
workspaceSavedFilterSchema.index({ owner: 1, lastUsedAt: -1 });
workspaceSavedFilterSchema.index({ project: 1, visibility: 1 });
workspaceSavedFilterSchema.index({ visibility: 1, updatedAt: -1 });
workspaceSavedFilterSchema.index({ starredBy: 1 });

workspaceSavedFilterSchema.statics.ALLOWED_COLUMNS = ALLOWED_COLUMNS;
workspaceSavedFilterSchema.statics.FILTER_VISIBILITIES = FILTER_VISIBILITIES;

module.exports = mongoose.model('WorkspaceSavedFilter', workspaceSavedFilterSchema);
