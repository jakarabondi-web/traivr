import { appUrl } from "@/lib/app-url";
import { brand } from "@/config/brand";
import { shell } from "./application";

/** Names, project titles and feedback are typed by people, so never trusted as HTML. */
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const link = (path: string, label: string) => `<p><a href="${appUrl()}${path}" style="color:#3450e0">${label}</a></p>`;

export function matchedEmail(firstName: string, project: string) {
  return {
    subject: "You've been matched to a project",
    html: shell(`<p>Hi ${esc(firstName)},</p><p>You're on <strong>${esc(project)}</strong>. You can start now.</p>${link("/trainer/tasks", "Get your first task")}`),
  };
}

export function revisionEmail(firstName: string, taskId: string, feedback: string) {
  return {
    subject: "A reviewer asked for a change",
    html: shell(`<p>Hi ${esc(firstName)},</p><p>Your work was sent back with this feedback:</p><blockquote style="margin:0;padding-left:12px;border-left:3px solid #d5dcea">${esc(feedback)}</blockquote>${link(`/trainer/tasks/${taskId}`, "Update your answer")}`),
  };
}

const NUDGES: Record<string, { subject: string; text: string; path: string; label: string }> = {
  application_not_started: { subject: `Finish your ${brand.name} application`, text: "You've signed up, but your application isn't in yet. It takes about five minutes.", path: "/trainer/onboarding", label: "Finish my application" },
  assessment_required: { subject: "Your assessment is ready", text: "Your application is in. The next step is a short quiz, then an exam in your field.", path: "/trainer/assessments", label: "Start the assessment" },
  readiness_required: { subject: "You're approved. A few questions left", text: "You're approved. Answer a few short questions to move on. It takes about two minutes.", path: "/trainer/readiness", label: "Answer the questions" },
  identity_required: { subject: "Last step: verify your ID", text: "Everything else is done. Scan your ID and your face with your phone to finish.", path: "/trainer/verification", label: "Verify my ID" },
};

export function reminderEmail(stage: string, firstName: string) {
  const n = NUDGES[stage];
  if (!n) return null;
  return { subject: n.subject, html: shell(`<p>Hi ${esc(firstName)},</p><p>${n.text}</p>${link(n.path, n.label)}<p style="color:#6b7080;font-size:13px">If you've changed your mind, ignore this. We send two reminders at most for each step.</p>`) };
}

export function staffAlertEmail(title: string, text: string, path: string) {
  return { subject: title.replace(/[\r\n]+/g, " "), html: shell(`<p>${esc(text)}</p>${link(path, "Open in Traivr")}`) };
}

export function companyApprovedEmail(firstName: string, company: string) {
  return {
    subject: `${company.replace(/[\r\n]+/g, " ")} is approved on ${brand.name}`,
    html: shell(`<p>Hi ${esc(firstName)},</p><p><strong>${esc(company)}</strong> is approved. Any project you launched is now open to trainers.</p>${link("/client/dashboard", "Open your dashboard")}${link("/docs/api", "Connect by API")}`),
  };
}

export function invoiceEmail(number: string, amount: string, due: string) {
  return {
    subject: `Invoice ${number} from ${brand.name}`,
    html: shell(`<p>Invoice <strong>${esc(number)}</strong> for <strong>${esc(amount)}</strong> is ready. It's due on ${esc(due)}.</p>${link("/client/invoices", "View the invoice")}`),
  };
}
