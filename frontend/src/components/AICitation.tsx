import type { ChatSource } from '../types';

export interface AICitationProps {
  source: ChatSource;
  active?: boolean;
  onSelect?: (source: ChatSource) => void;
}

export function AICitation({ source, active = false, onSelect }: AICitationProps) {
  const label = `${source.document_name}${source.page ? ` · p.${source.page}` : ''}`;

  return (
    <button
      type="button"
      className={`ws-cite-chip${active ? ' ws-cite-chip--active' : ''}`}
      title={`Source ${source.marker}: ${label}`}
      aria-label={`View citation ${source.marker}: ${label}`}
      aria-current={active ? 'true' : undefined}
      onClick={() => onSelect?.(source)}
    >
      {source.marker}
    </button>
  );
}
