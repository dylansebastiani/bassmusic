// Send to a friend: what must stay true so it can't disturb ticket emails, the ticket page, sales counts or the door.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderInvite } from "../supabase/functions/friend/invite.mjs";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const sql = read("supabase/migrations/0069_friend_tickets.sql"), send = read("supabase/functions/_shared/send.ts");
const mail = read("supabase/functions/_shared/ticket_email.ts"), page = read("site/assets/ticket.js"), fn = read("supabase/functions/friend/index.ts");

// Off until the switch lists a show, and only on the original account.
assert.match(sql, /friend_tickets_on/); assert.doesNotMatch(sql, /^\s*insert into public\.settings/m); assert.match(sql, /c\.legacy_stripe/);
// Locked down like every other table and function.
assert.match(sql, /alter table public\.friend_tickets enable row level security/); assert.doesNotMatch(sql, /create policy/i);
for (const f of ["friend_tickets_enabled", "friend_ticket_block", "friend_start", "friend_claim", "friend_mail_due", "run_friend_mail"])
  assert.match(sql, new RegExp(`revoke all on function public\\.${f}\\([^)]*\\) from public, anon, authenticated`), f);
// A claim swaps code and token on the same row: never a new or voided ticket, never a different order, price or type.
const claim = sql.slice(sql.indexOf("function public.friend_claim"), sql.indexOf("revoke all on function public.friend_tickets_enabled"));
assert.match(claim, /update public\.tickets set code = c, token = tok, holder_name = btrim\(p_name\), email = em where id = t\.id;/);
assert.equal((claim.match(/update public\.tickets/g) || []).length, 1); assert.doesNotMatch(claim, /insert into public\.tickets|delete from|update public\.ticket_orders/);
assert.match(claim, /from public\.tickets where id = f\.ticket_id for update/);   // what makes a scan and a claim take turns
// Buyers' emails, PDFs, order page and account leave a claimed ticket out.
assert.equal((send.match(/claimedTickets\(\[o\.id\]\)/g) || []).length, 2);
assert.match(read("supabase/functions/tickets/index.ts"), /claimedTickets\(\[o\.id\]\)/);
assert.match(read("supabase/functions/account/index.ts"), /!givenIds\.has\(t\.id\)/);
// The email link is only on tickets after the first, on paid orders, where it's switched on.
assert.match(send, /const extras = o\.status === "paid" && tix\.length > 1 && await friendTicketsOn\(ev\.slug\)/); assert.match(send, /sendUrl: extras && i > 0 \?/);
assert.match(mail, /\$\{t\.sendUrl \? `/);
// The ticket page draws first; the send panel comes after and never shows on guest list or artist passes.
assert.match(page, /if \(k\.status === "valid" && !k\.comp && !k\.artist\) give\(\);/);
// The new token goes only to whoever claimed it, and the timer refuses an empty secret.
assert.equal((fn.match(/token: r\.token/g) || []).length, 1); assert.match(fn, /if \(!secret \|\| !sameSecret/);
assert.doesNotMatch(read(".github/workflows/functions.yml").match(/SAFE: >-\n(.*)/)[1], /\bfriend\b|\btickets\b|\bdoor\b/);

const m = renderInvite({ from: '<b>"Al"', eventName: "T.O.F.T.U.", typeName: "2-Day Pass", nights: "Fri + Sat", url: "https://x/friend.html?k=1", siteUrl: "https://x", contactEmail: "a@b.co", mailingAddress: "1 St" });
assert.ok(!m.html.includes('<b>"Al"')); assert.ok(m.html.includes("https://x/friend.html?k=1") && m.text.includes("https://x/friend.html?k=1"));
for (const s of [m.html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, ""), m.text]) assert.doesNotMatch(s, /—|follow up/i);
console.log("friend tickets ok");
