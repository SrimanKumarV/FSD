const mongoose = require('mongoose');

const workspaceReleaseSchema = new mongoose.Schema({
  project: { type: mongoose.Schema.Types.ObjectId, ref: 'WorkspaceProject', required: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  version: { type: String, trim: true, default: '', maxlength: 40 },
  description: { type: String, trim: true, default: '', maxlength: 2000 },
  startDate: { type: Date, default: null },
  releaseDate: { type: Date, default: null },
  status: {
    type: String,
    enum: ['UNRELEASED', 'RELEASED', 'ARCHIVED'],
    default: 'UNRELEASED'
  },
  releasedAt: { type: Date, default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
}, {
  timestamps: true,
  collection: 'workspace_releases'
});

workspaceReleaseSchema.index({ project: 1, name: 1 }, { unique: true });
workspaceReleaseSchema.index({ project: 1, status: 1, releaseDate: 1 });

module.exports = mongoose.model('WorkspaceRelease', workspaceReleaseSchema);
