import type { Plan } from './plans';

export type Locale = 'en' | 'ko' | 'ja' | 'es';
export type ItemStatus = 'pending' | 'uploaded' | 'approved' | 'rejected';
export type DisplayStatus = ItemStatus | 'expiring_soon' | 'expired';

export interface WorkspaceRow {
  id: string;
  name: string;
  plan: Plan;
  plan_status: string;
  plan_expires_at: number | null;
  billing_customer_id: string | null;
  billing_subscription_id: string | null;
  billing_event_at: number;
  brand_color: string | null;
  brand_logo_key: string | null;
  brand_logo_mime: string | null;
  created_at: number;
}

export interface UserRow {
  id: string;
  workspace_id: string;
  email: string;
  name: string;
  password_hash: string;
  role: string;
  locale: Locale;
  created_at: number;
}

export interface TemplateRow {
  id: string;
  workspace_id: string;
  name: string;
  description: string;
  created_at: number;
}

export interface TemplateItemRow {
  id: string;
  template_id: string;
  workspace_id: string;
  name: string;
  required: number;
  requires_expiry: number;
  sort: number;
}

export interface RecipientRow {
  id: string;
  workspace_id: string;
  company_name: string;
  contact_name: string;
  email: string;
  locale: Locale;
  created_at: number;
}

export interface RequestRow {
  id: string;
  workspace_id: string;
  recipient_id: string;
  template_id: string | null;
  title: string;
  status: 'active' | 'archived';
  token_version: number;
  created_at: number;
  archived_at: number | null;
}

export interface RequestItemRow {
  id: string;
  request_id: string;
  workspace_id: string;
  name: string;
  required: number;
  requires_expiry: number;
  status: ItemStatus;
  reject_reason: string | null;
  expires_on: string | null;
  current_file_id: string | null;
  sort: number;
  uploaded_at: number | null;
  reviewed_at: number | null;
  reviewed_by: string | null;
}

export interface FileRow {
  id: string;
  workspace_id: string;
  request_item_id: string;
  original_name: string;
  mime: string;
  size: number;
  storage_key: string;
  sha256: string;
  created_at: number;
}

export interface AuditRow {
  id: number;
  workspace_id: string;
  actor_type: 'user' | 'recipient' | 'system';
  actor_label: string;
  action: string;
  entity_type: string;
  entity_id: string;
  detail: string;
  ip: string | null;
  created_at: number;
}

export interface AuthContext {
  user: UserRow;
  workspace: WorkspaceRow;
}

/** Who performed an action, for the audit trail. */
export interface Actor {
  type: 'user' | 'recipient' | 'system';
  label: string;
  userId?: string;
  ip?: string | null;
}
