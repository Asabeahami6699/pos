import React, { useMemo, useState } from 'react';
import { Clock, Play, Square } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../Button';
import type { Sale } from '../../types/index';
import type { PosZReport, PosShift } from '../../hooks/posHooks/usePosShift';

interface PosShiftBarProps {
  shift: PosShift | null;
  lastZReport: PosZReport | null;
  sales: Sale[];
  onOpen: (openingCash: number) => void;
  onClose: (sales: Sale[]) => PosZReport | null;
  liveTotals: (sales: Sale[]) => PosZReport | null;
}

export const PosShiftBar: React.FC<PosShiftBarProps> = ({
  shift,
  lastZReport,
  sales,
  onOpen,
  onClose,
  liveTotals,
}) => {
  const [cashDraft, setCashDraft] = useState('0');
  const [showZ, setShowZ] = useState(false);
  const [closedReport, setClosedReport] = useState<PosZReport | null>(null);

  const live = useMemo(() => (shift ? liveTotals(sales) : null), [shift, sales, liveTotals]);

  const handleOpen = () => {
    const cash = Number(cashDraft);
    onOpen(Number.isFinite(cash) ? cash : 0);
    toast.success('Shift opened');
  };

  const handleClose = () => {
    if (!window.confirm('Close shift and show Z totals?')) return;
    const report = onClose(sales);
    if (report) {
      setClosedReport(report);
      setShowZ(true);
      toast.success('Shift closed');
    }
  };

  const report = closedReport || lastZReport;

  return (
    <div className="border-b border-border bg-secondary/40 px-3 sm:px-5 py-2 shrink-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {shift ? (
          <>
            <div className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
              <Clock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>
                Shift open since{' '}
                <strong className="text-foreground">
                  {new Date(shift.openedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </strong>
                {live ? (
                  <>
                    {' · '}
                    <span className="tabular-nums text-foreground font-semibold">
                      ₵{live.netSales.toFixed(2)}
                    </span>
                    <span className="text-muted-foreground">
                      {' '}
                      ({live.saleCount} sale{live.saleCount === 1 ? '' : 's'})
                    </span>
                  </>
                ) : null}
              </span>
            </div>
            <Button size="sm" variant="secondary" onClick={handleClose} className="gap-1.5">
              <Square className="w-3 h-3" />
              Close shift (Z)
            </Button>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>No open shift</span>
              <label className="flex items-center gap-1.5">
                <span className="hidden sm:inline">Opening cash</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={cashDraft}
                  onChange={(e) => setCashDraft(e.target.value)}
                  className="input-modern h-8 w-24 py-1 text-xs tabular-nums"
                />
              </label>
            </div>
            <div className="flex gap-2">
              {lastZReport ? (
                <Button size="sm" variant="secondary" onClick={() => { setClosedReport(null); setShowZ(true); }}>
                  Last Z
                </Button>
              ) : null}
              <Button size="sm" onClick={handleOpen} className="gap-1.5">
                <Play className="w-3 h-3" />
                Open shift
              </Button>
            </div>
          </>
        )}
      </div>

      {showZ && report ? (
        <div className="mt-2 rounded-lg border border-border bg-card p-3 text-xs space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold text-foreground">Z report</p>
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground"
              onClick={() => setShowZ(false)}
            >
              Hide
            </button>
          </div>
          <p className="text-muted-foreground">
            {new Date(report.openedAt).toLocaleString()} → {new Date(report.closedAt).toLocaleString()}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
            <div>
              <p className="text-muted-foreground">Sales</p>
              <p className="font-semibold text-foreground">{report.saleCount}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Gross</p>
              <p className="font-semibold text-foreground">₵{report.grossSales.toFixed(2)}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Refunds</p>
              <p className="font-semibold text-foreground">₵{report.refunds.toFixed(2)}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Net</p>
              <p className="font-semibold text-primary">₵{report.netSales.toFixed(2)}</p>
            </div>
          </div>
          {Object.keys(report.byMethod).length > 0 ? (
            <div className="pt-1 border-t border-border flex flex-wrap gap-x-3 gap-y-1">
              {Object.entries(report.byMethod).map(([method, amount]) => (
                <span key={method} className="capitalize text-muted-foreground">
                  {method}: <span className="text-foreground tabular-nums">₵{amount.toFixed(2)}</span>
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
