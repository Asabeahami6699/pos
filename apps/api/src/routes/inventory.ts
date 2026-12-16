import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../lib/supabase.js';
import {
  requireAuth,
  requireRole,
  requireActiveSubscription,
  type AuthenticatedRequest,
} from '../middleware/auth.js';

export const inventoryRouter = Router();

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

const transferSchema = z.object({
  from_branch_id: z.string().uuid(),
  to_branch_id: z.string().uuid(),
  product_id: z.string().uuid(),
  quantity: z.number().positive(),
  notes: z.string().max(300).optional(),
});

inventoryRouter.post(
  '/transfer',
  requireAuth,
  requireRole('company_admin'),
  requireActiveSubscription,
  async (req: AuthenticatedRequest, res) => {
    const companyId = req.companyId;
    const userId = req.userId;
    if (!companyId || !userId) {
      return res.status(403).json({ success: false, error: 'Company admin required' });
    }

    const parsed = transferSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: 'Invalid transfer payload' });
    }

    const { from_branch_id, to_branch_id, product_id, quantity, notes } = parsed.data;
    if (from_branch_id === to_branch_id) {
      return res.status(400).json({ success: false, error: 'Choose a different destination branch' });
    }

    const supabase = getSupabaseAdmin();
    try {
      const { data: branches, error: branchError } = await db(supabase)
        .from('branches')
        .select('id')
        .eq('company_id', companyId)
        .in('id', [from_branch_id, to_branch_id]);
      if (branchError) throw branchError;
      if ((branches ?? []).length !== 2) {
        return res.status(400).json({ success: false, error: 'Invalid branches' });
      }

      const { data: source, error: sourceError } = await db(supabase)
        .from('branch_inventory')
        .select('quantity, retail_quantity, wholesale_quantity')
        .eq('branch_id', from_branch_id)
        .eq('product_id', product_id)
        .maybeSingle();
      if (sourceError) throw sourceError;

      const available = Number(source?.quantity) || 0;
      if (available < quantity) {
        return res.status(409).json({
          success: false,
          error: `Insufficient stock (have ${available})`,
        });
      }

      const qty = Number(quantity);
      // Decrement source
      const { error: decError } = await db(supabase).rpc('update_branch_inventory', {
        p_branch_id: from_branch_id,
        p_product_id: product_id,
        p_quantity_change: -Math.trunc(qty),
        p_retail_change: source?.retail_quantity != null ? -Math.trunc(qty) : 0,
        p_wholesale_change: 0,
      });
      if (decError) throw decError;

      const { error: incError } = await db(supabase).rpc('update_branch_inventory', {
        p_branch_id: to_branch_id,
        p_product_id: product_id,
        p_quantity_change: Math.trunc(qty),
        p_retail_change: Math.trunc(qty),
        p_wholesale_change: 0,
      });
      if (incError) throw incError;

      const { data: transfer, error: insertError } = await db(supabase)
        .from('stock_transfers')
        .insert({
          company_id: companyId,
          from_branch_id,
          to_branch_id,
          product_id,
          quantity: qty,
          notes: notes?.trim() || null,
          created_by: userId,
        })
        .select('id')
        .single();
      if (insertError) throw insertError;

      return res.json({ success: true, data: { id: transfer.id } });
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: getErrorMessage(error, 'Transfer failed'),
      });
    }
  },
);

const stocktakeCreateSchema = z.object({
  branch_id: z.string().uuid(),
  notes: z.string().max(500).optional(),
});

inventoryRouter.post(
  '/stocktakes',
  requireAuth,
  requireRole('company_admin'),
  requireActiveSubscription,
  async (req: AuthenticatedRequest, res) => {
    const companyId = req.companyId;
    const userId = req.userId;
    if (!companyId || !userId) {
      return res.status(403).json({ success: false, error: 'Company admin required' });
    }

    const parsed = stocktakeCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: 'Invalid stocktake payload' });
    }

    const supabase = getSupabaseAdmin();
    try {
      const { data: branch } = await db(supabase)
        .from('branches')
        .select('id')
        .eq('id', parsed.data.branch_id)
        .eq('company_id', companyId)
        .maybeSingle();
      if (!branch) {
        return res.status(404).json({ success: false, error: 'Branch not found' });
      }

      const { data: stocktake, error } = await db(supabase)
        .from('stocktakes')
        .insert({
          company_id: companyId,
          branch_id: parsed.data.branch_id,
          notes: parsed.data.notes?.trim() || null,
          created_by: userId,
          status: 'draft',
        })
        .select('id')
        .single();
      if (error) throw error;

      const { data: inv } = await db(supabase)
        .from('branch_inventory')
        .select('product_id, quantity')
        .eq('branch_id', parsed.data.branch_id);

      const lines = ((inv ?? []) as Array<{ product_id: string; quantity: number }>).map((row) => ({
        stocktake_id: stocktake.id,
        product_id: row.product_id,
        system_qty: Number(row.quantity) || 0,
        counted_qty: null,
        variance: null,
      }));

      if (lines.length) {
        const { error: lineError } = await db(supabase).from('stocktake_lines').insert(lines);
        if (lineError) throw lineError;
      }

      return res.json({ success: true, data: { id: stocktake.id } });
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: getErrorMessage(error, 'Failed to create stocktake'),
      });
    }
  },
);

inventoryRouter.get(
  '/stocktakes/:id',
  requireAuth,
  requireRole('company_admin'),
  requireActiveSubscription,
  async (req: AuthenticatedRequest, res) => {
    const companyId = req.companyId;
    if (!companyId) {
      return res.status(403).json({ success: false, error: 'Company admin required' });
    }
    const id = String(req.params.id);
    const supabase = getSupabaseAdmin();
    try {
      const { data: stocktake, error } = await db(supabase)
        .from('stocktakes')
        .select('id, status, branch_id, notes')
        .eq('id', id)
        .eq('company_id', companyId)
        .maybeSingle();
      if (error) throw error;
      if (!stocktake) {
        return res.status(404).json({ success: false, error: 'Not found' });
      }

      const { data: lines } = await db(supabase)
        .from('stocktake_lines')
        .select('product_id, system_qty, counted_qty, variance, products(name)')
        .eq('stocktake_id', id);

      return res.json({
        success: true,
        data: {
          ...stocktake,
          lines: ((lines ?? []) as Array<Record<string, unknown>>).map((l) => ({
            product_id: l.product_id,
            system_qty: Number(l.system_qty) || 0,
            counted_qty: l.counted_qty == null ? null : Number(l.counted_qty),
            variance: l.variance == null ? null : Number(l.variance),
            product_name:
              l.products && typeof l.products === 'object' && 'name' in (l.products as object)
                ? String((l.products as { name?: string }).name || '')
                : '',
          })),
        },
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: getErrorMessage(error, 'Failed to load stocktake'),
      });
    }
  },
);

inventoryRouter.put(
  '/stocktakes/:id/counts',
  requireAuth,
  requireRole('company_admin'),
  requireActiveSubscription,
  async (req: AuthenticatedRequest, res) => {
    const companyId = req.companyId;
    if (!companyId) {
      return res.status(403).json({ success: false, error: 'Company admin required' });
    }
    const id = String(req.params.id);
    const body = z
      .object({
        lines: z.array(
          z.object({
            product_id: z.string().uuid(),
            counted_qty: z.number().nonnegative(),
          }),
        ),
      })
      .safeParse(req.body);
    if (!body.success) {
      return res.status(400).json({ success: false, error: 'Invalid counts' });
    }

    const supabase = getSupabaseAdmin();
    try {
      const { data: stocktake } = await db(supabase)
        .from('stocktakes')
        .select('id, status')
        .eq('id', id)
        .eq('company_id', companyId)
        .maybeSingle();
      if (!stocktake || stocktake.status !== 'draft') {
        return res.status(400).json({ success: false, error: 'Stocktake not editable' });
      }

      for (const line of body.data.lines) {
        const { data: existing } = await db(supabase)
          .from('stocktake_lines')
          .select('system_qty')
          .eq('stocktake_id', id)
          .eq('product_id', line.product_id)
          .maybeSingle();
        const systemQty = Number(existing?.system_qty) || 0;
        const variance = line.counted_qty - systemQty;
        await db(supabase)
          .from('stocktake_lines')
          .update({ counted_qty: line.counted_qty, variance })
          .eq('stocktake_id', id)
          .eq('product_id', line.product_id);
      }

      return res.json({ success: true });
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: getErrorMessage(error, 'Failed to save counts'),
      });
    }
  },
);

inventoryRouter.post(
  '/stocktakes/:id/approve',
  requireAuth,
  requireRole('company_admin'),
  requireActiveSubscription,
  async (req: AuthenticatedRequest, res) => {
    const companyId = req.companyId;
    const userId = req.userId;
    if (!companyId || !userId) {
      return res.status(403).json({ success: false, error: 'Company admin required' });
    }
    const id = String(req.params.id);
    const supabase = getSupabaseAdmin();
    try {
      const { data: stocktake } = await db(supabase)
        .from('stocktakes')
        .select('id, status, branch_id')
        .eq('id', id)
        .eq('company_id', companyId)
        .maybeSingle();
      if (!stocktake || stocktake.status !== 'draft') {
        return res.status(400).json({ success: false, error: 'Stocktake not approvable' });
      }

      const { data: lines } = await db(supabase)
        .from('stocktake_lines')
        .select('product_id, system_qty, counted_qty, variance')
        .eq('stocktake_id', id);

      for (const line of (lines ?? []) as Array<{
        product_id: string;
        system_qty: number;
        counted_qty: number | null;
        variance: number | null;
      }>) {
        if (line.counted_qty == null) continue;
        const delta = Number(line.counted_qty) - Number(line.system_qty);
        if (delta === 0) continue;
        const { error: adjError } = await db(supabase).rpc('update_branch_inventory', {
          p_branch_id: stocktake.branch_id,
          p_product_id: line.product_id,
          p_quantity_change: Math.trunc(delta),
          p_retail_change: Math.trunc(delta),
          p_wholesale_change: 0,
        });
        if (adjError) throw adjError;
      }

      await db(supabase)
        .from('stocktakes')
        .update({
          status: 'approved',
          approved_by: userId,
          approved_at: new Date().toISOString(),
        })
        .eq('id', id);

      return res.json({ success: true });
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: getErrorMessage(error, 'Failed to approve stocktake'),
      });
    }
  },
);
