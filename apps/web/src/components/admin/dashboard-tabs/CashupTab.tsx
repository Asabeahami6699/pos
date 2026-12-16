import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  RefreshCw,
  Wallet,
  Users,
  Building2,
  Banknote,
  TrendingUp,
  RotateCcw,
  Scale,
  Clock,
  CircleDot,
} from 'lucide-react';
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

type ViewMode = 'people' | 'branches';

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

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDayLabel(date: string) {
  const d = new Date(`${date}T12:00:00`);
  const today = todayLocal();
  if (date === today) return 'Today';
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function varianceTone(variance: number | null | undefined) {
  if (variance == null) return 'text-muted-foreground';
  if (variance === 0) return 'text-emerald-600';
  if (Math.abs(variance) < 1) return 'text-emerald-600';
  return variance > 0 ? 'text-sky-700' : 'text-amber-700';
}

function Kpi({
  label,
  value,
  icon,
  accent,
  hint,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  accent: string;
  hint?: string;
}) {
  return (
    <div className="glass-card p-3.5 sm:p-4 min-w-0">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
        <span className={`inline-flex items-center justify-center w-8 h-8 rounded-xl shrink-0 ${accent}`}>
          {icon}
        </span>
      </div>
      <p className="text-xl sm:text-2xl font-bold tabular-nums text-foreground mt-2 tracking-tight">
        {value}
      </p>
      {hint ? <p className="text-[11px] text-muted-foreground mt-1 truncate">{hint}</p> : null}
    </div>
  );
}

function Metric({
  label,
  value,
  emphasize,
  tone,
}: {
  label: string;
  value: string;
  emphasize?: boolean;
  tone?: string;
}) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">{label}</p>
      <p
        className={`tabular-nums mt-0.5 truncate ${
          emphasize ? 'text-base font-bold text-primary' : 'text-sm font-semibold text-foreground'
        } ${tone ?? ''}`}
      >
        {value}
      </p>
    </div>
  );
}

export const CashupTab: React.FC<CashupTabProps> = ({ companyId, branches = [] }) => {
  const [date, setDate] = useState(todayLocal);
  const [branchId, setBranchId] = useState('all');
  const [view, setView] = useState<ViewMode>('people');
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

  const totals = useMemo(() => {
    const openCount = shifts.filter((s) => !s.closed_at).length;
    const closedCount = shifts.length - openCount;
    const varianceSum = shifts.reduce((sum, s) => sum + (s.variance ?? 0), 0);
    const hasVariance = shifts.some((s) => s.variance != null);
    return {
      opening: byBranch.reduce((s, b) => s + b.opening_cash, 0),
      sales: byBranch.reduce((s, b) => s + b.net_sales, 0),
      refunds: byBranch.reduce((s, b) => s + b.refunds, 0),
      fromBank: byBranch.reduce((s, b) => s + (b.cash_from_bank ?? 0), 0),
      toBank: byBranch.reduce((s, b) => s + (b.cash_to_bank ?? 0), 0),
      payouts: byBranch.reduce((s, b) => s + (b.cash_payouts ?? 0), 0),
      expected: byBranch.reduce((s, b) => s + b.expected_cash, 0),
      openCount,
      closedCount,
      varianceSum: hasVariance ? varianceSum : null,
      shiftCount: shifts.length,
    };
  }, [byBranch, shifts]);

  const branchName =
    branchId === 'all' ? 'All branches' : branches.find((b) => b.id === branchId)?.name || 'Branch';

  return (
    <div className="space-y-5">
      <DashboardHeader
        title="Cash-up"
        subtitle={
          <p>
            End-of-day drawer check for <span className="font-medium text-foreground">{formatDayLabel(date)}</span>
            {' · '}
            <span className="font-medium text-foreground">{branchName}</span>
          </p>
        }
        secondaryAction={
          <div className="flex flex-row flex-nowrap items-center gap-2 w-full sm:w-auto overflow-x-auto">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="input-modern h-9 py-1.5 text-sm w-auto min-w-[9.5rem] shrink-0"
              aria-label="Cash-up date"
            />
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="input-modern h-9 py-1.5 text-sm min-w-[8.5rem] max-w-[11rem] shrink-0"
              aria-label="Filter branch"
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
              onClick={() => {
                const rows = [
                  [
                    'Person',
                    'Branch',
                    'Opened',
                    'Closed',
                    'Opening',
                    'Cash sales',
                    'From bank',
                    'To bank',
                    'Payouts',
                    'Refunds',
                    'Expected',
                    'Counted',
                    'Variance',
                  ],
                  ...shifts.map((s) => [
                    s.users?.full_name || s.user_id.slice(0, 8),
                    s.branches?.name || s.branch_id.slice(0, 8),
                    s.opened_at,
                    s.closed_at || '',
                    String(s.opening_cash),
                    String(s.cash_sales),
                    String(s.cash_from_bank ?? 0),
                    String(s.cash_to_bank ?? 0),
                    String(s.cash_payouts ?? 0),
                    String(s.refunds),
                    String(s.expected_cash),
                    s.counted_cash == null ? '' : String(s.counted_cash),
                    s.variance == null ? '' : String(s.variance),
                  ]),
                ];
                const csv = rows
                  .map((r) =>
                    r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','),
                  )
                  .join('\n');
                const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `cashup-${date}.csv`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              disabled={loading || shifts.length === 0}
              className="h-9 min-h-9 shrink-0 px-3"
            >
              Export CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void load()}
              disabled={loading}
              className="h-9 min-h-9 shrink-0 px-3"
            >
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        }
      />

      {/* Hero strip */}
      <div className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-sky-600 via-blue-700 to-slate-900 text-white p-4 sm:p-5">
        <div className="absolute -right-8 -top-10 w-40 h-40 rounded-full bg-white/10 blur-2xl pointer-events-none" />
        <div className="absolute -left-6 -bottom-12 w-36 h-36 rounded-full bg-sky-300/20 blur-2xl pointer-events-none" />
        <div className="relative flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-white/70 flex items-center gap-1.5">
              <Wallet className="w-3.5 h-3.5" />
              Expected drawer
            </p>
            <p className="text-3xl sm:text-4xl font-extrabold tabular-nums tracking-tight mt-1">
              {loading && shifts.length === 0 ? '…' : money(totals.expected)}
            </p>
            <p className="text-sm text-white/80 mt-1.5">
              Opening + cash sales − refunds + from bank − to bank − payouts
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 backdrop-blur-sm">
              <CircleDot className="w-3 h-3 text-amber-200" />
              {totals.openCount} open
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 backdrop-blur-sm">
              <Clock className="w-3 h-3 text-sky-200" />
              {totals.closedCount} closed
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 backdrop-blur-sm tabular-nums">
              <Scale className="w-3 h-3" />
              Variance {money(totals.varianceSum)}
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi
          label="Opening float"
          value={money(totals.opening)}
          icon={<Banknote className="w-4 h-4 text-slate-700" />}
          accent="bg-slate-500/10"
          hint="Cash in drawer at open"
        />
        <Kpi
          label="Net sales"
          value={money(totals.sales)}
          icon={<TrendingUp className="w-4 h-4 text-emerald-700" />}
          accent="bg-emerald-500/10"
          hint={`${totals.shiftCount} shift${totals.shiftCount === 1 ? '' : 's'}`}
        />
        <Kpi
          label="Refunds"
          value={money(totals.refunds)}
          icon={<RotateCcw className="w-4 h-4 text-amber-700" />}
          accent="bg-amber-500/10"
          hint="Completed returns"
        />
        <Kpi
          label="Expected cash"
          value={money(totals.expected)}
          icon={<Wallet className="w-4 h-4 text-teal-700" />}
          accent="bg-teal-500/10"
          hint="What should be in the drawer"
        />
      </div>

      {/* View switch */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="inline-flex rounded-xl border border-border bg-secondary/40 p-1 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setView('people')}
            className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors min-h-10 ${
              view === 'people'
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            By person
          </button>
          <button
            type="button"
            onClick={() => setView('branches')}
            className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors min-h-10 ${
              view === 'branches'
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            By branch
          </button>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Expected = opening + cash sales − refunds + from bank − to bank − payouts
          {(totals.fromBank > 0 || totals.toBank > 0 || totals.payouts > 0) &&
            ` · Bank in ${money(totals.fromBank)} · out ${money(totals.toBank + totals.payouts)}`}
        </p>
      </div>

      {loading && shifts.length === 0 && byBranch.length === 0 ? (
        <div className="glass-card p-10 text-center text-sm text-muted-foreground animate-pulse">
          Loading cash-up…
        </div>
      ) : view === 'branches' ? (
        byBranch.length === 0 ? (
          <EmptyState title="No branch shifts" body="No cash shifts opened on this day for the selected filter." />
        ) : (
          <div className="space-y-3">
            {byBranch.map((b) => (
              <article key={b.branch_id} className="glass-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-primary shrink-0" />
                      <span className="truncate">{b.branch_name}</span>
                    </h3>
                    <p className="text-[11px] text-muted-foreground mt-0.5 pl-6">
                      {b.shift_count} shift{b.shift_count === 1 ? '' : 's'}
                      {b.open_count > 0 ? (
                        <span className="text-amber-600 font-medium"> · {b.open_count} still open</span>
                      ) : (
                        <span className="text-emerald-600"> · all closed</span>
                      )}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Expected</p>
                    <p className="text-lg font-bold tabular-nums text-primary">{money(b.expected_cash)}</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl bg-secondary/40 p-3">
                  <Metric label="Opening" value={money(b.opening_cash)} />
                  <Metric label="Net sales" value={money(b.net_sales)} />
                  <Metric label="Refunds" value={money(b.refunds)} />
                  <Metric
                    label="Variance"
                    value={money(b.variance)}
                    tone={varianceTone(b.variance)}
                  />
                </div>
              </article>
            ))}
          </div>
        )
      ) : shifts.length === 0 ? (
        <EmptyState title="No salesperson shifts" body="Ask staff to open a shift on POS before selling." />
      ) : (
        <div className="space-y-3">
          {shifts.map((s) => {
            const name = s.users?.full_name || 'Salesperson';
            const branch = s.branches?.name || 'Branch';
            const open = !s.closed_at;
            const initials = name
              .split(/\s+/)
              .map((p) => p[0])
              .join('')
              .slice(0, 2)
              .toUpperCase();

            return (
              <article key={s.id} className="glass-card overflow-hidden">
                <div className="p-4 flex flex-wrap items-start justify-between gap-3 border-b border-border/60">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-primary/15 text-primary flex items-center justify-center text-sm font-bold shrink-0">
                      {initials}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-foreground truncate">{name}</h3>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {branch} · {formatTime(s.opened_at)}
                        {s.closed_at ? ` → ${formatTime(s.closed_at)}` : ' → now'}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-semibold px-2.5 py-1 rounded-full shrink-0 ${
                      open
                        ? 'bg-amber-500/15 text-amber-800'
                        : 'bg-emerald-500/15 text-emerald-800'
                    }`}
                  >
                    {open ? 'Shift open' : 'Closed'}
                  </span>
                </div>

                <div className="p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  <Metric label="Opening" value={money(s.opening_cash)} />
                  <Metric
                    label="Sales"
                    value={`${money(s.net_sales)}${s.sale_count ? ` (${s.sale_count})` : ''}`}
                  />
                  <Metric label="Cash sales" value={money(s.cash_sales)} />
                  <Metric label="Refunds" value={money(s.refunds)} />
                  <Metric label="From bank" value={money(s.cash_from_bank ?? 0)} />
                  <Metric
                    label="To bank / payouts"
                    value={money((s.cash_to_bank ?? 0) + (s.cash_payouts ?? 0))}
                  />
                  <Metric label="Expected" value={money(s.expected_cash)} emphasize />
                  <Metric
                    label={s.counted_cash == null ? 'Variance' : 'Counted / var'}
                    value={
                      s.counted_cash == null
                        ? money(s.variance)
                        : `${money(s.counted_cash)} / ${money(s.variance)}`
                    }
                    tone={varianceTone(s.variance)}
                  />
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="glass-card p-10 text-center">
      <Wallet className="w-9 h-9 text-muted-foreground mx-auto mb-3 opacity-60" />
      <p className="text-sm font-semibold text-foreground">{title}</p>
      <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">{body}</p>
    </div>
  );
}
