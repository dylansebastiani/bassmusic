// The email a buyer asks us to send to a friend: one link to claim the ticket. Pure, so it can be previewed.
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export function renderInvite({ from, eventName, typeName, nights, url, siteUrl, contactEmail, mailingAddress }) {
  const IMG = siteUrl.replace(/\/$/, "") + "/assets/toftu/email/";
  const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif", HEAVY = "'Archivo Black','Arial Black',Arial,Helvetica,sans-serif";
  const who = from || "A friend", addr = /TBD/i.test(mailingAddress || "") ? "" : mailingAddress;
  const what = nights && nights !== typeName ? [typeName, nights] : [typeName];   // a one-night ticket is often named after its night
  const subject = `${who} got you a ticket: ${eventName}`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#050505" bgcolor="#050505">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#050505" style="background:#050505"><tr><td align="center" style="padding:0 0 40px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px">
<tr><td><img src="${IMG}hero.jpg" width="600" alt="" style="display:block;width:100%;max-width:600px;height:auto;border:0"></td></tr>
<tr><td align="center" style="padding:18px 24px 0"><img src="${IMG}wordmark.png" width="300" alt="T.O.F.T.U." style="display:block;width:300px;max-width:80%;height:auto;border:0"></td></tr>
<tr><td align="center" style="padding:30px 24px 0;font:400 32px/1.1 ${HEAVY};color:#FFFFFF;text-transform:uppercase">${esc(who)} got you a ticket</td></tr>
<tr><td align="center" style="padding:14px 24px 0;font:16px/1.6 ${SANS};color:#D9D2E3">${esc(eventName)}<br><b style="color:#FFFFFF">${what.map(esc).join(" &nbsp;·&nbsp; ")}</b></td></tr>
<tr><td align="center" style="padding:24px 24px 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#FF5A1F" style="background:#FF5A1F">
<a href="${esc(url)}" style="display:inline-block;padding:16px 30px;font:400 15px/1 ${HEAVY};letter-spacing:.12em;text-transform:uppercase;color:#050505;text-decoration:none">Get your ticket</a></td></tr></table></td></tr>
<tr><td align="center" style="padding:18px 24px 0;font:14px/1.6 ${SANS};color:#B5A1C8">Add your name and email and your own QR code comes right up. It's already paid for.</td></tr>
<tr><td align="center" style="padding:34px 24px 0;font:12px/1.7 ${SANS};color:#8E84A0">${esc(who)} asked us to send you this one email. If you weren't expecting it, ignore it and you won't hear from us again.<br>
<a href="mailto:${esc(contactEmail)}" style="color:#B5A1C8">${esc(contactEmail)}</a>${addr ? " &nbsp;·&nbsp; " + esc(addr) : ""}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [`${who} got you a ticket: ${eventName}`, what.join(" · "), "", `Get your ticket: ${url}`, "", "Add your name and email and your own QR code comes right up. It's already paid for.", "",
    `${who} asked us to send you this one email. If you weren't expecting it, ignore it and you won't hear from us again.`, contactEmail, addr].filter((x, i, a) => x || a[i - 1]).join("\n");
  return { subject, html, text };
}
