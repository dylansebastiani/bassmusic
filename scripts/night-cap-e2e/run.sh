#!/usr/bin/env bash
# T.O.F.T.U. sells exactly 150 tickets a night, 2-Day Passes included, even when buyers race for the last spot.
# Runs the real SQL (0010 tables, 0042 pricing and hold, 0068 pass limit) in a throwaway local Postgres. Never touches Supabase.
# Needs Postgres 16 installed: bash scripts/night-cap-e2e/run.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; BIN="${PGBIN:-/usr/lib/postgresql/16/bin}"; W="$(mktemp -d)"
AS=(); [ "$(id -u)" = 0 ] && { chown postgres "$W"; AS=(runuser -u postgres --); }
trap '"${AS[@]}" "$BIN/pg_ctl" -D "$W/d" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$W"' EXIT
"${AS[@]}" "$BIN/initdb" -D "$W/d" -U postgres -A trust >/dev/null
"${AS[@]}" "$BIN/pg_ctl" -D "$W/d" -o "-k $W -c listen_addresses='' -c max_connections=120 -c fsync=off" -l "$W/log" -w start >/dev/null
P=(psql -h "$W" -U postgres -X -q -v ON_ERROR_STOP=1); q() { "${P[@]}" -Atc "$1"; }
is() { [ "$2" = "$3" ] || { echo "FAIL $1: got '$2', wanted '$3'"; exit 1; }; echo "ok   $1: $2"; }

"${P[@]}" >/dev/null 2>&1 <<'S'
create role anon; create role authenticated; create role service_role;
create schema extensions; create extension pgcrypto schema extensions; create extension citext;
create table events (id uuid primary key default gen_random_uuid(), slug text unique, name text);
create table subscribers (id uuid primary key default gen_random_uuid());
S
"${P[@]}" -f "$ROOT/supabase/migrations/0010_tickets.sql" >"$W/0010.log" 2>&1 || { tail -5 "$W/0010.log"; exit 1; }
q "insert into events (slug,name) values ('underground','T') on conflict do nothing;
   update events set sales_open=true, max_per_order=8 where slug='underground'"
q "insert into ticket_nights (event_id,slug,label,sort) select id,s,s,1 from events, unnest(array['fri','sat']) s on conflict do nothing"
"${P[@]}" -f "$ROOT/supabase/migrations/0041_night_capacity.sql" -f "$ROOT/supabase/migrations/0042_night_cap_pricing.sql" 2>/dev/null
# Same shape as the live show. Prices here are made up: only the counts matter.
q "delete from ticket_types;
   insert into ticket_types (event_id,slug,name,night_ids,tiers,on_sale) select e.id,n.slug,n.slug,array[n.id],
     '[{\"name\":\"A\",\"qty\":30,\"price_cents\":1000},{\"name\":\"B\",\"qty\":50,\"price_cents\":1100},{\"name\":\"C\",\"qty\":50,\"price_cents\":1200},{\"name\":\"D\",\"qty\":20,\"price_cents\":1300}]',true
     from events e join ticket_nights n on n.event_id=e.id;
   insert into ticket_types (event_id,slug,name,night_ids,tiers,on_sale,linked_discount_cents,max_qty) select e.id,'pass','2-Day Pass',(select array_agg(id) from ticket_nights),
     '[{\"name\":\"Early pass\",\"qty\":20,\"price_cents\":1800},{\"name\":\"2-Day Pass\",\"qty\":20,\"price_cents\":1900}]',true,100,40 from events e;
   create function buy(p text, n int, pay text default 'paid') returns text language plpgsql as \$\$ declare o uuid; begin
     o := ticket_hold((select id from events), jsonb_build_array(jsonb_build_object('type_id',(select id from ticket_types where slug=p),'qty',n)),'a@b.c','x',null,null);
     if pay = 'hold' then return 'held'; end if; perform ticket_issue(o,pay); return 'ok'; exception when raise_exception then return sqlerrm; end \$\$;
   create function fill() returns text language sql as \$\$ select string_agg(night_fill(id)::text,'/' order by slug) from ticket_nights \$\$;
   create function pass_left() returns text language sql as \$\$ select capped_quote(id)->>'left' from ticket_types where slug='pass' \$\$"
reset() { q "delete from ticket_orders"; }
sell() { local i; for ((i=0;i<$2;i++)); do echo "select buy('$1',1);"; done | "${P[@]}" -At >/dev/null; }

sell pass 40; is "before the change, pass 41 is refused" "$(q "select buy('pass',1)")" "2-Day Pass only has 0 left."
"${P[@]}" -f "$ROOT/supabase/migrations/0068_toftu_pass_shared_pool.sql"; "${P[@]}" -f "$ROOT/supabase/migrations/0068_toftu_pass_shared_pool.sql"
is "pass steps add up to 150 (run twice)" "$(q "select sum((x->>'qty')::int) from ticket_types, jsonb_array_elements(tiers) x where slug='pass'")" 150
is "after the change, pass 41 sells" "$(q "select buy('pass',1)")" ok
is "passes left follows the nights" "$(q "select pass_left()")" 109

reset; sell pass 150; is "150 passes fill both nights" "$(q "select fill()")" 150/150
is "then no pass" "$(q "select buy('pass',1)")" "2-Day Pass only has 0 left."; is "and no Friday" "$(q "select buy('fri',1)")" "fri only has 0 left."
q "update tickets set status='void' where id=(select id from tickets limit 1)"
is "a refunded pass opens one spot on both nights" "$(q "select fill()")" 149/149
q "update tickets set is_comp=true where id=(select id from tickets where status='valid' limit 1)"
is "a free ticket takes no spot" "$(q "select fill()")" 148/148

reset; sell fri 150; is "Friday sold out, Saturday still open" "$(q "select fill()||' '||buy('pass',1)||' '||buy('sat',1)")" "150/0 2-Day Pass only has 0 left. ok"

race() { # name, two tickets fighting for the last spot, 20 rounds
  local r w=0; for r in $(seq 20); do
    (q "select buy('$2',1,'hold')" >"$W/a") & (q "select buy('$3',1,'hold')" >"$W/b") & wait %1 %2 2>/dev/null || wait
    [ "$(cat "$W/a" "$W/b" | grep -c '^held$')" = 1 ] && [ "$(q "select greatest(night_fill((select id from ticket_nights where slug='fri')),night_fill((select id from ticket_nights where slug='sat')))")" = 150 ] && w=$((w+1))
    q "delete from ticket_orders where status='pending'"; done
  is "$1, exactly one winner (rounds of 20)" "$w" 20; }
reset; sell pass 149
race "two passes for the last spot" pass pass
race "a pass against a Friday" pass fri
race "a pass against a Saturday" pass sat

reset; seq 40 | xargs -P 40 -I{} sh -c 'for t in pass fri sat pass fri sat pass fri sat fri sat; do echo "select buy('"'"'$t'"'"',(1+random())::int);"; done | psql -h "$0" -U postgres -X -q -At >/dev/null' "$W"
for t in fri sat; do sell $t 20; done
is "40 buyers at once, mixed orders, end full and never over" "$(q "select fill()")" 150/150
if [ -n "${PRINT_MD5:-}" ]; then q "select proname||' '||md5(prosrc) from pg_proc where proname in ('ticket_hold','capped_quote','night_fill','tier_at','night_day_type','ticket_type_taken') order by 1"; fi
echo "Night cap holds."
