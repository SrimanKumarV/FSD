const mongoose = require('mongoose');

const WIDGET_TYPES = [
  'assigned_to_me',
  'created_by_me',
  'recently_viewed',
  'sprint_progress',
  'project_progress',
  'issue_statistics',
  'activity_stream',
  'team_workload',
  'upcoming_deadlines',
  'overdue_issues',
  'epic_progress',
  'release_progress'
];

const WIDGET_SIZES = ['sm', 'md', 'lg', 'full'];
const DASHBOARD_VISIBILITIES = ['private', 'project', 'shared'];

const widgetSchema = new mongoose.Schema({
  id: { type: String, required: true, trim: true, maxlength: 60 },
  type: { type: String, enum: WIDGET_TYPES, required: true },
  title: { type: String, trim: true, default: '', maxlength: 80 },
  size: { type: String, enum: WIDGET_SIZES, default: 'md' },
  order: { type: Number, default: 0 },
  config: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { _id: false });

const workspaceDashboardSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Dashboard name is required'],
    trim: true,
    minlength: [2, 'Dashboard name must be at least 2 characters'],
    maxlength: [100, 'Dashboard name cannot exceed 100 characters']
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
  visibility: {
    type: String,
    enum: DASHBOARD_VISIBILITIES,
    default: 'private'
  },
  isDefault: {
    type: Boolean,
    default: false
  },
  widgets: {
    type: [widgetSchema],
    default: []
  }
}, {
  timestamps: true,
  collection: 'workspace_dashboards'
});

workspaceDashboardSchema.index({ owner: 1, updatedAt: -1 });
workspaceDashboardSchema.index({ project: 1, visibility: 1 });
workspaceDashboardSchema.index({ visibility: 1, updatedAt: -1 });

workspaceDashboardSchema.statics.WIDGET_TYPES = WIDGET_TYPES;
workspaceDashboardSchema.statics.WIDGET_SIZES = WIDGET_SIZES;
workspaceDashboardSchema.statics.DASHBOARD_VISIBILITIES = DASHBOARD_VISIBILITIES;

module.exports = mongoose.model('WorkspaceDashboard', workspaceDashboardSchema);

