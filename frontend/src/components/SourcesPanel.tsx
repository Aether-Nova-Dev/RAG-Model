import { useEffect, useRef, useState } from 'react';
import { BookOpen, Check, ChevronDown, ChevronUp, Copy, FileText, ScanText } from 'lucide-react';
import type { ChatSource } from '../types';

function formatPassageText(value: string): string {
  return value
    .replace(/\s*##+\s*/g, '\n')
    .replace(/[\uE000-\uF8FF]+\s*\n+\s*/g, '• ')
    .replace(/[\uE000-\uF8FF]+\s*/g, '• ')
    .replace(/^\n+|\n+$/g, '');
}

const CLAIM_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'its', 'into', 'also', 'can', 'will',
  'uses', 'used', 'using', 'via', 'all', 'any', 'each', 'more', 'most', 'only',
  'document', 'documents', 'system', 'file', 'files', 'text',
]);

interface WeightedToken {
  lower: string;
  weight: number;
  wholeWord: boolean;
}

function weightedClaimTokens(value: string): WeightedToken[] {
  const rawMatches = value.match(/[A-Za-z0-9\u0600-\u06ff][A-Za-z0-9._:/\-\u0600-\u06ff]{1,}/g) ?? [];
  const byLower = new Map<string, WeightedToken>();

  for (const rawMatch of rawMatches) {
    const raw = rawMatch.replace(/[._:/-]+$/g, '');
    const lower = raw.toLowerCase();
    if (lower.length < 2 || CLAIM_STOP_WORDS.has(lower)) continue;

    const isAcronym = /^[A-Z][A-Z0-9]{1,7}$/.test(raw); // JWT, BM25, OCR, RLS, API, LLM, RAG
    const isCamelOrTech = /[a-z][A-Z]|\d|[._:/-]/.test(raw); // ClamAV, FastAPI, ChromaDB, qwen2.5:3b
    const weight = isAcronym ? 4.5 : isCamelOrTech ? 3.5 : lower.length >= 6 ? 2.2 : 1.0;
    const wholeWord = lower.length <= 4;

    const prev = byLower.get(lower);
    if (!prev || weight > prev.weight) {
      byLower.set(lower, { lower, weight, wholeWord });
    }
  }
  return Array.from(byLower.values());
}

function tokenMatches(lowerLine: string, tok: WeightedToken): boolean {
  if (!tok.wholeWord) return lowerLine.includes(tok.lower);
  const escaped = tok.lower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(lowerLine);
}

interface TextSpan {
  start: number;
  end: number;
  text: string;
}

function extractLineSpans(display: string): TextSpan[] {
  const spans: TextSpan[] = [];
  const sepRe = /\n+|(?<=[.!?؟])\s+/g;
  let cursor = 0;

  const pushTrimmed = (rawStart: number, rawEnd: number) => {
    let s = rawStart;
    let e = rawEnd;
    while (s < e && /\s/.test(display[s])) s += 1;
    while (e > s && /\s/.test(display[e - 1])) e -= 1;
    if (e - s >= 4) {
      spans.push({ start: s, end: e, text: display.slice(s, e) });
    }
  };

  let match: RegExpExecArray | null;
  while ((match = sepRe.exec(display)) !== null) {
    pushTrimmed(cursor, match.index);
    cursor = match.index + match[0].length;
  }
  pushTrimmed(cursor, display.length);
  return spans;
}

/**
 * Picks the sentence/line (or adjacent 2-line wrapped window) inside `sourceText` that best
 * matches the clicked `claimText`. Always returns an exact substring of the formatted passage
 * so HighlightedExcerpt is guaranteed to find and render the `<mark>`.
 */
export function pickClaimHighlight(
  sourceText: string,
  claimText?: string | null,
  fallback?: string | null,
): string | null {
  if (!claimText || !claimText.trim() || !sourceText.trim()) {
    return fallback ?? null;
  }
  const tokens = weightedClaimTokens(claimText);
  if (!tokens.length) return fallback ?? null;

  const display = formatPassageText(sourceText);
  const spans = extractLineSpans(display);

  // Evaluate single spans AND adjacent 2-span exact slices (handles PDF/OCR line wraps).
  const candidates: { text: string; isPair: boolean }[] = [];
  for (let i = 0; i < spans.length; i += 1) {
    if (spans[i].text.length >= 8) {
      candidates.push({ text: spans[i].text, isPair: false });
    }
    if (i + 1 < spans.length) {
      const sliceLen = spans[i + 1].end - spans[i].start;
      if (sliceLen <= 260) {
        candidates.push({
          text: display.slice(spans[i].start, spans[i + 1].end),
          isPair: true,
        });
      }
    }
  }

  let bestText: string | null = null;
  let bestScore = 0;
  let bestMatched = 0;

  for (const cand of candidates) {
    const lower = cand.text.toLowerCase();
    let score = 0;
    let matched = 0;
    for (const tok of tokens) {
      if (tokenMatches(lower, tok)) {
        matched += 1;
        score += tok.weight;
      }
    }
    if (matched === 0) continue;
    const densityBonus = matched / Math.max(4, cand.text.split(/\s+/).length);
    // Slightly prefer a single tight line when a 2-line window doesn't add new matching tokens.
    const pairPenalty = cand.isPair ? 0.35 : 0;
    const total = score + densityBonus - pairPenalty;
    if (total > bestScore) {
      bestScore = total;
      bestText = cand.text;
      bestMatched = matched;
    }
  }

  return (bestMatched >= 2 || bestScore >= 4.2) ? bestText : (fallback ?? null);
}

function findFuzzyRange(haystack: string, needle: string): { start: number; end: number } | null {
  const exact = haystack.indexOf(needle);
  if (exact >= 0) return { start: exact, end: exact + needle.length };

  const lowerExact = haystack.toLowerCase().indexOf(needle.toLowerCase());
  if (lowerExact >= 0) return { start: lowerExact, end: lowerExact + needle.length };

  const words = needle.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return null;
  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  try {
    const re = new RegExp(escaped.join('\\s+'), 'i');
    const match = re.exec(haystack);
    if (match && match.index >= 0) {
      return { start: match.index, end: match.index + match[0].length };
    }
  } catch {
    // ignore malformed regex
  }
  return null;
}

/** Highlights the supporting sentence inside an excerpt when available. */
export function HighlightedExcerpt({ text, highlight }: { text: string; highlight?: string | null }) {
  const displayText = formatPassageText(text);
  const displayHighlight = highlight ? formatPassageText(highlight) : null;
  const range = displayHighlight ? findFuzzyRange(displayText, displayHighlight) : null;
  if (!range) return <>{displayText}</>;
  return (
    <>
      {displayText.slice(0, range.start)}
      <mark className="source-highlight rounded bg-[var(--highlight-bg)] px-1 py-0.5 text-[var(--highlight-text)]">
        {displayText.slice(range.start, range.end)}
      </mark>
      {displayText.slice(range.end)}
    </>
  );
}

/** Formats cited sources into plain text for clipboard copy. */
export function formatSourcesText(sources: ChatSource[]): string {
  return sources
    .map((s) => {
      const meta = [s.page != null ? `p. ${s.page}` : null, s.section || null].filter(Boolean).join(', ');
      return `[${s.marker}] ${s.document_name}${meta ? ` (${meta})` : ''}\n${s.highlight || s.text}`;
    })
    .join('\n\n');
}

export function SourceCard({
  source,
  highlighted,
  turnId,
}: {
  source: ChatSource;
  highlighted: boolean;
  turnId: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const isOpen = expanded || highlighted;

  return (
    <li
      className={`source-card${highlighted ? ' is-highlighted' : ''}`}
      id={`source-${source.marker}`}
      data-turn-source={`${turnId}-${source.marker}`}
    >
      <button
        type="button"
        className="source-card__head"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={isOpen}
      >
        <span className="source-card__marker tabular-nums">{source.marker}</span>
        <span className="source-card__doc">
          <span className="source-card__name" title={source.document_name}>
            <FileText size={14} aria-hidden="true" />
            <span>{source.document_name}</span>
          </span>
          {(source.page != null || source.section || source.source_type === 'ocr') && (
            <span className="source-card__details">
              {source.page != null && <span className="tabular-nums">p. {source.page}</span>}
              {source.section && <span className="source-card__section-tag">{source.section}</span>}
              {source.source_type === 'ocr' && (
                <span className="source-card__ocr" title="Text extracted from an image via OCR">
                  <ScanText size={11} aria-hidden="true" /> OCR
                </span>
              )}
            </span>
          )}
        </span>
        <span className="source-card__right">
          {isOpen ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
        </span>
      </button>

      <div className={`source-card__body${isOpen ? ' is-open' : ''}`}>
        <p className="source-card__text whitespace-pre-line">
          <HighlightedExcerpt text={source.text} highlight={source.highlight} />
        </p>
      </div>
    </li>
  );
}

interface SourcesPanelProps {
  turnId: string | null;
  question: string | null;
  sources: ChatSource[];
  insufficient: boolean;
  pending: boolean;
  highlightedMarker: number | null;
  embedded?: boolean;
  turnOptions?: { id: string; index: number; question: string; sourceCount: number }[];
  onSelectTurn?: (turnId: string) => void;
}

export default function SourcesPanel({
  turnId,
  question,
  sources,
  insufficient,
  pending,
  highlightedMarker,
  embedded = false,
  turnOptions = [],
  onSelectTurn,
}: SourcesPanelProps) {
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  async function copyAll() {
    if (!sources.length) return;
    try {
      await navigator.clipboard?.writeText(formatSourcesText(sources));
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard permission denied */
    }
  }

  const sortedSources = [...sources].sort((a, b) => a.marker - b.marker);

  return (
    <aside
      className={embedded ? 'flex min-w-0 flex-col gap-3' : 'sources-panel'}
      aria-label="Retrieved sources"
    >
      <div className={embedded ? 'flex items-center justify-between gap-2' : 'sources-panel__head'}>
        <div className="sources-panel__title">
          {!embedded && <h2>Sources</h2>}
          {sources.length > 0 && (
            <span className="sources-panel__count tabular-nums">
              {embedded ? `${sources.length} ${sources.length === 1 ? 'source' : 'sources'}` : sources.length}
            </span>
          )}
        </div>
        {sources.length > 0 && (
          <button
            type="button"
            className="button button--ghost button--sm"
            aria-label={copied ? 'Copied' : 'Copy sources'}
            title={copied ? 'Copied' : 'Copy sources'}
            onClick={copyAll}
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            <span>{copied ? 'Copied' : 'Copy sources'}</span>
          </button>
        )}
      </div>

      {turnOptions.length > 1 && onSelectTurn && turnId && (
        <div className="sources-panel__turns" aria-label="Select answer sources">
          <label className="sr-only" htmlFor="sources-turn-select">
            Answer
          </label>
          <select
            id="sources-turn-select"
            value={turnId}
            onChange={(e) => onSelectTurn(e.target.value)}
          >
            {turnOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                Q{opt.index}: {opt.question.slice(0, 48)}{opt.question.length > 48 ? '…' : ''} ({opt.sourceCount})
              </option>
            ))}
          </select>
        </div>
      )}

      {question && (
        <p className="sources-panel__context" title={question}>
          For: “{question}”
        </p>
      )}

      <div className={embedded ? 'min-w-0' : 'sources-panel__body'}>
        {pending && sortedSources.length === 0 ? (
          <ul className="sources-skeleton" aria-busy="true" aria-label="Loading sources">
            {[0, 1, 2].map((i) => (
              <li key={i} className="sources-skeleton__card">
                <span className="skeleton skeleton--line" />
                <span className="skeleton skeleton--line skeleton--short" />
              </li>
            ))}
          </ul>
        ) : sortedSources.length > 0 ? (
          <ol className="sources-list" id={`${turnId ?? 'current'}-sources`}>
            {sortedSources.map((s) => (
              <SourceCard
                key={`${turnId ?? 'current'}-${s.marker}`}
                source={s}
                turnId={turnId ?? 'current'}
                highlighted={highlightedMarker === s.marker}
              />
            ))}
          </ol>
        ) : insufficient ? (
          <div className="sources-empty">
            <BookOpen size={20} aria-hidden="true" />
            <strong>No matching passages</strong>
            <p>None of your documents reached the evidence threshold for this question.</p>
          </div>
        ) : (
          <div className="sources-empty">
            <BookOpen size={20} aria-hidden="true" />
            <strong>Citations appear here</strong>
            <p>Ask a question to inspect retrieved passages, document names, page numbers, and scores.</p>
          </div>
        )}
      </div>
    </aside>
  );
}
