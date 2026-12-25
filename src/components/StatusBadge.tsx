import type { Dict } from '@/lib/i18n';
import type { DisplayStatus } from '@/lib/types';

export function StatusBadge({ d, status }: { d: Dict; status: DisplayStatus }) {
  return (
    <span className={`badge badge-${status}`} data-status={status}>
      {d.status[status]}
    </span>
  );
}
