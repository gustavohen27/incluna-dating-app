-- Deterministic regression test for the composite (created_at, id) chat-history cursor.
-- All synthetic rows intentionally share the same timestamp, including the page boundary.
do $test$
declare
  v_first_ids bigint[];
  v_second_ids bigint[];
  v_all_ids bigint[];
begin
  with synthetic(id, created_at) as (
    values
      (106::bigint, '2026-12-04 12:00:00+00'::timestamptz),
      (105::bigint, '2026-12-04 12:00:00+00'::timestamptz),
      (104::bigint, '2026-12-04 12:00:00+00'::timestamptz),
      (103::bigint, '2026-12-04 12:00:00+00'::timestamptz),
      (102::bigint, '2026-12-04 12:00:00+00'::timestamptz),
      (101::bigint, '2026-12-04 12:00:00+00'::timestamptz),
      (100::bigint, '2026-12-04 12:00:00+00'::timestamptz)
  ),
  first_page as (
    select * from synthetic order by created_at desc, id desc limit 3
  ),
  cursor_row as (
    select created_at, id
    from first_page
    order by created_at asc, id asc
    limit 1
  ),
  second_page as (
    select s.*
    from synthetic s
    cross join cursor_row c
    where (s.created_at, s.id) < (c.created_at, c.id)
    order by s.created_at desc, s.id desc
  )
  select
    (select array_agg(id order by id desc) from first_page),
    (select array_agg(id order by id desc) from second_page),
    (select array_agg(id order by id desc)
     from (select id from first_page union all select id from second_page) all_pages)
  into v_first_ids, v_second_ids, v_all_ids;

  if cardinality(v_first_ids) <> 3 or cardinality(v_second_ids) <> 4 then
    raise exception 'Unexpected page sizes: first %, second %',
      cardinality(v_first_ids), cardinality(v_second_ids);
  end if;

  if cardinality(v_all_ids) <> 7
     or (select count(distinct value) from unnest(v_all_ids) as value) <> 7
     or v_all_ids <> array[106, 105, 104, 103, 102, 101, 100]::bigint[] then
    raise exception 'Composite cursor lost, duplicated, or reordered tied messages: %', v_all_ids;
  end if;
end;
$test$;
