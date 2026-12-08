/**
 * Tenant record model — assembles ONE student's complete history into a plain
 * data object for the downloadable "Tenant record & statement of account".
 *
 * PURE: no fetching, no formatting, no money math of its own. Coverage numbers
 * come in from the engine (balanceOwed row + buildCoverageBreakdown) and are
 * passed through untouched, so the document can never disagree with the drawer.
 *
 * The one thing this module derives is the RESIDENCE TIMELINE: where the tenant
 * has lived, from check-in through every recorded transfer to check-out (or
 * "present"). That is the proof-of-stay record Trevis asked for.
 *
 * @module tenantRecord
 */

const day = (v) => (v ? String(v).slice(0, 10) : null);

/**
 * Build the list of stays from check-in, the transfer audit trail and check-out.
 *
 * Rules:
 *  - Transfers are walked in ascending transfer_date order.
 *  - Stay 0 is the room the FIRST transfer left (from_room), from check-in to that
 *    transfer date. With no transfers, stay 0 is the current room.
 *  - Stay k (k>0) is transfer[k-1].to_room, from that transfer date to the next
 *    transfer date.
 *  - The last stay ends at check-out when the tenant is VACATED, otherwise it is
 *    open (to = null → "present").
 *  - A transfer whose to_room disagrees with the current room is still recorded
 *    as the trail says; the current room is only used when there are no transfers.
 *
 * @param {object} args
 * @param {string|null} args.checkIn        yyyy-mm-dd
 * @param {string|null} args.checkOut       yyyy-mm-dd
 * @param {string|null} args.status         ACTIVE | VACATED | SUSPENDED
 * @param {{property:string, room:string, rent:number|null}} args.current
 * @param {Array<{transferDate:string, fromPropertyName?:string, fromRoomNumber?:string, toPropertyName?:string, toRoomNumber?:string, reason?:string|null, performedByName?:string|null, performedBy?:string|null}>} args.transfers
 * @returns {Array<{from:string|null, to:string|null, property:string, room:string, rent:number|null, isCurrent:boolean, viaTransfer:boolean, reason:string|null, performedBy:string|null}>}
 */
export function buildResidenceTimeline({ checkIn, checkOut, status, current, transfers }) {
  const vacated = String(status || '').toUpperCase() === 'VACATED';
  const end = vacated ? day(checkOut) : null;
  const sorted = [...(transfers || [])]
    .filter((t) => t && t.transferDate)
    .sort((a, b) => String(a.transferDate).localeCompare(String(b.transferDate)));

  if (sorted.length === 0) {
    return [{
      from: day(checkIn),
      to: end,
      property: current?.property ?? '—',
      room: current?.room ?? '—',
      rent: current?.rent ?? null,
      isCurrent: !vacated,
      viaTransfer: false,
      reason: null,
      performedBy: null,
    }];
  }

  const stays = [];
  const first = sorted[0];
  stays.push({
    from: day(checkIn),
    to: day(first.transferDate),
    property: first.fromPropertyName ?? '—',
    room: first.fromRoomNumber ?? '—',
    rent: null,
    isCurrent: false,
    viaTransfer: false,
    reason: null,
    performedBy: null,
  });

  sorted.forEach((t, i) => {
    const next = sorted[i + 1];
    const isLast = !next;
    stays.push({
      from: day(t.transferDate),
      to: isLast ? end : day(next.transferDate),
      property: t.toPropertyName ?? '—',
      room: t.toRoomNumber ?? '—',
      // Only the current stay has a known rent (the room's rent today). Past
      // rooms' historical rent is not stored on the transfer row.
      rent: isLast && !vacated ? (current?.rent ?? null) : null,
      isCurrent: isLast && !vacated,
      viaTransfer: true,
      reason: t.reason ?? null,
      performedBy: t.performedByName ?? t.performedBy ?? null,
    });
  });

  return stays;
}

/**
 * Assemble the full record. Everything is passed in; nothing is fetched.
 *
 * @param {object} args
 * @param {object} args.student     Raw students row (full_name, phone, national_id, status,
 *                                  check_in_date, check_out_date, emergency_contact_*, notes, created_at)
 * @param {{name:string}} args.property
 * @param {{no:string, rent:number}} args.room
 * @param {Array<{id?:string, date:string, amount:number|string, method?:string|null, receipt?:string|null, notes?:string|null, coverStart?:string|null, coverEnd?:string|null, coverDays?:number|null}>} args.payHistory
 * @param {Array} args.transfers    getTransferHistory() rows
 * @param {object|null} args.coverageRow   useTenantCoverageRow() row (engine)
 * @param {object|null} args.breakdown     buildCoverageBreakdown() result (engine)
 * @param {string|null} [args.generatedBy]
 * @param {Date} [args.now]
 */
export function buildTenantRecord({
  student, property, room, payHistory, transfers, coverageRow, breakdown, generatedBy = null, now = new Date(),
}) {
  const payments = [...(payHistory || [])]
    .filter((p) => p && p.date)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id ?? '').localeCompare(String(b.id ?? '')))
    .map((p) => ({
      id: p.id ?? null,
      date: day(p.date),
      amount: Number(p.amount || 0),
      method: p.method ?? null,
      receipt: p.receipt ?? null,
      notes: p.notes ?? null,
      coverStart: day(p.coverStart),
      coverEnd: day(p.coverEnd),
      coverDays: p.coverDays ?? null,
    }));

  const totalPaid = Math.round(payments.reduce((s, p) => s + p.amount, 0) * 100) / 100;

  const stays = buildResidenceTimeline({
    checkIn: student?.check_in_date ?? null,
    checkOut: student?.check_out_date ?? null,
    status: student?.status ?? null,
    current: { property: property?.name ?? '—', room: room?.no ?? '—', rent: room?.rent ?? null },
    transfers,
  });

  const transferRows = [...(transfers || [])]
    .filter((t) => t && t.transferDate)
    .sort((a, b) => String(a.transferDate).localeCompare(String(b.transferDate)))
    .map((t) => ({
      date: day(t.transferDate),
      from: `${t.fromPropertyName ?? '—'} · ${t.fromRoomNumber ?? '—'}`,
      to: `${t.toPropertyName ?? '—'} · ${t.toRoomNumber ?? '—'}`,
      reason: t.reason ?? null,
      performedBy: t.performedByName ?? t.performedBy ?? null,
    }));

  const cycles = Array.isArray(coverageRow?.cycles) ? coverageRow.cycles : [];
  const partials = cycles
    .filter((c) => Number(c.shortfall) > 0)
    .map((c) => ({ rangeLabel: c.rangeLabel, rent: Number(c.rent), applied: Number(c.applied), shortfall: Number(c.shortfall) }));

  const id = String(student?.id ?? '');
  const stamp = now.toISOString().slice(0, 10).replace(/-/g, '');

  return {
    generatedAt: now.toISOString(),
    generatedBy: generatedBy || null,
    reference: `PN-${id.slice(0, 8).toUpperCase() || 'UNKNOWN'}-${stamp}`,
    tenant: {
      id,
      name: student?.full_name ?? '—',
      phone: student?.phone ?? null,
      nationalId: student?.national_id ?? null,
      status: String(student?.status ?? 'ACTIVE').toUpperCase(),
      checkIn: day(student?.check_in_date),
      checkOut: day(student?.check_out_date),
      emergencyName: student?.emergency_contact_name ?? null,
      emergencyPhone: student?.emergency_contact_phone ?? null,
      notes: student?.notes ?? null,
      recordCreated: student?.created_at ? String(student.created_at) : null,
    },
    residence: {
      property: property?.name ?? '—',
      room: room?.no ?? '—',
      rent: room?.rent ?? null,
      stays,
    },
    transfers: transferRows,
    coverage: {
      displayStatus: coverageRow?.displayStatus ?? null,
      paidUntil: day(coverageRow?.paidUntil),
      daysRemaining: coverageRow?.daysRemaining ?? null,
      daysOverdue: coverageRow?.daysOverdue ?? null,
      balanceDue: Number(coverageRow?.balanceDue ?? 0),
      noCoverage: !!coverageRow?.noCoverage,
      totalDaysBought: breakdown?.totalDays ?? 0,
      coverageEnd: day(breakdown?.coverageEnd),
      partials,
    },
    chains: breakdown?.chains ?? [],
    payments,
    totals: {
      count: payments.length,
      amount: totalPaid,
      firstPayment: payments[0]?.date ?? null,
      lastPayment: payments[payments.length - 1]?.date ?? null,
    },
  };
}
