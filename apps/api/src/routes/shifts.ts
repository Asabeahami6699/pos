import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../lib/supabase.js';
import {
  requireAuth,
  requireRole,
  requireActiveSubscription,
  type AuthenticatedRequest,
} from '../middleware/auth.js';

export const shiftsRouter = Router();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function db(supabase: ReturnType<typeof getSupabaseAdmin>): any {
  return supabase as any;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message: unknown }).message;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return fallback;
}

function isCashMethod(method: string | null | undefined): boolean {
  return String(method || '').toLowerCase() === 'cash';
}

type ShiftTotals = {
  sale_count: number;
  gross_sales: number;
  cash_sales: number;
  non_cash_sales: number;
  refunds: number;
  cash_refunds: number;
  net_sales: number;
  expected_cash: number;
};

async function computeShiftTotals(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  opts: {
    companyId: string;
    branchId: string;
    userId: string;
    openedAt: string;
    closedAt?: string | null;
    openingCash: number;
  },
): Promise<ShiftTotals> {
  const end = opts.closedAt || new Date().toISOString();

  const { data: sales, error: salesError } = await db(supabase)
    .from('sales')
    .select('id, total, payment_method')
    .eq('company_id', opts.companyId)
    .eq('branch_id', opts.branchId)
    .eq('salesperson_id', opts.userId)
    .gte('created_at', opts.openedAt)
    .lte('created_at', end);

  if (salesError) throw salesError;

  const saleRows = (sales ?? []) as Array<{
    id: string;
    total: number;
    payment_method: string;
  }>;

  let gross = 0;
  let cashSales = 0;
  let nonCashSales = 0;
  const saleIds = saleRows.map((s) => s.id);
  const cashSaleIds = new Set<string>();

  for (const sale of saleRows) {
    const total = Number(sale.total) || 0;
    gross += total;
    if (isCashMethod(sale.payment_method)) {
      cashSales += total;
      cashSaleIds.add(sale.id);
    } else {
      nonCashSales += total;
    }
  }

  let refunds = 0;
  let cashRefunds = 0;

  if (saleIds.length > 0) {
    const { data: returns, error: returnsError } = await db(supabase)
      .from('returns')
      .select('sale_id, total_refund, status')
      .eq('company_id', opts.companyId)
      .eq('branch_id', opts.branchId)
      .in('sale_id', saleIds)
      .eq('status', 'completed');

    if (returnsError) throw returnsError;

    for (const ret of (returns ?? []) as Array<{
      sale_id: string;
      total_refund: number;
      status: string;
    }>) {
      const amount = Number(ret.total_refund) || 0;
      refunds += amount;
      if (cashSaleIds.has(ret.sale_id)) cashRefunds += amount;
    }
  }

  const openingCash = Math.max(0, Number(opts.openingCash) || 0);
  const expectedCash = openingCash + cashSales - cashRefunds;

  return {
    sale_count: saleRows.length,
    gross_sales: gross,
    cash_sales: cashSales,
    non_cash_sales: nonCashSales,
    refunds,
    cash_refunds: cashRefunds,
    net_sales: gross - refunds,
    expected_cash: expectedCash,
  };
}

function mapShift(row: Record<string, unknown>) {
  return {
    id: row.id as string,
    company_id: row.company_id as string,
    branch_id: row.branch_id as string,
    user_id: row.user_id as string,
    opened_at: row.opened_at as string,
    opening_cash: Number(row.opening_cash) || 0,
    closed_at: (row.closed_at as string | null) ?? null,
    sale_count: Number(row.sale_count) || 0,
    gross_sales: Number(row.gross_sales) || 0,
    cash_sales: Number(row.cash_sales) || 0,
    non_cash_sales: Number(row.non_cash_sales) || 0,
    refunds: Number(row.refunds) || 0,
    cash_refunds: Number(row.cash_refunds) || 0,
    net_sales: Number(row.net_sales) || 0,
    expected_cash: Number(row.expected_cash) || 0,
    counted_cash:
      row.counted_cash === null || row.counted_cash === undefined
        ? null
        : Number(row.counted_cash),
    variance:
      row.variance === null || row.variance === undefined ? null : Number(row.variance),
    notes: (row.notes as string | null) ?? null,
    users: row.users ?? undefined,
    branches: row.branches ?? undefined,
  };
}

/** Current open shift for this salesperson at a branch (+ live totals) */
shiftsRouter.get(
  '/current',
  requireAuth,
  requireRole('salesperson', 'company_admin'),
  requireActiveSubscription,
  async (req: AuthenticatedRequest, res) => {
    const companyId = req.companyId;
    const userId = req.userId;
    const branchId = typeof req.query.branch_id === 'string' ? req.query.branch_id : '';

    if (!companyId || !userId) {
      return res.status(403).json({ success: false, error: 'Profile required' });
    }
    if (!branchId) {
      return res.status(400).json({ success: false, error: 'branch_id required' });
    }

    try {
      const supabase = getSupabaseAdmin();
      const { data, error } = await db(supabase)
        .from('pos_shifts')
        .select('*')
        .eq('company_id', companyId)
        .eq('branch_id', branchId)
        .eq('user_id', userId)
        .is('closed_at', null)
        .maybeSingle();

      if (error) throw error;
      if (!data) {
        return res.json({ success: true, data: null });
      }

      const totals = await computeShiftTotals(supabase, {
        companyId,
        branchId,
        userId,
        openedAt: data.opened_at,
        openingCash: Number(data.opening_cash) || 0,
      });

      return res.json({
        success: true,
        data: { ...mapShift(data), live: totals },
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: getErrorMessage(error, 'Failed to load shift'),
      });
    }
  },
);

const openSchema = z.object({
  branch_id: z.string().uuid(),
  opening_cash: z.number().min(0).default(0),
});

shiftsRouter.post(
  '/open',
  requireAuth,
  requireRole('salesperson', 'company_admin'),
  requireActiveSubscription,
  async (req: AuthenticatedRequest, res) => {
    const companyId = req.companyId;
    const userId = req.userId;
    if (!companyId || !userId) {
      return res.status(403).json({ success: false, error: 'Profile required' });
    }

    const parsed = openSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: 'Invalid shift open payload' });
    }

    try {
      const supabase = getSupabaseAdmin();
      const { branch_id, opening_cash } = parsed.data;

      const { data: branch, error: branchError } = await db(supabase)
        .from('branches')
        .select('id, company_id')
        .eq('id', branch_id)
        .eq('company_id', companyId)
        .maybeSingle();

      if (branchError) throw branchError;
      if (!branch) {
        return res.status(404).json({ success: false, error: 'Branch not found' });
      }

      const { data: existing } = await db(supabase)
        .from('pos_shifts')
        .select('id')
        .eq('branch_id', branch_id)
        .eq('user_id', userId)
        .is('closed_at', null)
        .maybeSingle();

      if (existing) {
        return res.status(400).json({ success: false, error: 'You already have an open shift' });
      }

      const { data, error } = await db(supabase)
        .from('pos_shifts')
        .insert({
          company_id: companyId,
          branch_id,
          user_id: userId,
          opening_cash,
          expected_cash: opening_cash,
        })
        .select('*')
        .single();

      if (error) throw error;

      return res.json({
        success: true,
        data: {
          ...mapShift(data),
          live: {
            sale_count: 0,
            gross_sales: 0,
            cash_sales: 0,
            non_cash_sales: 0,
            refunds: 0,
            cash_refunds: 0,
            net_sales: 0,
            expected_cash: opening_cash,
          },
        },
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: getErrorMessage(error, 'Failed to open shift'),
      });
    }
  },
);

const closeSchema = z.object({
  counted_cash: z.number().min(0).optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
});

shiftsRouter.post(
  '/:shiftId/close',
  requireAuth,
  requireRole('salesperson', 'company_admin'),
  requireActiveSubscription,
  async (req: AuthenticatedRequest, res) => {
    const companyId = req.companyId;
    const userId = req.userId;
    if (!companyId || !userId) {
      return res.status(403).json({ success: false, error: 'Profile required' });
    }

    const shiftId = String(req.params.shiftId);
    const parsed = closeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: 'Invalid close payload' });
    }

    try {
      const supabase = getSupabaseAdmin();
      const { data: shift, error: fetchError } = await db(supabase)
        .from('pos_shifts')
        .select('*')
        .eq('id', shiftId)
        .eq('company_id', companyId)
        .maybeSingle();

      if (fetchError) throw fetchError;
      if (!shift) {
        return res.status(404).json({ success: false, error: 'Shift not found' });
      }
      if (shift.user_id !== userId && req.userRole !== 'company_admin') {
        return res.status(403).json({ success: false, error: 'Not your shift' });
      }
      if (shift.closed_at) {
        return res.status(400).json({ success: false, error: 'Shift already closed' });
      }

      const closedAt = new Date().toISOString();
      const totals = await computeShiftTotals(supabase, {
        companyId,
        branchId: shift.branch_id,
        userId: shift.user_id,
        openedAt: shift.opened_at,
        closedAt,
        openingCash: Number(shift.opening_cash) || 0,
      });

      const counted =
        parsed.data.counted_cash === undefined || parsed.data.counted_cash === null
          ? null
          : Number(parsed.data.counted_cash);
      const variance = counted === null ? null : counted - totals.expected_cash;

      const { data: updated, error: updateError } = await db(supabase)
        .from('pos_shifts')
        .update({
          closed_at: closedAt,
          sale_count: totals.sale_count,
          gross_sales: totals.gross_sales,
          cash_sales: totals.cash_sales,
          non_cash_sales: totals.non_cash_sales,
          refunds: totals.refunds,
          cash_refunds: totals.cash_refunds,
          net_sales: totals.net_sales,
          expected_cash: totals.expected_cash,
          counted_cash: counted,
          variance,
          notes: parsed.data.notes?.trim() || null,
          updated_at: closedAt,
        })
        .eq('id', shiftId)
        .select('*')
        .single();

      if (updateError) throw updateError;

      return res.json({ success: true, data: mapShift(updated) });
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: getErrorMessage(error, 'Failed to close shift'),
      });
    }
  },
);

/** Admin: list shifts for a day (+ optional branch), with person + branch rollups */
shiftsRouter.get(
  '/',
  requireAuth,
  requireRole('company_admin'),
  requireActiveSubscription,
  async (req: AuthenticatedRequest, res) => {
    const companyId = req.companyId;
    if (!companyId) {
      return res.status(403).json({ success: false, error: 'Company admin required' });
    }

    const date =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : new Date().toISOString().slice(0, 10);
    const branchId =
      typeof req.query.branch_id === 'string' && req.query.branch_id !== 'all'
        ? req.query.branch_id
        : null;

    // Interpret selected calendar day in local server TZ via Date parsing of date-only
    const dayStart = new Date(`${date}T00:00:00`).toISOString();
    const dayEnd = new Date(`${date}T23:59:59.999`).toISOString();

    try {
      const supabase = getSupabaseAdmin();
      let query = db(supabase)
        .from('pos_shifts')
        .select('*, users(id, full_name), branches(id, name)')
        .eq('company_id', companyId)
        .gte('opened_at', dayStart)
        .lte('opened_at', dayEnd)
        .order('opened_at', { ascending: false });

      if (branchId) query = query.eq('branch_id', branchId);

      const { data, error } = await query;
      if (error) throw error;

      const shifts = ((data ?? []) as Record<string, unknown>[]).map(mapShift);

      // Enrich still-open shifts with live totals
      const enriched = await Promise.all(
        shifts.map(async (shift) => {
          if (shift.closed_at) return shift;
          try {
            const live = await computeShiftTotals(supabase, {
              companyId,
              branchId: shift.branch_id,
              userId: shift.user_id,
              openedAt: shift.opened_at,
              openingCash: shift.opening_cash,
            });
            return {
              ...shift,
              sale_count: live.sale_count,
              gross_sales: live.gross_sales,
              cash_sales: live.cash_sales,
              non_cash_sales: live.non_cash_sales,
              refunds: live.refunds,
              cash_refunds: live.cash_refunds,
              net_sales: live.net_sales,
              expected_cash: live.expected_cash,
            };
          } catch {
            return shift;
          }
        }),
      );

      type BranchAgg = {
        branch_id: string;
        branch_name: string;
        shift_count: number;
        open_count: number;
        opening_cash: number;
        gross_sales: number;
        cash_sales: number;
        refunds: number;
        cash_refunds: number;
        net_sales: number;
        expected_cash: number;
        counted_cash: number | null;
        variance: number | null;
      };

      const byBranch = new Map<string, BranchAgg>();
      for (const s of enriched) {
        const branchName =
          s.branches && typeof s.branches === 'object' && 'name' in (s.branches as object)
            ? String((s.branches as { name?: string }).name || 'Branch')
            : 'Branch';
        const agg = byBranch.get(s.branch_id) ?? {
          branch_id: s.branch_id,
          branch_name: branchName,
          shift_count: 0,
          open_count: 0,
          opening_cash: 0,
          gross_sales: 0,
          cash_sales: 0,
          refunds: 0,
          cash_refunds: 0,
          net_sales: 0,
          expected_cash: 0,
          counted_cash: 0,
          variance: 0,
        };
        agg.shift_count += 1;
        if (!s.closed_at) agg.open_count += 1;
        agg.opening_cash += s.opening_cash;
        agg.gross_sales += s.gross_sales;
        agg.cash_sales += s.cash_sales;
        agg.refunds += s.refunds;
        agg.cash_refunds += s.cash_refunds;
        agg.net_sales += s.net_sales;
        agg.expected_cash += s.expected_cash;
        if (s.counted_cash !== null) {
          agg.counted_cash = (agg.counted_cash ?? 0) + s.counted_cash;
        }
        if (s.variance !== null) {
          agg.variance = (agg.variance ?? 0) + s.variance;
        }
        byBranch.set(s.branch_id, agg);
      }

      // If some shifts have no counted_cash, mark branch counted/variance null when none counted
      const branchSummaries = Array.from(byBranch.values()).map((b) => {
        const anyCounted = enriched.some(
          (s) => s.branch_id === b.branch_id && s.counted_cash !== null,
        );
        return {
          ...b,
          counted_cash: anyCounted ? b.counted_cash : null,
          variance: anyCounted ? b.variance : null,
        };
      });

      return res.json({
        success: true,
        data: {
          date,
          shifts: enriched,
          by_branch: branchSummaries,
        },
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: getErrorMessage(error, 'Failed to load shifts'),
      });
    }
  },
);
