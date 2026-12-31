const PREPARATION_TIMEOUT_MS = 10 * 60 * 1000;

export async function prepareFarmerOfflineResources(): Promise<void> {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) {
    throw new Error('Offline preparation requires a secure connection and service-worker support.');
  }

  const existingRegistration = await navigator.serviceWorker.getRegistration();
  if (!existingRegistration) {
    throw new Error('No MaizeCare service worker is registered. Offline preparation is unavailable in this environment.');
  }

  const registration = await navigator.serviceWorker.ready;
  const worker = navigator.serviceWorker.controller ?? registration.active;
  if (!worker) {
    throw new Error('The MaizeCare service worker is not active yet. Reload and try again.');
  }

  const channel = new MessageChannel();
  await new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      channel.port1.close();
      reject(new Error('Offline preparation timed out. Connect to the internet and retry.'));
    }, PREPARATION_TIMEOUT_MS);

    channel.port1.onmessage = (event: MessageEvent<{ type?: string; message?: string }>) => {
      window.clearTimeout(timeout);
      channel.port1.close();
      if (event.data?.type === 'FARMER_OFFLINE_READY') {
        resolve();
      } else {
        reject(new Error(event.data?.message || 'Some offline resources could not be cached.'));
      }
    };
    channel.port1.onmessageerror = () => {
      window.clearTimeout(timeout);
      channel.port1.close();
      reject(new Error('The offline preparation status could not be read. Retry the download.'));
    };

    worker.postMessage({ type: 'PREPARE_FARMER_OFFLINE' }, [channel.port2]);
  });
}
