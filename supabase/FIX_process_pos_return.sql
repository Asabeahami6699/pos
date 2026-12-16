-- Add refund_method to process_pos_return (how cash left the drawer)
-- Run in Supabase SQL editor after ops_hardening migration

ALTER TABLE public.returns
  ADD COLUMN IF NOT EXISTS refund_method TEXT
    CHECK (refund_method IS NULL OR refund_method IN ('cash', 'mobile_money', 'card', 'original'));

DROP FUNCTION IF EXISTS public.process_pos_return(UUID, UUID, UUID, UUID, TEXT, JSONB, TEXT);
DROP FUNCTION IF EXISTS public.process_pos_return(UUID, UUID, UUID, UUID, TEXT, JSONB, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.process_pos_return(
  p_sale_id UUID,
  p_branch_id UUID,
  p_company_id UUID,
  p_salesperson_id UUID,
  p_reason TEXT,
  p_items JSONB,
  p_sales_type TEXT DEFAULT 'retail',
  p_refund_method TEXT DEFAULT 'original'
)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_return_id UUID;
  v_item JSONB;
  v_product_id UUID;
  v_qty INTEGER;
  v_price NUMERIC;
  v_total_refund NUMERIC := 0;
  v_ts TIMESTAMPTZ := now();
  v_method TEXT := COALESCE(NULLIF(trim(p_refund_method), ''), 'original');
BEGIN
  IF v_method NOT IN ('cash', 'mobile_money', 'card', 'original') THEN
    v_method := 'original';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_total_refund := v_total_refund
      + ((v_item->>'price')::NUMERIC * (v_item->>'quantity')::INTEGER);
  END LOOP;

  INSERT INTO public.returns (
    sale_id, company_id, branch_id, salesperson_id,
    total_refund, reason, status, sales_type,
    resolved_by, resolved_at, created_at, refund_method
  ) VALUES (
    p_sale_id, p_company_id, p_branch_id, p_salesperson_id,
    v_total_refund, p_reason, 'completed', p_sales_type,
    p_salesperson_id, v_ts, v_ts, v_method
  )
  RETURNING id INTO v_return_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_product_id := (v_item->>'product_id')::UUID;
    v_qty := (v_item->>'quantity')::INTEGER;
    v_price := (v_item->>'price')::NUMERIC;

    INSERT INTO public.return_items (
      return_id, product_id, quantity, price, refund_amount,
      restocked, restocked_at, sales_type
    ) VALUES (
      v_return_id, v_product_id, v_qty, v_price, v_price * v_qty,
      true, v_ts, p_sales_type
    );

    PERFORM public.update_branch_inventory(
      p_branch_id, v_product_id, v_qty,
      CASE WHEN p_sales_type = 'retail' THEN v_qty ELSE 0 END,
      CASE WHEN p_sales_type = 'wholesale' THEN v_qty ELSE 0 END
    );
  END LOOP;

  INSERT INTO public.transaction_logs (
    company_id, branch_id, user_id,
    action_type, reference_id, amount, details
  ) VALUES (
    p_company_id, p_branch_id, p_salesperson_id,
    'return', v_return_id, v_total_refund,
    jsonb_build_object('reason', p_reason, 'sale_id', p_sale_id, 'refund_method', v_method)
  );

  RETURN v_return_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.process_pos_return(UUID, UUID, UUID, UUID, TEXT, JSONB, TEXT, TEXT) TO service_role;
