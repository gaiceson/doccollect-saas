import type { Locale } from '../types';

/** Legally required seller information, shown on every legal page and in the footer. */
export const BUSINESS = {
  name: '해인링크 (HAEIN LINK)',
  representative: '손동현 (Donghyun Son)',
  regNo: '253-46-00451',
  address: '서울특별시 구로구 가마산로 280, 14층 1404호 (08302)',
  addressEn: '#1404, 14F, 280 Gamasan-ro, Guro-gu, Seoul 08302, Republic of Korea',
  email: 'gaiceson@gmail.com',
} as const;

export const LEGAL_UPDATED = '2026-12-25';

export type LegalDoc = 'terms' | 'privacy' | 'refund';

export interface LegalContent {
  title: string;
  intro: string;
  sections: { heading: string; body: string[] }[];
}

const E = BUSINESS.email;

const en: Record<LegalDoc, LegalContent> = {
  terms: {
    title: 'Terms of Service',
    intro: `These Terms govern your use of DocCollect (the "Service"), operated by ${BUSINESS.name} ("we", "us"). By creating an account or using the Service you agree to these Terms.`,
    sections: [
      {
        heading: '1. The Service',
        body: [
          'DocCollect lets business customers ("Customers") request documents from third parties ("Recipients") through private upload links, review those documents, and track their expiry dates.',
          'We may improve, change or discontinue features. If a change materially reduces the Service you paid for, you may cancel and request a pro-rated refund for the unused period.',
        ],
      },
      {
        heading: '2. Accounts and workspaces',
        body: [
          'You must provide accurate information and keep your password confidential. You are responsible for all activity in your workspace.',
          'You must be at least 18 years old and able to enter into a binding contract on behalf of your organisation.',
        ],
      },
      {
        heading: '3. Recipient upload links',
        body: [
          'Each request generates a private link. Anyone holding the link can upload documents for that request, so you are responsible for sending it only to the intended Recipient and for regenerating it if it is disclosed.',
          'You are responsible for having a lawful basis to request and process the documents you collect from Recipients.',
        ],
      },
      {
        heading: '4. Acceptable use',
        body: [
          'You may not use the Service to collect documents unlawfully, to upload malware or illegal content, to attempt to access another workspace, to probe or disrupt the Service, or to resell it without our written consent.',
          'We may suspend accounts that violate these Terms or put the Service or other users at risk.',
        ],
      },
      {
        heading: '5. Plans, fees and payment',
        body: [
          'The Free plan is provided at no charge within its published limits. Pro (USD 49/month) and Business (USD 99/month) are subscriptions billed monthly in advance until cancelled.',
          'Payments are processed by Creem, which acts as merchant of record and may add applicable taxes. Refunds are governed by our Refund Policy.',
          'We may change prices with at least 30 days’ notice; changes apply from your next billing period.',
        ],
      },
      {
        heading: '6. Your content',
        body: [
          'You and your Recipients retain all rights in uploaded documents. You grant us a limited licence to store, process and display them solely to operate the Service.',
          'You can delete your data by contacting us. On account closure we delete workspace data within 30 days unless law requires longer retention.',
        ],
      },
      {
        heading: '7. Availability and disclaimer',
        body: [
          'The Service is provided "as is" and "as available". We do not warrant that it will be uninterrupted or error-free, and it does not constitute legal, tax or compliance advice. You remain responsible for your own regulatory obligations, including verifying documents and their expiry dates.',
        ],
      },
      {
        heading: '8. Limitation of liability',
        body: [
          'To the maximum extent permitted by law, we are not liable for indirect, incidental or consequential damages, or loss of profits, data or goodwill. Our total liability for any claim is limited to the fees you paid for the Service in the 12 months before the claim arose.',
        ],
      },
      {
        heading: '9. Termination',
        body: ['You may stop using the Service and cancel your subscription at any time. We may terminate or suspend access for material breach of these Terms, with notice where reasonably possible.'],
      },
      {
        heading: '10. Governing law',
        body: ['These Terms are governed by the laws of the Republic of Korea. Disputes are subject to the jurisdiction of the Seoul Southern District Court, unless mandatory consumer law provides otherwise.'],
      },
      { heading: '11. Contact', body: [`Questions about these Terms: ${E}.`] },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    intro: `This Policy explains how ${BUSINESS.name} ("we") handles personal data in DocCollect. For documents that Customers collect from Recipients, the Customer is the data controller and we act as its processor.`,
    sections: [
      {
        heading: '1. Data we collect',
        body: [
          'Account data: name, work email, workspace name, and a salted hash of your password. We never store passwords in plain text.',
          'Recipient data entered by Customers: company name, contact name and email address.',
          'Uploaded documents and their metadata (file name, type, size, checksum, expiry date), which may contain personal data depending on what the Customer requests.',
          'Technical data: IP address, timestamps and actions for security, rate limiting and the audit log. Session cookies are stored only as a hash on our servers.',
          'Billing data: plan, subscription status and customer/subscription identifiers from Creem. We do not receive or store card numbers.',
        ],
      },
      {
        heading: '2. How we use data',
        body: [
          'To provide the Service: authenticate users, deliver upload links, store and display documents, track expiry dates and send related notifications.',
          'To secure the Service: prevent abuse, investigate incidents and maintain audit logs.',
          'To bill subscriptions and meet legal and tax obligations.',
          'We do not sell personal data and do not use uploaded documents for advertising or for training machine-learning models.',
        ],
      },
      {
        heading: '3. Cookies',
        body: ['We use only essential cookies: a session cookie to keep you logged in and a preference cookie that remembers your language (English or Korean). We do not use advertising or cross-site tracking cookies.'],
      },
      {
        heading: '4. Processors we rely on',
        body: [
          'Hostinger (server hosting and file storage), Cloudflare (network delivery and DDoS protection), Creem (payments, as merchant of record) and, where enabled, an email delivery provider for transactional emails.',
          'These providers process data on our instructions and may do so outside your country, under appropriate safeguards.',
        ],
      },
      {
        heading: '5. Retention',
        body: [
          'Workspace data, uploaded documents and audit logs are kept while the workspace is active and deleted within 30 days of account closure, unless a longer period is required by law.',
          'Billing records are retained for the period required by tax law (generally five years in Korea).',
        ],
      },
      {
        heading: '6. Security',
        body: ['Traffic is encrypted in transit (TLS). Workspaces are logically isolated, uploads are validated by file content, upload links are cryptographically signed and revocable, and access is logged.'],
      },
      {
        heading: '7. Your rights',
        body: [
          `You may request access, correction, deletion or export of your personal data, or object to processing, by emailing ${E}. We respond within 30 days.`,
          'If you are a Recipient, please contact the organisation that sent you the upload link first; we will support them in responding to your request.',
        ],
      },
      { heading: '8. Changes', body: ['We will post any changes on this page and update the date above. Material changes are notified by email to workspace owners.'] },
      { heading: '9. Contact', body: [`Privacy officer: ${BUSINESS.representative}, ${E}.`] },
    ],
  },
  refund: {
    title: 'Refund Policy',
    intro: `This Policy applies to paid DocCollect subscriptions (Pro and Business) sold by ${BUSINESS.name}. Payments are processed by Creem, our merchant of record.`,
    sections: [
      {
        heading: '1. 14-day money-back guarantee',
        body: ['If you are not satisfied, request a refund within 14 days of your first payment for a paid plan and we will refund it in full. This guarantee applies once per workspace.'],
      },
      {
        heading: '2. Renewals',
        body: [
          'Subscriptions renew monthly. Renewal payments are generally non-refundable, but if you were charged for a renewal you did not intend, contact us within 7 days of the charge and we will refund it if the paid features were not used in that period.',
        ],
      },
      {
        heading: '3. Cancellation',
        body: ['You can cancel at any time from the customer portal linked on the Billing page. Your plan stays active until the end of the period already paid for, then the workspace moves to the Free plan. No data is deleted by cancelling.'],
      },
      {
        heading: '4. Service problems and duplicate charges',
        body: ['If the Service was materially unavailable, or you were charged twice or in error, we will refund the affected amount regardless of the time limits above.'],
      },
      {
        heading: '5. How to request a refund',
        body: [`Email ${E} from your account email with your workspace name and the payment date. Approved refunds are returned to the original payment method, usually within 5–10 business days.`],
      },
      { heading: '6. Statutory rights', body: ['Nothing in this Policy limits rights you have under mandatory consumer protection law.'] },
    ],
  },
};

const ko: Record<LegalDoc, LegalContent> = {
  terms: {
    title: '이용약관',
    intro: `본 약관은 ${BUSINESS.name}(이하 "회사")가 운영하는 DocCollect(이하 "서비스")의 이용 조건을 규정합니다. 계정을 생성하거나 서비스를 이용하면 본 약관에 동의한 것으로 봅니다.`,
    sections: [
      {
        heading: '제1조 (서비스의 내용)',
        body: [
          'DocCollect는 사업자 고객(이하 "고객")이 전용 업로드 링크를 통해 제3자(이하 "거래처")로부터 서류를 요청·수집하고, 이를 검토하며 만료일을 추적할 수 있도록 하는 서비스입니다.',
          '회사는 기능을 개선·변경·중단할 수 있습니다. 변경으로 인해 유료 서비스가 중대하게 축소되는 경우 고객은 해지하고 미사용 기간에 대한 일할 환불을 요청할 수 있습니다.',
        ],
      },
      {
        heading: '제2조 (계정 및 워크스페이스)',
        body: ['고객은 정확한 정보를 제공하고 비밀번호를 안전하게 관리해야 하며, 워크스페이스에서 발생하는 모든 활동에 대한 책임을 집니다.', '이용자는 만 18세 이상이어야 하며 소속 조직을 대표하여 계약을 체결할 권한이 있어야 합니다.'],
      },
      {
        heading: '제3조 (거래처 업로드 링크)',
        body: [
          '각 요청마다 전용 링크가 발급됩니다. 링크를 가진 사람은 누구나 해당 요청의 서류를 업로드할 수 있으므로, 고객은 링크를 의도한 거래처에게만 전달하고 유출 시 재발급할 책임이 있습니다.',
          '고객은 거래처로부터 수집하는 서류를 요청·처리할 적법한 근거를 갖추어야 합니다.',
        ],
      },
      {
        heading: '제4조 (금지 행위)',
        body: [
          '불법적인 서류 수집, 악성코드 또는 불법 콘텐츠 업로드, 다른 워크스페이스에 대한 접근 시도, 서비스에 대한 탐색·방해 행위, 회사의 서면 동의 없는 재판매를 금지합니다.',
          '회사는 본 약관을 위반하거나 서비스 및 다른 이용자에게 위험을 초래하는 계정의 이용을 정지할 수 있습니다.',
        ],
      },
      {
        heading: '제5조 (요금제 및 결제)',
        body: [
          'Free 요금제는 공개된 한도 내에서 무료로 제공됩니다. Pro(월 USD 49) 및 Business(월 USD 99)는 해지 시까지 매월 선불로 결제되는 구독 상품입니다.',
          '결제는 판매 대행사(Merchant of Record)인 Creem을 통해 처리되며 관련 세금이 추가될 수 있습니다. 환불은 환불정책에 따릅니다.',
          '회사는 최소 30일 전에 고지한 후 요금을 변경할 수 있으며, 변경된 요금은 다음 결제 주기부터 적용됩니다.',
        ],
      },
      {
        heading: '제6조 (콘텐츠)',
        body: [
          '업로드된 서류에 대한 권리는 고객과 거래처에게 있습니다. 고객은 회사가 서비스 운영 목적에 한하여 이를 저장·처리·표시할 수 있는 제한적 권한을 부여합니다.',
          '고객은 회사에 요청하여 데이터를 삭제할 수 있습니다. 계정 해지 시 회사는 법령상 보관 의무가 없는 한 30일 이내에 워크스페이스 데이터를 삭제합니다.',
        ],
      },
      {
        heading: '제7조 (서비스 제공 및 면책)',
        body: [
          '서비스는 "있는 그대로" 제공됩니다. 회사는 서비스가 중단 없이 또는 오류 없이 제공됨을 보증하지 않으며, 서비스는 법률·세무·컴플라이언스 자문이 아닙니다. 서류의 진위 및 만료일 확인을 포함한 규제상 의무는 고객에게 있습니다.',
        ],
      },
      {
        heading: '제8조 (책임의 제한)',
        body: ['관련 법령이 허용하는 최대 범위 내에서 회사는 간접·부수·결과적 손해 및 이익·데이터·영업권의 손실에 대하여 책임을 지지 않습니다. 회사의 총 배상 책임은 청구 원인 발생 전 12개월 동안 고객이 지급한 이용 요금을 한도로 합니다.'],
      },
      { heading: '제9조 (해지)', body: ['고객은 언제든지 서비스 이용을 중단하고 구독을 해지할 수 있습니다. 회사는 본 약관의 중대한 위반이 있는 경우 가능한 범위에서 사전 통지 후 이용을 정지 또는 해지할 수 있습니다.'] },
      { heading: '제10조 (준거법 및 관할)', body: ['본 약관은 대한민국 법률에 따릅니다. 분쟁은 강행 소비자 법규가 달리 정하지 않는 한 서울남부지방법원을 관할 법원으로 합니다.'] },
      { heading: '제11조 (문의)', body: [`약관 관련 문의: ${E}`] },
    ],
  },
  privacy: {
    title: '개인정보처리방침',
    intro: `본 방침은 ${BUSINESS.name}(이하 "회사")가 DocCollect에서 개인정보를 어떻게 처리하는지 설명합니다. 고객이 거래처로부터 수집하는 서류에 대해서는 고객이 개인정보처리자(컨트롤러)이며, 회사는 수탁자로서 이를 처리합니다.`,
    sections: [
      {
        heading: '1. 수집하는 정보',
        body: [
          '계정 정보: 이름, 업무용 이메일, 워크스페이스 이름, 솔트 처리된 비밀번호 해시. 비밀번호 원문은 저장하지 않습니다.',
          '고객이 입력한 거래처 정보: 회사명, 담당자명, 이메일 주소.',
          '업로드된 서류 및 메타데이터(파일명, 형식, 크기, 체크섬, 만료일). 고객이 요청하는 서류에 따라 개인정보가 포함될 수 있습니다.',
          '기술 정보: 보안, 요청 제한(레이트 리밋), 감사 로그를 위한 IP 주소·일시·수행 작업. 세션 쿠키는 서버에 해시로만 저장됩니다.',
          '결제 정보: 요금제, 구독 상태, Creem의 고객/구독 식별자. 카드 번호는 회사가 수신하거나 저장하지 않습니다.',
        ],
      },
      {
        heading: '2. 이용 목적',
        body: [
          '서비스 제공: 이용자 인증, 업로드 링크 전달, 서류 저장 및 표시, 만료일 추적 및 관련 알림 발송.',
          '서비스 보호: 부정 이용 방지, 사고 조사, 감사 로그 유지.',
          '구독 결제 처리 및 법령·세무상 의무 이행.',
          '회사는 개인정보를 판매하지 않으며, 업로드된 서류를 광고 또는 머신러닝 모델 학습에 사용하지 않습니다.',
        ],
      },
      { heading: '3. 쿠키', body: ['로그인 유지를 위한 세션 쿠키와 언어 설정(영어/한국어)을 기억하는 쿠키 등 필수 쿠키만 사용합니다. 광고 또는 사이트 간 추적 쿠키는 사용하지 않습니다.'] },
      {
        heading: '4. 처리 위탁',
        body: [
          'Hostinger(서버 호스팅 및 파일 저장), Cloudflare(네트워크 전송 및 DDoS 방어), Creem(결제, 판매 대행사), 그리고 설정된 경우 거래성 이메일 발송 업체.',
          '위 업체들은 회사의 지시에 따라 정보를 처리하며, 적절한 보호 조치 하에 국외에서 처리될 수 있습니다.',
        ],
      },
      {
        heading: '5. 보유 기간',
        body: ['워크스페이스 데이터, 업로드된 서류, 감사 로그는 워크스페이스가 유지되는 동안 보관하며, 계정 해지 후 30일 이내에 삭제합니다(법령상 더 긴 보관 의무가 있는 경우 제외).', '결제 기록은 세법이 정한 기간(국내 기준 통상 5년) 동안 보관합니다.'],
      },
      { heading: '6. 안전성 확보 조치', body: ['전송 구간은 TLS로 암호화됩니다. 워크스페이스는 논리적으로 격리되며, 업로드 파일은 내용 기반으로 검증되고, 업로드 링크는 암호학적으로 서명되어 폐기할 수 있으며, 접근 이력이 기록됩니다.'] },
      {
        heading: '7. 정보주체의 권리',
        body: [`개인정보의 열람, 정정, 삭제, 이동 또는 처리 정지를 ${E}로 요청할 수 있으며, 회사는 30일 이내에 답변합니다.`, '거래처인 경우 먼저 업로드 링크를 보낸 기관에 문의해 주세요. 회사는 해당 기관이 요청에 응할 수 있도록 지원합니다.'],
      },
      { heading: '8. 방침의 변경', body: ['변경 사항은 본 페이지에 게시하고 상단의 날짜를 갱신합니다. 중요한 변경은 워크스페이스 소유자에게 이메일로 안내합니다.'] },
      { heading: '9. 개인정보 보호책임자', body: [`${BUSINESS.representative}, ${E}`] },
    ],
  },
  refund: {
    title: '환불정책',
    intro: `본 정책은 ${BUSINESS.name}가 판매하는 DocCollect 유료 구독(Pro 및 Business)에 적용됩니다. 결제는 판매 대행사(Merchant of Record)인 Creem을 통해 처리됩니다.`,
    sections: [
      { heading: '1. 14일 환불 보장', body: ['서비스에 만족하지 못하신 경우, 유료 요금제의 최초 결제일로부터 14일 이내에 요청하시면 전액 환불해 드립니다. 이 보장은 워크스페이스당 1회 적용됩니다.'] },
      {
        heading: '2. 정기 결제(갱신)',
        body: ['구독은 매월 자동 갱신됩니다. 갱신 결제는 원칙적으로 환불되지 않으나, 의도하지 않은 갱신 결제가 이루어진 경우 결제일로부터 7일 이내에 문의하시면 해당 기간에 유료 기능을 사용하지 않은 경우에 한해 환불해 드립니다.'],
      },
      { heading: '3. 구독 해지', body: ['결제 페이지에 연결된 고객 포털에서 언제든지 해지할 수 있습니다. 이미 결제한 기간이 끝날 때까지 요금제가 유지되며, 이후 Free 요금제로 전환됩니다. 해지로 인해 데이터가 삭제되지는 않습니다.'] },
      { heading: '4. 서비스 장애 및 중복 결제', body: ['서비스를 중대하게 이용할 수 없었거나 중복 또는 오류 결제가 발생한 경우, 위 기간 제한과 관계없이 해당 금액을 환불해 드립니다.'] },
      { heading: '5. 환불 요청 방법', body: [`계정 이메일로 ${E}에 워크스페이스 이름과 결제일을 보내 주세요. 승인된 환불은 원 결제 수단으로 통상 영업일 기준 5~10일 이내에 처리됩니다.`] },
      { heading: '6. 법정 권리', body: ['본 정책은 전자상거래 등에서의 소비자보호에 관한 법률 등 강행 법규에 따른 이용자의 권리를 제한하지 않습니다.'] },
    ],
  },
};

const CONTENT: Record<'en' | 'ko', Record<LegalDoc, LegalContent>> = { en, ko };

export function getLegal(doc: LegalDoc, locale: Locale): LegalContent {
  // English is the authoritative text. Only the Korean rendition exists besides it;
  // every other UI language shows the English original.
  return CONTENT[locale === 'ko' ? 'ko' : 'en'][doc];
}
