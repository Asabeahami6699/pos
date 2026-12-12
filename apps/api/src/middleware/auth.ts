import type { Request, Response, NextFunction } from 'express';
import type { UserRole } from '@pos-inventory/shared';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { evaluateSubscription } from '../lib/subscription.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface AuthenticatedRequest extends Request {
  userId?: string;
  userEmail?: string;
  userRole?: UserRole;
  companyId?: string | null;
  /** Set when a super_admin scopes into a tenant via X-Acting-Company-Id */
  actingAsCompanyId?: string | null;
}

type CachedAuth = {
  userId: string;
  userEmail?: string;
  userRole: UserRole;
  companyId: string | null;
  expiresAt: number;
};

type CachedSubscription = {
  access: string;
  lockReason?: string | null;
  expiresAt: number;
};

/** Avoid Auth + profile round-trips on every POS sale (~200–600ms each). */
const AUTH_CACHE_TTL_MS = 45_000;
const SUBSCRIPTION_CACHE_TTL_MS = 60_000;
const authCache = new Map<string, CachedAuth>();
const subscriptionCache = new Map<string, CachedSubscription>();

function tokenCacheKey(token: string): string {
  // Short stable key — full JWT is long; last+first chars avoid collisions enough for TTL cache
  return `${token.slice(0, 24)}:${token.slice(-24)}`;
}

function readActingCompanyHeader(req: Request): string | null {
  const raw = req.headers['x-acting-company-id'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

function decodeJwtPayload(token: string): { sub?: string; email?: string; exp?: number } | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const json = Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString(
      'utf8',
    );
    return JSON.parse(json) as { sub?: string; email?: string; exp?: number };
  } catch {
    return null;
  }
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ success: false, error: 'Missing authorization token' });
  }

  try {
    const cacheKey = tokenCacheKey(token);
    const cached = authCache.get(cacheKey);
    const now = Date.now();

    let userId: string;
    let userEmail: string | undefined;
    let userRole: UserRole;
    let companyId: string | null;

    if (cached && cached.expiresAt > now) {
      userId = cached.userId;
      userEmail = cached.userEmail;
      userRole = cached.userRole;
      companyId = cached.companyId;
    } else {
      const supabase = getSupabaseAdmin();
      const payload = decodeJwtPayload(token);
      const jwtSub = typeof payload?.sub === 'string' ? payload.sub : null;
      const jwtExpMs = typeof payload?.exp === 'number' ? payload.exp * 1000 : 0;

      // Fast path: decode JWT locally + profile lookup (skips Auth getUser network round-trip)
      if (jwtSub && jwtExpMs > now) {
        const { data: profile, error: profileError } = await supabase
          .from('users')
          .select('role, company_id')
          .eq('id', jwtSub)
          .single();

        if (profileError || !profile) {
          return res.status(403).json({ success: false, error: 'User profile not found' });
        }

        userId = jwtSub;
        userEmail = typeof payload?.email === 'string' ? payload.email : undefined;
        userRole = profile.role as UserRole;
        companyId = profile.company_id;
      } else {
        // Fallback: validate with Auth API (expired payload / opaque token)
        const {
          data: { user },
          error,
        } = await supabase.auth.getUser(token);

        if (error || !user) {
          authCache.delete(cacheKey);
          return res.status(401).json({ success: false, error: 'Invalid or expired token' });
        }

        const { data: profile, error: profileError } = await supabase
          .from('users')
          .select('role, company_id')
          .eq('id', user.id)
          .single();

        if (profileError || !profile) {
          return res.status(403).json({ success: false, error: 'User profile not found' });
        }

        userId = user.id;
        userEmail = user.email ?? undefined;
        userRole = profile.role as UserRole;
        companyId = profile.company_id;
      }

      authCache.set(cacheKey, {
        userId,
        userEmail,
        userRole,
        companyId,
        expiresAt: now + AUTH_CACHE_TTL_MS,
      });

      // Bound cache growth
      if (authCache.size > 500) {
        for (const [k, v] of authCache) {
          if (v.expiresAt <= now) authCache.delete(k);
        }
      }
    }

    req.userId = userId;
    req.userEmail = userEmail;
    req.userRole = userRole;
    req.companyId = companyId;
    req.actingAsCompanyId = null;

    // Super-admin tenant impersonation: scope company context without changing their user row
    if (userRole === 'super_admin') {
      const actingId = readActingCompanyHeader(req);
      if (actingId) {
        const supabase = getSupabaseAdmin();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: company, error: companyError } = await (supabase as any)
          .from('companies')
          .select('id')
          .eq('id', actingId)
          .maybeSingle();

        if (companyError || !company) {
          return res.status(403).json({
            success: false,
            error: 'Invalid acting company context',
          });
        }

        req.companyId = actingId;
        req.actingAsCompanyId = actingId;

        // Audit mutating impersonated API calls (enter/exit logged separately)
        const method = req.method.toUpperCase();
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
          void dbInsertTenantAccessLog(supabase, {
            actor_user_id: userId,
            company_id: actingId,
            action: 'api',
            path: `${method} ${req.originalUrl.split('?')[0]}`,
          });
        }
      }
    }

    next();
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Authentication failed',
    });
  }
}

async function dbInsertTenantAccessLog(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  row: {
    actor_user_id: string;
    company_id: string;
    action: 'enter' | 'exit' | 'api';
    path: string;
  },
) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (supabase as any).from('tenant_access_logs').insert({
      ...row,
      meta: {},
    });
  } catch {
    // Never block the request on audit failure
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.userRole) {
      return res.status(403).json({ success: false, error: 'Insufficient permissions' });
    }

    if (allowedRoles.includes(req.userRole)) {
      return next();
    }

    // Super admin scoped into a tenant may use company_admin endpoints
    if (
      req.userRole === 'super_admin' &&
      req.actingAsCompanyId &&
      allowedRoles.includes('company_admin')
    ) {
      return next();
    }

    return res.status(403).json({ success: false, error: 'Insufficient permissions' });
  };
}

export async function requireActiveSubscription(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  if (req.userRole === 'super_admin' || req.userRole === 'customer') {
    return next();
  }

  if (!req.companyId) {
    return next();
  }

  try {
    const now = Date.now();
    const cached = subscriptionCache.get(req.companyId);
    if (cached && cached.expiresAt > now) {
      if (cached.access === 'locked') {
        return res.status(402).json({
          success: false,
          error: cached.lockReason ?? 'Subscription inactive',
          code: 'SUBSCRIPTION_LOCKED',
        });
      }
      return next();
    }

    const supabase = getSupabaseAdmin();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: company, error } = await (supabase as any)
      .from('companies')
      .select('plan, status, plan_started_at, plan_renewal_at')
      .eq('id', req.companyId)
      .single();

    if (error || !company) {
      return res.status(403).json({ success: false, error: 'Company not found' });
    }

    const subscription = evaluateSubscription({
      plan: company.plan as string,
      status: company.status as string,
      plan_started_at: (company.plan_started_at as string | null) ?? null,
      plan_renewal_at: (company.plan_renewal_at as string | null) ?? null,
    });

    subscriptionCache.set(req.companyId, {
      access: subscription.access,
      lockReason: subscription.lock_reason ?? null,
      expiresAt: now + SUBSCRIPTION_CACHE_TTL_MS,
    });

    if (subscription.access === 'locked') {
      return res.status(402).json({
        success: false,
        error: subscription.lock_reason ?? 'Subscription inactive',
        code: 'SUBSCRIPTION_LOCKED',
      });
    }

    next();
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Subscription check failed',
    });
  }
}
