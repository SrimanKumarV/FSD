const crypto = require('crypto');
const validateEnv = require('../config/validateEnv');
const Message = require('../models/Message');

describe('Chat Message Encryption & Legacy Key Compatibility', () => {
  const ORIGINAL_ENV = { ...process.env };

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  function encryptWithRawCbcKey(plaintext, keyString) {
    const iv = crypto.randomBytes(16);
    const keyBuf = Buffer.from(String(keyString).padEnd(32, '0').slice(0, 32), 'utf8');
    const cipher = crypto.createCipheriv('aes-256-cbc', keyBuf, iv);
    let encrypted = cipher.update(plaintext, 'utf8');
    encrypted = Buffer.concat([encrypted, cipher.final()]);
    return `${iv.toString('hex')}:${encrypted.toString('hex')}`;
  }

  it('MUST decrypt historical chats encrypted with the legacy default key when ENCRYPTION_KEY is set', () => {
    process.env.ENCRYPTION_KEY = Buffer.alloc(32, 0x9d).toString('hex');
    const legacyCipher = encryptWithRawCbcKey('Hello from before key rotation! 👋', ['default', 'secret', 'key', '32', 'chars', 'long!'].join('_'));

    const decrypted = Message.decryptMessage(legacyCipher);
    expect(decrypted).toBe('Hello from before key rotation! 👋');
  });

  it('MUST decrypt chats encrypted with GOOGLE_CALENDAR_ENCRYPTION_KEY or LEGACY_ENCRYPTION_KEYS after rotation', () => {
    process.env.ENCRYPTION_KEY = 'a'.repeat(64);
    process.env.GOOGLE_CALENDAR_ENCRYPTION_KEY = 'b'.repeat(64);
    process.env.LEGACY_ENCRYPTION_KEYS = 'old-key-one-32-chars-minimum-000,old-key-two-32-chars-minimum-000';

    const calCipher = encryptWithRawCbcKey('Message under calendar key', process.env.GOOGLE_CALENDAR_ENCRYPTION_KEY);
    const legacyListCipher = encryptWithRawCbcKey('Message under previous rotated key', 'old-key-two-32-chars-minimum-000');

    expect(Message.decryptMessage(calCipher)).toBe('Message under calendar key');
    expect(Message.decryptMessage(legacyListCipher)).toBe('Message under previous rotated key');
  });

  it('MUST encrypt and decrypt new messages cleanly with AES-256-GCM AEAD through Mongoose schema getter/setter', () => {
    process.env.ENCRYPTION_KEY = Buffer.alloc(32, 0x42).toString('hex');
    const doc = new Message({
      sender: '507f1f77bcf86cd799439011',
      receiver: '507f1f77bcf86cd799439012',
      conversationId: '507f1f77bcf86cd799439011_507f1f77bcf86cd799439012',
      content: 'New secure chat message\nLine 2 ✅'
    });

    const rawStored = doc.get('content', null, { getters: false });
    expect(rawStored).toMatch(/^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/i);
    expect(doc.content).toBe('New secure chat message\nLine 2 ✅');
  });

  it('MUST fail closed when AES-256-GCM authTag or ciphertext is tampered with', () => {
    process.env.ENCRYPTION_KEY = Buffer.alloc(32, 0x55).toString('hex');
    const cipherText = Message.encryptMessage('Confidential placement referral');
    const [ivHex, tagHex, payloadHex] = cipherText.split(':');
    const tamperedTag = (tagHex[0] === 'a' ? 'b' : 'a') + tagHex.slice(1);
    const tampered = `${ivHex}:${tamperedTag}:${payloadHex}`;

    expect(Message.decryptMessage(tampered)).toBeNull();
  });

  it('MUST preserve plaintext messages containing colons without corrupting them', () => {
    expect(Message.decryptMessage('Meeting at 10:30 AM')).toBe('Meeting at 10:30 AM');
    expect(Message.decryptMessage('Note: check the docs')).toBe('Note: check the docs');
  });

  it('validateEnv MUST NOT overwrite process.env.ENCRYPTION_KEY with a random per-boot value', () => {
    process.env.NODE_ENV = 'production';
    process.env.MONGODB_URI = 'mongodb+srv://cluster0.mongodb.net/test';
    delete process.env.ENCRYPTION_KEY;
    delete process.env.GOOGLE_CALENDAR_ENCRYPTION_KEY;

    validateEnv();

    expect(process.env.ENCRYPTION_KEY).toBeUndefined();
  });
});
