import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Tag, Sparkles } from 'lucide-react';
import {
  dismissPromoForToday,
  pickUndismissedPromo,
  type ShopPromo,
} from '../../lib/shopPromos';
import { useOnboardingTourStore } from '../../stores/onboardingTourStore';

const ACCENT: Record<NonNullable<ShopPromo['accent']>, string> = {
  primary: 'from-primary to-primary/70',
  accent: 'from-orange-500 to-amber-500',
  emerald: 'from-emerald-600 to-teal-500',
};

type PromoPopupProps = {
  /** Delay before showing (ms). Default waits for tour / first paint. */
  delayMs?: number;
};

export const PromoPopup: React.FC<PromoPopupProps> = ({ delayMs = 2200 }) => {
  const navigate = useNavigate();
  const tourHydrated = useOnboardingTourStore((s) => s.hydrated);
  const activeAudience = useOnboardingTourStore((s) => s.activeAudience);

  const [promo, setPromo] = useState<ShopPromo | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!tourHydrated) return;
    // Don’t fight the first-run product tour
    if (activeAudience === 'marketplace') {
      setOpen(false);
      return;
    }

    const chosen = pickUndismissedPromo();
    if (!chosen) return;

    const timer = window.setTimeout(() => {
      // Re-check tour didn’t start while waiting
      if (useOnboardingTourStore.getState().activeAudience === 'marketplace') return;
      setPromo(chosen);
      setOpen(true);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [tourHydrated, activeAudience, delayMs]);

  const close = () => {
    if (promo) dismissPromoForToday(promo.id);
    setOpen(false);
  };

  const go = () => {
    if (!promo) return;
    dismissPromoForToday(promo.id);
    setOpen(false);
    navigate(promo.href);
  };

  if (!open || !promo) return null;

  const gradient = ACCENT[promo.accent ?? 'primary'];

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="promo-popup-title"
    >
      <button
        type="button"
        className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
        aria-label="Dismiss promotion"
        onClick={close}
      />
      <div className="relative w-full max-w-md overflow-hidden rounded-2xl bg-card shadow-2xl border border-border mk-rise">
        <div className={`h-28 sm:h-32 bg-gradient-to-br ${gradient} relative`}>
          <Sparkles className="absolute right-4 top-4 w-8 h-8 text-white/40" />
          <p className="absolute left-5 bottom-4 text-xs font-bold uppercase tracking-wider text-white/90">
            {promo.eyebrow}
          </p>
          <button
            type="button"
            onClick={close}
            className="absolute right-3 top-3 rounded-full bg-black/25 p-1.5 text-white hover:bg-black/40 transition"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-3">
          <h2 id="promo-popup-title" className="text-xl font-extrabold text-foreground leading-tight">
            {promo.title}
          </h2>
          <p className="text-sm text-muted-foreground leading-relaxed">{promo.body}</p>
          {promo.code && (
            <div className="inline-flex items-center gap-2 rounded-xl bg-secondary/80 border border-border px-3 py-2 text-sm font-bold text-foreground">
              <Tag className="w-3.5 h-3.5 text-primary" />
              Code: <span className="text-primary tracking-wide">{promo.code}</span>
            </div>
          )}
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={go}
              className="flex-1 rounded-xl bg-primary text-primary-foreground px-4 py-2.5 text-sm font-bold hover:brightness-110 transition"
            >
              {promo.cta}
            </button>
            <button
              type="button"
              onClick={close}
              className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-muted-foreground hover:bg-secondary transition"
            >
              Later
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
