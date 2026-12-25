import type { Locale } from '../types';

export interface EmailVars {
  request_invite: { workspaceName: string; contactName: string; title: string; itemCount: number; link: string };
  document_rejected: { workspaceName: string; contactName: string; documentName: string; reason: string; link: string };
  document_uploaded: { recipientCompany: string; documentName: string; requestTitle: string; link: string };
  expiry_digest: { workspaceName: string; lines: string[]; link: string };
}

export type EmailTemplate = keyof EmailVars;

export interface RenderedEmail {
  subject: string;
  body: string;
}

type Renderers = { [K in EmailTemplate]: (v: EmailVars[K]) => RenderedEmail };

/** Subjects are single-line: strip CR/LF so user-supplied names cannot inject headers. */
const line = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();

const en: Renderers = {
  request_invite: (v) => ({
    subject: line(`${v.workspaceName} requests ${v.itemCount} document(s): ${v.title}`),
    body: [
      `Hello ${v.contactName},`,
      '',
      `${v.workspaceName} has asked you to provide ${v.itemCount} document(s) for "${v.title}".`,
      'No account is needed. Open your secure upload page:',
      '',
      v.link,
      '',
      'Accepted files: PDF, JPG or PNG. Keep this link private — anyone who has it can upload on your behalf.',
      '',
      '— Sent via DocCollect',
    ].join('\n'),
  }),
  document_rejected: (v) => ({
    subject: line(`Action needed: "${v.documentName}" was not accepted`),
    body: [
      `Hello ${v.contactName},`,
      '',
      `${v.workspaceName} reviewed "${v.documentName}" and could not accept it.`,
      '',
      `Reason: ${v.reason}`,
      '',
      'Please upload a corrected file here:',
      v.link,
      '',
      '— Sent via DocCollect',
    ].join('\n'),
  }),
  document_uploaded: (v) => ({
    subject: line(`${v.recipientCompany} uploaded "${v.documentName}"`),
    body: [
      `${v.recipientCompany} uploaded "${v.documentName}" for "${v.requestTitle}".`,
      '',
      'Review and approve or reject it here:',
      v.link,
      '',
      '— DocCollect',
    ].join('\n'),
  }),
  expiry_digest: (v) => ({
    subject: line(`${v.lines.length} document(s) need attention — ${v.workspaceName}`),
    body: ['The following documents are expiring or have expired:', '', ...v.lines.map((l) => `• ${l}`), '', 'Open the expiry tracker:', v.link, '', '— DocCollect'].join('\n'),
  }),
};

const ko: Renderers = {
  request_invite: (v) => ({
    subject: line(`[${v.workspaceName}] 서류 ${v.itemCount}건 제출 요청: ${v.title}`),
    body: [
      `${v.contactName}님, 안녕하세요.`,
      '',
      `${v.workspaceName}에서 "${v.title}" 관련 서류 ${v.itemCount}건의 제출을 요청했습니다.`,
      '별도 회원가입 없이 아래 보안 업로드 페이지에서 제출하실 수 있습니다.',
      '',
      v.link,
      '',
      '업로드 가능 형식: PDF, JPG, PNG. 이 링크를 가진 사람은 누구나 대신 업로드할 수 있으니 외부에 공유하지 마세요.',
      '',
      '— DocCollect에서 발송',
    ].join('\n'),
  }),
  document_rejected: (v) => ({
    subject: line(`[조치 필요] "${v.documentName}" 서류가 반려되었습니다`),
    body: [
      `${v.contactName}님, 안녕하세요.`,
      '',
      `${v.workspaceName}에서 "${v.documentName}" 서류를 검토한 결과 반려되었습니다.`,
      '',
      `반려 사유: ${v.reason}`,
      '',
      '아래 링크에서 수정된 파일을 다시 업로드해 주세요.',
      v.link,
      '',
      '— DocCollect에서 발송',
    ].join('\n'),
  }),
  document_uploaded: (v) => ({
    subject: line(`${v.recipientCompany}에서 "${v.documentName}" 서류를 업로드했습니다`),
    body: [`${v.recipientCompany}에서 "${v.requestTitle}" 요청의 "${v.documentName}" 서류를 업로드했습니다.`, '', '아래 링크에서 검토 후 승인 또는 반려해 주세요.', v.link, '', '— DocCollect'].join('\n'),
  }),
  expiry_digest: (v) => ({
    subject: line(`[${v.workspaceName}] 확인이 필요한 서류 ${v.lines.length}건`),
    body: ['다음 서류가 곧 만료되거나 이미 만료되었습니다.', '', ...v.lines.map((l) => `• ${l}`), '', '만료 추적 화면 열기:', v.link, '', '— DocCollect'].join('\n'),
  }),
};

const RENDERERS: Record<Locale, Renderers> = { en, ko };

export function renderEmail<K extends EmailTemplate>(template: K, locale: Locale, vars: EmailVars[K]): RenderedEmail {
  return RENDERERS[locale][template](vars);
}
