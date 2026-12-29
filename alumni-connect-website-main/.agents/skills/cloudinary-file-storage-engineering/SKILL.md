---
name: cloudinary-file-storage-engineering
description: >-
  Cloudinary, Multer 2 upload pipeline, file validation, size limits, and CDN
  asset optimization guidelines for Alumnex Connect. Use when modifying
  backend/config/cloudinary.js, backend/routes/upload.js, avatar/resume/media
  uploads, or asset rendering.
---

# Cloudinary & File Storage Engineering

Handle media and document uploads securely while minimizing bandwidth, server RAM, and Cloudinary quota usage.

## Verified Upload Stack (`82e782e`)

- **Packages**: `cloudinary: ^2.11.0`, `multer: ^2.5.0`, `multer-storage-cloudinary: ^4.0.0`.
- **Config & Route**: `backend/config/cloudinary.js`, `backend/routes/upload.js` (`/api/upload`).
- **CSP (`render.yaml`)**: Permits `https://res.cloudinary.com` in `img-src`, `media-src`, and `connect-src`.
- **Resume Downloads/Uploads**: Supports PDF/DOCX parsing (`utils/resumeEngine.js`, `pdf-parse: ^1.1.4`) and safe download helpers (`frontend/src/utils/fileDownload.js`, `backend/utils/safePath.js`).
- **Env Vars**: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.

## Engineering Rules

1. **Validate strictly on the server**: Enforce both MIME type and extension checks; keep `safePath.js` checks intact to prevent path traversal.
2. **Never expose `CLOUDINARY_API_SECRET`** or place upload secrets in `REACT_APP_*`.
3. **Preserve upload limits & auth**: Protect upload endpoints with `protect` middleware and bounded `fileSize` limits so Render instances are not exhausted.
4. **Optimize delivery**: Use Cloudinary transforms (`f_auto,q_auto`, bounded crops) rather than serving multi-megabyte originals.
5. **Avoid redundant uploads**: Do not re-upload unchanged assets; store `public_id` for cleanup/replacement.
6. **Treat uploaded PDF/DOCX resumes as untrusted input** with strict size/timeout bounds.
