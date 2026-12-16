-- Emergency replay: cash movements for shifts (run in Supabase SQL editor if migration not applied)
-- Expected cash = opening + cash sales − cash refunds + from_bank − to_bank − payouts

CREATE TABLE IF NOT EXISTS public.pos_cash_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  shift_id UUID NOT NULL REFERENCES public.pos_shifts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('from_bank', 'to_bank', 'payout')),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pos_cash_movements_shift
  ON public.pos_cash_movements (shift_id, created_at);

CREATE INDEX IF NOT EXISTS idx_pos_cash_movements_company
  ON public.pos_cash_movements (company_id, created_at DESC);

ALTER TABLE public.pos_shifts
  ADD COLUMN IF NOT EXISTS cash_from_bank NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cash_to_bank NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cash_payouts NUMERIC(12, 2) NOT NULL DEFAULT 0;

ALTER TABLE public.pos_cash_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pos_cash_movements_select" ON public.pos_cash_movements;
CREATE POLICY "pos_cash_movements_select" ON public.pos_cash_movements
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_user_company_id()
    AND (
      public.is_company_admin()
      OR user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "pos_cash_movements_insert" ON public.pos_cash_movements;
CREATE POLICY "pos_cash_movements_insert" ON public.pos_cash_movements
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.current_user_company_id()
    AND user_id = auth.uid()
  );

GRANT SELECT, INSERT ON public.pos_cash_movements TO authenticated;
GRANT ALL ON public.pos_cash_movements TO service_role;
