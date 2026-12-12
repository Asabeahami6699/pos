-- Run in Supabase SQL editor if migrations are not applied automatically.
-- Releases unpaid checkout stock holds after their TTL expires.

CREATE OR REPLACE FUNCTION public.cleanup_expired_reservations()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  WITH deleted AS (
    DELETE FROM public.inventory_reservations
    WHERE expires_at < now()
    RETURNING 1
  )
  SELECT COUNT(*)::INTEGER INTO v_count FROM deleted;
  RETURN COALESCE(v_count, 0);
END;
$$;

CREATE OR REPLACE FUNCTION public.reserve_checkout_stock(
  p_company_id UUID,
  p_items JSONB,
  p_payment_transaction_id UUID,
  p_ttl_minutes INTEGER DEFAULT 15
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item JSONB;
  v_product_id UUID;
  v_qty INTEGER;
  v_available INTEGER;
BEGIN
  PERFORM public.cleanup_expired_reservations();

  DELETE FROM public.inventory_reservations
  WHERE payment_transaction_id = p_payment_transaction_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_product_id := (v_item->>'product_id')::UUID;
    v_qty := (v_item->>'quantity')::INTEGER;

    v_available := public.get_sellable_qty(p_company_id, v_product_id);
    IF v_available < v_qty THEN
      RAISE EXCEPTION 'Insufficient stock for product %', v_product_id;
    END IF;

    INSERT INTO public.inventory_reservations (
      company_id, product_id, quantity, payment_transaction_id, expires_at
    ) VALUES (
      p_company_id, v_product_id, v_qty, p_payment_transaction_id,
      now() + (p_ttl_minutes || ' minutes')::INTERVAL
    );
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.cleanup_expired_reservations() TO service_role;
GRANT EXECUTE ON FUNCTION public.reserve_checkout_stock(UUID, JSONB, UUID, INTEGER) TO service_role;

-- Optional one-shot cleanup now:
-- SELECT public.cleanup_expired_reservations();
