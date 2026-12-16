import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { requireAuth, requireRole, requireActiveSubscription, type AuthenticatedRequest } from '../middleware/auth.js';
import { parseInsufficientStock } from '../lib/saleErrors.js';

export const salesRouter = Router();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function db(supabase: ReturnType<typeof getSupabaseAdmin>): any {
  return supabase as any;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message: unknown }).message;
    if (typeof message === 'string' && message.trim()) {
      const details =
        'details' in error && typeof (error as { details: unknown }).details === 'string'
          ? (error as { details: string }).details
          : null;
      return details ? `${message} (${details})` : message;
    }
  }
  return fallback;
}

const saleItemSchema = z.object({
  product_id: z.string().uuid(),
  quantity: z.number().int().positive(),
  price: z.number().nonnegative(),
  original_price: z.number().nonnegative().optional(),
  wholesale_price: z.number().nonnegative().nullish(),
});

function formatZodError(error: z.ZodError): string {
  const flat = error.flatten();
  const parts = [...flat.formErrors];
  for (const [field, msgs] of Object.entries(flat.fieldErrors)) {
    if (msgs?.length) parts.push(`${field}: ${msgs.join(', ')}`);
  }
  return parts.join('; ') || 'Validation failed';
}

const createSaleSchema = z.object({
  id: z.string().uuid(),
  branch_id: z.string().uuid(),
  company_id: z.string().uuid(),
  total: z.number().nonnegative(),
  payment_method: z.enum(['cash', 'mobile_money', 'card', 'split']),
  payment_received: z.number().nonnegative(),
  change_given: z.number().nonnegative().optional(),
  payment_notes: z.string().optional(),
  sales_type: z.enum(['retail', 'wholesale']),
  customer_name: z.string().nullable().optional(),
  customer_phone: z.string().nullable().optional(),
  items: z.array(saleItemSchema).min(1),
  created_at: z.string().datetime().optional(),
  shift_id: z.string().uuid(),
  cash_amount: z.number().nonnegative().optional().nullable(),
});

async function recomputeSaleItems(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  companyId: string,
  salesType: 'retail' | 'wholesale',
  items: z.infer<typeof saleItemSchema>[],
): Promise<{ items: z.infer<typeof saleItemSchema>[]; total: number }> {
  const productIds = [...new Set(items.map((i) => i.product_id))];
  const { data: products, error } = await db(supabase)
    .from('products')
    .select('id, price, wholesale_price, company_id')
    .eq('company_id', companyId)
    .in('id', productIds);

  if (error) throw error;

  const byId = new Map(
    ((products ?? []) as Array<{ id: string; price: number; wholesale_price: number | null }>).map(
      (p) => [p.id, p],
    ),
  );

  const { data: company } = await db(supabase)
    .from('companies')
    .select('pos_max_discount_percent, pos_discounts_enabled')
    .eq('id', companyId)
    .maybeSingle();

  const discountsEnabled = Boolean(company?.pos_discounts_enabled);
  const maxDiscount = discountsEnabled
    ? Math.max(0, Number(company?.pos_max_discount_percent) || 0)
    : 0;

  let total = 0;
  const recomputed = items.map((item) => {
    const product = byId.get(item.product_id);
    if (!product) {
      throw new Error(`Product not found: ${item.product_id}`);
    }

    const catalogPrice =
      salesType === 'wholesale'
        ? product.wholesale_price != null && Number(product.wholesale_price) > 0
          ? Number(product.wholesale_price)
          : (() => {
              throw new Error(`Wholesale price missing for product ${item.product_id}`);
            })()
        : Number(product.price) || 0;

    // Infer client discount from catalog vs submitted price, then cap
    let unitPrice = catalogPrice;
    if (catalogPrice > 0 && item.price < catalogPrice) {
      const discPct = ((catalogPrice - item.price) / catalogPrice) * 100;
      const allowed = Math.min(Math.max(0, discPct), maxDiscount);
      unitPrice = Math.round(catalogPrice * (1 - allowed / 100) * 100) / 100;
    }

    total += unitPrice * item.quantity;
    return {
      product_id: item.product_id,
      quantity: item.quantity,
      price: unitPrice,
      original_price: Number(product.price) || catalogPrice,
      wholesale_price:
        product.wholesale_price != null ? Number(product.wholesale_price) : undefined,
    };
  });

  return { items: recomputed, total: Math.round(total * 100) / 100 };
}

salesRouter.post('/', requireAuth, requireRole('salesperson', 'company_admin'), requireActiveSubscription, async (req: AuthenticatedRequest, res) => {
  const parsed = createSaleSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
  }

  const data = parsed.data;
  const userId = req.userId!;

  if (req.companyId && req.companyId !== data.company_id) {
    return res.status(403).json({ success: false, error: 'Company mismatch' });
  }

  const supabase = getSupabaseAdmin();
  const createdAt = data.created_at ?? new Date().toISOString();

  try {
    // Require open shift owned by this cashier at this branch
    const { data: shift, error: shiftError } = await db(supabase)
      .from('pos_shifts')
      .select('id, user_id, branch_id, closed_at')
      .eq('id', data.shift_id)
      .eq('company_id', data.company_id)
      .maybeSingle();

    if (shiftError) throw shiftError;
    if (!shift || shift.closed_at || shift.branch_id !== data.branch_id || shift.user_id !== userId) {
      return res.status(400).json({
        success: false,
        error: 'Open a shift before selling',
        code: 'OPEN_SHIFT_REQUIRED',
      });
    }

    const recomputed = await recomputeSaleItems(
      supabase,
      data.company_id,
      data.sales_type,
      data.items,
    );

    let cashAmount: number | null = null;
    if (data.payment_method === 'cash') {
      cashAmount = recomputed.total;
    } else if (data.payment_method === 'split') {
      cashAmount = Math.min(
        recomputed.total,
        Math.max(0, Number(data.cash_amount) || 0),
      );
    } else {
      cashAmount = 0;
    }

    const changeGiven =
      data.change_given ?? Math.max(0, data.payment_received - recomputed.total);

    const { data: rpcResult, error } = await db(supabase).rpc('process_pos_sale', {
      p_id: data.id,
      p_company_id: data.company_id,
      p_branch_id: data.branch_id,
      p_salesperson_id: userId,
      p_total: recomputed.total,
      p_payment_method: data.payment_method,
      p_payment_received: data.payment_received,
      p_change_given: changeGiven,
      p_payment_notes: data.payment_notes ?? null,
      p_sales_type: data.sales_type,
      p_customer_name: data.customer_name ?? null,
      p_customer_phone: data.customer_phone ?? null,
      p_items: recomputed.items,
      p_created_at: createdAt,
      p_shift_id: data.shift_id,
      p_cash_amount: cashAmount,
    });

    if (error) {
      const msg = String(error.message || '');
      if (msg.includes('OPEN_SHIFT_REQUIRED')) {
        return res.status(400).json({
          success: false,
          error: 'Open a shift before selling',
          code: 'OPEN_SHIFT_REQUIRED',
        });
      }
      const stock = parseInsufficientStock(error);
      if (stock) {
        return res.status(409).json({
          success: false,
          code: 'INSUFFICIENT_STOCK',
          error: `Insufficient stock for product ${stock.productId} (need ${stock.need}, have ${stock.have})`,
          product_id: stock.productId,
          need: stock.need,
          have: stock.have,
        });
      }
      throw error;
    }

    const result = rpcResult as { sale?: Record<string, unknown>; idempotent?: boolean } | null;
    const sale = result?.sale ?? result;
    const idempotent = Boolean(result?.idempotent);

    return res.status(idempotent ? 200 : 201).json({
      success: true,
      data: sale,
      idempotent,
    });
  } catch (error) {
    console.error('Sale processing error:', error);
    return res.status(500).json({
      success: false,
      error: getErrorMessage(error, 'Failed to process sale'),
    });
  }
});

const returnItemSchema = z.object({
  product_id: z.string().uuid(),
  quantity: z.number().int().positive(),
  price: z.number().nonnegative(),
});

const createReturnSchema = z.object({
  sale_id: z.string().uuid(),
  branch_id: z.string().uuid(),
  company_id: z.string().uuid(),
  reason: z.string().min(3),
  sales_type: z.enum(['retail', 'wholesale']).default('retail'),
  refund_method: z.enum(['cash', 'mobile_money', 'card', 'original']).default('original'),
  items: z.array(returnItemSchema).min(1),
});

salesRouter.post('/returns', requireAuth, requireRole('salesperson', 'company_admin'), requireActiveSubscription, async (req: AuthenticatedRequest, res) => {
  const parsed = createReturnSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, error: formatZodError(parsed.error) });
  }

  const data = parsed.data;
  const userId = req.userId!;

  if (req.companyId && req.companyId !== data.company_id) {
    return res.status(403).json({ success: false, error: 'Company mismatch' });
  }

  const supabase = getSupabaseAdmin();

  try {
    const { data: sale } = await db(supabase)
      .from('sales')
      .select('id, company_id, branch_id')
      .eq('id', data.sale_id)
      .single();

    if (!sale || sale.company_id !== data.company_id || sale.branch_id !== data.branch_id) {
      return res.status(400).json({ success: false, error: 'Invalid sale for return' });
    }

    const { data: returnId, error } = await db(supabase).rpc('process_pos_return', {
      p_sale_id: data.sale_id,
      p_branch_id: data.branch_id,
      p_company_id: data.company_id,
      p_salesperson_id: userId,
      p_reason: data.reason,
      p_items: data.items,
      p_sales_type: data.sales_type,
      p_refund_method: data.refund_method,
    });

    if (error) {
      // Fallback if RPC not yet migrated: call without refund_method then patch
      if (String(error.message || '').includes('p_refund_method') || String(error.code) === 'PGRST202') {
        const { data: fallbackId, error: fallbackError } = await db(supabase).rpc(
          'process_pos_return',
          {
            p_sale_id: data.sale_id,
            p_branch_id: data.branch_id,
            p_company_id: data.company_id,
            p_salesperson_id: userId,
            p_reason: data.reason,
            p_items: data.items,
            p_sales_type: data.sales_type,
          },
        );
        if (fallbackError) throw fallbackError;
        await db(supabase)
          .from('returns')
          .update({ refund_method: data.refund_method })
          .eq('id', fallbackId);
        return res.status(201).json({ success: true, data: { id: fallbackId } });
      }
      throw error;
    }

    return res.status(201).json({ success: true, data: { id: returnId } });
  } catch (error) {
    console.error('Return processing error:', error);
    return res.status(500).json({
      success: false,
      error: getErrorMessage(error, 'Failed to process return'),
    });
  }
});
