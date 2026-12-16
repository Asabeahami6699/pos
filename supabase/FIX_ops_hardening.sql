-- Ops hardening (paste into Supabase SQL editor). Safe-ish to re-run.
-- After this, also run FIX_process_pos_sale.sql and FIX_process_pos_return.sql.

ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS shift_id UUID REFERENCES public.pos_shifts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cash_amount NUMERIC(12, 2);

CREATE INDEX IF NOT EXISTS idx_sales_shift_id ON public.sales (shift_id)
  WHERE shift_id IS NOT NULL;

ALTER TABLE public.returns
  ADD COLUMN IF NOT EXISTS refund_method TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'returns_refund_method_check'
  ) THEN
    ALTER TABLE public.returns
      ADD CONSTRAINT returns_refund_method_check
      CHECK (refund_method IS NULL OR refund_method IN ('cash', 'mobile_money', 'card', 'original'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.stock_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  from_branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE RESTRICT,
  to_branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  quantity NUMERIC(12, 2) NOT NULL CHECK (quantity > 0),
  notes TEXT,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (from_branch_id <> to_branch_id)
);

CREATE INDEX IF NOT EXISTS idx_stock_transfers_company
  ON public.stock_transfers (company_id, created_at DESC);

ALTER TABLE public.stock_transfers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "stock_transfers_select" ON public.stock_transfers;
CREATE POLICY "stock_transfers_select" ON public.stock_transfers
  FOR SELECT TO authenticated
  USING (company_id = public.current_user_company_id());

DROP POLICY IF EXISTS "stock_transfers_insert" ON public.stock_transfers;
CREATE POLICY "stock_transfers_insert" ON public.stock_transfers
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.current_user_company_id()
    AND public.is_company_admin()
  );

GRANT SELECT, INSERT ON public.stock_transfers TO authenticated;
GRANT ALL ON public.stock_transfers TO service_role;

CREATE TABLE IF NOT EXISTS public.stocktakes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'approved', 'cancelled')),
  notes TEXT,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  approved_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.stocktake_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stocktake_id UUID NOT NULL REFERENCES public.stocktakes(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  system_qty NUMERIC(12, 2) NOT NULL DEFAULT 0,
  counted_qty NUMERIC(12, 2),
  variance NUMERIC(12, 2),
  UNIQUE (stocktake_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_stocktakes_branch
  ON public.stocktakes (branch_id, created_at DESC);

ALTER TABLE public.stocktakes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stocktake_lines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "stocktakes_all" ON public.stocktakes;
CREATE POLICY "stocktakes_all" ON public.stocktakes
  FOR ALL TO authenticated
  USING (company_id = public.current_user_company_id() AND public.is_company_admin())
  WITH CHECK (company_id = public.current_user_company_id() AND public.is_company_admin());

DROP POLICY IF EXISTS "stocktake_lines_all" ON public.stocktake_lines;
CREATE POLICY "stocktake_lines_all" ON public.stocktake_lines
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.stocktakes s
      WHERE s.id = stocktake_id
        AND s.company_id = public.current_user_company_id()
        AND public.is_company_admin()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.stocktakes s
      WHERE s.id = stocktake_id
        AND s.company_id = public.current_user_company_id()
        AND public.is_company_admin()
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.stocktakes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stocktake_lines TO authenticated;
GRANT ALL ON public.stocktakes TO service_role;
GRANT ALL ON public.stocktake_lines TO service_role;

GRANT EXECUTE ON FUNCTION public.cleanup_expired_reservations() TO service_role;
