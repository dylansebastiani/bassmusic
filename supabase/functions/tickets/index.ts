import { staffJob } from "../_shared/staff.mjs";
import QRCode from "npm:qrcode@1.5.4";
import { db, setting } from "../_shared/db.ts";
import { json, err, preflight, EMAIL_RE, clean, ipHash } from "../_shared/util.ts";
import { SITE_URL } from "../_shared/config.ts";
import { loadEvent, availability, stripe, TICKET_PAGE } from "../_shared/tickets.ts";
import { ticketsPdf, sendLocation, revealLabel, artistLocation } from "../_shared/send.ts";
import { claimedTickets } from "../_shared/friend.ts";
import {
  settleOwnedCheckouts, noteReplacements, clearOwnClaims, signResume,
  paidMessage, processingMessage, busyMessage,
} from "./checkout_retry.mjs";

// Card fee for an amount so the show still nets the full amount after Stripe's 2.9% + 30c.
// tickets.js uses the same formula to show all-in prices.
const cardFee = (cents: number) => (cents > 0 ? Math.ceil((cents + 30) / (1 - 0.029)) - cents : 0);

// The public side of ticketing.
//   GET  ?e=slug              the event, its nights and what's on sale right now
//   POST {a:"checkout", ...}  hold the tickets, open a Stripe checkout, return its client secret
//   GET  ?a=order&s=cs_...    after paying: has the order gone through, and the ticket links
//   GET  ?a=ticket&t=token    one ticket, for the ticket page
//   GET  ?a=qr&t=token        that ticket's QR code as a PNG (for the email)
const SLUG = /^[a-z0-9-]{1,80}$/, TOKEN = /^[0-9a-f]{48}$/;

Deno.serve(async (req) => {
  const pf = preflight(req); if (pf) return pf;
  const u = new URL(req.url), a = u.searchParams.get("a") || "";

  if (req.method === "GET" && a === "qr") {
    const t = u.searchParams.get("t") || "";
    if (!TOKEN.test(t)) return err("Not found", 404);
    const { data: tk } = await db.from("tickets").select("token").eq("token", t).maybeSingle();
    if (!tk) return err("Not found", 404);
    const png = await QRCode.toBuffer(TICKET_PAGE(t), { type: "png", width: 440, margin: 2, errorCorrectionLevel: "M" });
    return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=31536000, immutable", "Access-Control-Allow-Origin": "*" } });
  }

  // One ticket as a PDF, for the "Download PDF" button on the ticket page.
  if (req.method === "GET" && a === "pdf") {
    const t = u.searchParams.get("t") || "";
    if (!TOKEN.test(t)) return err("Not found", 404);
    const { data: tk } = await db.from("tickets").select("order_id,code,status").eq("token", t).maybeSingle();
    if (!tk || tk.status !== "valid") return err("Not found", 404);
    const pdf = await ticketsPdf(tk.order_id, t);
    if (!pdf) return err("Not found", 404);
    return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="TOFTU-ticket-${tk.code}.pdf"`,
      "Cache-Control": "private, no-store", "Access-Control-Allow-Origin": "*" } });
  }

  if (req.method === "GET" && a === "ticket") {
    const t = u.searchParams.get("t") || "";
    if (!TOKEN.test(t)) return err("Not found", 404);
    const { data: tk } = await db.from("tickets").select("id,code,token,holder_name,tier,status,is_comp,event_id,type_id,order_id").eq("token", t).maybeSingle();
    if (!tk) return err("Not found", 404);
    const [{ data: ev }, { data: ty }, { data: scans }] = await Promise.all([
      db.from("events").select("slug,name,venue,address,age,location_secret,address_reveal_at,address_full,venue_full").eq("id", tk.event_id).single(),
      db.from("ticket_types").select("slug,name,night_ids").eq("id", tk.type_id).single(),
      db.from("ticket_scans").select("night_id,scanned_at").eq("ticket_id", tk.id),
    ]);
    // An artist pass shows the address now, marked secret until the reveal; every other ticket waits.
    const loc = ev ? (ty?.slug === "artist" ? artistLocation(ev) : { address: ev.address, venue: ev.venue, revealText: !ev.address && ev.location_secret ? revealLabel(ev.address_reveal_at) : null, secretUntil: null }) : null;
    const { data: nights } = await db.from("ticket_nights").select("id,label,starts_at,ends_at").in("id", ty?.night_ids || []).order("sort");
    // Free tickets only: a staff pass carries the job ("" when none was picked). Nothing extra runs for a paid ticket.
    const staff = tk.is_comp ? staffJob((await db.from("ticket_orders").select("status,comp_list,artist_invite_id").eq("id", tk.order_id).maybeSingle()).data) : null;
    return json({
      ticket: { code: tk.code, token: tk.token, name: tk.holder_name, type: ty?.name, tier: tk.tier, status: tk.status, comp: tk.is_comp, artist: ty?.slug === "artist", ...(staff !== null ? { staff } : {}) },
      event: ev && loc ? { slug: ev.slug, name: ev.name, venue: loc.venue, address: loc.address, age: ev.age,
        reveal: loc.revealText, secret_until: loc.secretUntil } : null,
      nights: (nights || []).map((n) => ({ label: n.label, starts_at: n.starts_at, ends_at: n.ends_at, used_at: scans?.find((s) => s.night_id === n.id)?.scanned_at || null })),
    }, 200, { "Cache-Control": "no-store" });
  }

  // Reveal day (called by the database's scheduled job): email the address to every ticket holder, once.
  if (req.method === "POST" && a === "reveal") {
    const key = req.headers.get("x-reveal-key") || "";
    if (!key || key !== (await setting("reveal_key", ""))) return err("Not found", 404);
    const slug = u.searchParams.get("e") || "";
    const { data: ev } = await db.from("events").select("id,address").eq("slug", slug).maybeSingle();
    if (!ev?.address) return err("Address isn't revealed yet", 409);
    const { data: orders } = await db.from("ticket_orders").select("id").eq("event_id", ev.id).in("status", ["paid", "comp"]).is("location_sent_at", null).limit(2000);
    let sent = 0, failed = 0;
    for (const o of orders || []) { (await sendLocation(o.id)) ? sent++ : failed++; }
    console.log("reveal", slug, { sent, failed });
    return json({ sent, failed });
  }

  if (req.method === "GET" && a === "order") {
    const s = u.searchParams.get("s") || "";
    if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(s)) return err("Not found", 404);
    const { data: o } = await db.from("ticket_orders").select("id,status,email,total_cents").eq("stripe_session_id", s).maybeSingle();
    if (!o) return err("Not found", 404);
    const { data: all } = o.status === "paid"
      ? await db.from("tickets").select("id,code,token,type_id").eq("order_id", o.id).eq("status", "valid").order("created_at")
      : { data: [] };
    const gone = all?.length ? await claimedTickets([o.id]) : new Set<string>();   // a friend's ticket isn't the buyer's to open
    const tix = (all || []).filter((t) => !gone.has(t.id));
    const { data: types } = await db.from("ticket_types").select("id,name").in("id", [...new Set((tix || []).map((t) => t.type_id))]);
    return json({
      status: o.status, email: o.email, total_cents: o.total_cents,
      tickets: (tix || []).map((t) => ({ code: t.code, token: t.token, type: types?.find((x) => x.id === t.type_id)?.name })),
    }, 200, { "Cache-Control": "no-store" });
  }

  if (req.method === "GET") {
    const slug = u.searchParams.get("e") || "";
    if (!SLUG.test(slug)) return err("Not found", 404);
    const x = await loadEvent(slug);
    if (!x) return err("Not found", 404);
    const { ev, nights, types } = x;
    return json({
      // A secret location stays off the public page; ticket holders get it on their ticket and in the email.
      event: { slug: ev.slug, name: ev.name, venue: ev.location_secret ? "Secret location" : ev.venue, city: ev.city,
               address: ev.location_secret ? null : ev.address, location_secret: ev.location_secret, description: ev.description, age: ev.age,
               poster_url: ev.poster_url, sales_open: ev.sales_open, max_per_order: ev.max_per_order },
      nights: nights.map((n) => ({ id: n.id, slug: n.slug, label: n.label, starts_at: n.starts_at, ends_at: n.ends_at, lineup: n.lineup, flyer_url: n.lineup?.length ? n.flyer_url || null : null })),
      types: await availability(types.filter((t) => t.on_sale)),
      stripe_key: Deno.env.get("STRIPE_PUBLISHABLE_KEY") || null,
    }, 200, { "Cache-Control": "no-store" });
  }

  if (req.method !== "POST") return err("Not allowed", 405);
  let b: Record<string, unknown>; try { b = await req.json(); } catch { return err("Bad request"); }
  if (b.a !== "checkout") return err("Bad request");

  const ip = await ipHash(req, (await setting("ip_salt", "unset")) + "|tickets");
  const { data: n } = await db.rpc("bump_rate_limit", { p_ip_hash: ip });
  if ((n ?? 0) > 20) return err("Too many tries. Wait a minute and try again.", 429);

  const slug = clean(b.e, 80) || "", email = (clean(b.email, 254) || "").toLowerCase(), name = clean(b.name, 80);
  if (!SLUG.test(slug)) return err("Bad request");
  if (!EMAIL_RE.test(email)) return err("Enter the email your tickets should go to.");
  if (!name || name.trim().split(/\s+/).length < 2) return err("Enter your full name (first and last).");
  // Phone for the order: digits only, US numbers get +1, anything else must already carry its country code.
  const digits = String(b.phone ?? "").replace(/\D/g, "");
  const phone = digits.length === 10 ? "+1" + digits : digits.length === 11 && digits[0] === "1" ? "+" + digits : digits.length >= 11 && digits.length <= 15 ? "+" + digits : "";
  if (!phone) return err("Enter a phone number we can reach you at.");
  const x = await loadEvent(slug);
  if (!x) return err("Not found", 404);
  const { ev, types } = x;
  if (!ev.sales_open) return err("Ticket sales aren't open yet.");

  const want = (Array.isArray(b.items) ? b.items : []).slice(0, 10).map((i: Record<string, unknown>) => {
    const t = types.find((t) => t.slug === i.slug);
    const qty = Math.floor(Number(i.qty) || 0);
    return t && qty > 0 ? { type_id: t.id, qty: Math.min(qty, 20) } : null;
  }).filter(Boolean);
  if (!want.length) return err("Pick at least one ticket.");

  // A retry may replace only a checkout this browser can prove it owns. Email/IP never prove that.
  const resumeSecret = Deno.env.get("STRIPE_SECRET_KEY") || "";
  const retryDeps = {
    getOrderBySession: async (sessionId: string) => {
      const { data } = await db.from("ticket_orders")
        .select("id,event_id,status,stripe_session_id,stripe_payment_intent,hold_until")
        .eq("stripe_session_id", sessionId).maybeSingle();
      return data;
    },
    getOrderById: async (id: string) => {
      const { data } = await db.from("ticket_orders")
        .select("id,event_id,status,stripe_session_id,stripe_payment_intent,hold_until")
        .eq("id", id).maybeSingle();
      return data;
    },
    getSession: (sessionId: string) => stripe("checkout/sessions/" + sessionId, undefined, "GET"),
    getPaymentIntent: (id: string) => stripe("payment_intents/" + id, undefined, "GET"),
    expireSession: (sessionId: string) => stripe("checkout/sessions/" + sessionId + "/expire"),
    releaseHold: async (id: string, stamp: string) => {
      const { data } = await db.from("ticket_orders")
        .update({ status: "expired", hold_until: null, stripe_payment_intent: stamp })
        .eq("id", id).eq("status", "pending").is("stripe_payment_intent", null)
        .select("id").maybeSingle();
      return !!data;
    },
    takeOverReplace: async (id: string, prev: string, stamp: string) => {
      const { data } = await db.from("ticket_orders")
        .update({ stripe_payment_intent: stamp })
        .eq("id", id).eq("status", "expired").eq("stripe_payment_intent", prev)
        .select("id").maybeSingle();
      return !!data;
    },
    markReplaced: async (id: string, newOrderId: string, stamp: string) => {
      await db.from("ticket_orders").update({ stripe_payment_intent: "replaced:" + newOrderId })
        .eq("id", id).eq("status", "expired").eq("stripe_payment_intent", stamp);
    },
    clearOwnMarker: async (id: string, stamp: string) => {
      await db.from("ticket_orders").update({ stripe_payment_intent: null })
        .eq("id", id).eq("status", "expired").eq("stripe_payment_intent", stamp);
    },
  };
  const settled = await settleOwnedCheckouts({ tokens: b.resume, eventId: ev.id, secret: resumeSecret, deps: retryDeps });
  if (settled.kind === "paid") {
    await clearOwnClaims(settled.claimed || [], retryDeps);
    return json({ error: paidMessage(), paid: true, session_id: settled.session_id, drop_sessions: settled.drop_sessions || [] }, 409);
  }
  if (settled.kind === "processing") return json({ error: processingMessage(), processing: true, session_id: settled.session_id }, 409);
  if (settled.kind === "busy") {
    await clearOwnClaims(settled.claimed || [], retryDeps);
    return json({ error: busyMessage(), retry: true }, 409);
  }
  if (settled.kind === "reuse") {
    await noteReplacements(settled.claimed || [], settled.order_id, retryDeps);
    return json({
      client_secret: settled.client_secret, session_id: settled.session_id, resume: settled.resume,
      drop_sessions: settled.drop_sessions || [],
    });
  }
  if (settled.kind === "fallback") {
    await clearOwnClaims(settled.claimed || [], retryDeps);
    return err("Couldn't confirm your earlier checkout closed. Try again.", 502);
  }
  const claimed = settled.claimed || [];

  // One connection can have at most two checkouts open at once, so nobody can tie up the room.
  // Proven-owned unpaid holds were released above; anyone else's still count.
  const { count: open } = await db.from("ticket_orders").select("id", { count: "exact", head: true })
    .eq("ip_hash", ip).eq("status", "pending").gt("hold_until", new Date().toISOString());
  if ((open ?? 0) >= 2) {
    await clearOwnClaims(claimed, retryDeps);
    return err("You already have a checkout open. Finish it, or wait a few minutes and try again.", 429);
  }

  // Hold the tickets for 35 minutes (Stripe's checkout lasts 31), priced tier by tier.
  const { data: orderId, error: holdErr } = await db.rpc("ticket_hold", {
    p_event: ev.id, p_want: want, p_email: email, p_name: name,
    p_promo: clean(b.promo, 40), p_ref: clean(b.ref, 80), p_minutes: 35,
  });
  if (holdErr || !orderId) {
    await clearOwnClaims(claimed, retryDeps);
    return err(holdErr?.message || "Couldn't hold those tickets. Try again.");
  }
  const { data: o } = await db.from("ticket_orders").select("id,items,subtotal_cents,discount_cents").eq("id", orderId).single();
  // The buyer covers the card fee (Stripe: 2.9% + 30c), and the ticket page shows each ticket's
  // all-in price up front (FTC fee rule). So the fee is worked out per ticket, the same way the
  // page does it, and a buyer never pays more than the all-in prices they saw. With a promo code
  // the fee is figured on the discounted order instead, which only ever comes out lower.
  const net = o!.subtotal_cents - o!.discount_cents;
  const perTicket = (o!.items as { unit_cents: number; qty: number }[]).reduce((s, it) => s + it.qty * cardFee(it.unit_cents), 0);
  const fee = net <= 0 ? 0 : o!.discount_cents > 0 ? Math.min(cardFee(net), perTicket) : perTicket;
  await db.from("ticket_orders").update({ fee_cents: fee, total_cents: net + fee, ip_hash: ip, phone }).eq("id", o!.id);

  // The "all sales are final" box, saved on the Stripe payment as proof if the buyer disputes it later. A page
  // opened before the box existed can still check out. It just carries no proof.
  const finalSale = b.final === true ? { final_sale_agreed: new Date().toISOString() } : {};
  try {
    const line_items: Record<string, unknown> = {};
    (o!.items as { name: string; tier: string; unit_cents: number; qty: number }[]).forEach((it, i) => {
      line_items[i] = {
        quantity: it.qty,
        price_data: { currency: "usd", unit_amount: it.unit_cents, product_data: { name: `${ev.name}: ${it.name}`, description: it.tier } },
      };
    });
    if (fee > 0) {
      line_items[Object.keys(line_items).length] = { quantity: 1, price_data: { currency: "usd", unit_amount: fee, product_data: { name: "Card processing fee" } } };
    }
    let discounts: Record<string, unknown> | undefined;
    if (o!.discount_cents > 0) {
      const c = await stripe("coupons", { amount_off: o!.discount_cents, currency: "usd", duration: "once", max_redemptions: 1, name: "Promo code" });
      discounts = { 0: { coupon: c.id } };
    }
    const session = await stripe("checkout/sessions", {
      ui_mode: "embedded", mode: "payment",
      return_url: `${SITE_URL}/tickets.html?e=${ev.slug}&s={CHECKOUT_SESSION_ID}`,
      customer_email: email, line_items, discounts,
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
      client_reference_id: o!.id,
      metadata: { order_id: o!.id, event: ev.slug, ...finalSale },
      payment_intent_data: { metadata: { order_id: o!.id, event: ev.slug, ...finalSale }, description: `${ev.name} tickets` },
    });
    await db.from("ticket_orders").update({ stripe_session_id: session.id }).eq("id", o!.id);
    await noteReplacements(claimed, o!.id, retryDeps);
    const resume = resumeSecret ? await signResume(resumeSecret, o!.id, session.id) : null;
    return json({
      client_secret: session.client_secret, session_id: session.id, resume,
      drop_sessions: settled.drop_sessions || [],
    });
  } catch (e) {
    await db.from("ticket_orders").update({ status: "expired", hold_until: null }).eq("id", o!.id);
    await clearOwnClaims(claimed, retryDeps);
    return err((e as Error).message || "Payment setup failed. Try again.", 502);
  }
});
