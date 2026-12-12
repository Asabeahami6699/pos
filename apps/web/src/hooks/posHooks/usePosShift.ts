import { useCallback, useMemo, useState } from 'react';
import type { Sale } from '../../types/index';

export interface PosShift {
  openedAt: string;
  openingCash: number;
  openedBy: string;
  branchId: string;
}

export interface PosZReport {
  closedAt: string;
  openedAt: string;
  openingCash: number;
  saleCount: number;
  grossSales: number;
  refunds: number;
  netSales: number;
  byMethod: Record<string, number>;
}

function storageKey(branchId: string, userId: string) {
  return `pos_shift:${branchId}:${userId}`;
}

function lastZKey(branchId: string, userId: string) {
  return `pos_shift_z:${branchId}:${userId}`;
}

function readShift(branchId: string, userId: string): PosShift | null {
  try {
    const raw = localStorage.getItem(storageKey(branchId, userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PosShift;
    if (!parsed?.openedAt || parsed.branchId !== branchId) return null;
    return parsed;
  } catch {
    return null;
  }
}

function readLastZ(branchId: string, userId: string): PosZReport | null {
  try {
    const raw = localStorage.getItem(lastZKey(branchId, userId));
    if (!raw) return null;
    return JSON.parse(raw) as PosZReport;
  } catch {
    return null;
  }
}

function buildZReport(shift: PosShift, sales: Sale[]): PosZReport {
  const openedMs = new Date(shift.openedAt).getTime();
  const inShift = sales.filter((s) => new Date(s.created_at).getTime() >= openedMs);
  const byMethod: Record<string, number> = {};
  let grossSales = 0;
  let refunds = 0;

  for (const sale of inShift) {
    const amount = Number(sale.total) || 0;
    grossSales += amount;
    refunds += Number(sale.refunded_amount) || 0;
    const method = (sale.payment_method || 'other').toLowerCase();
    byMethod[method] = (byMethod[method] || 0) + amount;
  }

  return {
    closedAt: new Date().toISOString(),
    openedAt: shift.openedAt,
    openingCash: shift.openingCash,
    saleCount: inShift.length,
    grossSales,
    refunds,
    netSales: grossSales - refunds,
    byMethod,
  };
}

export function usePosShift(
  branchId: string | undefined,
  userId: string | undefined,
  userName: string | undefined,
) {
  const [, bump] = useState(0);

  const shift = useMemo(() => {
    if (!branchId || !userId) return null;
    return readShift(branchId, userId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- bump forces re-read
  }, [branchId, userId, bump]);

  const lastZReport = useMemo(() => {
    if (!branchId || !userId) return null;
    return readLastZ(branchId, userId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchId, userId, bump]);

  const openShift = useCallback(
    (openingCash = 0) => {
      if (!branchId || !userId) return;
      const next: PosShift = {
        openedAt: new Date().toISOString(),
        openingCash: Math.max(0, Number(openingCash) || 0),
        openedBy: userName || 'Cashier',
        branchId,
      };
      localStorage.setItem(storageKey(branchId, userId), JSON.stringify(next));
      bump((n) => n + 1);
    },
    [branchId, userId, userName],
  );

  const closeShift = useCallback(
    (sales: Sale[]): PosZReport | null => {
      if (!branchId || !userId || !shift) return null;
      const report = buildZReport(shift, sales);
      localStorage.setItem(lastZKey(branchId, userId), JSON.stringify(report));
      localStorage.removeItem(storageKey(branchId, userId));
      bump((n) => n + 1);
      return report;
    },
    [branchId, userId, shift],
  );

  const liveTotals = useCallback(
    (sales: Sale[]) => {
      if (!shift) return null;
      return buildZReport(shift, sales);
    },
    [shift],
  );

  return { shift, lastZReport, openShift, closeShift, liveTotals };
}
