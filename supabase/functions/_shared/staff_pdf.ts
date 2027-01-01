// The staff pass as a one-page PDF. Same look as staff_email.ts, apart from the other tickets in ticket_pdf.ts.
import { PDFDocument, rgb, type PDFFont } from "npm:pdf-lib@1.17.1";
import fontkit from "npm:@pdf-lib/fontkit@1.1.1";
import QRCode from "npm:qrcode@1.5.4";

export interface StaffPdfData {
  job: string; name: string | null; eventName: string; toftu: boolean; typeName: string;
  nights: { label: string; doors: string | null }[];
  venue: string | null; address: string | null; revealText: string | null; age: string | null;
  code: string; ticketUrl: string; siteUrl: string;
}
const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const HOT = hex("#B6FF00"), BLACK = hex("#000000"), BONE = hex("#F4F1EE"), ASH = hex("#9A9490"), PANEL = hex("#151515");
const W = 400, H = 630, M = 18;
async function get(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error("asset " + url + " " + r.status);
  return new Uint8Array(await r.arrayBuffer());
}
export async function renderStaffPdf(d: StaffPdfData): Promise<Uint8Array> {
  const base = d.siteUrl.replace(/\/$/, "") + "/assets/toftu/";
  const doc = await PDFDocument.create(); doc.registerFontkit(fontkit);
  doc.setTitle(`${d.eventName} staff pass`); doc.setCreator("subduction.art");
  const [heavyB, monoB, wmB] = await Promise.all([get(base + "fonts/ArchivoBlack.woff"), get(base + "fonts/SpaceMono-Bold.woff"),
    d.toftu ? get(base + "email/wordmark.png").catch(() => null) : null]);
  const heavy = await doc.embedFont(heavyB, { subset: true }), mono = await doc.embedFont(monoB, { subset: true });
  const p = doc.addPage([W, H]);
  const fit = (s: string, f: PDFFont, size: number, max: number) => { while (size > 7 && f.widthOfTextAtSize(s, size) > max) size -= 0.5; return size; };
  const mid = (s: string, y: number, size: number, f: PDFFont, color = BONE, max = W - 2 * M - 30) => {
    const z = fit(s, f, size, max); p.drawText(s, { x: (W - f.widthOfTextAtSize(s, z)) / 2, y: H - y - z, size: z, font: f, color });
  };
  p.drawRectangle({ x: 0, y: 0, width: W, height: H, color: BLACK });
  if (wmB) { const wm = await doc.embedPng(wmB), w = 170, h = wm.height * w / wm.width; p.drawImage(wm, { x: (W - w) / 2, y: H - 20 - h, width: w, height: h }); }
  else mid(d.eventName.toUpperCase(), 26, 26, heavy);
  const top = 82, bot = H - M, cut = 20;
  // panel with the site's angled corners, green edge
  const path = (x: number, y: number, x2: number, y2: number) => `M ${x + cut} ${y} L ${x2} ${y} L ${x2} ${y2 - cut} L ${x2 - cut} ${y2} L ${x} ${y2} L ${x} ${y + cut} Z`;
  p.drawSvgPath(path(M, top, W - M, bot), { x: 0, y: H, color: PANEL, borderColor: HOT, borderWidth: 2 });
  p.drawSvgPath(`M ${M + cut} ${top} L ${W - M} ${top} L ${W - M} ${top + 112} L ${M} ${top + 112} L ${M} ${top + cut} Z`, { x: 0, y: H, color: HOT });
  mid("STAFF", top + 8, 72, heavy, BLACK);
  mid((d.job || "Crew").toUpperCase(), top + 86, 17, heavy, BLACK);
  // hazard stripes
  for (let x = M + 4; x < W - M - 20; x += 24) p.drawSvgPath(`M ${x} ${top + 128} L ${x + 12} ${top + 116} L ${x + 24} ${top + 116} L ${x + 12} ${top + 128} Z`, { x: 0, y: H, color: HOT });
  mid(d.name || "", top + 142, 24, heavy);
  const qr = await doc.embedPng(new Uint8Array(await QRCode.toBuffer(d.ticketUrl, { type: "png", width: 600, margin: 1, errorCorrectionLevel: "M" })));
  const qs = 176, qy = top + 186;
  p.drawRectangle({ x: (W - qs) / 2 - 10, y: H - qy - qs - 10, width: qs + 20, height: qs + 20, color: hex("#FFFFFF") });
  p.drawImage(qr, { x: (W - qs) / 2, y: H - qy - qs, width: qs, height: qs });
  let y = qy + qs + 22;
  mid(d.code.split("").join(" "), y, 20, mono, HOT); y += 38;
  for (const n of d.nights.slice(0, 4)) { mid([n.label, n.doors].filter(Boolean).join("  "), y, 11, mono); y += 17; }
  y += 6;
  if (d.address) { if (d.venue) { mid(d.venue, y, 12, heavy); y += 18; } mid(d.address, y, 10, mono, ASH); y += 16; }
  else if (d.revealText) { mid(`Address drops ${d.revealText}`, y, 11, mono, ASH); y += 16; }
  else if (d.venue) { mid(d.venue, y, 12, heavy); y += 18; }
  mid([d.age, "Bring ID", "One scan per night"].filter(Boolean).join(" · "), bot - 26, 8.5, mono, ASH);
  return await doc.save();
}
