-- FIX: Fast transactional POS sale RPC (idempotent by sale id)
-- Adds optional shift_id + cash_amount for drawer math
-- Run in Supabase → SQL Editor (safe to re-run)

DROP FUNCTION IF EXISTS public.process_pos_sale(
  UUID, UUID, UUID, UUID, NUMERIC, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, TEXT, JSONB, TIMESTAMPTZ
);
DROP FUNCTION IF EXISTS public.process_pos_sale(
  UUID, UUID, UUID, UUID, NUMERIC, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, TEXT, JSONB, TIMESTAMPTZ, UUID, NUMERIC
);

CREATE OR REPLACE FUNCTION public.process_pos_sale(
  p_id UUID,
  p_company_id UUID,
  p_branch_id UUID,
  p_salesperson_id UUID,
  p_total NUMERIC,
  p_payment_method TEXT,
  p_payment_received NUMERIC,
  p_change_given NUMERIC,
  p_payment_notes TEXT,
  p_sales_type TEXT,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_items JSONB,
  p_created_at TIMESTAMPTZ DEFAULT now(),
  p_shift_id UUID DEFAULT NULL,
  p_cash_amount NUMERIC DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing JSONB;
  v_item JSONB;
  v_product_id UUID;
  v_qty INTEGER;
  v_available INTEGER;
  v_sale JSONB;
  v_branch_company UUID;
  v_cash_amount NUMERIC;
BEGIN
  SELECT to_jsonb(s) INTO v_existing
  FROM public.sales s
  WHERE s.id = p_id;

  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('sale', v_existing, 'idempotent', true);
  END IF;

  SELECT company_id INTO v_branch_company
  FROM public.branches
  WHERE id = p_branch_id;

  IF v_branch_company IS NULL OR v_branch_company <> p_company_id THEN
    RAISE EXCEPTION 'Invalid branch for company';
  END IF;

  IF p_shift_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.pos_shifts
      WHERE id = p_shift_id
        AND company_id = p_company_id
        AND branch_id = p_branch_id
        AND user_id = p_salesperson_id
        AND closed_at IS NULL
    ) THEN
      RAISE EXCEPTION 'OPEN_SHIFT_REQUIRED';
    END IF;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_product_id := (v_item->>'product_id')::UUID;
    v_qty := (v_item->>'quantity')::INTEGER;

    SELECT quantity INTO v_available
    FROM public.branch_inventory
    WHERE branch_id = p_branch_id AND product_id = v_product_id
    FOR UPDATE;

    IF COALESCE(v_available, 0) < v_qty THEN
      RAISE EXCEPTION 'INSUFFICIENT_STOCK:%:%:%', v_product_id, v_qty, COALESCE(v_available, 0);
    END IF;

    UPDATE public.branch_inventory
    SET
      quantity = GREATEST(0, COALESCE(quantity, 0) - v_qty),
      retail_quantity = CASE
        WHEN p_sales_type = 'retail' AND retail_quantity IS NOT NULL
          THEN GREATEST(0, COALESCE(retail_quantity, 0) - v_qty)
        ELSE retail_quantity
      END,
      wholesale_quantity = CASE
        WHEN p_sales_type = 'wholesale' AND wholesale_quantity IS NOT NULL
          THEN GREATEST(0, COALESCE(wholesale_quantity, 0) - v_qty)
        ELSE wholesale_quantity
      END,
      last_updated = now()
    WHERE branch_id = p_branch_id AND product_id = v_product_id;
  END LOOP;

  v_cash_amount := CASE
    WHEN p_payment_method = 'cash' THEN p_total
    WHEN p_payment_method = 'split' THEN COALESCE(p_cash_amount, 0)
    ELSE COALESCE(p_cash_amount, 0)
  END;

  INSERT INTO public.sales (
    id, company_id, branch_id, salesperson_id,
    total, payment_method, payment_received, change_given, payment_notes,
    sales_type, customer_name, customer_phone, created_at,
    shift_id, cash_amount
  ) VALUES (
    p_id, p_company_id, p_branch_id, p_salesperson_id,
    p_total, p_payment_method, p_payment_received, p_change_given, p_payment_notes,
    p_sales_type, p_customer_name, p_customer_phone, p_created_at,
    p_shift_id, v_cash_amount
  )
  RETURNING to_jsonb(sales.*) INTO v_sale;

  INSERT INTO public.sale_items (
    sale_id, product_id, quantity, price, original_price, wholesale_price, sales_type
  )
  SELECT
    p_id,
    (elem->>'product_id')::UUID,
    (elem->>'quantity')::INTEGER,
    (elem->>'price')::NUMERIC,
    COALESCE((elem->>'original_price')::NUMERIC, (elem->>'price')::NUMERIC),
    NULLIF(elem->>'wholesale_price', '')::NUMERIC,
    p_sales_type
  FROM jsonb_array_elements(p_items) AS elem;

  RETURN jsonb_build_object('sale', v_sale, 'idempotent', false);
END;
$$;

GRANT EXECUTE ON FUNCTION public.process_pos_sale(
  UUID, UUID, UUID, UUID, NUMERIC, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, TEXT, JSONB, TIMESTAMPTZ, UUID, NUMERIC
) TO service_role;
