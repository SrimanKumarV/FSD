import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import SafeMessageRenderer from './SafeMessageRenderer';
import { toPlainTextPreview } from '../../utils/messageFormatting';

const renderMsg = (content, props = {}) =>
  render(
    <MemoryRouter>
      <SafeMessageRenderer content={content} {...props} />
    </MemoryRouter>
  );

describe('SafeMessageRenderer', () => {
  test('converts literal <br>, <br/>, and <br /> into readable paragraphs and numbered lists without showing raw tags', () => {
    const raw = 'Hello!<br><br>Here are your recommendations:<br/>1. Improve Java<br />2. Build projects';
    const { container } = renderMsg(raw);

    expect(container.textContent).not.toMatch(/<br\s*\/?>/i);
    expect(screen.getByText('Hello!')).toBeInTheDocument();
    expect(screen.getByText('Here are your recommendations:')).toBeInTheDocument();
    const listItems = screen.getAllByRole('listitem');
    expect(listItems).toHaveLength(2);
    expect(listItems[0]).toHaveTextContent('Improve Java');
    expect(listItems[1]).toHaveTextContent('Build projects');
    expect(container.querySelector('ol')).toBeInTheDocument();
  });

  test('renders HTML paragraphs, bold/italic, nested lists, headings, and emojis cleanly', () => {
    const raw = '<h3>Roadmap 🚀</h3><p>Focus on <strong>fundamentals</strong> and <em>consistency</em>:</p><ul><li>DSA<ul><li>Trees</li><li>Graphs</li></ul></li><li>Projects</li></ul>';
    const { container } = renderMsg(raw);

    expect(screen.getByText(/Roadmap 🚀/)).toBeInTheDocument();
    expect(container.querySelector('strong')).toHaveTextContent('fundamentals');
    expect(container.querySelector('em')).toHaveTextContent('consistency');
    const nestedLists = container.querySelectorAll('ul ul li');
    expect(nestedLists).toHaveLength(2);
    expect(nestedLists[0]).toHaveTextContent('Trees');
    expect(nestedLists[1]).toHaveTextContent('Graphs');
  });

  test('renders internal links via Router, safe external links with noopener noreferrer, and blocks javascript: URLs', () => {
    const raw = [
      'Visit [Mentorship Hub](/mentorship)',
      'Docs: [MDN](https://developer.mozilla.org)',
      'Bad: [Click Me](javascript:alert(1))',
      'HtmlBad: <a href="data:text/html,<script>alert(1)</script>">Evil</a>'
    ].join('\n\n');

    const { container } = renderMsg(raw);

    const internal = screen.getByRole('link', { name: 'Mentorship Hub' });
    expect(internal).toHaveAttribute('href', '/mentorship');

    const external = screen.getByRole('link', { name: 'MDN' });
    expect(external).toHaveAttribute('href', 'https://developer.mozilla.org');
    expect(external).toHaveAttribute('target', '_blank');
    expect(external).toHaveAttribute('rel', 'noopener noreferrer');

    expect(screen.getByText('Click Me')).toBeInTheDocument();
    expect(screen.getByText(/Evil/)).toBeInTheDocument();
    expect(container.querySelector('a[href^="javascript:"]')).toBeNull();
    expect(container.querySelector('a[href^="data:"]')).toBeNull();
  });

  test('sanitizes dangerous HTML tags and event handlers (XSS prevention)', () => {
    const malicious = 'Safe intro<script>window.__xss=true</script><iframe src="https://evil.test"></iframe><img src="x" onerror="alert(1)" /><svg onload="alert(2)"><circle /></svg><p>Safe end</p>';
    const { container } = renderMsg(malicious);

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg')).toBeNull();
    expect(container.textContent).not.toContain('__xss');
    expect(screen.getByText('Safe intro')).toBeInTheDocument();
    expect(screen.getByText('Safe end')).toBeInTheDocument();
  });

  test('preserves fenced code blocks and inline code literally (even containing <br> or <script>)', () => {
    const content = [
      'Inline: `<br>` stays literal.',
      '',
      '```html',
      '<p>Hello<br/>World</p>',
      '<script>console.log("example")</script>',
      '```'
    ].join('\n');

    const { container } = renderMsg(content);
    const pre = container.querySelector('pre');
    expect(pre).toBeInTheDocument();
    expect(pre.textContent).toContain('<p>Hello<br/>World</p>');
    expect(pre.textContent).toContain('<script>console.log("example")</script>');
    expect(container.querySelector('script')).toBeNull();
  });

  test('renders Markdown tables cleanly with formatted cells', () => {
    const tableMd = [
      'Services overview:',
      '',
      '| Category | Link |',
      '| :--- | :--- |',
      '| **Career** | [Jobs](/jobs) |',
      '| **Growth** | [DevPulse](/devpulse) |'
    ].join('\n');

    const { container } = renderMsg(tableMd);
    expect(container.querySelector('table')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Category' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Jobs' })).toHaveAttribute('href', '/jobs');
    expect(screen.getByRole('link', { name: 'DevPulse' })).toHaveAttribute('href', '/devpulse');
  });

  test('handles empty/null/undefined inputs, multiline plain text, and unicode gracefully', () => {
    const empty1 = renderMsg('');
    expect(empty1.container.textContent).toBe('');
    empty1.unmount();

    const empty2 = renderMsg(null);
    expect(empty2.container.textContent).toBe('');
    empty2.unmount();

    const { container } = renderMsg('नमस्ते 👋\nLine two\nLine three');
    expect(container.querySelectorAll('br').length).toBeGreaterThanOrEqual(2);
    expect(container.textContent).toContain('नमस्ते 👋');
  });

  test('toPlainTextPreview strips HTML tags and Markdown syntax safely', () => {
    const preview = toPlainTextPreview(
      '<h3>Hello</h3><br>**Welcome** to [Alumnex](/dashboard)<script>alert(1)</script>'
    );
    expect(preview).toBe('Hello Welcome to Alumnex');
  });
});
