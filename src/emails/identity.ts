import { brand } from "@/config/brand";
import { appUrl } from "@/lib/app-url";
import { escapeHtml } from "@/lib/utils/escape-html";

function shell(body: string) {
  return `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:520px;margin:0 auto;color:#14161f;line-height:1.55">
  <p style="font-weight:600;font-size:18px;margin:0 0 20px">${brand.name}</p>${body}
  <p style="color:#6b7080;font-size:12px;margin-top:28px;border-top:1px solid #e2e4ea;padding-top:14px">${brand.legalName} · ${brand.supportEmail}</p>
</div>`;
}

export function identityDecisionEmail(firstName: string, approved: boolean, notes: string) {
  const name = escapeHtml(firstName);
  return approved
    ? {
        subject: `Your ${brand.name} identity check is complete`,
        html: shell(`<p>Hi ${name},</p><p>Your identity is verified. Your ID photo and selfie have been deleted.</p>
<p><a href="${appUrl()}/trainer/dashboard" style="color:#3450e0">Go to your dashboard</a></p>`),
      }
    : {
        subject: `We couldn't verify your identity on ${brand.name}`,
        html: shell(`<p>Hi ${name},</p><p>We couldn't verify your identity from the photos you sent:</p>
<p>${escapeHtml(notes)}</p><p>Those photos have been deleted.</p>
<p><a href="${appUrl()}/trainer/verification" style="color:#3450e0">Open identity verification</a></p>`),
      };
}

/** No names or images: the details stay behind the admin login. */
export function identityWaitingEmail() {
  return {
    subject: `An ID check is waiting for review on ${brand.name}`,
    html: shell(`<p>A trainer has submitted their ID for review.</p>
<p><a href="${appUrl()}/admin/compliance" style="color:#3450e0">Review it</a></p>`),
  };
}
