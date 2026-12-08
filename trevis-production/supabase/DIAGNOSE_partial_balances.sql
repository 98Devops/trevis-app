-- ============================================================================
-- READ-ONLY DIAGNOSTIC — Partial balance data integrity
-- ============================================================================
-- Purpose: ground the partial-balance model in the REAL data before/after the
-- grounded-model change. Nothing here writes — safe to run in Supabase SQL editor.
--
-- What we're checking:
--   1. Every payment vs the student's CURRENT room rent (who actually paid short).
--   2. Students whose payment amounts don't match current rent (rent changes /
--      multi-month payments) — the cases the old rolling model mis-handled.
--   3. The grounded partial per student (Σ of short payments) — the number the
--      app should now show, traceable to the rows in check #1.
-- ============================================================================

-- 1) Per-payment truth: is THIS payment short of a full month's rent?
--    (This is exactly what the app's grounded model keys off.)
select
  s.full_name,
  pr.name              as property,
  rm.room_number,
  rm.rent_per_bed      as current_rent,
  p.payment_date,
  p.amount,
  p.coverage_start_date,
  p.coverage_end_date,
  p.days_covered,
  p.month_year,
  case
    when p.amount >= rm.rent_per_bed then 'FULL'
    else 'SHORT'
  end                  as month_status,
  greatest(rm.rent_per_bed - p.amount, 0) as shortfall
from payments p
join students s   on s.id = p.student_id
join rooms rm     on rm.id = s.room_id
join properties pr on pr.id = rm.property_id
where s.status = 'ACTIVE'
order by s.full_name, p.coverage_start_date nulls last, p.payment_date;

-- 2) Rent-change / odd-amount detector: payments whose amount is neither a full
--    month (>= rent) nor a clean partial you'd expect — surfaces the historical
--    data (old rent) that made the rolling model invent fake balances.
select
  s.full_name,
  rm.rent_per_bed as current_rent,
  count(*)                                   as payments,
  count(*) filter (where p.amount > rm.rent_per_bed)  as over_rent_payments,
  count(*) filter (where p.amount = rm.rent_per_bed)  as exact_rent_payments,
  count(*) filter (where p.amount < rm.rent_per_bed)  as short_payments,
  min(p.amount) as min_amount,
  max(p.amount) as max_amount
from payments p
join students s on s.id = p.student_id
join rooms rm   on rm.id = s.room_id
where s.status = 'ACTIVE'
group by s.full_name, rm.rent_per_bed
having count(*) filter (where p.amount <> rm.rent_per_bed) > 0
order by short_payments desc, s.full_name;

-- 3) Grounded partial per student = Σ shortfall of SHORT payments only.
--    This is the number the Finance "Partial balances" list should total to.
--    (Compare against the app after the change — they must match to the cent.)
select
  s.full_name,
  pr.name as property,
  rm.room_number,
  rm.rent_per_bed as rent,
  sum(greatest(rm.rent_per_bed - p.amount, 0)) filter (where p.amount < rm.rent_per_bed) as grounded_balance,
  count(*) filter (where p.amount < rm.rent_per_bed) as short_months
from payments p
join students s   on s.id = p.student_id
join rooms rm     on rm.id = s.room_id
join properties pr on pr.id = rm.property_id
where s.status = 'ACTIVE'
group by s.full_name, pr.name, rm.room_number, rm.rent_per_bed
having sum(greatest(rm.rent_per_bed - p.amount, 0)) filter (where p.amount < rm.rent_per_bed) > 0
order by grounded_balance desc;

-- 4) Sanity: the CURRENT stored monthly_obligations (the deprecated source) so we
--    can eyeball how far its balances drifted from the grounded truth in #3.
select
  s.full_name,
  mo.month,
  mo.amount_due,
  mo.amount_paid,
  mo.balance,
  mo.status
from monthly_obligations mo
join students s on s.id = mo.student_id
where s.status = 'ACTIVE' and mo.balance > 0
order by s.full_name, mo.month;
