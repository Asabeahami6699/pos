/** Platform promo campaigns shown as home popups / hero slides. */

export type ShopPromo = {
  id: string;
  eyebrow: string;
  title: string;
  body: string;
  cta: string;
  /** Path or relative shop route */
  href: string;
  /** Optional promo code callout */
  code?: string;
  accent?: 'primary' | 'accent' | 'emerald';
};

export const SHOP_PROMO_POPUPS: ShopPromo[] = [
  {
    id: 'welcome10',
    eyebrow: 'Welcome offer',
    title: 'Get 10% off your first order',
    body: 'Shop Local. Shop Smart. Use code WELCOME10 at checkout on orders from ₵50.',
    cta: 'Start shopping',
    href: '/',
    code: 'WELCOME10',
    accent: 'primary',
  },
  {
    id: 'wholesale-hub',
    eyebrow: 'For businesses',
    title: 'Wholesale deals, better margins',
    body: 'Stock up from neighbourhood stores at bulk-friendly prices on AnyiShop.',
    cta: 'View wholesale',
    href: '/?browse=wholesale',
    accent: 'accent',
  },
  {
    id: 'browse-categories',
    eyebrow: 'Fresh finds',
    title: 'Explore what’s trending nearby',
    body: 'Your community, connected to commerce — groceries, fashion, gadgets, and more.',
    cta: 'Browse categories',
    href: '/categories',
    accent: 'emerald',
  },
  {
    id: 'free-delivery-hint',
    eyebrow: 'Tip',
    title: 'Order from local stores today',
    body: 'Support sellers near you. Track orders, chat with shops, and pay securely with MoMo or card.',
    cta: 'See stores',
    href: '/?browse=stores',
    accent: 'primary',
  },
];

const STORAGE_KEY = 'anyishop-promo-dismissed';

export function pickRandomPromo(pool: ShopPromo[] = SHOP_PROMO_POPUPS): ShopPromo {
  return pool[Math.floor(Math.random() * pool.length)] ?? pool[0];
}

/** Returns true if this promo id was dismissed within the last 24 hours. */
export function isPromoDismissedToday(promoId: string): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const map = JSON.parse(raw) as Record<string, number>;
    const at = map[promoId];
    if (!at) return false;
    return Date.now() - at < 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

export function dismissPromoForToday(promoId: string): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const map = (raw ? JSON.parse(raw) : {}) as Record<string, number>;
    map[promoId] = Date.now();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore quota / private mode */
  }
}

/** Pick a promo that has not been dismissed today; null if all were dismissed. */
export function pickUndismissedPromo(pool: ShopPromo[] = SHOP_PROMO_POPUPS): ShopPromo | null {
  const open = pool.filter((p) => !isPromoDismissedToday(p.id));
  if (open.length === 0) return null;
  return pickRandomPromo(open);
}
