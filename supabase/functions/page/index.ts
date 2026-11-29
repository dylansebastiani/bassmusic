import { db, setting } from "../_shared/db.ts";
import { json, err, preflight, clean } from "../_shared/util.ts";
import { requireAdmin } from "../_shared/admin.ts";
import { cleanPage, DEFAULT_THEME, FONTS, SECTIONS, type Page } from "../_shared/page_spec.ts";
import { buildDraft, cleanBrand, cleanKit } from "../_shared/kits.ts";
import { loadCompany, feeFor, CARD_PCT, CARD_FIXED } from "../_shared/company.ts";
import { brevo } from "../_shared/email/brevo.ts";
import { CONFIG, SITE_URL } from "../_shared/config.ts";
import { UNDERGROUND_EVENT_ID } from "../_shared/street.ts";

// The page studio's backend. Dylan (anyone on the platform staff list) builds and publishes show pages here;
// Claude can edit the same draft from chat. Every save goes through cleanPage(), so nothing unsafe is stored.
//   GET  ?a=list                     every show, whether it has a page, when the draft last changed
//   GET  ?a=get&e=slug               the draft (or the published page, or a starter), plus the option lists
//   GET  ?a=draft-at&e=slug          just when the draft last changed (the studio polls this to pick up Claude's edits)
//   POST {a:"save", e, page}         clean + store the draft
//   POST {a:"publish", e}            the draft goes live
//   POST {a:"start", e, from}        a new draft styled like another show's page (art and words not copied)
//   POST {a:"from-kits", e}          a fresh draft built from the promoter's brand kit + this show's event kit
// Promoter shows, so staff can run them without Claude:
//   GET  ?a=requests                 promoter shows not yet live: sent in, sent back, still drafts, approved but not selling
//   POST {a:"approve", e}            yes: the show can sell once its page is published and sales are on
//   POST {a:"send-back", e, note}    not yet: the note goes on the show and to the promoter by email
//   GET  ?a=tickets&e=slug           ticket types, their price steps and how many are taken
//   POST {a:"tickets", e, types}     edit names, prices, amounts, on sale, or add a ticket type. Edits in place, so
//                                    tickets already sold keep their type. T.O.F.T.U. and the original account are locked.
const CORS_P = { "Access-Control-Allow-Headers": "content-type, x-admin-token" };
const SLUG = /^[a-z0-9-]{1,80}$/;
const STORAGE_HOSTS = (() => { try { return [new URL(Deno.env.get("SUPABASE_URL") || "").host]; } catch { return []; } })();

// A plain starting page for a show that has nothing yet: the default theme and the usual sections.
const STARTER = (): Page => cleanPage({
  theme: DEFAULT_THEME, art: {},
  sections: [{ type: "brand", variant: "text" }, { type: "hero", variant: "fade" }, { type: "dates", variant: "flyer" }, { type: "flyers", variant: "grid", show: "after_lineup" },
    { type: "nights", variant: "cards" }, { type: "tickets", variant: "cards" }, { type: "partners", variant: "strip" }],
}, STORAGE_HOSTS);

// T.O.F.T.U. and anything on the original account are never changed from here.
type Co = { id: string; slug: string; name: string; legacy_stripe: boolean; stripe_charges_enabled: boolean; contact_email: string | null };
const lockedShow = (ev: { id: string; slug: string }, co: Co | null | undefined) =>
  ev.slug === "underground" || ev.id === UNDERGROUND_EVENT_ID || !co || co.legacy_stripe || co.slug === "quantum";
const LOCKED = "This show is set up by hand. Change it with Claude.";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const escMail = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const slugify = (v: string) => v.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
async function mailingAddress(): Promise<string> {
  const v = String((await setting("mailing_address", "")) || "").trim();
  return v && !/TBD/i.test(v) ? v : String(CONFIG.mailingAddress || "");
}
// The promoter hears why their show went back and where to fix it. One email, no list, nothing queued.
async function tellSentBack(to: string, show: { name: string }, note: string): Promise<boolean> {
  if (!EMAIL_RE.test(to)) return false;
  const name = String(show.name || "Your show").slice(0, 100), link = `${SITE_URL}/promoter`, addr = await mailingAddress();
  const text = [`${name} needs a change before it goes on sale.`, "", note, "", `Fix it and send it again: ${link}`, "", addr].join("\n");
  const F = "font-family:Arial,Helvetica,sans-serif";
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${escMail(name)}</title></head>
<body style="margin:0;background:#000000"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#000000"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#151515;border:1px solid #2A2627">
<tr><td style="padding:28px 24px 0;${F};font-size:24px;line-height:1.2;font-weight:bold;color:#F4F1EE">${escMail(name)} needs a change</td></tr>
<tr><td style="padding:14px 24px 0;${F};font-size:15px;line-height:1.6;color:#F4F1EE;white-space:pre-wrap">${escMail(note)}</td></tr>
<tr><td style="padding:22px 24px 0"><a href="${escMail(link)}" style="display:inline-block;background:#B6FF00;color:#000000;${F};font-size:15px;font-weight:bold;text-decoration:none;padding:12px 20px">Fix it and send again</a></td></tr>
<tr><td style="padding:22px 24px 24px;${F};font-size:12px;line-height:1.5;color:#9A9490">${escMail(addr)}</td></tr>
</table></td></tr></table></body></html>`;
  const r = await brevo.send({ to: { email: to }, subject: `${name} needs a change`, text, html, fromName: "Subduction", tags: ["show-sent-back"] });
  if (!r.ok) console.error("page: send-back mail failed", r.status, r.error.slice(0, 200));
  return r.ok;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") { const r = preflight(req)!; return new Response(null, { status: 204, headers: { ...Object.fromEntries(r.headers), ...CORS_P } }); }
  const ok = (body: unknown) => json(body, 200, { "Cache-Control": "no-store", ...CORS_P });
  const no = (m: string, s = 400) => json({ error: m }, s, CORS_P);
  const admin = await requireAdmin(req);
  if (!admin) return no("Sign in again.", 401);
  const u = new URL(req.url);
  const a = req.method === "GET" ? u.searchParams.get("a") || "" : "";

  if (req.method === "GET" && a === "list") {
    const { data } = await db.from("events").select("slug,name,starts_at,page_published_at,page_draft_at,company_id,page,page_draft,review_status").order("created_at", { ascending: false }).limit(200);
    const { data: cos } = await db.from("companies").select("id,name");
    return ok({ shows: (data || []).map((e) => ({ slug: e.slug, name: e.name, starts_at: e.starts_at, company: cos?.find((c) => c.id === e.company_id)?.name || null,
      waiting: e.review_status === "submitted", has_page: !!e.page, has_draft: !!e.page_draft, published_at: e.page_published_at, draft_at: e.page_draft_at })) });
  }

  if (req.method === "GET" && a === "requests") {
    const { data: cos } = await db.from("companies").select("id,slug,name,legacy_stripe,stripe_charges_enabled,contact_email").eq("legacy_stripe", false);
    const coIds = (cos || []).map((c) => c.id);
    const { data: evs } = coIds.length ? await db.from("events")
      .select("id,slug,name,company_id,review_status,review_note,sales_open,page,page_draft,page_published_at,kit,city,venue,starts_at,location_secret,created_at")
      .in("company_id", coIds).neq("slug", "underground").neq("id", UNDERGROUND_EVENT_ID).order("created_at", { ascending: false }).limit(200) : { data: [] };
    const now = Date.now() - 86400000;
    // Not live yet, and not over. A show that is approved and selling is done here and lives in Shows.
    const list = (evs || []).filter((e) => !(e.review_status === "approved" && e.sales_open && e.page_published_at) && (!e.starts_at || new Date(e.starts_at).getTime() > now))
      .filter((e) => !lockedShow(e, (cos || []).find((c) => c.id === e.company_id) as Co));
    const ids = list.map((e) => e.id).concat(["00000000-0000-0000-0000-000000000000"]);
    const [{ data: nights }, { data: types }] = await Promise.all([
      db.from("ticket_nights").select("event_id,label,starts_at,sort").in("event_id", ids).order("sort"),
      db.from("ticket_types").select("event_id,slug,name,tiers,on_sale,sort").in("event_id", ids).order("sort"),
    ]);
    const order: Record<string, number> = { submitted: 0, approved: 1, rejected: 2, draft: 3 };
    return ok({ shows: list.map((e) => {
      const co = (cos || []).find((c) => c.id === e.company_id)!, kit = (e.kit || {}) as Record<string, any>;
      const ts = (types || []).filter((t) => t.event_id === e.id && t.slug !== "artist" && t.slug !== "test");
      return { slug: e.slug, name: e.name, status: e.review_status, note: e.review_note || "", sales_open: !!e.sales_open, published: !!(e.page && e.page_published_at),
        has_draft: !!e.page_draft, starts_at: e.starts_at, city: e.city, venue: e.location_secret ? "Secret location" : e.venue, sent_at: e.created_at,
        promoter: { name: co.name, email: co.contact_email || "", paid_ready: !!co.stripe_charges_enabled },
        nights: (nights || []).filter((n) => n.event_id === e.id).map((n) => n.label),
        tickets: ts.map((t) => ({ name: t.name, on_sale: t.on_sale, tiers: (t.tiers || []).map((r: any) => ({ name: r.name, price_cents: r.price_cents, qty: r.qty })) })),
        kit: { flyer: !!(kit.flyers || []).some(Boolean) || !!kit.hero, links: !!kit.links, music_links: Array.isArray(kit.music_links) ? kit.music_links.slice(0, 10) : [] } };
    }).sort((x, y) => (order[x.status] ?? 9) - (order[y.status] ?? 9)) });
  }

  if (req.method === "GET" && a === "tickets") {
    const slug = u.searchParams.get("e") || "";
    if (!SLUG.test(slug)) return no("Not found", 404);
    const { data: ev } = await db.from("events").select("id,slug,company_id").eq("slug", slug).maybeSingle();
    if (!ev) return no("Not found", 404);
    const co = ev.company_id ? (await db.from("companies").select("id,slug,name,legacy_stripe,stripe_charges_enabled,contact_email").eq("id", ev.company_id).maybeSingle()).data as Co | null : null;
    if (lockedShow(ev, co)) return ok({ locked: true, note: LOCKED, types: [] });
    const [{ data: types }, { data: nights }] = await Promise.all([
      db.from("ticket_types").select("id,slug,name,night_ids,tiers,on_sale,sort").eq("event_id", ev.id).neq("slug", "artist").neq("slug", "test").order("sort"),
      db.from("ticket_nights").select("id,label,sort").eq("event_id", ev.id).order("sort"),
    ]);
    const taken = await Promise.all((types || []).map(async (t) => ((await db.rpc("ticket_type_taken", { p_type: t.id })).data as number) || 0));
    return ok({ locked: false, nights: (nights || []).map((n) => ({ id: n.id, label: n.label })),
      types: (types || []).map((t, i) => ({ id: t.id, name: t.name, on_sale: t.on_sale, nights: t.night_ids, taken: taken[i],
        tiers: (t.tiers || []).map((r: any) => ({ name: r.name, price_cents: r.price_cents, qty: r.qty })) })) });
  }

  if (req.method === "GET" && (a === "get" || a === "draft-at")) {
    const slug = u.searchParams.get("e") || "";
    if (!SLUG.test(slug)) return no("Not found", 404);
    const { data: ev } = await db.from("events").select("slug,name,company_id,page,page_draft,page_draft_at,page_published_at,page_published_by").eq("slug", slug).maybeSingle();
    if (!ev) return no("Not found", 404);
    if (a === "draft-at") return ok({ draft_at: ev.page_draft_at });
    const draft = ev.page_draft ?? ev.page;
    // The show's per-ticket fee, so the studio preview shows the same all-in prices the public page will.
    const co = ev.company_id ? await loadCompany(ev.company_id) : null;
    const fee = { platform_cents: co && !co.legacy_stripe ? (await feeFor(co)) ?? 0 : 0, card_pct: CARD_PCT, card_fixed_cents: CARD_FIXED };
    return ok({ slug: ev.slug, name: ev.name, draft: draft ? cleanPage(draft, STORAGE_HOSTS) : STARTER(), is_new: !draft,
      published: ev.page ? cleanPage(ev.page, STORAGE_HOSTS) : null, draft_at: ev.page_draft_at, published_at: ev.page_published_at, published_by: ev.page_published_by, fee,
      options: { fonts: FONTS, sections: SECTIONS, frames: ["angled", "square", "rounded"], titles: ["outline", "solid"] } });
  }

  if (req.method !== "POST") return no("Not allowed", 405);
  let b: Record<string, unknown>; try { b = await req.json(); } catch { return no("Bad request"); }
  const slug = clean(b.e, 80) || "";
  if (!SLUG.test(slug)) return no("Not found", 404);
  const { data: ev } = await db.from("events").select("id,page,page_draft,kit,company_id,location_secret").eq("slug", slug).maybeSingle();
  if (!ev) return no("Not found", 404);
  const log = (type: string, meta: Record<string, unknown>) => db.from("engagement_events").insert({ subscriber_id: admin.id, type: "admin:" + type, meta });

  if (b.a === "approve" || b.a === "send-back" || b.a === "tickets") {
    const { data: full } = await db.from("events").select("id,slug,name,review_status,company_id").eq("id", ev.id).single();
    const co = full?.company_id ? (await db.from("companies").select("id,slug,name,legacy_stripe,stripe_charges_enabled,contact_email").eq("id", full.company_id).maybeSingle()).data as Co | null : null;
    if (!full || lockedShow(full, co)) return no(LOCKED, 409);

    if (b.a === "approve") {
      const { error } = await db.from("events").update({ review_status: "approved", review_note: null }).eq("id", full.id);
      if (error) return no("Couldn't approve. Try again.", 500);
      await log("show_approve", { slug: full.slug });
      return ok({ status: "approved" });
    }

    if (b.a === "send-back") {
      const note = String(b.note ?? "").replace(/\r/g, "").trim().slice(0, 1000);
      if (note.length < 4) return no("Say what needs to change. The promoter sees this.");
      if (full.review_status === "approved") {
        const { data: on } = await db.from("events").select("sales_open").eq("id", full.id).single();
        if (on?.sales_open) return no("This show is selling. Turn sales off first.", 409);
      }
      const { error } = await db.from("events").update({ review_status: "rejected", review_note: note }).eq("id", full.id);
      if (error) return no("Couldn't send it back. Try again.", 500);
      const mailed = await tellSentBack(String(co!.contact_email || "").toLowerCase().trim(), full, note).catch(() => false);
      await log("show_send_back", { slug: full.slug, mailed });
      return ok({ status: "rejected", mailed });
    }

    // Tickets: edits keep each type's id, so sold tickets stay attached and price steps keep counting.
    const { data: have } = await db.from("ticket_types").select("id,slug,name,sort").eq("event_id", full.id);
    const { data: nights } = await db.from("ticket_nights").select("id").eq("event_id", full.id).order("sort");
    const nightIds = (nights || []).map((n) => n.id);
    const mine = new Map((have || []).filter((t) => t.slug !== "artist" && t.slug !== "test").map((t) => [t.id, t]));
    const inTypes = (Array.isArray(b.types) ? b.types : []).slice(0, 8) as Record<string, any>[];
    if (!inTypes.length) return no("Nothing to save.");
    const rows: { id?: string; name: string; on_sale: boolean; night_ids: string[]; tiers: { name: string; price_cents: number; qty: number }[] }[] = [];
    for (const t of inTypes) {
      const name = clean(t.name, 60) || "";
      if (!name) return no("Every ticket needs a name.");
      if (t.id && !mine.has(String(t.id))) return no("That ticket isn't on this show.");
      const tiers = (Array.isArray(t.tiers) ? t.tiers : []).slice(0, 6).map((r: any) => ({ name: clean(r.name, 40) || "General", price_cents: Math.round(Number(r.price) * 100), qty: Math.floor(Number(r.qty)) }));
      if (!tiers.length) return no(`${name} needs at least one price.`);
      if (tiers.some((r: any) => !(r.price_cents >= 100 && r.price_cents <= 100000))) return no(`${name}: prices go from $1 to $1,000.`);
      if (tiers.some((r: any) => !(r.qty >= 1 && r.qty <= 10000))) return no(`${name}: each price step needs 1 to 10,000 tickets.`);
      const picked = (Array.isArray(t.nights) ? t.nights : []).map(String).filter((id: string) => nightIds.includes(id));
      rows.push({ id: t.id ? String(t.id) : undefined, name, on_sale: t.on_sale !== false, night_ids: picked.length ? picked : nightIds, tiers });
    }
    const names = rows.map((r) => r.name.toLowerCase()).concat([...mine.values()].filter((t) => !rows.some((r) => r.id === t.id)).map((t) => String(t.name).toLowerCase()));
    if (new Set(names).size !== names.length) return no("Two tickets have the same name.");
    if (rows.some((r) => /^artist pass$/i.test(r.name) || slugify(r.name) === "artist")) return no("Artist is saved for artist passes. Name that ticket something else.");
    for (const r of rows.filter((r) => r.id)) {
      const taken = ((await db.rpc("ticket_type_taken", { p_type: r.id })).data as number) || 0;
      const total = r.tiers.reduce((s, x) => s + x.qty, 0);
      if (total < taken) return no(`${r.name} already has ${taken} taken, so it needs at least ${taken} spots.`);
    }
    const slugs = new Set((have || []).map((t) => t.slug));
    let sort = Math.max(0, ...(have || []).filter((t) => t.sort < 99).map((t) => t.sort));
    for (const r of rows) {
      if (r.id) {
        const { error } = await db.from("ticket_types").update({ name: r.name, on_sale: r.on_sale, tiers: r.tiers, night_ids: r.night_ids }).eq("id", r.id).eq("event_id", full.id);
        if (error) return no("Couldn't save the tickets. Try again.", 500);
      } else {
        let slug = slugify(r.name) || "ticket"; while (slugs.has(slug)) slug = `${slug}-2`; slugs.add(slug);
        const { error } = await db.from("ticket_types").insert({ event_id: full.id, slug, name: r.name, on_sale: r.on_sale, tiers: r.tiers, night_ids: r.night_ids, sort: ++sort,
          blurb: r.night_ids.length > 1 ? "All nights, one ticket" : null });
        if (error) return no("Couldn't add that ticket. Try again.", 500);
      }
    }
    await log("tickets_edit", { slug: full.slug, types: rows.length });
    return ok({ saved: true });
  }

  if (b.a === "save") {
    if (JSON.stringify(b.page ?? null).length > 200_000) return no("That page is too big.");
    const page = cleanPage(b.page, STORAGE_HOSTS);
    const { data: row, error } = await db.from("events").update({ page_draft: page }).eq("id", ev.id).select("page_draft_at").single();
    if (error) return no("Couldn't save. Try again.", 500);
    return ok({ draft: page, draft_at: row.page_draft_at });
  }

  if (b.a === "publish") {
    const draft = ev.page_draft ?? ev.page;
    if (!draft) return no("Nothing to publish yet. Save a draft first.");
    const page = cleanPage(draft, STORAGE_HOSTS);
    const at = new Date().toISOString();
    const { error } = await db.from("events").update({ page, page_published_at: at, page_published_by: admin.email }).eq("id", ev.id);
    if (error) return no("Couldn't publish. Try again.", 500);
    await log("page_publish", { slug });
    return ok({ published: page, published_at: at });
  }

  if (b.a === "start") {
    const from = clean(b.from, 80) || "";
    const { data: src } = SLUG.test(from) ? await db.from("events").select("page,page_draft").eq("slug", from).maybeSingle() : { data: null };
    const base = src?.page ?? src?.page_draft;
    if (!base) return no("That show has no page to copy.");
    const s = cleanPage(base, STORAGE_HOSTS);
    // The look carries over (theme, section order and looks, custom styling); art and show-specific words don't.
    const page = cleanPage({ theme: s.theme, art: {}, custom_css: s.custom_css, meta: {},
      sections: s.sections.map((x) => ({ type: x.type, variant: x.variant, show: (x as Record<string, unknown>).show })) }, STORAGE_HOSTS);
    const { data: row } = await db.from("events").update({ page_draft: page }).eq("id", ev.id).select("page_draft_at").single();
    return ok({ draft: page, draft_at: row?.page_draft_at ?? null });
  }

  if (b.a === "from-kits") {
    const { data: co } = ev.company_id ? await db.from("companies").select("brand").eq("id", ev.company_id).maybeSingle() : { data: null };
    const { count } = await db.from("ticket_nights").select("id", { count: "exact", head: true }).eq("event_id", ev.id);
    const page = buildDraft(cleanBrand(co?.brand, STORAGE_HOSTS), cleanKit(ev.kit, STORAGE_HOSTS), count || 1, { secret: ev.location_secret }, STORAGE_HOSTS);
    const { data: row } = await db.from("events").update({ page_draft: page }).eq("id", ev.id).select("page_draft_at").single();
    return ok({ draft: page, draft_at: row?.page_draft_at ?? null });
  }

  return no("Bad request");
});
