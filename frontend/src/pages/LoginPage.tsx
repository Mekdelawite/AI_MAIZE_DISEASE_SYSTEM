
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Eye,
  EyeOff,
  WifiOff,
} from 'lucide-react';

import { PublicLayout } from '../components/layout/PublicLayout';
import { getDefaultHomeForRole } from '../components/layout/ProtectedRoute';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types/api';

export const LoginPage: React.FC = () => {
  const { t, notify, connectionStatus, isStandalone } = useApp();
  const compactLogin = isStandalone || connectionStatus === 'offline' || connectionStatus === 'unavailable';

  const {
    login,
    loginOffline,
    canLoginOffline,
  } = useAuth();

  const navigate = useNavigate();

  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const navigateAfterLogin = (role: UserRole) => {
    navigate(getDefaultHomeForRole(role), { replace: true });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!phoneNumber.trim()) {
      setErrorMessage('Please enter your registered phone number.');
      return;
    }

    if (!password) {
      setErrorMessage('Please enter your password.');
      return;
    }

    setLoading(true);

    try {
      const user = await login({
        phone_number: phoneNumber.trim(),
        password,
      });

      notify(
        `Signed in as ${user.full_name || user.phone_number || user.role}`,
        'success'
      );

      navigateAfterLogin(user.role);
    } catch (err: any) {
      if (!navigator.onLine) {
        setErrorMessage(
          'You are offline. Connect to the internet to verify your phone number and password, or use Continue Offline if you have a saved profile.'
        );
      } else {
        setErrorMessage(
          err?.message ||
            'Sign in failed. Please check your phone number, password, and server connection.'
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleOfflineLogin = () => {
    setErrorMessage(null);

    try {
      const user = loginOffline();

      notify(
        `Offline access enabled for ${user.full_name || user.role}.`,
        'info'
      );

      navigateAfterLogin(user.role);
    } catch (err: any) {
      setErrorMessage(
        err?.message ||
          'No saved profile is available for offline access.'
      );
    }
  };

  return (
    <PublicLayout>
      <div className="max-w-md mx-auto px-6 py-12 sm:py-16">
        <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] p-6 sm:p-8">
          <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100 font-display">
            {t('loginTitle')}
          </h1>

          <p className="mt-1.5 text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
            {t('loginSubtitle')}
          </p>

          {errorMessage && (
            <div
              className="mt-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-3.5 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-200"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="flex-1">{errorMessage}</div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label
                htmlFor="login-phone"
                className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5"
              >
                {t('phoneLabel')}
              </label>

              <input
                id="login-phone"
                type="tel"
                autoComplete="tel"
                required
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder={t('phonePlaceholder')}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-stone-700 dark:text-stone-300"
                >
                  {t('passwordLabel')}
                </label>

                {!compactLogin && <Link
                  to="/recover-password"
                  className="text-xs text-emerald-800 dark:text-emerald-400 hover:underline"
                >
                  {t('forgotPasswordLink')}
                </Link>}
              </div>

              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t('passwordPlaceholder')}
                  className="w-full px-3.5 py-2.5 pr-10 text-sm rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />

                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 cursor-pointer"
                  aria-label={
                    showPassword ? 'Hide password' : 'Show password'
                  }
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-900 hover:bg-emerald-800 dark:bg-emerald-700 dark:hover:bg-emerald-600 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
            >
              {loading ? 'Signing in...' : t('signIn')}
            </button>
          </form>

          {canLoginOffline && (
            <div className="mt-3">
              <button
                type="button"
                onClick={handleOfflineLogin}
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-emerald-900 dark:text-emerald-300 border border-emerald-800 dark:border-emerald-700 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <WifiOff className="w-4 h-4" />
                Continue Offline
              </button>

              <p className="mt-2 text-center text-xs text-stone-500 dark:text-stone-400">
                Opens your previously saved profile on this device.
                Online features will remain unavailable.
              </p>
            </div>
          )}

          {!compactLogin && <div className="mt-6 pt-5 border-t border-stone-200 dark:border-stone-800 text-center text-xs text-stone-600 dark:text-stone-400">
            <span>{t('noAccountPrompt')} </span>

            <Link
              to="/register"
              className="font-semibold text-emerald-800 dark:text-emerald-400 hover:underline"
            >
              {t('register')}
            </Link>
          </div>}
        </div>
      </div>
    </PublicLayout>
  );
};
