import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Wallet, Users, Building2 } from 'lucide-react';
import { toast } from 'sonner';
import { DashboardHeader } from '../DashboardHeader';
import { Button } from '../../Button';
import {
  api,
  type PosShiftBranchSummary,
  type PosShiftRecord,
} from '../../../lib/api';

interface CashupTabProps {
  companyId?: string | null;
  branches?: Array<{ id: string; name: string }>;
}

const money = (n: number | null | undefined) =>
  n == null
    ? '—'
    : `₵${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function todayLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const CashupTab: React.FC<CashupTabProps> = ({ companyId, branches = [] }) => {
  const [date, setDate] = useState(todayLocal);
  const [branchId, setBranchId] = useState('all');
  const [loading, setLoading] = useState(true);
  const [shifts, setShifts] = useState<PosShiftRecord[]>([]);
  const [byBranch, setByBranch] = useState<PosShiftBranchSummary[]>([]);

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    try {
      const res = await api.getAdminShifts({
        date,
        branch_id: branchId === 'all' ? undefined : branchId,
      });
      setShifts(res.data?.shifts ?? []);
      setByBranch(res.data?.by_branch ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load cash-up');
      setShifts([]);
      setByBranch([]);
    } finally {
      setLoading(false);
    }
  }, [companyId, date, branchId]);

  useEffect(() => {
    void load();
  }, [load]);

  const companyTotals = byBranch.reduce(
    (acc, b) => {
      acc.opening += b.opening_cash;
      acc.sales += b.net_sales;
      acc.expected += b.expected_cash;
      acc.refunds += b.refunds;
      return acc;
    },
    { opening: 0, sales: 0, expected: 0, refunds: 0 },
  );

  return (
    <div className="space-y-5">
      <DashboardHeader
        title="Cash-up"
        subtitle="Opening float, sales, refunds, and expected drawer cash by person and by branch"
        secondaryAction={
          <div className="flex flex-col xs:flex-row flex-wrap items-stretch xs:items-center gap-2 w-full sm:w-auto">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="input-modern h-11 sm:h-9 py-2 text-sm w-full xs:w-auto"
            />
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="input-modern h-11 sm:h-9 py-2 text-sm w-full xs:max-w-[160px]"
            >
              <option value="all">All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void load()}
              disabled={loading}
              className="min-h-11 sm:min-h-0 w-full xs:w-auto"
            >
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Opening cash', value: companyTotals.opening },
          { label: 'Net sales', value: companyTotals.sales },
          { label: 'Refunds', value: companyTotals.refunds },
          { label: 'Expected cash', value: companyTotals.expected },
        ].map((card) => (
          <div key={card.label} className="glass-card p-3">
            <p className="text-[10px] text-muted-foreground uppercase tracking-wide">{card.label}</p>
            <p className="text-lg font-bold tabular-nums text-foreground mt-1">{money(card.value)}</p>
          </div>
        ))}
      </div>

      <section className="space-y-2">
        <div className="flex items-center gap-2">
          <Building2 className="w-4 h-4 text-primary" />
          <h3 className="text-sm font-semibold">By branch</h3>
        </div>
        {loading && byBranch.length === 0 ? (
          <p className="text-xs text-muted-foreground animate-pulse">Loading…</p>
        ) : byBranch.length === 0 ? (
          <p className="glass-card p-4 text-xs text-muted-foreground">No shifts for this day.</p>
        ) : (
          <div className="space-y-2">
            {byBranch.map((b) => (
              <div key={b.branch_id} className="glass-card p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <p className="font-semibold text-sm text-foreground">{b.branch_name}</p>
                  <p className="text-muted-foreground">
                    {b.shift_count} shift{b.shift_count === 1 ? '' : 's'}
                    {b.open_count > 0 ? (
                      <span className="text-amber-600"> · {b.open_count} still open</span>
                    ) : null}
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 tabular-nums">
                  <div>
                    <p className="text-muted-foreground">Opening</p>
                    <p className="font-medium">{money(b.opening_cash)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Net sales</p>
                    <p className="font-medium">{money(b.net_sales)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Refunds</p>
                    <p className="font-medium">{money(b.refunds)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Expected cash</p>
                    <p className="font-medium text-primary">{money(b.expected_cash)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Variance</p>
                    <p className="font-medium">{money(b.variance)}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-primary" />
          <h3 className="text-sm font-semibold">By salesperson</h3>
        </div>
        {loading && shifts.length === 0 ? (
          <p className="text-xs text-muted-foreground animate-pulse">Loading…</p>
        ) : shifts.length === 0 ? (
          <p className="glass-card p-4 text-xs text-muted-foreground">No individual shifts.</p>
        ) : (
          <div className="space-y-2">
            {shifts.map((s) => {
              const name = s.users?.full_name || 'Salesperson';
              const branchName = s.branches?.name || 'Branch';
              const open = !s.closed_at;
              return (
                <div key={s.id} className="glass-card p-3 text-xs space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-sm text-foreground">{name}</p>
                      <p className="text-muted-foreground">
                        {branchName} · {new Date(s.opened_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                        {s.closed_at
                          ? ` → ${new Date(s.closed_at).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}`
                          : ''}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${
                        open
                          ? 'bg-amber-500/15 text-amber-700'
                          : 'bg-emerald-500/15 text-emerald-700'
                      }`}
                    >
                      {open ? 'Open' : 'Closed'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 tabular-nums">
                    <div className="rounded-lg bg-secondary/40 p-2 sm:bg-transparent sm:p-0">
                      <p className="text-muted-foreground">Opening</p>
                      <p className="font-medium">{money(s.opening_cash)}</p>
                    </div>
                    <div className="rounded-lg bg-secondary/40 p-2 sm:bg-transparent sm:p-0">
                      <p className="text-muted-foreground">Sales</p>
                      <p className="font-medium">
                        {money(s.net_sales)}
                        <span className="text-muted-foreground"> ({s.sale_count})</span>
                      </p>
                    </div>
                    <div className="rounded-lg bg-secondary/40 p-2 sm:bg-transparent sm:p-0">
                      <p className="text-muted-foreground">Cash sales</p>
                      <p className="font-medium">{money(s.cash_sales)}</p>
                    </div>
                    <div className="rounded-lg bg-secondary/40 p-2 sm:bg-transparent sm:p-0">
                      <p className="text-muted-foreground">Refunds</p>
                      <p className="font-medium">{money(s.refunds)}</p>
                    </div>
                    <div className="rounded-lg bg-primary/10 p-2 sm:bg-transparent sm:p-0 col-span-2 sm:col-span-1">
                      <p className="text-muted-foreground inline-flex items-center gap-1">
                        <Wallet className="w-3 h-3" /> Expected
                      </p>
                      <p className="font-medium text-primary">{money(s.expected_cash)}</p>
                    </div>
                    <div className="rounded-lg bg-secondary/40 p-2 sm:bg-transparent sm:p-0">
                      <p className="text-muted-foreground">Counted</p>
                      <p className="font-medium">{money(s.counted_cash)}</p>
                    </div>
                    <div className="rounded-lg bg-secondary/40 p-2 sm:bg-transparent sm:p-0">
                      <p className="text-muted-foreground">Variance</p>
                      <p
                        className={`font-medium ${
                          s.variance == null
                            ? ''
                            : s.variance === 0
                              ? 'text-emerald-600'
                              : 'text-amber-600'
                        }`}
                      >
                        {money(s.variance)}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
