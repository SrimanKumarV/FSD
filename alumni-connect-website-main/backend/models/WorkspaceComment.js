const mongoose = require('mongoose');

const workspaceCommentSchema = new mongoose.Schema({
  issue: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceIssue',
    required: true
  },
  project: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceProject',
    required: true
  },
  author: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  body: {
    type: String,
    required: [true, 'Comment text is required'],
    trim: true,
    minlength: [1, 'Comment cannot be empty'],
    maxlength: [10000, 'Comment cannot exceed 10000 characters']
  },
  parentComment: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkspaceComment',
    default: null
  },
  mentions: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  editedAt: {
    type: Date,
    default: null
  }
}, {
  timestamps: true,
  collection: 'workspace_comments'
});

workspaceCommentSchema.index({ issue: 1, createdAt: 1 });
workspaceCommentSchema.index({ project: 1, createdAt: -1 });

module.exports = mongoose.model('WorkspaceComment', workspaceCommentSchema);
