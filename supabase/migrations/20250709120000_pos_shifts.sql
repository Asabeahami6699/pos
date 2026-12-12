-- POS cash shifts: open float + close with expected drawer balance
CREATE TABLE IF NOT EXISTS public.pos_shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  opening_cash NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (opening_cash >= 0),
  closed_at TIMESTAMPTZ,
  sale_count INTEGER NOT NULL DEFAULT 0,
  gross_sales NUMERIC(12, 2) NOT NULL DEFAULT 0,
  cash_sales NUMERIC(12, 2) NOT NULL DEFAULT 0,
  non_cash_sales NUMERIC(12, 2) NOT NULL DEFAULT 0,
  refunds NUMERIC(12, 2) NOT NULL DEFAULT 0,
  cash_refunds NUMERIC(12, 2) NOT NULL DEFAULT 0,
  net_sales NUMERIC(12, 2) NOT NULL DEFAULT 0,
  expected_cash NUMERIC(12, 2) NOT NULL DEFAULT 0,
  counted_cash NUMERIC(12, 2),
  variance NUMERIC(12, 2),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pos_shifts_company_opened
  ON public.pos_shifts (company_id, opened_at DESC);

CREATE INDEX IF NOT EXISTS idx_pos_shifts_branch_opened
  ON public.pos_shifts (branch_id, opened_at DESC);

CREATE INDEX IF NOT EXISTS idx_pos_shifts_user_opened
  ON public.pos_shifts (user_id, opened_at DESC);

-- One open shift per cashier per branch
CREATE UNIQUE INDEX IF NOT EXISTS idx_pos_shifts_one_open
  ON public.pos_shifts (branch_id, user_id)
  WHERE closed_at IS NULL;

ALTER TABLE public.pos_shifts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pos_shifts_select" ON public.pos_shifts;
CREATE POLICY "pos_shifts_select" ON public.pos_shifts
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_user_company_id()
    AND (
      public.is_company_admin()
      OR user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "pos_shifts_insert" ON public.pos_shifts;
CREATE POLICY "pos_shifts_insert" ON public.pos_shifts
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.current_user_company_id()
    AND user_id = auth.uid()
  );

DROP POLICY IF EXISTS "pos_shifts_update" ON public.pos_shifts;
CREATE POLICY "pos_shifts_update" ON public.pos_shifts
  FOR UPDATE TO authenticated
  USING (
    company_id = public.current_user_company_id()
    AND (
      public.is_company_admin()
      OR user_id = auth.uid()
    )
  )
  WITH CHECK (
    company_id = public.current_user_company_id()
    AND (
      public.is_company_admin()
      OR user_id = auth.uid()
    )
  );

GRANT SELECT, INSERT, UPDATE ON public.pos_shifts TO authenticated;
GRANT ALL ON public.pos_shifts TO service_role;
