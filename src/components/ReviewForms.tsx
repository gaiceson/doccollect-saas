import { approveItemAction, rejectItemAction } from '@/app/actions';
import type { Dict } from '@/lib/i18n';

/** One-click approve, and reject-with-reason, for a single document. */
export function ReviewForms({ d, itemId, back, canApprove }: { d: Dict; itemId: string; back: string; canApprove: boolean }) {
  return (
    <div className="review-forms">
      {canApprove && (
        <form action={approveItemAction}>
          <input type="hidden" name="itemId" value={itemId} />
          <input type="hidden" name="back" value={back} />
          <button className="btn btn-sm btn-approve">{d.review.approve}</button>
        </form>
      )}
      <form action={rejectItemAction} className="reject-form">
        <input type="hidden" name="itemId" value={itemId} />
        <input type="hidden" name="back" value={back} />
        <input type="text" name="reason" required maxLength={500} placeholder={d.review.reasonPlaceholder} aria-label={d.review.reasonLabel} />
        <button className="btn btn-sm btn-reject">{d.review.reject}</button>
      </form>
    </div>
  );
}
