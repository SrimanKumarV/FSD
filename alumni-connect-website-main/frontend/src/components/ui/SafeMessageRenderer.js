import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { getSafeExternalUrl } from '../../utils/safeUrl';
import {
  normalizeRichMessage,
  splitMarkdownBlocks
} from '../../utils/messageFormatting';

/**
 * Pure React inline Markdown renderer (zero dangerouslySetInnerHTML, zero ESM deps).
 * Supports inline code, bold, italic, strikethrough, safe internal/external links,
 * bare https:// URLs, and plain text with emojis/Unicode.
 */
function renderInline(text, keyPrefix, { onInternalLinkClick } = {}) {
  if (!text) return null;
  const nodes = [];
  const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*|(?<!\w)_[^_\n]+_(?!\w)|\[([^\]]+)\]\(((?:[^()\s]|\([^()]*\))+)\)|(https?:\/\/[^\s<>)]+))/g;

  let lastIndex = 0;
  let match;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded-md bg-slate-200/80 dark:bg-slate-700/80 text-indigo-700 dark:text-indigo-200 text-[0.85em] font-mono break-words [overflow-wrap:anywhere]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (
      (token.startsWith('**') && token.endsWith('**')) ||
      (token.startsWith('__') && token.endsWith('__'))
    ) {
      nodes.push(
        <strong key={key} className="font-semibold">
          {renderInline(token.slice(2, -2), `${key}-b`, { onInternalLinkClick })}
        </strong>
      );
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      nodes.push(
        <del key={key} className="line-through opacity-80">
          {renderInline(token.slice(2, -2), `${key}-s`, { onInternalLinkClick })}
        </del>
      );
    } else if (
      (token.startsWith('*') && token.endsWith('*')) ||
      (token.startsWith('_') && token.endsWith('_'))
    ) {
      nodes.push(
        <em key={key} className="italic">
          {renderInline(token.slice(1, -1), `${key}-i`, { onInternalLinkClick })}
        </em>
      );
    } else if (match[2] !== undefined && match[3] !== undefined) {
      const label = match[2];
      const href = match[3];
      const isInternal = (href.startsWith('/') || href.startsWith('#')) && !href.startsWith('//');
      if (isInternal) {
        nodes.push(
          <Link
            key={key}
            to={href}
            onClick={(e) => {
              if (onInternalLinkClick) onInternalLinkClick(e, href);
            }}
            className="font-semibold text-indigo-600 dark:text-indigo-400 underline decoration-indigo-400/70 hover:text-indigo-800 dark:hover:text-indigo-300 transition-colors break-words"
          >
            {renderInline(label, `${key}-l`, { onInternalLinkClick })}
          </Link>
        );
      } else {
        const safeHref = getSafeExternalUrl(href, { allowMailto: true });
        if (safeHref) {
          nodes.push(
            <a
              key={key}
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-indigo-600 dark:text-indigo-400 underline decoration-indigo-400/70 hover:text-indigo-800 dark:hover:text-indigo-300 transition-colors break-words"
            >
              {renderInline(label, `${key}-a`, { onInternalLinkClick })}
            </a>
          );
        } else {
          nodes.push(
            <span key={key} className="font-medium break-words">
              {label}
            </span>
          );
        }
      }
    } else if (match[4] !== undefined) {
      const rawUrl = match[4].replace(/[.,;:!?]+$/, '');
      const trailing = match[4].slice(rawUrl.length);
      const safeHref = getSafeExternalUrl(rawUrl);
      if (safeHref) {
        nodes.push(
          <a
            key={key}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-indigo-600 dark:text-indigo-400 underline decoration-indigo-400/70 hover:text-indigo-800 dark:hover:text-indigo-300 transition-colors break-all"
          >
            {rawUrl}
          </a>
        );
      } else {
        nodes.push(rawUrl);
      }
      if (trailing) nodes.push(trailing);
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes.length === 1 ? nodes[0] : nodes;
}

function getIndent(line) {
  const m = line.match(/^(\s*)/);
  return m ? m[1].replace(/\t/g, '  ').length : 0;
}

function parseListLine(line) {
  const ulMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);
  if (ulMatch) {
    return { ordered: false, indent: ulMatch[1].replace(/\t/g, '  ').length, content: ulMatch[2] };
  }
  const olMatch = line.match(/^(\s*)\d+[.)]\s+(.*)$/);
  if (olMatch) {
    return { ordered: true, indent: olMatch[1].replace(/\t/g, '  ').length, content: olMatch[2] };
  }
  return null;
}

function parseListTree(lines, startIndex, baseIndent) {
  const firstMeta = parseListLine(lines[startIndex]);
  if (!firstMeta) return { items: [], ordered: false, nextIndex: startIndex };

  const ordered = firstMeta.ordered;
  const items = [];
  let i = startIndex;

  while (i < lines.length) {
    if (!lines[i].trim()) {
      break;
    }
    const meta = parseListLine(lines[i]);
    if (!meta || meta.indent < baseIndent) break;
    if (meta.indent > baseIndent) {
      if (items.length > 0) {
        const sub = parseListTree(lines, i, meta.indent);
        items[items.length - 1].children.push(sub);
        i = sub.nextIndex;
        continue;
      }
      break;
    }
    if (meta.ordered !== ordered) break;

    items.push({ content: meta.content, children: [] });
    i += 1;

    while (i < lines.length && lines[i].trim()) {
      const nextMeta = parseListLine(lines[i]);
      if (nextMeta && nextMeta.indent > baseIndent) {
        const sub = parseListTree(lines, i, nextMeta.indent);
        items[items.length - 1].children.push(sub);
        i = sub.nextIndex;
      } else {
        break;
      }
    }
  }

  return { items, ordered, nextIndex: i };
}

function renderListNode(listNode, keyPrefix, opts, compact) {
  const Tag = listNode.ordered ? 'ol' : 'ul';
  const listClass = listNode.ordered
    ? `list-decimal pl-5 ${compact ? 'mb-1.5 space-y-0.5' : 'mb-2.5 space-y-1'} last:mb-0`
    : `list-disc pl-5 ${compact ? 'mb-1.5 space-y-0.5' : 'mb-2.5 space-y-1'} last:mb-0`;

  return (
    <Tag key={keyPrefix} className={listClass}>
      {listNode.items.map((item, idx) => (
        <li key={`${keyPrefix}-li-${idx}`} className="pl-0.5 break-words [&>ul]:mt-1 [&>ol]:mt-1">
          {renderInline(item.content, `${keyPrefix}-t-${idx}`, opts)}
          {item.children.map((child, cIdx) =>
            renderListNode(child, `${keyPrefix}-sub-${idx}-${cIdx}`, opts, compact)
          )}
        </li>
      ))}
    </Tag>
  );
}

function renderMarkdownChunk(content, keyPrefix, opts, compact) {
  const lines = content.split('\n');
  const elements = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim().split(/\s+/)[0];
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trim().startsWith('```')) {
        i += 1;
      }
      elements.push(
        <pre
          key={`${keyPrefix}-pre-${elements.length}`}
          className="my-2.5 p-3 rounded-xl bg-slate-900 text-slate-100 text-xs overflow-x-auto border border-slate-700/60 font-mono leading-relaxed"
        >
          {lang && (
            <span className="block text-[10px] uppercase tracking-wider text-slate-400 mb-1.5 select-none">
              {lang}
            </span>
          )}
          <code className="font-mono text-xs text-slate-100">{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      elements.push(<hr key={`${keyPrefix}-hr-${elements.length}`} className="my-3 border-current/15" />);
      i += 1;
      continue;
    }

    // Headings (# .. ######)
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const HeadingTag = `h${level}`;
      const sizeClass =
        level === 1
          ? compact ? 'text-sm mt-2 mb-1' : 'text-lg mt-3 mb-1.5'
          : level === 2
          ? compact ? 'text-sm mt-2 mb-1' : 'text-base mt-3 mb-1.5'
          : level === 3
          ? compact ? 'text-sm mt-1.5 mb-1' : 'text-sm mt-2.5 mb-1'
          : level === 4
          ? 'text-sm mt-2 mb-1'
          : 'text-xs uppercase tracking-wide mt-2 mb-1';
      elements.push(
        <HeadingTag
          key={`${keyPrefix}-h-${elements.length}`}
          className={`font-bold ${sizeClass} text-inherit first:mt-0 break-words`}
        >
          {renderInline(text, `${keyPrefix}-hi-${elements.length}`, opts)}
        </HeadingTag>
      );
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      elements.push(
        <blockquote
          key={`${keyPrefix}-bq-${elements.length}`}
          className="border-l-2 border-indigo-400/70 pl-3 my-2 italic opacity-90"
        >
          {renderMarkdownChunk(quoteLines.join('\n'), `${keyPrefix}-bqi-${elements.length}`, opts, compact)}
        </blockquote>
      );
      continue;
    }

    // Lists (nested bullet & numbered)
    const listMeta = parseListLine(line);
    if (listMeta) {
      const tree = parseListTree(lines, i, getIndent(line));
      elements.push(renderListNode(tree, `${keyPrefix}-list-${elements.length}`, opts, compact));
      i = tree.nextIndex;
      continue;
    }

    // Paragraph (preserve intentional single line breaks with <br />)
    const paraLines = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (!curTrim) break;
      if (
        curTrim.startsWith('```') ||
        /^#{1,6}\s+/.test(curTrim) ||
        curTrim.startsWith('>') ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(curTrim) ||
        Boolean(parseListLine(cur))
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }

    if (paraLines.length > 0) {
      elements.push(
        <p
          key={`${keyPrefix}-p-${elements.length}`}
          className={`${compact ? 'mb-1.5 leading-snug' : 'mb-2.5 leading-relaxed'} last:mb-0 break-words`}
        >
          {paraLines.map((pLine, pIdx) => (
            <React.Fragment key={`${keyPrefix}-pl-${elements.length}-${pIdx}`}>
              {pIdx > 0 && <br />}
              {renderInline(pLine, `${keyPrefix}-pi-${elements.length}-${pIdx}`, opts)}
            </React.Fragment>
          ))}
        </p>
      );
    }
  }

  return elements;
}

/**
 * Universal XSS-safe message renderer for AI chatbot responses, notifications,
 * and rich formatted text across desktop and mobile layouts.
 */
const SafeMessageRenderer = ({
  content,
  className = '',
  compact = false,
  onInternalLinkClick = null
}) => {
  const blocks = useMemo(() => {
    const normalized = normalizeRichMessage(content);
    if (!normalized) return [];
    return splitMarkdownBlocks(normalized);
  }, [content]);

  if (!blocks.length) return null;

  const opts = { onInternalLinkClick };

  return (
    <div className={`min-w-0 break-words ${className}`}>
      {blocks.map((block, idx) => {
        if (block.type === 'table') {
          return (
            <div key={`tbl-${idx}`} className="my-2.5 max-w-full overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
              <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-700 text-xs">
                <thead className="bg-slate-100/90 dark:bg-slate-800/90">
                  <tr>
                    {block.headers.map((header, hIdx) => (
                      <th
                        key={`th-${hIdx}`}
                        className="px-2.5 py-1.5 sm:px-3 sm:py-2 font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                        style={{ textAlign: block.alignments[hIdx] || 'left' }}
                      >
                        {renderInline(header, `th-${idx}-${hIdx}`, opts)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-700/70 bg-white dark:bg-slate-900/40">
                  {block.rows.map((row, rIdx) => (
                    <tr key={`tr-${rIdx}`}>
                      {block.headers.map((_, cIdx) => (
                        <td
                          key={`td-${cIdx}`}
                          className="px-2.5 py-1.5 sm:px-3 sm:py-2 text-slate-700 dark:text-slate-300 align-top"
                          style={{ textAlign: block.alignments[cIdx] || 'left' }}
                        >
                          {renderInline(row[cIdx] || '', `td-${idx}-${rIdx}-${cIdx}`, opts)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        return (
          <React.Fragment key={`blk-${idx}`}>
            {renderMarkdownChunk(block.content, `md-${idx}`, opts, compact)}
          </React.Fragment>
        );
      })}
    </div>
  );
};

export default SafeMessageRenderer;
