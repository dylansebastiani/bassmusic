-- T.O.F.T.U.: 2-Day Passes sell from the same 150 spots a night as the one-night tickets, with no limit of their own.
-- The 150 per night (ticket_nights.capacity, 0041) and the rule that enforces it (capped_quote + ticket_hold, 0042) don't change.
--   * max_qty was the separate 40 pass limit. Null = only the nights' own spots limit it.
--   * The pass's own ladder doesn't set its price (linked_discount_cents does), but staff pages and the recap add up its
--     quantities as "out of N". The last step grows so that reads 150. Prices and step names stay as they are.
-- Safe to run twice. To go back: set max_qty to 40 and the last step's qty to 20.
update public.ticket_types t
   set max_qty = null,
       tiers = jsonb_set(t.tiers, array[(jsonb_array_length(t.tiers) - 1)::text, 'qty'],
         to_jsonb((t.tiers->-1->>'qty')::int + 150 - (select sum((x->>'qty')::int) from jsonb_array_elements(t.tiers) x)::int))
  from public.events e
 where e.id = t.event_id and e.slug = 'underground' and t.slug = 'pass' and t.linked_discount_cents is not null
   and jsonb_array_length(t.tiers) > 0;
