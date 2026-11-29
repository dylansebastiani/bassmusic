// The branded look for one-to-one staff emails (Send pitch, Stripe reminder, waitlist invite, custom).
// Same look as campaigns and the morning summary: black, bone text, acid green button, the slash mark.
// Each kind gets its button automatically, so staff only write the words.
import { SITE_URL } from "../_shared/config.ts";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const BUTTON: Record<string, [string, string] | null> = {
  pitch: ["See how it works", `${SITE_URL}/promoter.html`],
  nudge_stripe: ["Connect Stripe", `${SITE_URL}/promoter.html`],
  invite: null,
  custom: null,
};

export function staffEmail(o: { kind: string; subject: string; body: string; unsub: string; addr: string }) {
  const paras = o.body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const btn = BUTTON[o.kind] || null;
  const F = "Arial,Helvetica,sans-serif";
  // A link written in the message turns into a tappable link.
  const linkify = (s: string) => esc(s).replace(/https:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="color:#B6FF00">${u.replace(/^https:\/\//, "")}</a>`);
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${esc(o.subject)}</title></head>
<body style="margin:0;padding:0;background:#000000" bgcolor="#000000"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#000000"><tr><td align="center" style="padding:32px 16px 40px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;color:#F4F1EE;font:16px/1.6 ${F}">
<tr><td style="padding-bottom:26px;font:bold 14px ${F};letter-spacing:.08em;color:#F4F1EE">SUBDUCTION<span style="color:#B6FF00">/</span></td></tr>
<tr><td style="padding-bottom:12px;font:bold 26px/1.2 ${F};color:#F4F1EE">${esc(o.subject)}</td></tr>
<tr><td style="padding-bottom:12px">${paras.map((p) => `<p style="margin:0 0 16px;color:#F4F1EE">${linkify(p).replace(/\n/g, "<br>")}</p>`).join("")}</td></tr>
${btn ? `<tr><td style="padding:6px 0 30px"><a href="${esc(btn[1])}" style="display:inline-block;background:#B6FF00;color:#000000;font:bold 16px ${F};text-decoration:none;padding:15px 26px">${esc(btn[0])}</a></td></tr>` : ""}
<tr><td style="padding-top:26px;border-top:1px solid #2A2627;font-size:12px;line-height:1.7;color:#9A9490">Just reply to this email to reach us.<br><a href="${esc(o.unsub)}" style="color:#CFC9C5">Unsubscribe</a> or reply "stop"${o.addr ? ` · Subduction · ${esc(o.addr)}` : ""}</td></tr>
</table></td></tr></table></body></html>`;
  const text = `${paras.join("\n\n")}${btn ? `\n\n${btn[0]}: ${btn[1]}` : ""}\n\n--\nJust reply to this email to reach us.\nUnsubscribe: reply "stop" or ${o.unsub.replace(/^mailto:/, "email ").replace(/\?.*$/, "")}\n${o.addr ? "Subduction · " + o.addr : ""}`;
  return { html, text };
}
