// The staff pass email. Its own design, apart from the paid, guest list and artist emails in ticket_email.ts.
// Works for any show: T.O.F.T.U. gets its wordmark, every other show gets its name in big letters.
import { gmailSafe } from "./ticket_email.ts";

export interface StaffEmailData {
  job: string; name: string | null; eventName: string; toftu: boolean;
  venue: string | null; address: string | null; revealText: string | null; age: string | null;
  nights: { label: string; doors: string | null }[];   // only the nights this pass is good for
  code: string; ticketUrl: string; qrUrl: string;
  contactEmail: string; mailingAddress: string; siteUrl: string;
}
const HOT = "#B6FF00", BONE = "#F4F1EE", ASH = "#9A9490", PANEL = "#151515", LINE = "#2A2627";
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const HEAVY = "'Arial Black',Arial,Helvetica,sans-serif";
const MONO = "'Space Mono','Courier New',Courier,monospace";
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

export function renderStaffEmail(d: StaffEmailData): { subject: string; html: string; text: string } {
  const site = d.siteUrl.replace(/\/$/, ""), addr = /TBD/i.test(d.mailingAddress || "") ? "" : d.mailingAddress;
  const first = (d.name || "").trim().split(/\s+/)[0];
  const subject = `Your staff pass: ${d.eventName}`;
  const label = (s: string) => `<tr><td style="padding:0 0 4px;font:13px/1.5 ${SANS};color:${ASH}">${s}</td></tr>`;
  const stripes = `<tr><td style="font-size:0;line-height:0"><img src="${site}/assets/staff/stripes.png" width="600" height="16" alt="" style="display:block;width:100%;height:16px;border:0"></td></tr>`;
  const nights = d.nights.map((n) => `<tr><td style="padding:0 0 4px;font:600 17px/1.4 ${SANS};color:${BONE}">${esc(n.label)}${n.doors ? `<span style="color:${ASH};font-weight:400"> &nbsp;${esc(n.doors)}</span>` : ""}</td></tr>`).join("");
  const where = d.address
    ? `${esc(d.venue || "")}${d.venue ? "<br>" : ""}<a href="https://maps.google.com/?q=${encodeURIComponent(d.address)}" style="color:${BONE};text-decoration:underline">${esc(d.address)}</a>`
    : d.revealText ? `The address drops ${esc(d.revealText)}. We'll email it to you.` : esc(d.venue || "");
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#000000" bgcolor="#000000">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#000000">You're working this one. Your QR code is inside.&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#000000" style="background:#000000"><tr><td align="center" style="padding:28px 16px 40px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px">
${d.toftu ? `<tr><td align="center" style="padding:0 0 22px"><img src="${site}/assets/toftu/email/wordmark.png" width="220" alt="T.O.F.T.U." style="display:block;width:220px;max-width:70%;height:auto;border:0"></td></tr>`
    : `<tr><td align="center" style="padding:0 0 22px;font:900 32px/1.05 ${HEAVY};color:${BONE};text-transform:uppercase">${esc(d.eventName)}</td></tr>`}
<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PANEL}" style="background:${PANEL};border:2px solid ${HOT}">
<tr><td align="center" bgcolor="${HOT}" style="background:${HOT};padding:22px 16px 10px"><img src="${site}/assets/staff/staff-word.png" width="230" alt="STAFF" style="display:block;width:230px;max-width:80%;height:auto;border:0;font:900 64px/1 ${HEAVY};color:#000000"></td></tr>
<tr><td align="center" bgcolor="${HOT}" style="background:${HOT};padding:0 16px 16px;font:700 20px/1.3 ${SANS};color:#000000">${esc(d.job || "Crew")}</td></tr>
${stripes}
<tr><td align="center" style="padding:24px 20px 18px;font:600 26px/1.2 ${SANS};color:${BONE}">${esc(d.name || "")}</td></tr>
<tr><td align="center" style="padding:0 20px"><table role="presentation" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="background:#FFFFFF"><tr><td style="padding:14px">
<a href="${d.ticketUrl}"><img src="${d.qrUrl}" width="232" height="232" alt="Staff pass QR code ${esc(d.code)}" style="display:block;border:0;width:232px;height:232px"></a></td></tr></table></td></tr>
<tr><td align="center" style="padding:16px 20px 2px;font:700 22px/1 ${MONO};letter-spacing:.3em;color:${HOT}">${esc(d.code)}</td></tr>
<tr><td align="center" style="padding:4px 20px 20px;font:13px/1.5 ${SANS};color:${ASH}">Backup code if the scanner can't read your screen</td></tr>
<tr><td align="center" style="padding:0 20px 26px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${HOT}" style="background:${HOT}">
<a href="${d.ticketUrl}" style="display:inline-block;padding:15px 30px;font:600 16px/1 ${SANS};color:#000000;text-decoration:none">Open staff pass</a></td></tr></table></td></tr>
</table></td></tr>
<tr><td style="padding:26px 4px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td style="padding:0 0 20px;font:16px/1.6 ${SANS};color:${BONE}">${first ? `${esc(first)}, you're` : "You're"} working ${esc(d.eventName.replace(/\.$/, ""))}. Show this QR code at the door when you get there. It works once per night and it's only for you, so don't share it.</td></tr>
${label("Your nights")}${nights}
<tr><td style="padding:12px 0 4px;font:13px/1.5 ${SANS};color:${ASH}">Where</td></tr>
<tr><td style="padding:0 0 4px;font:17px/1.5 ${SANS};color:${BONE}">${where}</td></tr>
${d.age ? `<tr><td style="padding:12px 0 0;font:15px/1.5 ${SANS};color:${BONE}">${esc(d.age)}. Bring ID.</td></tr>` : ""}
<tr><td style="padding:26px 0 0;font:12px/1.7 ${SANS};color:${ASH}">Your pass also makes you a Subduction member: unreleased tracks and first word on shows, by email. You can unsubscribe from those anytime.<br><br>Questions or need a change? Reply to this email or write <a href="mailto:${esc(d.contactEmail)}" style="color:${BONE}">${esc(d.contactEmail)}</a>.${addr ? "<br>" + esc(addr) : ""}</td></tr>
</table></td></tr>
</table></td></tr></table></body></html>`;
  const text = [`STAFF PASS: ${d.eventName}`, `${d.name || ""}${d.job ? " · " + d.job : ""}`, "",
    ...d.nights.map((n) => `${n.label}${n.doors ? ": " + n.doors : ""}`),
    d.address ? [d.venue, d.address].filter(Boolean).join("\n") : d.revealText ? `The address drops ${d.revealText}. We'll email it to you.` : d.venue || "",
    d.age ? `${d.age}. Bring ID.` : "", "", `Code: ${d.code}`, d.ticketUrl, "", "Show the QR code at the door. It works once per night and it's only for you.", "",
    "Your pass also makes you a Subduction member. Unsubscribe from those emails anytime.", `Questions? ${d.contactEmail}`, addr].join("\n");
  return { subject, html: gmailSafe(html), text };
}
