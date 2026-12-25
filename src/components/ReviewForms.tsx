import { approveItemAction, rejectItemAction } from '@/app/actions';
import type { Dict } from '@/lib/i18n';

/**
 * One-click approve, and reject-with-reason, for a single document. `fileId` is the file shown
 * next to these buttons; the server refuses the decision if the recipient has replaced it since.
 */
export function ReviewForms({ d, itemId, fileId, back, canApprove }: { d: Dict; itemId: string; fileId: string; back: string; canApprove: boolean }) {
  return (
    <div className="review-forms">
      {canApprove && (
        <form action={approveItemAction}>
          <input type="hidden" name="itemId" value={itemId} />
          <input type="hidden" name="fileId" value={fileId} />
          <input type="hidden" name="back" value={back} />
          <button className="btn btn-sm btn-approve">{d.review.approve}</button>
        </form>
      )}
      <form action={rejectItemAction} className="reject-form">
        <input type="hidden" name="itemId" value={itemId} />
        <input type="hidden" name="fileId" value={fileId} />
        <input type="hidden" name="back" value={back} />
        <input type="text" name="reason" required maxLength={500} placeholder={d.review.reasonPlaceholder} aria-label={d.review.reasonLabel} />
        <button className="btn btn-sm btn-reject">{d.review.reject}</button>
      </form>
    </div>
  );
}
