import {
  PtspRecord,
  PTSP_SERVICE_TYPE_LABELS,
  PTSP_COMPLETION_STATUS_LABELS,
} from '../types/ptsp';

const EMAILJS_ENDPOINT = 'https://api.emailjs.com/api/v1.0/email/send';
const OFFICIAL_PUBLIC_ORIGIN =
  'https://pelayanan-terpadu-satu-pintu-ptsp.vercel.app';

const EMAILJS_SERVICE_ID = (
  import.meta.env.VITE_EMAILJS_SERVICE_ID || ''
).trim();
const EMAILJS_TEMPLATE_ID = (
  import.meta.env.VITE_EMAILJS_TEMPLATE_ID || ''
).trim();
const EMAILJS_ADMIN_TEMPLATE_ID = (
  import.meta.env.VITE_EMAILJS_ADMIN_TEMPLATE_ID || ''
).trim();
const EMAILJS_PUBLIC_KEY = (
  import.meta.env.VITE_EMAILJS_PUBLIC_KEY || ''
).trim();
const PTSP_ADMIN_EMAIL = (
  import.meta.env.VITE_PTSP_ADMIN_EMAIL || 'bawaslusubangptsp@gmail.com'
).trim();

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface PtspEmailDispatchResult {
  configured: boolean;
  applicantSent: boolean;
  adminSent: boolean;
  applicantEmail?: string;
  adminEmail?: string;
}

export function isPtspEmailConfigured(): boolean {
  return Boolean(
    EMAILJS_SERVICE_ID && EMAILJS_TEMPLATE_ID && EMAILJS_PUBLIC_KEY
  );
}

function getTrackingUrl(): string {
  if (typeof window === 'undefined') {
    return `${OFFICIAL_PUBLIC_ORIGIN}/pelayanan?layanan=lacak`;
  }
  const { hostname, origin } = window.location;
  const isLocal =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0';
  const baseOrigin = isLocal ? OFFICIAL_PUBLIC_ORIGIN : origin;
  return `${baseOrigin}/pelayanan?layanan=lacak`;
}

function formatServiceList(record: PtspRecord): string {
  const labels = record.serviceTypes.map((code) => {
    const base = PTSP_SERVICE_TYPE_LABELS[code] || code;
    if (code === 'lainnya' && record.serviceOtherText.trim()) {
      return `${base} (${record.serviceOtherText.trim()})`;
    }
    return base;
  });
  return labels.join(', ') || '-';
}

async function sendViaEmailJs(
  templateId: string,
  templateParams: Record<string, string>
): Promise<boolean> {
  try {
    const res = await fetch(EMAILJS_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        service_id: EMAILJS_SERVICE_ID,
        template_id: templateId,
        user_id: EMAILJS_PUBLIC_KEY,
        template_params: templateParams,
      }),
    });
    if (!res.ok) {
      console.error(
        `[PTSP Email] Gagal mengirim notifikasi EmailJS (${res.status}):`,
        await res.text()
      );
      return false;
    }
    return true;
  } catch (err) {
    console.error('[PTSP Email] Error jaringan saat mengirim email:', err);
    return false;
  }
}

/**
 * Mengirim notifikasi bukti pendaftaran PTSP ke Gmail Pemohon (sesuai kolom Email yang diisi)
 * dan notifikasi berkas masuk ke Gmail Bawaslu (jika VITE_PTSP_ADMIN_EMAIL diisi).
 */
export async function sendPtspRegistrationEmails(
  record: PtspRecord
): Promise<PtspEmailDispatchResult> {
  if (!isPtspEmailConfigured()) {
    return {
      configured: false,
      applicantSent: false,
      adminSent: false,
    };
  }

  const applicantEmail = record.email.trim();
  const hasValidApplicantEmail = EMAIL_PATTERN.test(applicantEmail);
  const hasValidAdminEmail = EMAIL_PATTERN.test(PTSP_ADMIN_EMAIL);

  const receivedLabel = record.receivedTime
    ? `${record.receivedDate || record.dayAndDate} · ${record.receivedTime}`
    : record.receivedDate || record.dayAndDate;

  const baseParams: Record<string, string> = {
    registration_number: record.registrationNumber,
    full_name: record.fullName,
    nik_or_identity: record.nikOrIdentity || '-',
    institution: record.institution.trim() || 'Masyarakat Umum',
    phone_whatsapp: record.phoneWhatsapp.trim() || '-',
    applicant_email: hasValidApplicantEmail ? applicantEmail : '-',
    service_types: formatServiceList(record),
    purpose_summary: record.purposeSummary.trim() || '-',
    received_date: receivedLabel,
    completion_status:
      PTSP_COMPLETION_STATUS_LABELS[record.completionStatus] ||
      'Menunggu Verifikasi Petugas',
    tracking_url: getTrackingUrl(),
  };

  let applicantSent = false;
  let adminSent = false;

  const tasks: Promise<void>[] = [];

  // 1. Kirim Bukti Pendaftaran ke Email / Gmail yang diisi Pemohon
  if (hasValidApplicantEmail) {
    tasks.push(
      sendViaEmailJs(EMAILJS_TEMPLATE_ID, {
        ...baseParams,
        to_email: applicantEmail,
        to_name: record.fullName,
        reply_to: hasValidAdminEmail
          ? PTSP_ADMIN_EMAIL
          : 'bawaslusubangptsp@gmail.com',
        recipient_role: 'Pemohon Layanan PTSP',
      }).then((ok) => {
        applicantSent = ok;
      })
    );
  }

  // 2. Kirim Notifikasi Berkas Masuk ke Gmail Bawaslu (jika diatur di VITE_PTSP_ADMIN_EMAIL)
  if (
    hasValidAdminEmail &&
    PTSP_ADMIN_EMAIL.toLowerCase() !== applicantEmail.toLowerCase()
  ) {
    const adminTemplate = EMAILJS_ADMIN_TEMPLATE_ID || EMAILJS_TEMPLATE_ID;
    tasks.push(
      sendViaEmailJs(adminTemplate, {
        ...baseParams,
        to_email: PTSP_ADMIN_EMAIL,
        to_name: 'Petugas PTSP Bawaslu Kabupaten Subang',
        reply_to: hasValidApplicantEmail ? applicantEmail : PTSP_ADMIN_EMAIL,
        recipient_role: 'Petugas PTSP Bawaslu Subang',
      }).then((ok) => {
        adminSent = ok;
      })
    );
  }

  await Promise.all(tasks);

  return {
    configured: true,
    applicantSent,
    adminSent,
    applicantEmail: hasValidApplicantEmail ? applicantEmail : undefined,
    adminEmail: hasValidAdminEmail ? PTSP_ADMIN_EMAIL : undefined,
  };
}
