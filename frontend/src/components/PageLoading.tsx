import { Loader2 } from 'lucide-react';

/** Shown for a moment while a page or viewer is downloaded for the first time. */
export default function PageLoading({ label = 'Loading page' }: { label?: string }) {
  return (
    <div className="page-loading" role="status" aria-label={label}>
      <Loader2 size={20} aria-hidden="true" />
    </div>
  );
}
