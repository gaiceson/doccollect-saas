import type { Db } from '../db';
import { addDays, EXPIRING_SOON_DAYS, todayIso } from '../status';
import { countRecipients } from './recipients';
import { countActiveRequests } from './requests';

export interface ReviewQueueRow {
  item_id: string;
  request_id: string;
  document: string;
  request_title: string;
  company_name: string;
  expires_on: string | null;
  uploaded_at: number | null;
  file_id: string | null;
  file_name: string | null;
}

export interface Overview {
  activeRequests: number;
  recipients: number;
  items: { total: number; pending: number; uploaded: number; approved: number; rejected: number };
  expiringSoon: number;
  expired: number;
  /** Approved share of all documents on active requests, 0–100. */
  completionPct: number;
  reviewQueue: ReviewQueueRow[];
}

/** Documents awaiting review (status Uploaded) on active requests, oldest first. */
export function listReviewQueue(db: Db, workspaceId: string, limit = 50): ReviewQueueRow[] {
  return db
    .prepare(
      `SELECT i.id AS item_id, q.id AS request_id, i.name AS document, q.title AS request_title, r.company_name,
              i.expires_on, i.uploaded_at, f.id AS file_id, f.original_name AS file_name
       FROM request_items i
       JOIN requests q ON q.id = i.request_id
       JOIN recipients r ON r.id = q.recipient_id
       LEFT JOIN files f ON f.id = i.current_file_id
       WHERE i.workspace_id = ? AND q.status = 'active' AND i.status = 'uploaded'
       ORDER BY i.uploaded_at LIMIT ?`,
    )
    .all(workspaceId, limit) as ReviewQueueRow[];
}

export function getOverview(db: Db, workspaceId: string, today: string = todayIso()): Overview {
  const counts = db
    .prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(i.status = 'pending'), 0) AS pending,
              COALESCE(SUM(i.status = 'uploaded'), 0) AS uploaded,
              COALESCE(SUM(i.status = 'approved'), 0) AS approved,
              COALESCE(SUM(i.status = 'rejected'), 0) AS rejected,
              COALESCE(SUM(i.status = 'approved' AND i.expires_on IS NOT NULL AND i.expires_on < ?), 0) AS expired,
              COALESCE(SUM(i.status = 'approved' AND i.expires_on IS NOT NULL AND i.expires_on BETWEEN ? AND ?), 0) AS expiring
       FROM request_items i JOIN requests q ON q.id = i.request_id
       WHERE i.workspace_id = ? AND q.status = 'active'`,
    )
    .get(today, today, addDays(today, EXPIRING_SOON_DAYS), workspaceId) as { total: number; pending: number; uploaded: number; approved: number; rejected: number; expired: number; expiring: number };
  return {
    activeRequests: countActiveRequests(db, workspaceId),
    recipients: countRecipients(db, workspaceId),
    items: { total: counts.total, pending: counts.pending, uploaded: counts.uploaded, approved: counts.approved, rejected: counts.rejected },
    expiringSoon: counts.expiring,
    expired: counts.expired,
    completionPct: counts.total === 0 ? 0 : Math.round((counts.approved / counts.total) * 100),
    reviewQueue: listReviewQueue(db, workspaceId),
  };
}
