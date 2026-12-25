/**
 * Shared server-side helpers for normalizing AI Markdown output,
 * sanitizing fallback HTML email bodies, and producing clean plain-text
 * previews for Web Push / Android FCM / Socket toast channels.
 */

const DANGEROUS_BLOCK_REGEX = /<(script|style|iframe|object|embed|svg|math)\b[^>]*>[\s\S]*?<\/\1>/gi;
const DANGEROUS_SELF_CLOSING_REGEX = /<(script|style|iframe|object|embed|svg|math|link|meta|base|form|input|button|textarea|select)\b[^>]*\/?>/gi;

function decodeSafeEntities(text) {
  return String(text || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'");
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const cleaned = rawUrl.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!cleaned || cleaned.startsWith('//')) return false;
  if (cleaned.startsWith('/') || cleaned.startsWith('#')) return true;
  try {
    const parsed = new URL(cleaned);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function normalizeNonCodeHtml(segment) {
  let out = String(segment || '').replace(/\r\n?/g, '\n');

  // Remove dangerous elements and their bodies entirely
  out = out.replace(DANGEROUS_BLOCK_REGEX, '');
  out = out.replace(DANGEROUS_SELF_CLOSING_REGEX, '');
  out = out.replace(/<!--[\s\S]*?-->/g, '');

  // Safe links -> Markdown links; unsafe links -> plain label
  out = out.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_m, attrs, inner) => {
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const href = decodeSafeEntities(hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '') : '').trim();
    const label = inner.replace(/<[^>]+>/g, '').trim();
    if (!label) return isSafeUrl(href) ? href : '';
    return isSafeUrl(href) ? `[${label}](${href})` : label;
  });

  // Structural & inline formatting HTML -> Markdown
  out = out.replace(/<br\s*\/?>/gi, '\n');
  out = out.replace(/<hr\s*\/?>/gi, '\n\n---\n\n');
  out = out.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, level, inner) => {
    return `\n\n${'#'.repeat(Number(level))} ${inner.trim()}\n\n`;
  });
  out = out.replace(/<strong\b[^>]*>([\s\S]*?)<\/strong>/gi, '**$1**');
  out = out.replace(/<b\b[^>]*>([\s\S]*?)<\/b>/gi, '**$1**');
  out = out.replace(/<em\b[^>]*>([\s\S]*?)<\/em>/gi, '*$1*');
  out = out.replace(/<i\b[^>]*>([\s\S]*?)<\/i>/gi, '*$1*');
  out = out.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, '`$1`');
  out = out.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, '\n- $1');
  out = out.replace(/<\/?(ul|ol)\b[^>]*>/gi, '\n');
  out = out.replace(/<\/?(p|div|blockquote)\b[^>]*>/gi, '\n\n');

  // Strip any remaining HTML-like tags safely while keeping bare comparisons (e.g. a < b)
  out = out.replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?\/?>/g, '');
  out = decodeSafeEntities(out);

  // Ensure lists following a colon/sentence sit on their own block
  out = out.replace(/([^\n])\n(\s*(?:\d+\.|-|\*)\s+)/g, (_m, prev, listPrefix) => {
    if (prev.trim() === '' || /^\s*(?:\d+\.|-|\*)\s/.test(prev)) return `${prev}\n${listPrefix}`;
    return `${prev}\n\n${listPrefix}`;
  });

  // Clean excessive blank lines and trailing spaces per line
  out = out
    .split('\n')
    .map(line => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');

  return out;
}

/**
 * Normalizes AI responses containing stray HTML tags (e.g. <br>, <p>) into clean
 * Markdown while preserving fenced code blocks and inline code verbatim.
 */
function normalizeAiMarkdown(raw) {
  if (raw === null || raw === undefined) return '';
  const input = String(raw);
  if (!input.trim()) return '';

  // Split preserving triple-backtick code blocks and inline backticks
  const parts = input.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return parts
    .map((part) => {
      if (part.startsWith('```') || (part.startsWith('`') && part.endsWith('`'))) {
        return part;
      }
      return normalizeNonCodeHtml(part);
    })
    .join('')
    .trim();
}

/**
 * Produces a clean plain-text string for push notifications, mobile banners,
 * and toast notifications where neither raw HTML nor Markdown syntax renders well.
 */
function toPlainText(raw, maxLength = 0) {
  if (raw === null || raw === undefined) return '';
  let text = normalizeAiMarkdown(raw);
  if (!text) return '';

  // Strip Markdown fences while preserving contents
  text = text.replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, '$1');
  // Markdown links [label](url) -> label
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');
  // Headings, blockquotes, emphasis, inline code
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, '');
  text = text.replace(/^\s{0,3}>\s?/gm, '');
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
  text = text.replace(/__([^_]+)__/g, '$1');
  text = text.replace(/\*([^*\n]+)\*/g, '$1');
  text = text.replace(/_([^_\n]+)_/g, '$1');
  text = text.replace(/`([^`\n]+)`/g, '$1');
  text = text.replace(/\s+/g, ' ').trim();

  if (maxLength > 0 && text.length > maxLength) {
    return `${text.slice(0, Math.max(0, maxLength - 1)).trim()}…`;
  }
  return text;
}

/**
 * Escapes untrusted notification text and preserves line breaks safely for HTML email templates.
 */
function formatEmailBodyHtml(raw) {
  const plain = normalizeAiMarkdown(raw);
  return escapeHtml(plain).replace(/\n/g, '<br/>');
}

module.exports = {
  escapeHtml,
  normalizeAiMarkdown,
  toPlainText,
  formatEmailBodyHtml,
  decodeSafeEntities
};
