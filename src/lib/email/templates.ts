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

const ja: Renderers = {
  request_invite: (v) => ({
    subject: line(`【${v.workspaceName}】書類${v.itemCount}件のご提出のお願い: ${v.title}`),
    body: [
      `${v.contactName} 様`,
      '',
      `${v.workspaceName} より、「${v.title}」に関する書類${v.itemCount}件のご提出依頼が届いています。`,
      'アカウント登録は不要です。以下の安全なアップロードページからご提出ください。',
      '',
      v.link,
      '',
      '対応形式: PDF・JPG・PNG。このリンクを知っている方は誰でも代理でアップロードできるため、第三者には共有しないでください。',
      '',
      '— DocCollect より送信',
    ].join('\n'),
  }),
  document_rejected: (v) => ({
    subject: line(`【要対応】「${v.documentName}」が差し戻されました`),
    body: [
      `${v.contactName} 様`,
      '',
      `${v.workspaceName} が「${v.documentName}」を確認した結果、受理できませんでした。`,
      '',
      `差し戻し理由: ${v.reason}`,
      '',
      '以下のリンクから修正したファイルをアップロードしてください。',
      v.link,
      '',
      '— DocCollect より送信',
    ].join('\n'),
  }),
  document_uploaded: (v) => ({
    subject: line(`${v.recipientCompany} が「${v.documentName}」をアップロードしました`),
    body: [`${v.recipientCompany} が「${v.requestTitle}」の「${v.documentName}」をアップロードしました。`, '', '以下のリンクから確認し、承認または差し戻しを行ってください。', v.link, '', '— DocCollect'].join('\n'),
  }),
  expiry_digest: (v) => ({
    subject: line(`【${v.workspaceName}】確認が必要な書類が${v.lines.length}件あります`),
    body: ['以下の書類は、まもなく期限が切れるか、既に期限切れです。', '', ...v.lines.map((l) => `• ${l}`), '', '期限管理を開く:', v.link, '', '— DocCollect'].join('\n'),
  }),
};

const es: Renderers = {
  request_invite: (v) => ({
    subject: line(`${v.workspaceName} le solicita ${v.itemCount} documento(s): ${v.title}`),
    body: [
      `Hola, ${v.contactName}:`,
      '',
      `${v.workspaceName} le ha pedido que aporte ${v.itemCount} documento(s) para «${v.title}».`,
      'No necesita crear una cuenta. Abra su página segura de subida:',
      '',
      v.link,
      '',
      'Archivos aceptados: PDF, JPG o PNG. Mantenga este enlace en privado: cualquier persona que lo tenga puede subir archivos en su nombre.',
      '',
      '— Enviado mediante DocCollect',
    ].join('\n'),
  }),
  document_rejected: (v) => ({
    subject: line(`Acción necesaria: «${v.documentName}» no ha sido aceptado`),
    body: [
      `Hola, ${v.contactName}:`,
      '',
      `${v.workspaceName} ha revisado «${v.documentName}» y no ha podido aceptarlo.`,
      '',
      `Motivo: ${v.reason}`,
      '',
      'Suba un archivo corregido aquí:',
      v.link,
      '',
      '— Enviado mediante DocCollect',
    ].join('\n'),
  }),
  document_uploaded: (v) => ({
    subject: line(`${v.recipientCompany} ha subido «${v.documentName}»`),
    body: [`${v.recipientCompany} ha subido «${v.documentName}» para «${v.requestTitle}».`, '', 'Revíselo y apruébelo o rechácelo aquí:', v.link, '', '— DocCollect'].join('\n'),
  }),
  expiry_digest: (v) => ({
    subject: line(`${v.lines.length} documento(s) requieren atención — ${v.workspaceName}`),
    body: ['Los siguientes documentos están a punto de vencer o ya han vencido:', '', ...v.lines.map((l) => `• ${l}`), '', 'Abrir el control de vencimientos:', v.link, '', '— DocCollect'].join('\n'),
  }),
};

/** How one line of the expiry digest describes a document's deadline. */
export const DIGEST_WHEN: Record<Locale, { expired: (date: string) => string; left: (days: number, date: string) => string }> = {
  en: { expired: (date) => `EXPIRED on ${date}`, left: (days, date) => `expires in ${days} day(s) (${date})` },
  ko: { expired: (date) => `만료됨 (${date})`, left: (days, date) => `${days}일 후 만료 (${date})` },
  ja: { expired: (date) => `期限切れ (${date})`, left: (days, date) => `あと${days}日で期限切れ (${date})` },
  es: { expired: (date) => `VENCIDO el ${date}`, left: (days, date) => `vence en ${days} día(s) (${date})` },
};

const RENDERERS: Record<Locale, Renderers> = { en, ko, ja, es };

export function renderEmail<K extends EmailTemplate>(template: K, locale: Locale, vars: EmailVars[K]): RenderedEmail {
  return RENDERERS[locale][template](vars);
}
