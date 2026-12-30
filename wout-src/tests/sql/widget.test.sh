#!/usr/bin/env bash
# Runs supabase/schema.sql + widget.sql on a throwaway Postgres with Supabase-like roles, then attacks the rules.
# Usage: tests/sql/widget.test.sh   (needs Postgres 13+; set PGBIN if it is not found)
set -euo pipefail
cd "$(dirname "$0")/../.."
PGBIN=${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1)}
D=$(mktemp -d); cp supabase/schema.sql supabase/widget.sql "$D"; chmod -R a+rX "$D"; mkdir "$D/db"
RUN=(); if [ "$(id -u)" = 0 ]; then chown postgres "$D/db"; RUN=(runuser -u postgres --); fi
trap '"${RUN[@]}" "$PGBIN/pg_ctl" -D "$D/db" -m immediate stop >/dev/null 2>&1; rm -rf "$D"' EXIT
"${RUN[@]}" "$PGBIN/initdb" -D "$D/db" -U postgres -A trust >/dev/null
"${RUN[@]}" "$PGBIN/pg_ctl" -D "$D/db" -w -o "-k $D/db -c listen_addresses=" -l "$D/db/log" start >/dev/null
q() { "${RUN[@]}" "$PGBIN/psql" -h "$D/db" -U postgres -XqAt -v ON_ERROR_STOP=1 "$@"; }
q <<'SQL'
create role anon nologin; create role authenticated nologin;
create schema auth; create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
-- Supabase's defaults give both roles everything on new tables and functions; the script must take that back.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');
SQL
q -f "$D/schema.sql"; q -f "$D/widget.sql"; q -f "$D/widget.sql" 2>/dev/null # safe to re-run
A=00000000-0000-0000-0000-00000000000a; B=00000000-0000-0000-0000-00000000000b
as() { local uid=$1; shift; q -c "set role authenticated" -c "set request.jwt.claim.sub='$uid'" -c "$1" 2>&1; }
anon() { q -c "set role anon" -c "$1" 2>&1; }
fails=0
is() { if [ "$1" = "$2" ]; then echo "ok   $3"; else echo "FAIL $3: got [$1] want [$2]"; fails=$((fails+1)); fi; }
denied() { if [[ "$1" == *"permission denied"* || "$1" == *"row-level security"* || "$1" == *"violates"* ]]; then echo "ok   $2"; else echo "FAIL $2: got [$1]"; fails=$((fails+1)); fi; }

TA=$(as $A "insert into wout_widgets(user_id, summary) values ('$A', '{\"who\":\"a\"}') returning token")
TB=$(as $B "insert into wout_widgets(user_id, summary) values ('$B', '{\"who\":\"b\"}') returning token")
is "${#TA}" 64 "turning on makes a 64-character link"
is "$([ "$TA" != "$TB" ] && echo differ)" differ "each person's link differs"
is "$(anon "select wout_widget('$TA')->'summary'->>'who'")" a "A's link shows A's summary without sign-in"
is "$(anon "select wout_widget('$TB')->'summary'->>'who'")" b "B's link shows B's summary"
is "$(anon "select wout_widget('nope') is null")" t "a wrong link shows nothing"
is "$(anon "select wout_widget('') is null and wout_widget(null) is null and wout_widget('%') is null")" t "empty, null and wildcard links show nothing"
is "$(anon "select string_agg(k, ',' order by k) from jsonb_object_keys(wout_widget('$TA')) k")" look,summary "a link returns only look and summary"
denied "$(anon "select * from wout_widgets")" "signed-out people can't read the table"
denied "$(anon "insert into wout_widgets(user_id, summary) values ('$A','{}')")" "signed-out people can't write"
denied "$(anon "select * from user_state")" "signed-out people still can't read workouts"
is "$(as $A "select count(*) from wout_widgets")" 1 "A sees only their own row"
is "$(as $A "select count(*) from wout_widgets where token='$TB'")" 0 "A can't see B's link"
is "$(as $A "with u as (update wout_widgets set summary='{\"who\":\"x\"}' where user_id='$B' returning 1) select count(*) from u")" 0 "A can't change B's summary"
is "$(as $A "with d as (delete from wout_widgets where user_id='$B' returning 1) select count(*) from d")" 0 "A can't turn B's widget off"
denied "$(as $A "insert into wout_widgets(user_id, summary) values ('$B','{}')")" "A can't create a widget for B"
denied "$(as $A "update wout_widgets set token='short'")" "people can't set their own link text"
denied "$(as $A "update wout_widgets set summary='[]'")" "a summary must be an object"
denied "$(as $A "update wout_widgets set summary=jsonb_build_object('x', repeat('y', 30000))")" "an oversized summary is refused"
as $A "update wout_widgets set look='calendar violet dark', summary='{\"who\":\"a2\"}'" >/dev/null
is "$(anon "select wout_widget('$TA')->>'look'")" "calendar violet dark" "a new look reaches the same link"
as $A "delete from wout_widgets" >/dev/null
is "$(anon "select wout_widget('$TA') is null")" t "turning off kills the link"
T2=$(as $A "insert into wout_widgets(user_id, summary) values ('$A','{}') returning token")
is "$([ "$T2" != "$TA" ] && echo differ)" differ "turning on again makes a new link"
q -c "delete from auth.users where id='$B'"
is "$(anon "select wout_widget('$TB') is null")" t "deleting an account removes its link"
[ $fails = 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }
