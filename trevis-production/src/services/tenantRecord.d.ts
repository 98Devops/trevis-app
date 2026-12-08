/**
 * Typed contract for tenantRecord.js — the plain model behind the downloadable
 * "Tenant record & statement of account". Pure assembly; engine numbers pass
 * through untouched.
 */
import type { CoverageChain, CoverageBreakdownResult } from "./coverageBreakdown";

export interface ResidenceStay {
  from: string | null;
  to: string | null;
  property: string;
  room: string;
  rent: number | null;
  isCurrent: boolean;
  viaTransfer: boolean;
  reason: string | null;
  performedBy: string | null;
}

export interface TransferInput {
  transferDate: string;
  fromPropertyName?: string | null;
  fromRoomNumber?: string | null;
  toPropertyName?: string | null;
  toRoomNumber?: string | null;
  reason?: string | null;
  performedBy?: string | null;
  performedByName?: string | null;
}

export function buildResidenceTimeline(args: {
  checkIn: string | null;
  checkOut: string | null;
  status: string | null;
  current: { property: string; room: string; rent: number | null };
  transfers: TransferInput[];
}): ResidenceStay[];

export interface TenantRecordPayment {
  id: string | null;
  date: string | null;
  amount: number;
  method: string | null;
  receipt: string | null;
  notes: string | null;
  coverStart: string | null;
  coverEnd: string | null;
  coverDays: number | null;
}

export interface TenantRecord {
  generatedAt: string;
  generatedBy: string | null;
  reference: string;
  tenant: {
    id: string;
    name: string;
    phone: string | null;
    nationalId: string | null;
    status: string;
    checkIn: string | null;
    checkOut: string | null;
    emergencyName: string | null;
    emergencyPhone: string | null;
    notes: string | null;
    recordCreated: string | null;
  };
  residence: { property: string; room: string; rent: number | null; stays: ResidenceStay[] };
  transfers: Array<{ date: string | null; from: string; to: string; reason: string | null; performedBy: string | null }>;
  coverage: {
    displayStatus: string | null;
    paidUntil: string | null;
    daysRemaining: number | null;
    daysOverdue: number | null;
    balanceDue: number;
    noCoverage: boolean;
    totalDaysBought: number;
    coverageEnd: string | null;
    partials: Array<{ rangeLabel: string; rent: number; applied: number; shortfall: number }>;
  };
  chains: CoverageChain[];
  payments: TenantRecordPayment[];
  totals: { count: number; amount: number; firstPayment: string | null; lastPayment: string | null };
}

export function buildTenantRecord(args: {
  student: Record<string, unknown> | null;
  property: { name: string } | null;
  room: { no: string; rent: number } | null;
  payHistory: Array<{
    id?: string;
    date: string;
    amount: number | string;
    method?: string | null;
    receipt?: string | null;
    notes?: string | null;
    coverStart?: string | null;
    coverEnd?: string | null;
    coverDays?: number | null;
  }>;
  transfers: TransferInput[];
  coverageRow: Record<string, unknown> | null;
  breakdown: CoverageBreakdownResult | null;
  generatedBy?: string | null;
  now?: Date;
}): TenantRecord;
