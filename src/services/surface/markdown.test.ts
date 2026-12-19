import { test, describe } from 'node:test';
import assert from 'node:assert';
import { renderMarkdown } from './markdown.ts';

describe('renderMarkdown', () => {
  test('renders headings, emphasis, code and links', () => {
    assert.strictEqual(
      renderMarkdown(
        '# Title\n\nSome **bold**, *italic* and `code` with [a link](https://x.dev).'
      ),
      '<h1>Title</h1>\n<p>Some <strong>bold</strong>, <em>italic</em> and <code>code</code> with <a href="https://x.dev" target="_blank" rel="noopener noreferrer">a link</a>.</p>'
    );
  });

  test('escapes HTML so model text cannot inject markup', () => {
    assert.strictEqual(
      renderMarkdown('<img src=x onerror=alert(1)> & "q"'),
      '<p>&lt;img src=x onerror=alert(1)&gt; &amp; &quot;q&quot;</p>'
    );
  });

  test('only links http, https and mailto URLs', () => {
    assert.strictEqual(
      renderMarkdown('[x](javascript:alert(1))'),
      '<p>[x](javascript:alert(1))</p>'
    );
  });

  test('renders lists, quotes and fenced code', () => {
    assert.strictEqual(
      renderMarkdown(
        '- one\n- two\n\n1. first\n2. second\n\n> quoted\n\n```js\nlet a = 1 < 2;\n```'
      ),
      '<ul><li>one</li><li>two</li></ul>\n<ol><li>first</li><li>second</li></ol>\n<blockquote>quoted</blockquote>\n<pre><code class="language-js">let a = 1 &lt; 2;</code></pre>'
    );
  });

  test('renders pipe tables', () => {
    assert.strictEqual(
      renderMarkdown('| A | B |\n|---|--:|\n| 1 | 2 |'),
      '<table><thead><tr><th>A</th><th style="text-align:right">B</th></tr></thead><tbody><tr><td>1</td><td style="text-align:right">2</td></tr></tbody></table>'
    );
  });
});
