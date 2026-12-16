import { useCallback, useEffect, useState } from 'react';
import { api, type PosShiftLiveTotals, type PosShiftRecord } from '../../lib/api';

export type PosShift = PosShiftRecord;
export type PosZReport = PosShiftRecord;

function displayTotals(shift: PosShiftRecord | null): PosShiftLiveTotals | null {
  if (!shift) return null;
  if (shift.live) return shift.live;
  return {
    sale_count: shift.sale_count,
    gross_sales: shift.gross_sales,
    cash_sales: shift.cash_sales,
    non_cash_sales: shift.non_cash_sales,
    refunds: shift.refunds,
    cash_refunds: shift.cash_refunds,
    net_sales: shift.net_sales,
    cash_from_bank: shift.cash_from_bank ?? 0,
    cash_to_bank: shift.cash_to_bank ?? 0,
    cash_payouts: shift.cash_payouts ?? 0,
    expected_cash: shift.expected_cash,
  };
}

export function usePosShift(branchId: string | undefined, _userId?: string | undefined) {
  const [shift, setShift] = useState<PosShiftRecord | null>(null);
  const [lastClosed, setLastClosed] = useState<PosShiftRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!branchId) {
      setShift(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.getCurrentShift(branchId);
      setShift(res.data ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load shift');
      setShift(null);
    } finally {
      setLoading(false);
    }
  }, [branchId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Refresh live totals while shift is open
  useEffect(() => {
    if (!branchId || !shift || shift.closed_at) return;
    const id = window.setInterval(() => {
      void api
        .getCurrentShift(branchId)
        .then((res) => setShift(res.data ?? null))
        .catch(() => undefined);
    }, 45_000);
    return () => window.clearInterval(id);
  }, [branchId, shift?.id, shift?.closed_at]);

  const openShift = useCallback(
    async (openingCash = 0) => {
      if (!branchId) return null;
      setBusy(true);
      setError(null);
      try {
        const res = await api.openShift({
          branch_id: branchId,
          opening_cash: Math.max(0, Number(openingCash) || 0),
        });
        setShift(res.data);
        return res.data;
      } catch (e) {
        const message = e instanceof Error ? e.message : 'Failed to open shift';
        setError(message);
        throw e;
      } finally {
        setBusy(false);
      }
    },
    [branchId],
  );

  const closeShift = useCallback(
    async (opts?: { counted_cash?: number | null; notes?: string | null }) => {
      if (!shift?.id) return null;
      setBusy(true);
      setError(null);
      try {
        const res = await api.closeShift(shift.id, opts);
        setLastClosed(res.data);
        setShift(null);
        return res.data;
      } catch (e) {
        const message = e instanceof Error ? e.message : 'Failed to close shift';
        setError(message);
        throw e;
      } finally {
        setBusy(false);
      }
    },
    [shift?.id],
  );

  const addCashMovement = useCallback(
    async (payload: {
      movement_type: 'from_bank' | 'to_bank' | 'payout';
      amount: number;
      notes?: string | null;
    }) => {
      if (!shift?.id) return null;
      setBusy(true);
      setError(null);
      try {
        const res = await api.addShiftCashMovement(shift.id, payload);
        setShift(res.data);
        return res.data;
      } catch (e) {
        const message = e instanceof Error ? e.message : 'Failed to record cash movement';
        setError(message);
        throw e;
      } finally {
        setBusy(false);
      }
    },
    [shift?.id],
  );

  const live = displayTotals(shift);

  return {
    shift,
    live,
    lastClosed,
    loading,
    busy,
    error,
    refresh,
    openShift,
    closeShift,
    addCashMovement,
  };
}
