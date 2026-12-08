/**
 * The shape of the demo's built-in database: the same tables and columns the
 * production database has, as far as the app reads or writes them.
 *
 * `columns`   every column, in order — what `select('*')` returns
 * `numeric`   columns stored as numbers (the API returns numbers for these)
 * `defaults`  values a new row gets when the app does not supply them
 * `unique`    column sets that must stay unique (reported as error code 23505)
 * `key`       primary key column (default "id")
 */
export const TABLES = {
  properties: {
    columns: ['id', 'name', 'location', 'color_accent', 'created_at', 'portfolio_name'],
  },
  rooms: {
    columns: ['id', 'property_id', 'room_number', 'bed_capacity', 'rent_per_bed', 'notes', 'created_at', 'is_active'],
    numeric: ['bed_capacity', 'rent_per_bed'],
    defaults: { is_active: true },
    unique: [['property_id', 'room_number']],
  },
  students: {
    columns: [
      'id', 'full_name', 'phone', 'national_id', 'emergency_contact_name', 'emergency_contact_phone', 'room_id',
      'check_in_date', 'check_out_date', 'payment_plan', 'status', 'notes', 'data_flags', 'created_at', 'created_by',
      'updated_at', 'coverage_start', 'coverage_end', 'daily_rate', 'billing_anchor_date', 'next_due_date',
    ],
    numeric: ['daily_rate'],
    defaults: { status: 'ACTIVE', payment_plan: 'Monthly' },
    touch: true,
  },
  payments: {
    columns: [
      'id', 'student_id', 'amount', 'payment_date', 'payment_method', 'receipt_number', 'month_year', 'notes',
      'recorded_by', 'created_at', 'updated_at', 'edited_by', 'coverage_start_date', 'coverage_end_date',
      'days_covered', 'apply_mode', 'settles_payment_id',
    ],
    numeric: ['amount', 'days_covered'],
    defaults: { payment_method: 'Cash' },
    touch: true,
  },
  monthly_obligations: {
    columns: ['id', 'student_id', 'month', 'amount_due', 'amount_paid', 'balance', 'status', 'due_date', 'updated_at'],
    numeric: ['amount_due', 'amount_paid', 'balance'],
    defaults: { amount_paid: 0, status: 'OVERDUE' },
    unique: [['student_id', 'month']],
    touch: true,
    // balance is a generated column in the real database.
    derive: (row) => {
      row.balance = Number(row.amount_due || 0) - Number(row.amount_paid || 0);
    },
  },
  student_transfers: {
    columns: ['id', 'student_id', 'from_room_id', 'to_room_id', 'transfer_date', 'reason', 'performed_by', 'created_at'],
  },
  profiles: {
    columns: ['id', 'email', 'full_name', 'role', 'property_id', 'created_at'],
  },
  settings: {
    columns: ['key', 'value', 'updated_at'],
    key: 'key',
  },
  monthly_snapshots: {
    columns: ['id', 'property_id', 'snapshot_month', 'total_expected', 'total_collected', 'total_outstanding', 'occupancy_rate', 'student_count', 'created_at'],
  },
  report_logs: {
    columns: ['id', 'generated_by', 'report_month', 'report_type', 'created_at'],
  },
};

/** Foreign keys: `from.fk` points at `to.id`. Drives embedded selects. */
export const RELATIONS = [
  { from: 'rooms', fk: 'property_id', to: 'properties' },
  { from: 'students', fk: 'room_id', to: 'rooms' },
  { from: 'payments', fk: 'student_id', to: 'students' },
  { from: 'monthly_obligations', fk: 'student_id', to: 'students' },
  { from: 'student_transfers', fk: 'student_id', to: 'students' },
  { from: 'student_transfers', fk: 'from_room_id', to: 'rooms' },
  { from: 'student_transfers', fk: 'to_room_id', to: 'rooms' },
  { from: 'student_transfers', fk: 'performed_by', to: 'profiles' },
  { from: 'monthly_snapshots', fk: 'property_id', to: 'properties' },
];

/**
 * What the real database does to other rows when a row is deleted.
 * Deleting a room detaches its tenants and erases its transfer history — the
 * reason the app archives rooms instead (see propertyService.removeRoom).
 */
export const ON_DELETE = {
  rooms: [
    { table: 'students', fk: 'room_id', action: 'set-null' },
    { table: 'student_transfers', fk: 'from_room_id', action: 'cascade' },
    { table: 'student_transfers', fk: 'to_room_id', action: 'cascade' },
  ],
  payments: [{ table: 'payments', fk: 'settles_payment_id', action: 'set-null' }],
  students: [
    { table: 'payments', fk: 'student_id', action: 'cascade' },
    { table: 'monthly_obligations', fk: 'student_id', action: 'cascade' },
    { table: 'student_transfers', fk: 'student_id', action: 'cascade' },
  ],
};
