export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
}

export interface PwaInstallState {
  installed: boolean;
  promptAvailable: boolean;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function isAppInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  const standaloneNavigator = navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    standaloneNavigator.standalone === true
  );
}

let installed = isAppInstalled();

function notifyInstallStateChanged(): void {
  for (const listener of listeners) listener();
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event: Event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notifyInstallStateChanged();
  });

  window.addEventListener('appinstalled', () => {
    installed = true;
    deferredPrompt = null;
    notifyInstallStateChanged();
  });

  const displayMode = window.matchMedia('(display-mode: standalone)');
  displayMode.addEventListener('change', () => {
    installed = isAppInstalled();
    notifyInstallStateChanged();
  });
}

export function getPwaInstallState(): PwaInstallState {
  return {
    installed: installed || isAppInstalled(),
    promptAvailable: deferredPrompt !== null,
  };
}

export function subscribeToPwaInstallState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function promptPwaInstall(): Promise<'accepted' | 'dismissed' | null> {
  if (!deferredPrompt) return null;

  const prompt = deferredPrompt;
  deferredPrompt = null;
  notifyInstallStateChanged();
  await prompt.prompt();
  return (await prompt.userChoice).outcome;
}
