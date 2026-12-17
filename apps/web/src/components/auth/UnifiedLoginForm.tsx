import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShoppingBag,
  Store,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { getHomePathForRole, shopRoutes } from '../../lib/roleRedirect';
import { Button } from '../Button';
import type { UserRole } from '../../types';

export type LoginSection = 'customer' | 'staff';

interface UnifiedLoginFormProps {
  defaultSection?: LoginSection;
  showBackToShop?: boolean;
}

export const UnifiedLoginForm: React.FC<UnifiedLoginFormProps> = ({
  defaultSection = 'customer',
  showBackToShop = true,
}) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const roleParam = searchParams.get('role');
  const initialSection: LoginSection =
    roleParam === 'staff' || roleParam === 'customer' ? roleParam : defaultSection;
  const redirect = searchParams.get('redirect') || '/account';

  const [section, setSection] = useState<LoginSection>(initialSection);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestedSwitch, setSuggestedSwitch] = useState<LoginSection | null>(null);

  useEffect(() => {
    if (roleParam === 'staff' || roleParam === 'customer') {
      setSection(roleParam);
    }
  }, [roleParam]);

  // If already signed in as staff while viewing the staff tab, redirect to dashboard
  useEffect(() => {
    if (section !== 'staff') return;
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session) return;
      const { data: userData } = await supabase
        .from('users')
        .select('role')
        .eq('id', session.user.id)
        .single();
      if (userData?.role && userData.role !== 'customer') {
        navigate(getHomePathForRole(userData.role as UserRole), { replace: true });
      }
    });
  }, [section, navigate]);

  const switchSection = (next: LoginSection) => {
    setSection(next);
    setError(null);
    setSuggestedSwitch(null);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('role', next);
    setSearchParams(nextParams, { replace: true });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuggestedSwitch(null);

    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (authError) {
        if (authError.message.includes('Email not confirmed')) {
          setError('Please confirm your email address before signing in.');
        } else if (authError.message.includes('Invalid login credentials')) {
          setError('Invalid email or password.');
        } else {
          setError(authError.message);
        }
        return;
      }

      if (!data.user) {
        setError('Sign in failed. Please try again.');
        return;
      }

      const { data: profile, error: profileError } = await supabase
        .from('users')
        .select('role')
        .eq('id', data.user.id)
        .single();

      if (profileError || !profile?.role) {
        await supabase.auth.signOut();
        setError('Account profile not found. Please contact support.');
        return;
      }

      const role = profile.role as UserRole;

      if (section === 'customer') {
        if (role !== 'customer') {
          await supabase.auth.signOut();
          setError('This account belongs to a Store Admin or Staff member.');
          setSuggestedSwitch('staff');
          return;
        }
        navigate(redirect);
        return;
      }

      // Staff section
      if (role === 'customer') {
        await supabase.auth.signOut();
        setError('This is a Customer shopper account.');
        setSuggestedSwitch('customer');
        return;
      }

      if (role === 'super_admin' || role === 'company_admin' || role === 'salesperson') {
        navigate(getHomePathForRole(role));
        return;
      }

      await supabase.auth.signOut();
      setError('Invalid user role. Please contact support.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const isStaff = section === 'staff';

  return (
    <div className="w-full max-w-md mx-auto">
      {/* Header icon + dynamic title */}
      <div className="text-center mb-6">
        <div
          className={`inline-flex items-center justify-center w-14 h-14 rounded-2xl mb-3 shadow-lg transition-colors duration-200 ${
            isStaff
              ? 'bg-gradient-to-br from-indigo-600 to-purple-600 shadow-indigo-500/25'
              : 'bg-gradient-to-br from-primary to-accent shadow-primary/25'
          }`}
        >
          {isStaff ? (
            <Store className="w-7 h-7 text-white" />
          ) : (
            <ShoppingBag className="w-7 h-7 text-white" />
          )}
        </div>
        <p className="text-xl font-extrabold tracking-tight mb-1">
          <span className="text-foreground">Shop</span>
          <span className="text-primary">Zone</span>
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          {isStaff ? 'Staff & Store Sign In' : 'Customer Sign In'}
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          {isStaff
            ? 'Manage store inventory, POS sales & online orders'
            : 'Track orders, save addresses & checkout faster'}
        </p>
      </div>

      <div className="glass-card p-5 sm:p-6 space-y-5">
        {/* Role Switcher Tabs with clear labels & active indicator */}
        <div
          role="tablist"
          aria-label="Choose account type"
          className="grid grid-cols-2 gap-2 p-1.5 rounded-xl bg-secondary/70 border border-border"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!isStaff}
            onClick={() => switchSection('customer')}
            className={`relative flex flex-col items-center justify-center gap-0.5 px-3 py-2.5 rounded-lg text-center transition-all ${
              !isStaff
                ? 'bg-card text-primary shadow-sm ring-1 ring-primary/30'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <span className="flex items-center gap-1.5 text-sm font-semibold">
              <ShoppingBag className="w-4 h-4 shrink-0" />
              Customer
            </span>
            <span className="text-[11px] opacity-80">Shoppers</span>
            {!isStaff && (
              <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-primary" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={isStaff}
            onClick={() => switchSection('staff')}
            className={`relative flex flex-col items-center justify-center gap-0.5 px-3 py-2.5 rounded-lg text-center transition-all ${
              isStaff
                ? 'bg-card text-indigo-600 dark:text-indigo-400 shadow-sm ring-1 ring-indigo-500/30'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <span className="flex items-center gap-1.5 text-sm font-semibold">
              <Store className="w-4 h-4 shrink-0" />
              Staff & Store
            </span>
            <span className="text-[11px] opacity-80">Admin · POS</span>
            {isStaff && (
              <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-indigo-600 dark:bg-indigo-400" />
            )}
          </button>
        </div>

        {/* Active Section Indicator Pill */}
        <div
          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium border ${
            isStaff
              ? 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20'
              : 'bg-primary/10 text-primary border-primary/20'
          }`}
        >
          <span className="flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                isStaff ? 'bg-indigo-600 dark:bg-indigo-400' : 'bg-primary'
              }`}
            />
            {isStaff
              ? 'Staff Portal — Store Admins & POS Cashiers'
              : 'Customer Portal — ShopZone Shoppers'}
          </span>
        </div>

        {error && (
          <div className="p-3.5 text-sm text-destructive bg-destructive/10 rounded-xl border border-destructive/20 space-y-2">
            <p>{error}</p>
            {suggestedSwitch && (
              <button
                type="button"
                onClick={() => switchSection(suggestedSwitch)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
              >
                Switch to {suggestedSwitch === 'staff' ? 'Staff & Store' : 'Customer'} login
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="unified-login-email"
              className="text-xs font-medium text-muted-foreground mb-1.5 block"
            >
              {isStaff ? 'Staff Email' : 'Customer Email'}
            </label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                id="unified-login-email"
                type="email"
                required
                placeholder={isStaff ? 'staff@yourstore.com' : 'you@example.com'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="input-modern pl-9 py-2.5 text-sm"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="unified-login-password"
                className="text-xs font-medium text-muted-foreground"
              >
                Password
              </label>
              <Link
                to="/forgot-password"
                className="text-xs font-medium text-primary hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                id="unified-login-password"
                type={showPassword ? 'text' : 'password'}
                required
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input-modern pl-9 pr-10 py-2.5 text-sm"
              />
              <button
                type="button"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <Button type="submit" fullWidth loading={loading} className="gap-2 py-2.5">
            {isStaff ? 'Sign in to Store Portal' : 'Sign in as Customer'}
            <ArrowRight className="w-4 h-4" />
          </Button>
        </form>

        {!isStaff ? (
          <p className="text-center text-sm text-muted-foreground pt-1">
            New here?{' '}
            <Link
              to={`/auth/signup?redirect=${encodeURIComponent(redirect)}`}
              className="text-primary font-medium hover:underline"
            >
              Create customer account
            </Link>
          </p>
        ) : (
          <p className="text-center text-xs text-muted-foreground pt-1">
            Store accounts are created by your company administrator.
          </p>
        )}

        {showBackToShop && (
          <p className="text-center text-xs text-muted-foreground">
            <Link to={shopRoutes.home} className="hover:text-foreground transition-colors">
              ← Back to ShopZone
            </Link>
          </p>
        )}
      </div>
    </div>
  );
};
