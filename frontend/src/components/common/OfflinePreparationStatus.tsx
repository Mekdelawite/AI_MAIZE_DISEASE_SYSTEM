import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { prepareFarmerOfflineResources } from '../../services/offlinePreparationService';

type PreparationStatus = 'preparing' | 'ready' | 'failed';

export function OfflinePreparationStatus() {
  const { t } = useApp();
  const { user } = useAuth();
  const [status, setStatus] = useState<PreparationStatus>('preparing');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (user?.role !== 'farmer') return;
    let active = true;
    setStatus('preparing');
    void prepareFarmerOfflineResources().then(
      () => {
        if (active) setStatus('ready');
      },
      (error: unknown) => {
        console.error('Farmer offline preparation failed:', error);
        if (active) setStatus('failed');
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, user?.role]);

  if (user?.role !== 'farmer') return null;

  return (
    <div
      className="farmer-card mb-5 flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-sm"
      role="status"
      aria-live="polite"
    >
      <span className="inline-flex items-center gap-2 font-semibold text-stone-800 dark:text-stone-200">
        {status === 'ready' ? (
          <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
        ) : status === 'failed' ? (
          <AlertCircle className="h-4 w-4 text-red-700" aria-hidden="true" />
        ) : (
          <RefreshCw className="h-4 w-4 animate-spin text-emerald-700" aria-hidden="true" />
        )}
        {t({
          preparing: 'offlinePreparing',
          ready: 'offlineReady',
          failed: 'offlinePreparationFailed',
        }[status])}
      </span>
      {status === 'failed' && (
        <button
          type="button"
          onClick={() => setAttempt((current) => current + 1)}
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-emerald-800 px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 dark:border-emerald-700 dark:text-emerald-200 dark:hover:bg-emerald-950/30"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {t('offlinePreparationRetry')}
        </button>
      )}
    </div>
  );
}
