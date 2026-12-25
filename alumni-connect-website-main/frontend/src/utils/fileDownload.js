import { Capacitor, registerPlugin } from '@capacitor/core';

const MAX_BYTES = 25 * 1024 * 1024; // 25 MB safety limit
const FileDownloadNative = registerPlugin('FileDownload');

/**
 * Sanitizes filenames safely across desktop, mobile, and Android scoped storage.
 */
export function sanitizeDownloadFilename(rawName, fallbackName = 'alumnex-export.json', requiredExt = null) {
  let name = String(rawName || '').trim();
  // Remove path traversal & filesystem-invalid characters while preserving Unicode/spaces
  name = name.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '_');
  while (name.includes('..')) {
    name = name.replace(/\.\./g, '_');
  }
  name = name.replace(/^\.+/, '').trim();
  if (!name) name = fallbackName;

  if (requiredExt) {
    const ext = requiredExt.startsWith('.') ? requiredExt.toLowerCase() : `.${requiredExt.toLowerCase()}`;
    if (!name.toLowerCase().endsWith(ext)) {
      name = `${name}${ext}`;
    }
  }

  if (name.length > 120) {
    const dot = name.lastIndexOf('.');
    if (dot > 0 && dot >= name.length - 10) {
      const ext = name.slice(dot);
      name = `${name.slice(0, 120 - ext.length)}${ext}`;
    } else {
      name = name.slice(0, 120);
    }
  }

  return name;
}

/**
 * Extracts a safe filename from an HTTP Content-Disposition header if present.
 */
export function extractFilenameFromHeader(headerValue) {
  if (!headerValue || typeof headerValue !== 'string') return null;
  const utf8Match = headerValue.match(/filename\*\s*=\s*UTF-8''([^;\r\n]+)/i);
  if (utf8Match?.[1]) {
    try {
      return sanitizeDownloadFilename(decodeURIComponent(utf8Match[1].trim()));
    } catch { /* fall through */ }
  }
  const basicMatch = headerValue.match(/filename\s*=\s*(?:"([^"]+)"|([^;\r\n]+))/i);
  if (basicMatch) {
    return sanitizeDownloadFilename((basicMatch[1] || basicMatch[2] || '').trim());
  }
  return null;
}

export function isCapacitorNativeAndroid() {
  try {
    return Boolean(Capacitor?.isNativePlatform?.() && Capacitor?.getPlatform?.() === 'android');
  } catch {
    return false;
  }
}

export function isAndroidWebView() {
  if (isCapacitorNativeAndroid()) return true;
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Android/i.test(ua) && (/;\s*wv\)|Version\/\d+\.\d+.*Chrome/i.test(ua));
}

function isFileDownloadPluginAvailable() {
  try {
    if (!isCapacitorNativeAndroid()) return false;
    if (typeof Capacitor.isPluginAvailable === 'function') {
      return Capacitor.isPluginAvailable('FileDownload');
    }
    return Boolean(FileDownloadNative?.saveFile);
  } catch {
    return false;
  }
}

function utf8ByteSize(text) {
  try {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(text).length;
    }
    if (typeof Blob !== 'undefined') {
      return new Blob([text]).size;
    }
  } catch { /* ignore */ }
  return text.length;
}

/**
 * Triggers a native browser Blob download and revokes the object URL safely after a delay
 * so mobile browsers do not cancel the stream before saving.
 */
function triggerBrowserBlobDownload(content, filename, mimeType) {
  const fullMime = mimeType.includes('charset') ? mimeType : `${mimeType};charset=utf-8`;
  const blob = new Blob([content], { type: fullMime });
  const objectUrl = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  // Revoke asynchronously so mobile Chrome/Safari finish reading the blob
  setTimeout(() => {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch { /* ignore */ }
  }, 1500);

  return {
    saved: true,
    method: 'browser-blob',
    filename,
    mimeType,
    byteSize: blob.size,
    displayPath: filename,
    canShare: false,
    canOpen: false
  };
}

/**
 * Cross-platform UTF-8 text/JSON downloader supporting:
 * 1. Android Capacitor app (native FileDownloadPlugin -> MediaStore.Downloads / FileProvider)
 * 2. Older Android WebView without native plugin (Web Share API file handoff or honest error)
 * 3. Desktop & mobile browsers (Blob URL + <a download> + deferred revoke)
 */
export async function downloadTextFile({
  content,
  filename,
  mimeType = 'text/plain',
  fallbackName = 'alumnex-export.txt',
  requiredExt = null
} = {}) {
  const safeText = typeof content === 'string' ? content : String(content ?? '');
  const cleanMime = String(mimeType || 'text/plain').split(';')[0].trim().toLowerCase();
  const safeName = sanitizeDownloadFilename(filename, fallbackName, requiredExt);
  const byteSize = utf8ByteSize(safeText);

  if (byteSize > MAX_BYTES) {
    throw new Error('Export file is too large to download on this device (max 25 MB).');
  }

  // 1. Android Capacitor native path (Scoped Storage Downloads, zero broad permissions)
  if (isCapacitorNativeAndroid() && isFileDownloadPluginAvailable()) {
    const res = await FileDownloadNative.saveFile({
      filename: safeName,
      content: safeText,
      mimeType: cleanMime
    });
    if (!res?.saved) {
      throw new Error(res?.message || 'Android could not save the file.');
    }
    return {
      saved: true,
      method: res.method || 'mediastore-downloads',
      uri: res.uri || null,
      filename: res.filename || safeName,
      mimeType: res.mimeType || cleanMime,
      displayPath: res.displayPath || `Downloads/${safeName}`,
      byteSize: res.byteSize ?? byteSize,
      canShare: Boolean(res.canShare !== false),
      canOpen: Boolean(res.canOpen !== false && res.uri)
    };
  }

  // 2. Android WebView without native FileDownload plugin (older APK): never fake success
  if (isAndroidWebView()) {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
      try {
        const shareFile = new File([safeText], safeName, { type: cleanMime });
        if (!navigator.canShare || navigator.canShare({ files: [shareFile] })) {
          await navigator.share({
            files: [shareFile],
            title: safeName
          });
          return {
            saved: true,
            method: 'web-share-api',
            filename: safeName,
            mimeType: cleanMime,
            byteSize,
            displayPath: safeName,
            canShare: false,
            canOpen: false
          };
        }
      } catch (shareErr) {
        if (shareErr?.name === 'AbortError') {
          const cancelled = new Error('Download cancelled.');
          cancelled.code = 'DOWNLOAD_CANCELLED';
          throw cancelled;
        }
      }
    }
    const err = new Error('This Android app version cannot save files directly. Please update Alumnex Connect or open it in Chrome to download.');
    err.code = 'NATIVE_BRIDGE_UNAVAILABLE';
    throw err;
  }

  // 3. Desktop & Mobile Browsers (native Blob download)
  return triggerBrowserBlobDownload(safeText, safeName, cleanMime);
}

/**
 * Serializes data as pretty-printed UTF-8 JSON (preserving Unicode, Tamil, emojis)
 * and downloads with `.json` extension and `application/json` MIME type.
 */
export async function downloadJsonFile(data, filename = 'alumnex-export.json', { pretty = true } = {}) {
  let jsonString;
  try {
    jsonString = typeof data === 'string'
      ? (() => {
          // Validate stringified JSON so corrupt payloads never save broken .json files
          const parsed = JSON.parse(data);
          return pretty ? JSON.stringify(parsed, null, 2) : JSON.stringify(parsed);
        })()
      : JSON.stringify(data, null, pretty ? 2 : 0);
  } catch (serializeErr) {
    throw new Error('Could not serialize export data into valid JSON.');
  }

  if (jsonString === undefined) {
    throw new Error('Export data is empty.');
  }

  return downloadTextFile({
    content: jsonString,
    filename,
    mimeType: 'application/json',
    fallbackName: 'alumnex-export.json',
    requiredExt: '.json'
  });
}

/**
 * Shares a previously saved file on Android Capacitor (via native ACTION_SEND chooser)
 * or supported mobile browsers (Web Share API).
 */
export async function shareDownloadedFile(result, rawContent = null) {
  if (!result) return { shared: false };
  if (isCapacitorNativeAndroid() && isFileDownloadPluginAvailable()) {
    return FileDownloadNative.shareFile({
      uri: result.uri || undefined,
      filename: result.filename,
      mimeType: result.mimeType || 'application/json',
      content: !result.uri && rawContent ? rawContent : undefined
    });
  }
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && rawContent && typeof File !== 'undefined') {
    const file = new File([rawContent], result.filename, { type: result.mimeType || 'application/json' });
    await navigator.share({ files: [file], title: result.filename });
    return { shared: true };
  }
  throw new Error('Sharing is not supported on this device.');
}

/**
 * Opens a previously saved Android file using the system viewer intent.
 */
export async function openDownloadedFile(result) {
  if (!result?.uri) {
    throw new Error('No saved file location available to open.');
  }
  if (isCapacitorNativeAndroid() && isFileDownloadPluginAvailable()) {
    return FileDownloadNative.openFile({
      uri: result.uri,
      filename: result.filename,
      mimeType: result.mimeType || 'application/json'
    });
  }
  throw new Error('Opening saved files directly is only supported inside the Android app.');
}
