// Send to a friend (migration 0068). Everything here fails safe: if the table or the switch isn't there,
// the answer is "nobody", and ticket emails, PDFs and lists come out exactly as they did before.
import { db, setting } from "./db.ts";

// Tickets in these orders that a friend has claimed. The buyer's emails and pages leave them out.
export async function claimedTickets(orderIds: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (let i = 0; i < orderIds.length; i += 200) {
    const { data } = await db.from("friend_tickets").select("ticket_id").in("order_id", orderIds.slice(i, i + 200)).not("claimed_at", "is", null);
    for (const r of data || []) out.add(r.ticket_id);
  }
  return out;
}
export async function friendTicketsOn(slug: string): Promise<boolean> {
  const on = await setting<unknown>("friend_tickets_on", []);
  return Array.isArray(on) && on.includes(slug);
}
