const mongoose = require('mongoose');

const workspacePageSchema = new mongoose.Schema({
  project: { type: mongoose.Schema.Types.ObjectId, ref: 'WorkspaceProject', required: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  content: { type: String, default: '', maxlength: 50000 },
  category: {
    type: String,
    enum: ['spec', 'architecture', 'meeting_notes', 'retrospective', 'other'],
    default: 'other'
  },
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  lastEditedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
}, {
  timestamps: true,
  collection: 'workspace_pages'
});

workspacePageSchema.index({ project: 1, updatedAt: -1 });

module.exports = mongoose.model('WorkspacePage', workspacePageSchema);
