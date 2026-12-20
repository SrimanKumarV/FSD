const mongoose = require('mongoose');

const chatGroupSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Group name is required'],
    trim: true,
    maxlength: [50, 'Group name cannot exceed 50 characters']
  },
  description: {
    type: String,
    maxlength: [300, 'Description cannot exceed 300 characters']
  },
  avatar: {
    type: String,
    default: 'default-group.png'
  },
  admin: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  admins: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  members: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  inviteCode: {
    type: String,
    trim: true
  },
  announcementMode: {
    type: Boolean,
    default: false
  },
  pinnedMessages: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Message'
  }],
  isActive: {
    type: Boolean,
    default: true
  }
}, {
  timestamps: true
});

chatGroupSchema.index(
  { inviteCode: 1 },
  { unique: true, partialFilterExpression: { inviteCode: { $type: 'string' } } }
);
chatGroupSchema.index({ members: 1 });
chatGroupSchema.index({ admins: 1 });

chatGroupSchema.methods.isGroupAdmin = function(userId) {
  const uid = String(userId);
  if (this.admin && String(this.admin._id || this.admin) === uid) return true;
  return Array.isArray(this.admins) && this.admins.some(a => String(a._id || a) === uid);
};

chatGroupSchema.methods.isGroupMember = function(userId) {
  const uid = String(userId);
  if (this.isGroupAdmin(uid)) return true;
  return Array.isArray(this.members) && this.members.some(m => String(m._id || m) === uid);
};

module.exports = mongoose.model('ChatGroup', chatGroupSchema);
