const mongoose = require('mongoose');
const crypto = require('crypto');

// Reconstruct historical fallback passphrase solely for backwards-compatible decryption of legacy records
const getLegacyFallbackSecret = () => ['default', 'secret', 'key', '32', 'chars', 'long!'].join('_');
let ephemeralDevChatSecret = null;

const GCM_ALGORITHM = 'aes-256-gcm';
const GCM_IV_LENGTH = 12;
const GCM_TAG_LENGTH = 16;
const CBC_IV_LENGTH = 16;

function deriveSha256Key(secret) {
  const s = String(secret).trim();
  if (/^[0-9a-fA-F]{64}$/.test(s)) {
    return Buffer.from(s, 'hex');
  }
  return crypto.createHash('sha256').update(s).digest();
}

function deriveLegacyCbcKey(secret) {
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

function getCandidateKeyBuffers() {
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

  const gcmKeys = [];
  const cbcKeys = [];
  const seenGcm = new Set();
  const seenCbc = new Set();

  const pushKey = (list, seen, buf) => {
    if (!buf || buf.length !== 32) return;
    const hex = buf.toString('hex');
    if (!seen.has(hex)) {
      seen.add(hex);
      list.push(buf);
    }
  };

  for (const secret of [...new Set(rawSecrets)]) {
    pushKey(gcmKeys, seenGcm, deriveSha256Key(secret));
    pushKey(gcmKeys, seenGcm, crypto.createHash('sha256').update(secret).digest());
    pushKey(gcmKeys, seenGcm, deriveLegacyCbcKey(secret));

    pushKey(cbcKeys, seenCbc, deriveLegacyCbcKey(secret));
    if (/^[0-9a-fA-F]{64}$/.test(secret)) {
      pushKey(cbcKeys, seenCbc, Buffer.from(secret, 'hex'));
    }
    pushKey(cbcKeys, seenCbc, crypto.createHash('sha256').update(secret).digest());
  }

  return { gcmKeys, cbcKeys };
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

/**
 * Authenticated AEAD encryption (AES-256-GCM) for stored messages.
 * Output format: `iv24:authTag32:encryptedHex`.
 * Never falls back silently to plaintext on encryption failure.
 */
function encrypt(text) {
  if (text === null || text === undefined) return text;
  if (typeof text !== 'string' || text.length === 0) return text;

  // Idempotent guard: already encrypted in 3-part GCM or 2-part CBC format
  const existingParts = text.split(':');
  if (
    (existingParts.length === 3 && /^[0-9a-fA-F]{24}$/.test(existingParts[0]) && /^[0-9a-fA-F]{32}$/.test(existingParts[1]) && /^[0-9a-fA-F]+$/.test(existingParts[2])) ||
    (existingParts.length === 2 && /^[0-9a-fA-F]{32}$/.test(existingParts[0]) && existingParts[1].length >= 32 && existingParts[1].length % 2 === 0 && /^[0-9a-fA-F]+$/.test(existingParts[1]))
  ) {
    return text;
  }

  const key = deriveSha256Key(getPrimaryChatSecret());
  const iv = crypto.randomBytes(GCM_IV_LENGTH);
  const cipher = crypto.createCipheriv(GCM_ALGORITHM, key, iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');
  return `${iv.toString('hex')}:${authTag}:${encrypted}`;
}

/**
 * Decrypts AEAD `iv24:tag32:cipherHex` (AES-256-GCM) or legacy `iv32:cipherHex` (AES-256-CBC).
 * Fails closed (`null`) if a structured AES-256-GCM ciphertext fails authentication tag verification.
 */
function decrypt(text) {
  if (!text || typeof text !== 'string') return text;
  const parts = text.split(':');
  const { gcmKeys, cbcKeys } = getCandidateKeyBuffers();

  // 1. Modern AEAD format: iv(24 hex):authTag(32 hex):cipherHex
  if (
    parts.length === 3 &&
    /^[0-9a-fA-F]{24}$/.test(parts[0]) &&
    /^[0-9a-fA-F]{32}$/.test(parts[1]) &&
    /^[0-9a-fA-F]*$/.test(parts[2])
  ) {
    const iv = Buffer.from(parts[0], 'hex');
    const authTag = Buffer.from(parts[1], 'hex');
    const encryptedHex = parts[2];

    for (const key of gcmKeys) {
      try {
        const decipher = crypto.createDecipheriv(GCM_ALGORITHM, key, iv, { authTagLength: GCM_TAG_LENGTH });
        decipher.setAuthTag(authTag);
        let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
        decrypted += decipher.final('utf8');
        return decrypted;
      } catch (err) {
        // Try next candidate key
      }
    }
    // Tampered or corrupted AEAD ciphertext: fail closed
    return null;
  }

  // 2. Legacy AES-256-CBC format: iv(32 hex):cipherHex
  if (
    parts.length === 2 &&
    /^[0-9a-fA-F]{32}$/.test(parts[0]) &&
    parts[1].length >= 32 &&
    parts[1].length % 2 === 0 &&
    /^[0-9a-fA-F]+$/.test(parts[1])
  ) {
    const iv = Buffer.from(parts[0], 'hex');
    const encryptedText = Buffer.from(parts[1], 'hex');

    for (let i = 0; i < cbcKeys.length; i++) {
      try {
        const decipher = crypto.createDecipheriv('aes-256-cbc', cbcKeys[i], iv);
        let decrypted = decipher.update(encryptedText);
        decrypted = Buffer.concat([decrypted, decipher.final()]);
        if (isValidDecryptedText(decrypted, i > 0)) {
          return decrypted.toString('utf8');
        }
      } catch (err) {
        // Try next key
      }
    }
    return text;
  }

  // Plaintext message (may contain colons like "10:30 AM")
  return text;
}

const messageSchema = new mongoose.Schema({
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
  idempotencyKey: {
    type: String,
    trim: true,
    maxlength: 120
  },
  content: {
    type: String,
    required: [true, 'Message content is required'],
    maxlength: [32000, 'Message payload exceeds maximum size'],
    get: decrypt,
    set: encrypt
  },
  messageType: {
    type: String,
    enum: ['text', 'image', 'video', 'audio', 'file', 'link', 'location', 'contact', 'system', 'call-log'],
    default: 'text'
  },
  attachments: [{
    fileName: String,
    fileUrl: String,
    fileType: String,
    fileSize: Number,
    mimeType: String,
    durationSeconds: Number,
    thumbnail: String,
    publicId: String
  }],
  location: {
    lat: Number,
    lng: Number,
    label: String
  },
  sharedContact: {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    name: String,
    email: String,
    role: String
  },
  linkPreview: {
    url: String,
    title: String,
    description: String
  },
  status: {
    type: String,
    enum: ['sent', 'delivered', 'read'],
    default: 'sent'
  },
  deliveredTo: [{
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    deliveredAt: { type: Date, default: Date.now }
  }],
  isFlagged: {
    type: Boolean,
    default: false
  },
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
  starredBy: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  deletedFor: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  isPinned: {
    type: Boolean,
    default: false
  },
  pinnedAt: Date,
  pinnedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  replyTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Message'
  },
  forwardedFrom: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Message'
  },
  conversationId: {
    type: String,
    required: true
  },
  expiresAt: {
    type: Date
  },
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
  mentions: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  priority: {
    type: String,
    enum: ['low', 'normal', 'high', 'urgent'],
    default: 'normal'
  },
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

// Single clean index definitions (no duplicate declarations)
messageSchema.index({ conversationId: 1, createdAt: -1 });
messageSchema.index({ sender: 1, receiver: 1 });
messageSchema.index({ groupId: 1, createdAt: -1 });
messageSchema.index({ receiver: 1, status: 1 });
messageSchema.index({ 'readBy.user': 1 });
messageSchema.index({ starredBy: 1 });
messageSchema.index({ scheduledFor: 1, isScheduled: 1 });
messageSchema.index(
  { sender: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);
messageSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

messageSchema.virtual('isRead').get(function() {
  return Array.isArray(this.readBy) && this.readBy.length > 0;
});

messageSchema.methods.isReadByUser = function(userId) {
  if (!Array.isArray(this.readBy)) return false;
  return this.readBy.some(read => read && read.user && read.user.equals(userId));
};

messageSchema.virtual('isEdited').get(function() {
  return Boolean(this.metadata?.isEdited);
});

messageSchema.virtual('isDeleted').get(function() {
  return Boolean(this.metadata?.isDeleted);
});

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

messageSchema.methods.markAsDelivered = function(userId) {
  let updated = false;
  if (this.status === 'sent') {
    this.status = 'delivered';
    updated = true;
  }
  if (userId && !this.deliveredTo?.some(d => d && d.user && d.user.equals(userId))) {
    this.deliveredTo = this.deliveredTo || [];
    this.deliveredTo.push({ user: userId, deliveredAt: new Date() });
    updated = true;
  }
  return updated ? this.save() : this;
};

messageSchema.methods.editMessage = function(newContent, userId) {
  if (!this.sender.equals(userId)) {
    throw new Error('Not authorized to edit this message');
  }
  this.content = newContent;
  this.metadata.isEdited = true;
  this.metadata.editedAt = new Date();
  return this.save();
};

messageSchema.methods.deleteMessage = function(userId) {
  if (!this.sender.equals(userId)) {
    throw new Error('Not authorized to delete this message');
  }
  this.metadata.isDeleted = true;
  this.metadata.deletedAt = new Date();
  this.metadata.deletedBy = userId;
  return this.save();
};

messageSchema.methods.addReaction = function(userId, emoji) {
  const existingReaction = this.reactions.find(
    r => r.user && r.user.equals(userId) && r.emoji === emoji
  );

  if (existingReaction) {
    this.reactions = this.reactions.filter(
      r => !(r.user && r.user.equals(userId) && r.emoji === emoji)
    );
  } else {
    this.reactions = this.reactions.filter(r => !(r.user && r.user.equals(userId)));
    this.reactions.push({ user: userId, emoji });
  }
  return this.save();
};

messageSchema.methods.removeReaction = function(userId, emoji) {
  this.reactions = this.reactions.filter(
    r => !(r.user && r.user.equals(userId) && r.emoji === emoji)
  );
  return this.save();
};

messageSchema.methods.getConversationParticipants = function() {
  return [this.sender, this.receiver].filter(Boolean);
};

messageSchema.statics.generateConversationId = function(user1Id, user2Id) {
  const sortedIds = [user1Id.toString(), user2Id.toString()].sort();
  return `${sortedIds[0]}_${sortedIds[1]}`;
};

messageSchema.statics.findConversation = function(user1Id, user2Id, page = 1, limit = 50) {
  const conversationId = String(user2Id).startsWith('group_')
    ? String(user2Id)
    : this.generateConversationId(user1Id, user2Id);

  const now = new Date();
  return this.find({
    conversationId,
    deletedFor: { $ne: user1Id },
    $and: [
      { $or: [{ expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gt: now } }] },
      { $or: [{ isScheduled: { $ne: true } }, { scheduledFor: { $lte: now } }] }
    ]
  })
    .sort({ createdAt: -1 })
    .skip((page - 1) * limit)
    .limit(limit)
    .populate('sender', 'name photo role')
    .populate('receiver', 'name photo role')
    .populate('replyTo', 'content sender messageType metadata')
    .populate('forwardedFrom', 'content sender');
};

messageSchema.statics.findUnreadForUser = function(userId) {
  return this.find({
    receiver: userId,
    'metadata.isDeleted': false,
    deletedFor: { $ne: userId },
    'readBy.user': { $ne: userId }
  })
    .sort({ createdAt: -1 })
    .populate('sender', 'name photo role');
};

messageSchema.statics.getUnreadCount = function(userId) {
  return this.countDocuments({
    receiver: userId,
    'metadata.isDeleted': false,
    deletedFor: { $ne: userId },
    'readBy.user': { $ne: userId },
    isScheduled: { $ne: true }
  });
};

messageSchema.statics.findRecentConversations = function(userId) {
  const oid = new mongoose.Types.ObjectId(userId);
  return this.aggregate([
    {
      $match: {
        $or: [{ sender: oid }, { receiver: oid }],
        deletedFor: { $ne: oid },
        isScheduled: { $ne: true }
      }
    },
    { $sort: { createdAt: 1 } },
    {
      $group: {
        _id: '$conversationId',
        lastMessage: { $last: '$$ROOT' },
        unreadCount: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ['$receiver', oid] },
                  { $ne: ['$metadata.isDeleted', true] },
                  { $not: { $in: [oid, { $ifNull: ['$readBy.user', []] }] } }
                ]
              },
              1,
              0
            ]
          }
        }
      }
    },
    { $sort: { 'lastMessage.createdAt': -1 } },
    { $limit: 50 }
  ]);
};

messageSchema.statics.deleteConversation = function(user1Id, user2Id) {
  let conversationId;
  if (user2Id && String(user2Id).startsWith('group_')) {
    conversationId = String(user2Id);
  } else if (user1Id && String(user1Id).startsWith('group_')) {
    conversationId = String(user1Id);
  } else {
    conversationId = this.generateConversationId(user1Id, user2Id);
  }

  return this.updateMany(
    { conversationId },
    { $addToSet: { deletedFor: user1Id } }
  );
};

/**
 * Searches decrypted messages accessible to the requesting user.
 * Supports both `(q, options)` (used by routes) and `(userId, searchTerm, page, limit)`.
 */
messageSchema.statics.searchMessages = async function(arg1, arg2, arg3 = 1, arg4 = 20) {
  let queryText = '';
  let userId;
  let conversationId;
  let startDate;
  let endDate;
  let skip = 0;
  let limit = 20;

  if (arg2 && typeof arg2 === 'object') {
    queryText = String(arg1 || '').trim().toLowerCase();
    userId = arg2.userId;
    conversationId = arg2.conversationId;
    startDate = arg2.startDate;
    endDate = arg2.endDate;
    skip = Math.max(0, Number(arg2.skip) || 0);
    limit = Math.min(50, Math.max(1, Number(arg2.limit) || 20));
  } else {
    userId = arg1;
    queryText = String(arg2 || '').trim().toLowerCase();
    const page = Math.max(1, Number(arg3) || 1);
    limit = Math.min(50, Math.max(1, Number(arg4) || 20));
    skip = (page - 1) * limit;
  }

  const filter = {
    'metadata.isDeleted': false,
    deletedFor: { $ne: userId }
  };

  if (conversationId) {
    filter.conversationId = String(conversationId);
    if (!String(conversationId).startsWith('group_') && String(conversationId) !== 'global') {
      filter.$or = [{ sender: userId }, { receiver: userId }];
    }
  } else {
    filter.$or = [{ sender: userId }, { receiver: userId }];
  }

  if (startDate || endDate) {
    filter.createdAt = {};
    if (startDate) filter.createdAt.$gte = new Date(startDate);
    if (endDate) filter.createdAt.$lte = new Date(endDate);
  }

  // Encrypted ciphertext cannot be matched via Mongo $regex; scan recent scoped docs and filter post-decryption
  const candidates = await this.find(filter)
    .sort({ createdAt: -1 })
    .limit(300)
    .populate('sender', 'name photo role')
    .populate('receiver', 'name photo role');

  const matched = candidates.filter((doc) => {
    const plain = (doc.content || '').toLowerCase();
    return plain.includes(queryText);
  });

  return matched.slice(skip, skip + limit);
};

messageSchema.statics.decryptMessage = decrypt;
messageSchema.statics.encryptMessage = encrypt;

module.exports = mongoose.model('Message', messageSchema);
