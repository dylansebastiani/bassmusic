// A staff ticket is a free ticket whose list is "Staff" or "Staff: their job" (set by Add staff on the staff page).
// Returns null for every other ticket, "" for staff with no job picked, or the job ("Bar").
export function staffJob(order) {
  if (!order || order.status !== "comp" || order.artist_invite_id) return null;
  const m = /^staff(?::\s*(.+))?$/i.exec(String(order.comp_list || "").trim());
  return m ? (m[1] || "").trim() : null;
}
