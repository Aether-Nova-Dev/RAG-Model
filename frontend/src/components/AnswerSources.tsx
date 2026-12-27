import { useId, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronDown, FileText, Image } from 'lucide-react';
import { fileKind } from '../utils/format';
import type { ChatSource } from '../types';

interface AnswerSourcesProps {
  sources: ChatSource[];
  /** Start with the cards in view (the latest answer). */
  defaultOpen: boolean;
  activeMarker?: number | null;
  onOpen: (source: ChatSource) => void;
}

/** "Show sources" under an answer: opens the file cards with their page and match, smoothly. */
export default function AnswerSources({ sources, defaultOpen, activeMarker = null, onOpen }: AnswerSourcesProps) {
  const [open, setOpen] = useState(defaultOpen);
  const listId = useId();
  const foldRef = useRef<HTMLDivElement>(null);
  const sortedSources = useMemo(
    () => [...sources].sort((a, b) => a.marker - b.marker),
    [sources],
  );
  if (!sortedSources.length) return null;

  const handleToggle = () => {
    setOpen((value) => {
      const next = !value;
      if (next) {
        window.setTimeout(() => {
          foldRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        }, 120);
      }
      return next;
    });
  };

  return (
    <div className="answer-sources">
      <button
        type="button"
        className="answer-sources__toggle"
        aria-expanded={open}
        aria-controls={listId}
        onClick={handleToggle}
      >
        <BookOpen size={14} aria-hidden="true" />
        <span>
          {open ? 'Hide' : 'Show'} {sortedSources.length === 1 ? '1 source' : `${sortedSources.length} sources`}
        </span>
        <ChevronDown size={14} className="answer-sources__arrow" aria-hidden="true" />
      </button>
      <div ref={foldRef} id={listId} className={`answer-sources__fold${open ? ' is-open' : ''}`} inert={!open}>
        <ul>
          {sortedSources.map((source, index) => {
            const match = Math.round(Math.max(0, Math.min(1, source.score)) * 100);
            const Icon = fileKind(source.document_name) === 'img' ? Image : FileText;
            const place = [source.page ? `Page ${source.page}` : null, source.section].filter(Boolean).join(' · ');
            const isActive = activeMarker === source.marker;
            return (
              <li key={source.marker} style={{ transitionDelay: open ? `${Math.min(index, 5) * 45}ms` : '0ms' }}>
                <button
                  type="button"
                  className={`answer-source${isActive ? ' is-active' : ''}`}
                  aria-label={`Open source ${source.marker}: ${source.document_name}`}
                  aria-current={isActive ? 'true' : undefined}
                  onClick={() => onOpen(source)}
                >
                  <span className="answer-source__icon" aria-hidden="true">
                    <span className="answer-source__marker tabular-nums">{source.marker}</span>
                    <Icon size={15} />
                  </span>
                  <span className="answer-source__text">
                    <strong title={source.document_name}>{source.document_name}</strong>
                    <small>{place || `Source ${source.marker}`}</small>
                    <span className="answer-source__meter" aria-hidden="true">
                      <span style={{ transform: `scaleX(${open ? match / 100 : 0})` }} />
                    </span>
                  </span>
                  <span className="answer-source__match" title="How well this passage matches the question">
                    {match}%
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
