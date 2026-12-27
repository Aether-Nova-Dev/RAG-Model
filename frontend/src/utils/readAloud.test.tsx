import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Markdown } from '../components/Markdown';
import { findSpoken, sentencesToRead } from './readAloud';

const ANSWER = `The term **"Jad"** is not a standard word [1]. It depends on the context [2, 3].

### 1. A Name

- **Jad** is a common name in \`Arabic\` countries. 😀
- See the [guide](https://example.com/a) for more.

| Name | Meaning |
|---|---|
| Jad | generous person |

\`\`\`py
print("never read this")
\`\`\`
`;

describe('reading an answer aloud', () => {
  it('reads sentences without markdown, source marks, links and code', () => {
    const text = sentencesToRead(ANSWER).join(' / ');
    expect(text).toContain('The term "Jad" is not a standard word.');
    expect(text).toContain('Jad is a common name in Arabic countries.');
    expect(text).toContain('1. A Name. Jad is');
    expect(text).toContain('See the guide for more.');
    expect(text).toContain('Jad, generous person.');
    expect(text).not.toMatch(/\[|\*|\||`|https|never read|---|😀/);
  });

  it('cuts very long sentences, so the voice service accepts them', () => {
    const long = `${'a long part of the sentence, '.repeat(60)}end.`;
    for (const sentence of sentencesToRead(long)) expect(sentence.length).toBeLessThanOrEqual(230);
  });

  it('has nothing to read when there is only code', () => {
    expect(sentencesToRead('```\ncode\n```')).toEqual([]);
  });

  it('finds every spoken sentence on the page, in order', () => {
    const { container } = render(
      <Markdown content={ANSWER} renderCitation={(n) => <button type="button">{n}</button>} />,
    );
    let from = 0;
    for (const sentence of sentencesToRead(ANSWER)) {
      const found = findSpoken(container, sentence, from);
      expect(found, sentence).not.toBeNull();
      expect(found!.end).toBeGreaterThan(from);
      from = found!.end;
    }
  });
});
