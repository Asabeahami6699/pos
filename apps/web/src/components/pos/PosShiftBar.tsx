import React, { useState } from 'react';
import { Clock, Play, Square, Wallet, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../Button';
import type { PosShiftLiveTotals, PosShiftRecord } from '../../lib/api';

export interface PosShiftBarProps {
  shift: PosShiftRecord | null;
  live: PosShiftLiveTotals | null;
  lastClosed: PosShiftRecord | null;
  busy?: boolean;
  onOpen: (openingCash: number) => Promise<unknown>;
  onClose: (opts?: {
    counted_cash?: number | null;
    notes?: string | null;
  }) => Promise<PosShiftRecord | null>;
  onCashMovement?: (payload: {
    movement_type: 'from_bank' | 'to_bank' | 'payout';
    amount: number;
    notes?: string | null;
  }) => Promise<unknown>;
  onRefreshLive?: () => void;
}

const money = (n: number) => `₵${n.toFixed(2)}`;

type MovementKind = 'from_bank' | 'to_bank' | 'payout';

const MOVEMENT_LABELS: Record<MovementKind, string> = {
  from_bank: 'From bank',
  to_bank: 'To bank',
  payout: 'Payout',
};

function ShiftPanel({
  shift,
  live,
  lastClosed,
  busy,
  onOpen,
  onClose,
  onCashMovement,
  onRefreshLive,
}: PosShiftBarProps) {
  const [cashDraft, setCashDraft] = useState('0');
  const [countedDraft, setCountedDraft] = useState('');
  const [closing, setClosing] = useState(false);
  const [report, setReport] = useState<PosShiftRecord | null>(null);
  const [moveKind, setMoveKind] = useState<MovementKind | null>(null);
  const [moveAmount, setMoveAmount] = useState('');
  const [moveNote, setMoveNote] = useState('');

  const handleOpen = async () => {
    try {
      const cash = Number(cashDraft);
      await onOpen(Number.isFinite(cash) ? cash : 0);
      toast.success('Shift opened');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open shift');
    }
  };

  const handleCloseClick = () => {
    onRefreshLive?.();
    setCountedDraft('');
    setClosing(true);
  };

  const handleConfirmClose = async () => {
    try {
      const countedRaw = countedDraft.trim();
      const counted =
        countedRaw === '' ? null : Number.isFinite(Number(countedRaw)) ? Number(countedRaw) : null;
      const closed = await onClose({ counted_cash: counted });
      if (closed) {
        setReport(closed);
        setClosing(false);
        toast.success('Shift closed');
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not close shift');
    }
  };

  const handleConfirmMovement = async () => {
    if (!moveKind || !onCashMovement) return;
    const amount = Number(moveAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error('Enter a valid amount');
      return;
    }
    try {
      await onCashMovement({
        movement_type: moveKind,
        amount,
        notes: moveNote.trim() || null,
      });
      toast.success(`${MOVEMENT_LABELS[moveKind]} recorded`);
      setMoveKind(null);
      setMoveAmount('');
      setMoveNote('');
      onRefreshLive?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not record movement');
    }
  };

  const shown = report || lastClosed;

  return (
    <div className="space-y-3">
      {shift ? (
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Clock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            Open since{' '}
            <strong className="text-foreground">
              {new Date(shift.opened_at).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </strong>
          </div>
          {live ? (
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              <span className="rounded-lg bg-secondary/60 border border-border px-2 py-2">
                Opening
                <strong className="text-foreground tabular-nums block mt-0.5">
                  {money(shift.opening_cash)}
                </strong>
              </span>
              <span className="rounded-lg bg-secondary/60 border border-border px-2 py-2">
                Sales
                <strong className="text-foreground tabular-nums block mt-0.5">
                  {money(live.net_sales)}
                </strong>
                <span className="text-muted-foreground"> ({live.sale_count})</span>
              </span>
              {(live.cash_from_bank > 0 || live.cash_to_bank > 0 || live.cash_payouts > 0) && (
                <>
                  <span className="rounded-lg bg-secondary/60 border border-border px-2 py-2">
                    From bank
                    <strong className="text-foreground tabular-nums block mt-0.5">
                      {money(live.cash_from_bank)}
                    </strong>
                  </span>
                  <span className="rounded-lg bg-secondary/60 border border-border px-2 py-2">
                    To bank / payouts
                    <strong className="text-foreground tabular-nums block mt-0.5">
                      {money(live.cash_to_bank + live.cash_payouts)}
                    </strong>
                  </span>
                </>
              )}
              <span className="col-span-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-2 py-2 text-emerald-700 dark:text-emerald-400">
                <span className="inline-flex items-center gap-1">
                  <Wallet className="w-3.5 h-3.5 shrink-0" />
                  Expected cash
                </span>
                <strong className="tabular-nums block mt-0.5 text-base">
                  {money(live.expected_cash)}
                </strong>
              </span>
            </div>
          ) : null}
          {!closing && !moveKind && onCashMovement ? (
            <div className="grid grid-cols-3 gap-1.5">
              {(['from_bank', 'to_bank', 'payout'] as MovementKind[]).map((kind) => (
                <Button
                  key={kind}
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  className="min-h-10 text-[11px] px-1"
                  onClick={() => {
                    setMoveKind(kind);
                    setMoveAmount('');
                    setMoveNote('');
                  }}
                >
                  {MOVEMENT_LABELS[kind]}
                </Button>
              ))}
            </div>
          ) : null}
          {moveKind && onCashMovement ? (
            <div className="rounded-lg border border-border bg-secondary/30 p-3 text-xs space-y-2">
              <p className="font-semibold text-foreground text-sm">{MOVEMENT_LABELS[moveKind]}</p>
              {moveKind === 'from_bank' ? (
                <p className="text-muted-foreground">
                  Pull cash from the bank into the till when the drawer is short for a payout or change.
                </p>
              ) : null}
              <label className="flex flex-col gap-1.5">
                <span className="text-muted-foreground">Amount</span>
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  inputMode="decimal"
                  value={moveAmount}
                  onChange={(e) => setMoveAmount(e.target.value)}
                  className="input-modern h-11 w-full py-2 text-sm tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-muted-foreground">Note (optional)</span>
                <input
                  type="text"
                  value={moveNote}
                  onChange={(e) => setMoveNote(e.target.value)}
                  maxLength={300}
                  className="input-modern h-11 w-full py-2 text-sm"
                  placeholder={moveKind === 'payout' ? 'Supplier, expense…' : ''}
                />
              </label>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  className="flex-1 min-h-11"
                  onClick={() => setMoveKind(null)}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={busy}
                  loading={busy}
                  className="flex-1 min-h-11"
                  onClick={() => void handleConfirmMovement()}
                >
                  Save
                </Button>
              </div>
            </div>
          ) : null}
          {!closing && !moveKind ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={handleCloseClick}
              disabled={busy}
              className="gap-1.5 w-full min-h-11"
            >
              <Square className="w-3 h-3" />
              Close shift
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-foreground font-medium">Start your till for this branch</p>
          <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">
            <span>Opening cash</span>
            <input
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              value={cashDraft}
              onChange={(e) => setCashDraft(e.target.value)}
              className="input-modern h-11 w-full py-2 text-sm tabular-nums"
            />
          </label>
          <div className="flex gap-2">
            {shown ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setReport(shown)}
                className="flex-1 min-h-11"
              >
                Last close
              </Button>
            ) : null}
            <Button
              size="sm"
              onClick={() => void handleOpen()}
              disabled={busy}
              className="gap-1.5 flex-1 min-h-11"
            >
              <Play className="w-3 h-3" />
              Open shift
            </Button>
          </div>
        </div>
      )}

      {closing && shift && live ? (
        <div className="rounded-lg border border-border bg-secondary/30 p-3 text-xs space-y-3">
          <p className="font-semibold text-foreground text-sm">Expected drawer</p>
          <div className="grid grid-cols-2 gap-2 tabular-nums">
            <div className="rounded-lg bg-card p-2 border border-border">
              <p className="text-muted-foreground">Opening</p>
              <p className="font-semibold text-sm">{money(shift.opening_cash)}</p>
            </div>
            <div className="rounded-lg bg-card p-2 border border-border">
              <p className="text-muted-foreground">Cash sales</p>
              <p className="font-semibold text-sm">{money(live.cash_sales)}</p>
            </div>
            <div className="rounded-lg bg-card p-2 border border-border">
              <p className="text-muted-foreground">Cash refunds</p>
              <p className="font-semibold text-sm">{money(live.cash_refunds)}</p>
            </div>
            <div className="rounded-lg bg-card p-2 border border-border">
              <p className="text-muted-foreground">From bank</p>
              <p className="font-semibold text-sm">{money(live.cash_from_bank)}</p>
            </div>
            <div className="rounded-lg bg-card p-2 border border-border">
              <p className="text-muted-foreground">To bank</p>
              <p className="font-semibold text-sm">{money(live.cash_to_bank)}</p>
            </div>
            <div className="rounded-lg bg-card p-2 border border-border">
              <p className="text-muted-foreground">Payouts</p>
              <p className="font-semibold text-sm">{money(live.cash_payouts)}</p>
            </div>
            <div className="rounded-lg bg-primary/10 p-2 border border-primary/20">
              <p className="text-muted-foreground">Expected</p>
              <p className="font-semibold text-sm text-primary">{money(live.expected_cash)}</p>
            </div>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-muted-foreground">Counted cash (optional)</span>
            <input
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              value={countedDraft}
              onChange={(e) => setCountedDraft(e.target.value)}
              placeholder={String(live.expected_cash.toFixed(2))}
              className="input-modern h-11 w-full py-2 text-sm tabular-nums"
            />
          </label>
          <div className="flex flex-col-reverse gap-2 xs:flex-row">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setClosing(false)}
              disabled={busy}
              className="min-h-11 flex-1"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => void handleConfirmClose()}
              loading={busy}
              className="min-h-11 flex-1"
            >
              Confirm close
            </Button>
          </div>
        </div>
      ) : null}

      {report ? (
        <div className="rounded-lg border border-border bg-card p-3 text-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold text-foreground text-sm">Shift closed</p>
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground min-h-9 px-2"
              onClick={() => setReport(null)}
            >
              Hide
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 tabular-nums">
            <div className="rounded-lg bg-secondary/50 p-2">
              <p className="text-muted-foreground">Opening</p>
              <p className="font-semibold text-sm">{money(report.opening_cash)}</p>
            </div>
            <div className="rounded-lg bg-secondary/50 p-2">
              <p className="text-muted-foreground">Sales</p>
              <p className="font-semibold text-sm">
                {money(report.net_sales)} ({report.sale_count})
              </p>
            </div>
            <div className="rounded-lg bg-primary/10 p-2">
              <p className="text-muted-foreground">Expected</p>
              <p className="font-semibold text-sm text-primary">{money(report.expected_cash)}</p>
            </div>
            <div className="rounded-lg bg-secondary/50 p-2">
              <p className="text-muted-foreground">Variance</p>
              <p
                className={`font-semibold text-sm ${
                  report.variance == null
                    ? 'text-muted-foreground'
                    : report.variance === 0
                      ? 'text-emerald-600'
                      : 'text-amber-600'
                }`}
              >
                {report.variance == null ? '—' : money(report.variance)}
              </p>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Desktop top bar — hide on phones */
export const PosShiftDesktopBar: React.FC<PosShiftBarProps> = (props) => (
  <div className="hidden md:block border-b border-border bg-secondary/40 px-3 sm:px-5 py-2.5 shrink-0">
    <div className="flex flex-wrap items-center justify-between gap-2">
      {props.shift && props.live ? (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground min-w-0">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              Open since{' '}
              <strong className="text-foreground">
                {new Date(props.shift.opened_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </strong>
            </span>
            <span>
              Opening{' '}
              <strong className="text-foreground tabular-nums">
                {money(props.shift.opening_cash)}
              </strong>
            </span>
            <span>
              Sales{' '}
              <strong className="text-foreground tabular-nums">{money(props.live.net_sales)}</strong>
              <span className="text-muted-foreground"> ({props.live.sale_count})</span>
            </span>
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
              <Wallet className="w-3.5 h-3.5" />
              Expected <strong className="tabular-nums">{money(props.live.expected_cash)}</strong>
            </span>
          </div>
          <PosShiftMobileTrigger {...props} label="Manage" />
        </>
      ) : (
        <>
          <span className="text-xs text-muted-foreground">No open shift</span>
          <PosShiftMobileTrigger {...props} label="Open shift" />
        </>
      )}
    </div>
  </div>
);

/** Compact header chip + bottom sheet for phones (and desktop “Manage”) */
export const PosShiftMobileTrigger: React.FC<PosShiftBarProps & { label?: string }> = ({
  label,
  ...props
}) => {
  const [sheetOpen, setSheetOpen] = useState(false);
  const { shift, live } = props;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          props.onRefreshLive?.();
          setSheetOpen(true);
        }}
        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold min-h-9 shrink-0 ${
          shift
            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
            : 'bg-secondary/80 border-border text-muted-foreground hover:text-foreground'
        }`}
        aria-label={shift ? 'View cash shift' : 'Open cash shift'}
      >
        <Wallet className="w-3.5 h-3.5 shrink-0" />
        {shift && live ? (
          <span className="tabular-nums">{money(live.expected_cash)}</span>
        ) : (
          <span>{label || 'Shift'}</span>
        )}
      </button>

      {sheetOpen ? (
        <div className="fixed inset-0 z-[60] flex flex-col justify-end">
          <button
            type="button"
            className="absolute inset-0 bg-black/45"
            aria-label="Close shift panel"
            onClick={() => setSheetOpen(false)}
          />
          <div className="relative rounded-t-3xl bg-card shadow-2xl border-t border-border max-h-[min(88dvh,88vh)] flex flex-col safe-area-pb animate-in slide-in-from-bottom">
            <div className="relative flex items-center justify-between gap-2 px-4 pt-4 pb-2 border-b border-border shrink-0">
              <span className="absolute left-1/2 -translate-x-1/2 top-2 w-10 h-1 rounded-full bg-border" />
              <h3 className="text-sm font-bold text-foreground">Cash shift</h3>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                className="p-2 rounded-lg hover:bg-secondary text-muted-foreground"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto p-4">
              <ShiftPanel {...props} />
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
};

/** @deprecated use PosShiftDesktopBar + PosShiftMobileTrigger */
export const PosShiftBar = PosShiftDesktopBar;
