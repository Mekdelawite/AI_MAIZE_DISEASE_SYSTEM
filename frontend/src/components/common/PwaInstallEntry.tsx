import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  getPwaInstallState,
  promptPwaInstall,
  subscribeToPwaInstallState,
} from '../../services/pwaInstall';

export function PwaInstallEntry() {
  const { t } = useApp();
  const [installState, setInstallState] = useState(getPwaInstallState);
  const [showInstructions, setShowInstructions] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [resultMessage, setResultMessage] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeToPwaInstallState(() => {
      const state = getPwaInstallState();
      setInstallState(state);
      if (state.promptAvailable || state.installed) {
        setShowInstructions(false);
        setResultMessage(null);
      }
    });
    return unsubscribe;
  }, []);

  const handleInstall = async () => {
    setResultMessage(null);
    if (!installState.promptAvailable) {
      setShowInstructions((visible) => !visible);
      return;
    }

    setInstalling(true);
    try {
      const outcome = await promptPwaInstall();
      setResultMessage(
        outcome === 'accepted' ? t('pwaInstallAccepted') : t('pwaInstallDismissed'),
      );
      if (outcome === 'dismissed') setShowInstructions(true);
    } catch (error) {
      console.error('The MaizeCare AI installation prompt failed:', error);
      setShowInstructions(true);
    } finally {
      setInstalling(false);
    }
  };

  if (installState.installed) return null;

  return (
    <div className="mt-4">
      <button
        type="button"
        onClick={() => void handleInstall()}
        disabled={installing}
        aria-expanded={showInstructions || Boolean(resultMessage)}
        aria-controls="maizecare-install-instructions"
        className="inline-flex items-center gap-2 rounded-lg px-1 py-1 text-sm font-medium text-emerald-900 transition-colors hover:text-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60 dark:text-emerald-300 dark:hover:text-emerald-200"
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        <span>{t('pwaInstallAction')}</span>
      </button>
      {resultMessage && (
        <p
          className="mt-2 max-w-xl rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs leading-relaxed text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100"
          role="status"
        >
          {resultMessage}
        </p>
      )}
      {showInstructions && (
        <p
          id="maizecare-install-instructions"
          className="mt-2 max-w-xl rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs leading-relaxed text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100"
          role="status"
        >
          {t('pwaInstallInstructions')}
        </p>
      )}
    </div>
  );
}
