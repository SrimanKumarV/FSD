import { getSafeExternalUrl } from './safeUrl';

const DANGEROUS_BLOCK_REGEX = /<(script|style|iframe|object|embed|svg|math)\b[^>]*>[\s\S]*?<\/\1>/gi;
const DANGEROUS_SELF_CLOSING_REGEX = /<(script|style|iframe|object|embed|svg|math|link|meta|base|form|input|button|textarea|select)\b[^>]*\/?>/gi;

export function decodeSafeEntities(text) {
  return String(text || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'");
}

function convertHtmlListsBalanced(input, depth = 0) {
  let out = input;
  const openTagRegex = /<(ul|ol)\b[^>]*>/i;

  let safety = 0;
  while (safety++ < 50) {
    const openMatch = openTagRegex.exec(out);
    if (!openMatch) break;

    const tagName = openMatch[1].toLowerCase();
    const startIdx = openMatch.index;
    const innerStart = startIdx + openMatch[0].length;
    let nesting = 1;
    let pos = innerStart;
    const nextTagRegex = new RegExp(`<(/?)(${tagName})\\b[^>]*>`, 'gi');
    nextTagRegex.lastIndex = innerStart;
    let endIdx = -1;
    let innerEnd = -1;

    let tagMatch;
    while ((tagMatch = nextTagRegex.exec(out)) !== null) {
      if (tagMatch[1] === '/') {
        nesting -= 1;
        if (nesting === 0) {
          innerEnd = tagMatch.index;
          endIdx = tagMatch.index + tagMatch[0].length;
          break;
        }
      } else {
        nesting += 1;
      }
      pos = tagMatch.index + tagMatch[0].length;
    }

    if (endIdx === -1) break;
    const innerHtml = out.slice(innerStart, innerEnd);
    const mdList = parseListInnerBalanced(innerHtml, tagName === 'ol', depth);
    out = `${out.slice(0, startIdx)}\n\n${mdList}\n\n${out.slice(endIdx)}`;
    void pos;
  }
  return out;
}

function parseListInnerBalanced(listHtml, ordered = false, depth = 0) {
  const indent = '  '.repeat(depth);
  const items = [];
  const liOpenRegex = /<li\b[^>]*>/i;
  let remaining = listHtml;
  let idx = 1;
  let safety = 0;

  while (safety++ < 200) {
    const openMatch = liOpenRegex.exec(remaining);
    if (!openMatch) break;
    const innerStart = openMatch.index + openMatch[0].length;
    let nesting = 1;
    const liTagRegex = /<(\/?)(li)\b[^>]*>/gi;
    liTagRegex.lastIndex = innerStart;
    let innerEnd = -1;
    let endIdx = -1;
    let m;
    while ((m = liTagRegex.exec(remaining)) !== null) {
      nesting += m[1] === '/' ? -1 : 1;
      if (nesting === 0) {
        innerEnd = m.index;
        endIdx = m.index + m[0].length;
        break;
      }
    }
    if (endIdx === -1) break;
    let itemBody = remaining.slice(innerStart, innerEnd);
    // Recursively convert any nested <ul>/<ol> inside this <li>
    itemBody = convertHtmlListsBalanced(itemBody, depth + 1);
    const lines = itemBody
      .replace(/<br\s*\/?>/gi, ' ')
      .split('\n')
      .map((l) => l.replace(/[ \t]+$/g, ''))
      .filter((l) => l.trim() !== '');
    if (lines.length > 0) {
      const prefix = `${indent}${ordered ? `${idx}.` : '-'} `;
      const [first, ...rest] = lines;
      items.push(rest.length > 0 ? `${prefix}${first.trim()}\n${rest.join('\n')}` : `${prefix}${first.trim()}`);
      idx += 1;
    }
    remaining = remaining.slice(endIdx);
  }
  return items.join('\n');
}

function normalizeNonCodeSegment(segment) {
  let out = String(segment || '').replace(/\r\n?/g, '\n');

  // Remove dangerous elements and HTML comments completely
  out = out.replace(DANGEROUS_BLOCK_REGEX, '');
  out = out.replace(DANGEROUS_SELF_CLOSING_REGEX, '');
  out = out.replace(/<!--[\s\S]*?-->/g, '');

  // Safe links -> Markdown links; unsafe links (javascript:, data:, vbscript:, //) -> plain label
  out = out.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_m, attrs, inner) => {
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const rawHref = decodeSafeEntities(hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '') : '').trim();
    const safeHref = getSafeExternalUrl(rawHref, { allowMailto: true });
    const label = inner.replace(/<[^>]+>/g, '').trim();
    if (!label) return safeHref || '';
    return safeHref ? `[${label}](${safeHref})` : label;
  });

  // Convert nested-aware HTML lists before flattening generic tags
  out = convertHtmlListsBalanced(out, 0);

  // Headings, line breaks, rules, inline emphasis, code, and block paragraphs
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
  out = out.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner) => {
    const lines = inner.trim().split('\n').map((l) => `> ${l}`);
    return `\n\n${lines.join('\n')}\n\n`;
  });
  out = out.replace(/<\/?(p|div|section|article)\b[^>]*>/gi, '\n\n');

  // Strip any remaining HTML-like tags safely while preserving math comparisons (e.g. a < b)
  out = out.replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?\/?>/g, '');
  out = decodeSafeEntities(out);

  // Normalize excessive blank lines while preserving intentional paragraph breaks
  out = out
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');

  // Ensure a blank line precedes a list block when right after prose (e.g. "Recommendations:\n1. Java")
  const lines = out.split('\n');
  const spacedLines = [];
  for (let i = 0; i < lines.length; i += 1) {
    const current = lines[i];
    const prev = spacedLines.length > 0 ? spacedLines[spacedLines.length - 1] : '';
    const isListLine = /^\s*(?:\d+\.|[-*+])\s+/.test(current);
    const prevIsListLine = /^\s*(?:\d+\.|[-*+])\s+/.test(prev);
    const prevIsHeadingOrRule = /^\s*(?:#{1,6}\s|---$)/.test(prev);
    const prevIsTable = /^\s*\|.*\|\s*$/.test(prev);

    if (
      isListLine &&
      prev.trim() !== '' &&
      !prevIsListLine &&
      !prevIsHeadingOrRule &&
      !prevIsTable
    ) {
      spacedLines.push('');
    }
    spacedLines.push(current);
  }

  return spacedLines.join('\n');
}

/**
 * Normalizes plain text, HTML (<br>, <p>, lists, links), and Markdown into clean,
 * safe Markdown while keeping fenced code blocks and inline code verbatim.
 */
export function normalizeRichMessage(raw) {
  if (raw === null || raw === undefined) return '';
  const input = String(raw);
  if (!input.trim()) return '';

  const segments = input.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((seg) => {
      if (seg.startsWith('```') || (seg.startsWith('`') && seg.endsWith('`'))) {
        return seg;
      }
      return normalizeNonCodeSegment(seg);
    })
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Preserves single intentional line breaks inside paragraphs for CommonMark renderers
 * (without altering code blocks, headings, lists, blockquotes, or tables).
 */
export function preserveSingleLineBreaks(markdown) {
  if (!markdown) return '';
  const parts = markdown.split(/(```[\s\S]*?```)/g);
  return parts
    .map((part) => {
      if (part.startsWith('```')) return part;
      const lines = part.split('\n');
      return lines
        .map((line, idx) => {
          if (idx === lines.length - 1) return line;
          const next = lines[idx + 1];
          const trimmed = line.trim();
          const nextTrimmed = next.trim();
          if (!trimmed || !nextTrimmed) return line;
          if (/^(#{1,6}\s|[-*+]\s|\d+\.\s|>\s|\|.*\|$|---$)/.test(trimmed)) return line;
          if (/^(#{1,6}\s|[-*+]\s|\d+\.\s|>\s|\|.*\|$|---$)/.test(nextTrimmed)) return line;
          if (line.endsWith('  ')) return line;
          return `${line}  `;
        })
        .join('\n');
    })
    .join('');
}

/**
 * Splits normalized Markdown into alternating `{ type: 'markdown', content }`
 * and `{ type: 'table', headers, alignments, rows }` blocks so GFM tables render
 * cleanly without requiring extra remark plugins.
 */
export function splitMarkdownBlocks(markdown) {
  if (!markdown) return [];
  const blocks = [];
  const lines = markdown.split('\n');
  let buffer = [];
  let inFence = false;

  const flushBuffer = () => {
    if (buffer.length > 0) {
      const content = buffer.join('\n').trim();
      if (content) blocks.push({ type: 'markdown', content });
      buffer = [];
    }
  };

  const splitRow = (rowLine) =>
    rowLine
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());

  const isSeparatorRow = (rowLine) => {
    const cells = splitRow(rowLine);
    return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      inFence = !inFence;
      buffer.push(line);
      i += 1;
      continue;
    }

    if (
      !inFence &&
      line.includes('|') &&
      i + 1 < lines.length &&
      lines[i + 1].includes('|') &&
      isSeparatorRow(lines[i + 1])
    ) {
      const headers = splitRow(line);
      const alignments = splitRow(lines[i + 1]).map((sep) => {
        if (sep.startsWith(':') && sep.endsWith(':')) return 'center';
        if (sep.endsWith(':')) return 'right';
        return 'left';
      });
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      flushBuffer();
      blocks.push({ type: 'table', headers, alignments, rows });
      continue;
    }

    buffer.push(line);
    i += 1;
  }

  flushBuffer();
  return blocks;
}

/**
 * Produces a clean single-line or compact plain-text preview for notification dropdowns,
 * toasts, and push notification payloads (no literal HTML tags or Markdown syntax).
 */
export function toPlainTextPreview(raw, maxLength = 0) {
  if (raw === null || raw === undefined) return '';
  let text = normalizeRichMessage(raw);
  if (!text) return '';

  text = text.replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, '$1');
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');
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
