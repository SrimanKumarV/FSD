const mongoose = require('mongoose');

const workspaceComponentSchema = new mongoose.Schema({
  project: { type: mongoose.Schema.Types.ObjectId, ref: 'WorkspaceProject', required: true },
  name: { type: String, required: true, trim: true, maxlength: 60 },
  description: { type: String, trim: true, default: '', maxlength: 1000 },
  lead: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  defaultAssignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
}, {
  timestamps: true,
  collection: 'workspace_components'
});

workspaceComponentSchema.index({ project: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('WorkspaceComponent', workspaceComponentSchema);
