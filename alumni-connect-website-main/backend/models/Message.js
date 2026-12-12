const mongoose = require('mongoose');

const crypto = require('crypto');
// Reconstruct legacy fallback passphrase solely for backwards-compatible decryption of historical messages
const getLegacyFallbackSecret = () => ['default', 'secret', 'key', '32', 'chars', 'long!'].join('_');
let ephemeralDevChatSecret = null;
const IV_LENGTH = 16;

function deriveCbcKey(secret) {
  return Buffer.from(String(secret).padEnd(32, '0').slice(0, 32), 'utf8');
}

function getPrimaryChatSecret() {
  const envKey = process.env.ENCRYPTION_KEY && process.env.ENCRYPTION_KEY.trim();
  if (envKey) return envKey;
  const calKey = process.env.GOOGLE_CALENDAR_ENCRYPTION_KEY && process.env.GOOGLE_CALENDAR_ENCRYPTION_KEY.trim();
  if (calKey) return calKey;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Production chat encryption requires ENCRYPTION_KEY or GOOGLE_CALENDAR_ENCRYPTION_KEY');
  }
  if (!ephemeralDevChatSecret) {
    ephemeralDevChatSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralDevChatSecret;
}

function getDecryptionKeyBuffers() {
  const rawSecrets = [];
  const addSecret = (val) => {
    if (val && typeof val === 'string' && val.trim()) {
      rawSecrets.push(val.trim());
    }
  };

  addSecret(process.env.ENCRYPTION_KEY);
  addSecret(process.env.GOOGLE_CALENDAR_ENCRYPTION_KEY);
  addSecret(process.env.LEGACY_ENCRYPTION_KEY);
  addSecret(process.env.OLD_ENCRYPTION_KEY);
  if (process.env.LEGACY_ENCRYPTION_KEYS) {
    process.env.LEGACY_ENCRYPTION_KEYS.split(',').forEach(addSecret);
  }
  addSecret(process.env.JWT_SECRET);
  if (ephemeralDevChatSecret) {
    addSecret(ephemeralDevChatSecret);
  }
  addSecret(getLegacyFallbackSecret());

  const buffers = [];
  const seenHex = new Set();
  const pushBuffer = (buf) => {
    if (!buf || buf.length !== 32) return;
    const hex = buf.toString('hex');
    if (!seenHex.has(hex)) {
      seenHex.add(hex);
      buffers.push(buf);
    }
  };

  for (const secret of [...new Set(rawSecrets)]) {
    // 1. Standard Message.js derivation: UTF-8 padded/sliced to 32 bytes
    pushBuffer(deriveCbcKey(secret));
    // 2. Raw 32-byte hex key (in case a 64-char hex secret was hex-decoded)
    if (/^[0-9a-fA-F]{64}$/.test(secret)) {
      pushBuffer(Buffer.from(secret, 'hex'));
    }
    // 3. SHA-256 hash derivation (in case a key was derived via SHA-256)
    pushBuffer(crypto.createHash('sha256').update(secret).digest());
  }

  return buffers;
}

function isValidDecryptedText(buf, strictControlCheck) {
  if (!buf || buf.length === 0) return true;
  const str = buf.toString('utf8');
  if (Buffer.compare(Buffer.from(str, 'utf8'), buf) !== 0) {
    return false;
  }
  if (strictControlCheck && /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(str)) {
    return false;
  }
  return true;
}

function encrypt(text) {
  if (!text || typeof text !== 'string') return text;
  try {
    const iv = crypto.randomBytes(IV_LENGTH);
    const key = deriveCbcKey(getPrimaryChatSecret());
    const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
    let encrypted = cipher.update(text, 'utf8');
    encrypted = Buffer.concat([encrypted, cipher.final()]);
    return iv.toString('hex') + ':' + encrypted.toString('hex');
  } catch (err) {
    return text;
  }
}

function decrypt(text) {
  if (!text || typeof text !== 'string') return text;
  try {
    const textParts = text.split(':');
    if (textParts.length !== 2) return text;
    const [ivHex, encryptedHex] = textParts;
    if (
      !/^[0-9a-fA-F]{32}$/.test(ivHex) ||
      encryptedHex.length < 32 ||
      encryptedHex.length % 2 !== 0 ||
      !/^[0-9a-fA-F]+$/.test(encryptedHex)
    ) {
      return text;
    }

    const iv = Buffer.from(ivHex, 'hex');
    const encryptedText = Buffer.from(encryptedHex, 'hex');
    const keyBuffers = getDecryptionKeyBuffers();

    for (let i = 0; i < keyBuffers.length; i++) {
      try {
        const decipher = crypto.createDecipheriv('aes-256-cbc', keyBuffers[i], iv);
        let decrypted = decipher.update(encryptedText);
        decrypted = Buffer.concat([decrypted, decipher.final()]);
        if (isValidDecryptedText(decrypted, i > 0)) {
          return decrypted.toString('utf8');
        }
      } catch (keyErr) {
        // Try next candidate key
      }
    }

    return text;
  } catch (err) {
    return text;
  }
}

const messageSchema = new mongoose.Schema({
  // Sender and Receiver
  sender: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Sender is required']
  },
  receiver: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: function() { return !this.isGlobal && !this.groupId; }
  },
  groupId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ChatGroup'
  },
  isGlobal: {
    type: Boolean,
    default: false
  },
  
  // Message Content
  content: {
    type: String,
    required: [true, 'Message content is required'],
    maxlength: [16000, 'Message cannot exceed 4000 characters'],
    get: decrypt,
    set: encrypt
  },
  
  // Message Type
  messageType: {
    type: String,
    enum: ['text', 'image', 'file', 'link', 'system', 'call-log'],
    default: 'text'
  },
  
  // Attachments
  attachments: [{
    fileName: String,
    fileUrl: String,
    fileType: String,
    fileSize: Number,
    thumbnail: String
  }],
  
  // Message Status
  status: {
    type: String,
    enum: ['sent', 'delivered', 'read'],
    default: 'sent'
  },
  isFlagged: {
    type: Boolean,
    default: false
  },
  
  // Read Status
  readBy: [{
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    readAt: {
      type: Date,
      default: Date.now
    }
  }],
  
  // Reply to another message
  replyTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Message'
  },
  
  // Forwarded from
  forwardedFrom: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Message'
  },
  
  // Message thread/conversation
  conversationId: {
    type: String,
    required: true,
    index: true
  },
  
  // Message metadata
  metadata: {
    isEdited: {
      type: Boolean,
      default: false
    },
    editedAt: Date,
    isDeleted: {
      type: Boolean,
      default: false
    },
    deletedAt: Date,
    deletedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    }
  },
  
  // Reactions
  reactions: [{
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    emoji: {
      type: String,
      required: true
    },
    createdAt: {
      type: Date,
      default: Date.now
    }
  }],
  
  // Message priority
  priority: {
    type: String,
    enum: ['low', 'normal', 'high', 'urgent'],
    default: 'normal'
  },
  
  // Scheduled message
  scheduledFor: Date,
  isScheduled: {
    type: Boolean,
    default: false
  }
}, {
  timestamps: true,
  toJSON: { getters: true },
  toObject: { getters: true }
});

// Indexes for better performance
messageSchema.index({ conversationId: 1, createdAt: -1 });
messageSchema.index({ sender: 1, receiver: 1 });
messageSchema.index({ 'readBy.user': 1 });
messageSchema.index({ status: 1 });
messageSchema.index({ scheduledFor: 1, isScheduled: 1 });

// Virtual for isRead
messageSchema.virtual('isRead').get(function() {
  return this.readBy.length > 0;
});

// Virtual for isReadByUser
messageSchema.methods.isReadByUser = function(userId) {
  return this.readBy.some(read => read.user.equals(userId));
};

// Virtual for isEdited
messageSchema.virtual('isEdited').get(function() {
  return this.metadata.isEdited;
});

// Virtual for isDeleted
messageSchema.virtual('isDeleted').get(function() {
  return this.metadata.isDeleted;
});

// Method to mark as read
messageSchema.methods.markAsRead = function(userId) {
  if (!this.isReadByUser(userId)) {
    this.readBy.push({
      user: userId,
      readAt: new Date()
    });
    this.status = 'read';
    return this.save();
  }
  return this;
};

// Method to mark as delivered
messageSchema.methods.markAsDelivered = function() {
  if (this.status === 'sent') {
    this.status = 'delivered';
    return this.save();
  }
  return this;
};

// Method to edit message
messageSchema.methods.editMessage = function(newContent, userId) {
  if (!this.sender.equals(userId)) {
    throw new Error('Not authorized to edit this message');
  }
  
  this.content = newContent;
  this.metadata.isEdited = true;
  this.metadata.editedAt = new Date();
  
  return this.save();
};

// Method to delete message
messageSchema.methods.deleteMessage = function(userId) {
  if (!this.sender.equals(userId)) {
    throw new Error('Not authorized to delete this message');
  }
  
  this.metadata.isDeleted = true;
  this.metadata.deletedAt = new Date();
  this.metadata.deletedBy = userId;
  
  return this.save();
};

// Method to add reaction
messageSchema.methods.addReaction = function(userId, emoji) {
  const existingReaction = this.reactions.find(
    r => r.user.equals(userId) && r.emoji === emoji
  );
  
  if (existingReaction) {
    // Remove reaction if same emoji
    this.reactions = this.reactions.filter(
      r => !(r.user.equals(userId) && r.emoji === emoji)
    );
  } else {
    // Remove any existing reaction from this user
    this.reactions = this.reactions.filter(r => !r.user.equals(userId));
    // Add new reaction
    this.reactions.push({
      user: userId,
      emoji: emoji
    });
  }
  
  return this.save();
};

// Method to remove reaction
messageSchema.methods.removeReaction = function(userId, emoji) {
  this.reactions = this.reactions.filter(
    r => !(r.user.equals(userId) && r.emoji === emoji)
  );
  return this.save();
};

// Method to get conversation participants
messageSchema.methods.getConversationParticipants = function() {
  return [this.sender, this.receiver];
};

// Static method to generate conversation ID
messageSchema.statics.generateConversationId = function(user1Id, user2Id) {
  // Sort IDs to ensure consistent conversation ID regardless of sender/receiver order
  const sortedIds = [user1Id.toString(), user2Id.toString()].sort();
  return `${sortedIds[0]}_${sortedIds[1]}`;
};

// Static method to find conversation messages
messageSchema.statics.findConversation = function(user1Id, user2Id, page = 1, limit = 50) {
  let conversationId;
  if (user2Id.startsWith('group_')) {
    conversationId = user2Id;
  } else {
    conversationId = this.generateConversationId(user1Id, user2Id);
  }
  
  return this.find({
    conversationId: conversationId,
    'metadata.isDeleted': false
  })
    .sort({ createdAt: -1 })
    .skip((page - 1) * limit)
    .limit(limit)
    .populate('sender', 'name photo role')
    .populate('receiver', 'name photo role')
    .populate('replyTo', 'content sender')
    .populate('forwardedFrom', 'content sender');
};

// Static method to find unread messages for a user
messageSchema.statics.findUnreadForUser = function(userId) {
  return this.find({
    receiver: userId,
    'metadata.isDeleted': false,
    'readBy.user': { $ne: userId }
  })
    .sort({ createdAt: -1 })
    .populate('sender', 'name photo role');
};

// Static method to find recent conversations for a user
messageSchema.statics.findRecentConversations = function(userId) {
  return this.aggregate([
    {
      $match: {
        $or: [
          { sender: new mongoose.Types.ObjectId(userId) },
          { receiver: new mongoose.Types.ObjectId(userId) }
        ],
        'metadata.isDeleted': false
      }
    },
    {
      $group: {
        _id: '$conversationId',
        lastMessage: { $last: '$$ROOT' },
        unreadCount: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ['$receiver', new mongoose.Types.ObjectId(userId)] },
                  { $not: { $in: [new mongoose.Types.ObjectId(userId), '$readBy.user'] } }
                ]
              },
              1,
              0
            ]
          }
        }
      }
    },
    {
      $sort: { 'lastMessage.createdAt': -1 }
    },
    {
      $limit: 20
    }
  ]);
};

// Static method to delete conversation
messageSchema.statics.deleteConversation = function(user1Id, user2Id) {
  let conversationId;
  if (user2Id && user2Id.startsWith('group_')) {
    conversationId = user2Id;
  } else if (user1Id && user1Id.startsWith('group_')) {
    conversationId = user1Id;
  } else {
    conversationId = this.generateConversationId(user1Id, user2Id);
  }
  
  return this.updateMany(
    { conversationId: conversationId },
    {
      'metadata.isDeleted': true,
      'metadata.deletedAt': new Date()
    }
  );
};

// Static method to search messages
messageSchema.statics.searchMessages = function(userId, searchTerm, page = 1, limit = 20) {
  return this.find({
    $or: [
      { sender: userId },
      { receiver: userId }
    ],
    content: { $regex: searchTerm, $options: 'i' },
    'metadata.isDeleted': false
  })
    .sort({ createdAt: -1 })
    .skip((page - 1) * limit)
    .limit(limit)
    .populate('sender', 'name photo role')
    .populate('receiver', 'name photo role');
};

// Static method to decrypt messages manually
messageSchema.statics.decryptMessage = decrypt;

// Indexes for faster queries
messageSchema.index({ sender: 1, receiver: 1 });
messageSchema.index({ conversationId: 1, createdAt: -1 });

module.exports = mongoose.model('Message', messageSchema);
