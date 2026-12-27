import { SentenceSplitter } from '../services/liveAudio';

// Turning a written answer into something nice to listen to, and finding the spoken sentence on the page.

const TABLE_LINE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

/** The answer as plain lines: no code, no table lines, no list signs. */
function plainLines(markdown: string): string[] {
  return markdown
    .replace(/```[\s\S]*?(?:```|$)/g, '\n')
    .replace(/\p{Extended_Pictographic}\uFE0F?/gu, '')
    .split('\n')
    .filter((line) => !TABLE_LINE.test(line))
    .map((line) => {
      const text = line.trim();
      if (text.startsWith('|')) return `${text.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim()).filter(Boolean).join(', ')}.`;
      return text.replace(/^(?:[-*]|\d+\.)\s+/, '');
    })
    .filter(Boolean)
    // Titles and list lines often end without a sign; a point gives the voice a short pause.
    .map((line) => (/[.!?…:;,]["'”’)\]*_`]*(?:\s*\[[\d,\s]+\])*$/.test(line) ? line : `${line}.`));
}

/** The answer as sentences in reading order, without markdown and [1] marks. */
export function sentencesToRead(markdown: string): string[] {
  const splitter = new SentenceSplitter();
  const sentences: string[] = [];
  for (const line of plainLines(markdown)) {
    // Word by word, like a streamed answer: that way very long sentences are cut at a comma.
    for (const word of `${line}\n`.match(/\S+\s*/g) ?? []) sentences.push(...splitter.push(word));
  }
  sentences.push(...splitter.flush());
  return sentences.filter((sentence) => /[\p{L}\p{N}]/u.test(sentence));
}

interface Letters {
  text: string;
  at: { node: Text; offset: number }[];
}

/** Only letters and numbers, with their place on the page. Signs differ between speech and page. */
function lettersOf(root: Element): Letters {
  const letters: Letters = { text: '', at: [] };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    // Source buttons and code are not read aloud.
    if (node.parentElement?.closest('button, pre')) continue;
    for (let offset = 0; offset < node.data.length; offset += 1) {
      const letter = node.data[offset];
      if (!/[\p{L}\p{N}]/u.test(letter)) continue;
      letters.text += letter.toLowerCase()[0];
      letters.at.push({ node, offset });
    }
  }
  return letters;
}

/** Where a spoken sentence is in the answer. `from` is where the last one ended, so repeats are found in order. */
export function findSpoken(root: Element, sentence: string, from = 0): { range: Range; end: number } | null {
  const needle = Array.from(sentence)
    .filter((letter) => /[\p{L}\p{N}]/u.test(letter))
    .map((letter) => letter.toLowerCase()[0])
    .join('');
  if (!needle) return null;
  const { text, at } = lettersOf(root);
  let start = text.indexOf(needle, from);
  if (start < 0) start = text.indexOf(needle);
  if (start < 0) return null;
  const first = at[start];
  const last = at[start + needle.length - 1];
  const range = document.createRange();
  range.setStart(first.node, first.offset);
  range.setEnd(last.node, last.offset + 1);
  return { range, end: start + needle.length };
}
