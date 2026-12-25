const {
  escapeHtml,
  normalizeAiMarkdown,
  toPlainText,
  formatEmailBodyHtml
} = require('../utils/messageFormat');

describe('Backend messageFormat utility', () => {
  test('normalizeAiMarkdown converts HTML line breaks/paragraphs to Markdown while keeping code blocks verbatim', () => {
    const raw = 'Hello!<br><br>Here are your recommendations:<br/>1. Improve Java<br />2. Build projects\n\n```html\n<div>Keep<br/>literal</div>\n```';
    const out = normalizeAiMarkdown(raw);

    expect(out).toContain('Hello!\n\nHere are your recommendations:\n\n1. Improve Java');
    expect(out).toContain('2. Build projects');
    expect(out).toContain('<div>Keep<br/>literal</div>');
    expect(out.split('```html')[0]).not.toMatch(/<br\s*\/?>/i);
  });

  test('normalizeAiMarkdown strips dangerous tags and blocks javascript: URLs while preserving math comparisons', () => {
    const out = normalizeAiMarkdown(
      'Check if a < b.<script>alert(1)</script><iframe src="https://bad"></iframe><a href="javascript:evil()">Click</a><a href="https://example.com">Docs</a>'
    );
    expect(out).toContain('a < b');
    expect(out).not.toMatch(/<script/i);
    expect(out).not.toMatch(/<iframe/i);
    expect(out).not.toMatch(/javascript:/i);
    expect(out).toContain('Click');
    expect(out).toContain('[Docs](https://example.com)');
  });

  test('toPlainText strips HTML and Markdown syntax cleanly for push and toast channels', () => {
    expect(toPlainText('<h3>Update 🚀</h3><br>**Bold** and [Open](/jobs)<script>x()</script>')).toBe(
      'Update 🚀 Bold and Open'
    );
  });

  test('formatEmailBodyHtml escapes untrusted HTML entities and converts newlines to <br/>', () => {
    const html = formatEmailBodyHtml('Line 1\n<script>alert(1)</script>Line 2 & more');
    expect(html).not.toContain('<script>');
    expect(html).toContain('Line 1<br/>');
    expect(html).toContain('Line 2 &amp; more');
    expect(escapeHtml('<a href="x">')).toBe('&lt;a href=&quot;x&quot;&gt;');
  });
});
