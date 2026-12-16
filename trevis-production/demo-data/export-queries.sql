-- Queries that produce demo-data/raw-export-YYYY-MM-DD.txt and its .check.json
-- from the production database. Read-only. They select NO names, phone
-- numbers, ID numbers, notes or receipt numbers: only rooms, rents, dates,
-- statuses and amounts (see the RAW FORMAT at the top of
-- scripts/build_demo_snapshot.mjs).
--
-- "Today" is current_date on the database server (UTC). Run them after 02:00
-- Zimbabwe time, or the export is dated yesterday.
--
-- Payload rows are long: copy each `payload` value out whole, check its length
-- and md5 against the row, and strip the @@ markers. Then write the file as:
--   D=<today>
--   P=…            from query 1 (its ~ characters are the line breaks)
--   R=…
--   S=…
--   T=…
--   B=<chunk 1>;<chunk 2>;<chunk 3>   from query 2, run with c = 1, 2, 3

-- 1. Properties, rooms, tenants, transfers ---------------------------------
with p as (select id, (row_number() over (order by name, id) - 1) as i, color_accent from properties),
r as (select r.id, (row_number() over (order by p.i, length(r.room_number), r.room_number, r.id) - 1) as i, p.i as pi, r.room_number, r.bed_capacity, r.rent_per_bed, r.is_active from rooms r join p on p.id = r.property_id),
s as (select s.*, (row_number() over (order by s.created_at, s.id) - 1) as i from students s),
e as (select date '2020-01-01' as d0, date_trunc('month', current_date)::date as m0),
props as (select string_agg(color_accent, ';' order by i) t from p),
rooms as (select string_agg(concat_ws('|', r.pi, r.room_number, r.bed_capacity, r.rent_per_bed::float8, case when r.is_active is false then 0 else 1 end), ';' order by r.i) t from r),
studs as (select string_agg(concat(
   coalesce(r.i::text,''),'|', left(s.status,1),'|',
   coalesce((s.check_in_date - e.d0)::text,''),'|', coalesce((s.check_out_date - e.d0)::text,''),'|',
   coalesce((s.coverage_start - e.d0)::text,''),'|', coalesce((s.coverage_end - e.d0)::text,''),'|',
   coalesce(s.daily_rate::float8::text,''),'|', coalesce((s.next_due_date - e.d0)::text,''),'|',
   coalesce((s.billing_anchor_date - e.d0)::text,''),'|', coalesce(s.data_flags,''),'|',
   coalesce(mo.amount_due::float8::text,''),'|', coalesce(mo.amount_paid::float8::text,''),'|', coalesce(left(mo.status,2),''),'|',
   (s.created_at::date - e.d0)::text), ';' order by s.i) t
  from s cross join e left join r on r.id = s.room_id left join monthly_obligations mo on mo.student_id = s.id and mo.month = e.m0),
trans as (select string_agg(concat_ws('|', s.i, coalesce(fr.i::text,''), coalesce(tr.i::text,''), (t.transfer_date - e.d0), (t.created_at::date - e.d0)), ';' order by t.created_at, t.id) t
  from student_transfers t cross join e join s on s.id = t.student_id left join r fr on fr.id = t.from_room_id left join r tr on tr.id = t.to_room_id),
body as (select concat('P=', props.t, E'\n', 'R=', rooms.t, E'\n', 'S=', studs.t, E'\n', 'T=', trans.t) b from props, rooms, studs, trans)
select current_date as today, md5(b) as md5, length(b) as len, concat('@@', 'A1<', replace(b, E'\n', '~'), '>A1', '@@') as payload from body;

-- 2. Payments, in three chunks: run once each with c = 1, 2 and 3 ------------
--    (the chunk edges, 60 and 130, only keep each result a manageable size;
--    if a chunk comes back too long, add another edge)
with s as (select s.id, (row_number() over (order by s.created_at, s.id) - 1) as i from students s),
e as (select date '2020-01-01' as d0),
pp as (select p.*, s.i as si, (row_number() over (order by s.i, p.payment_date, p.created_at, p.id) - 1) as gi from payments p join s on s.id = p.student_id),
ln as (select pp.si, pp.gi, rtrim(concat(
   pp.amount::float8, ',', (pp.payment_date - e.d0), ',',
   case pp.payment_method when 'Cash' then '' when 'EcoCash' then 'E' when 'Bank Transfer' then 'B' else '?' end, ',',
   coalesce((pp.coverage_start_date - e.d0)::text,''), ',', coalesce((pp.coverage_end_date - e.d0)::text,''), ',', coalesce(pp.days_covered::text,''), ',',
   coalesce(left(pp.apply_mode,1),''), ',', coalesce(st.gi::text,'')), ',') as t
  from pp cross join e left join pp st on st.id = pp.settles_payment_id),
per as (select si, concat(si, ':', string_agg(t, '/' order by gi)) as t from ln group by si),
chunks as (select case when si < 60 then 1 when si < 130 then 2 else 3 end as c, string_agg(t, ';' order by si) as b from per group by 1)
select c, md5(b) as md5, length(b) as len, concat('@@', 'B', c, '<', b, '>B', c, '@@') as payload from chunks where c = 1;

-- 3. The database's own totals, for raw-export-YYYY-MM-DD.check.json ----------
--    (npm run demo:data refuses the export if the built data disagrees)
select json_build_object(
  'properties', (select count(*) from properties),
  'rooms', (select count(*) from rooms),
  'students', (select count(*) from students),
  'active', (select count(*) from students where status = 'ACTIVE'),
  'vacated', (select count(*) from students where status = 'VACATED'),
  'roomless', (select count(*) from students where room_id is null),
  'payments', (select count(*) from payments),
  'received', (select sum(amount) from payments),
  'transfers', (select count(*) from student_transfers),
  'obligations', (select json_build_object(
      'OVERDUE', count(*) filter (where o.status = 'OVERDUE'),
      'PARTIAL', count(*) filter (where o.status = 'PARTIAL'),
      'PAID', count(*) filter (where o.status = 'PAID'))
    from monthly_obligations o where o.month = date_trunc('month', current_date)::date),
  'beds', (select sum(bed_capacity) from rooms where is_active is not false),
  'expectedRent', (select sum(r.rent_per_bed) from students s join rooms r on r.id = s.room_id where s.status = 'ACTIVE'),
  'coverage', (select json_build_object(
      'overdue', count(*) filter (where coverage_end < current_date),
      'endsToday', count(*) filter (where coverage_end = current_date),
      'endsWithin7', count(*) filter (where coverage_end > current_date and coverage_end <= current_date + 7),
      'endsLater', count(*) filter (where coverage_end > current_date + 7))
    from students where status = 'ACTIVE'),
  'byMonth', (select json_object_agg(m, json_build_object('payments', n, 'received', t))
    from (select to_char(payment_date, 'YYYY-MM') m, count(*) n, sum(amount) t
          from payments where payment_date >= date_trunc('month', current_date) - interval '11 months'
          group by 1) x)
) as check_totals;
