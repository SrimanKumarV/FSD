const path = require('path');
const crypto = require('crypto');
const cloudinary = require('cloudinary').v2;
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const multer = require('multer');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

const ALLOWED_EXTENSIONS = new Set([
  'jpg', 'jpeg', 'png', 'webp', 'gif',
  'mp4', 'webm', 'mov',
  'ogg', 'opus', 'mp3', 'wav', 'm4a', 'aac',
  'pdf', 'doc', 'docx', 'txt'
]);

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'audio/webm',
  'audio/ogg',
  'audio/opus',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/aac',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain'
]);

const storage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: (req, file) => {
    const ext = path.extname(file.originalname || '').toLowerCase().replace(/^\./, '');
    const mime = (file.mimetype || '').toLowerCase();
    const isAudioOrVideo = mime.startsWith('audio/') || mime.startsWith('video/') || ['webm', 'ogg', 'opus', 'mp3', 'wav', 'm4a', 'aac', 'mp4', 'mov'].includes(ext);
    return {
      folder: mime.startsWith('audio/') ? 'alumnex_voice_notes' : 'alumnex_uploads',
      allowed_formats: Array.from(ALLOWED_EXTENSIONS),
      resource_type: isAudioOrVideo ? 'video' : 'auto',
      public_id: crypto.randomBytes(16).toString('hex')
    };
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB max for video/voice/document uploads
  fileFilter: (req, file, cb) => {
    if (!file || !file.originalname) {
      return cb(new Error('Invalid file payload.'));
    }

    const ext = path.extname(file.originalname).toLowerCase().replace(/^\./, '');
    // Strip codec parameters e.g. 'audio/webm;codecs=opus' -> 'audio/webm'
    const mime = (file.mimetype || '').split(';')[0].trim().toLowerCase();

    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return cb(new Error(`File extension '.${ext}' is not permitted.`));
    }

    if (!ALLOWED_MIME_TYPES.has(mime)) {
      return cb(new Error(`MIME type '${mime}' is not permitted.`));
    }

    cb(null, true);
  }
});

module.exports = { cloudinary, upload, ALLOWED_EXTENSIONS, ALLOWED_MIME_TYPES };
