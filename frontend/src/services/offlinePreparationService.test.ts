import { afterEach, describe, expect, it, vi } from 'vitest';
import { prepareFarmerOfflineResources } from './offlinePreparationService';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('prepareFarmerOfflineResources', () => {
  it('fails promptly when no service worker is registered', async () => {
    const readyAccessed = vi.fn();
    vi.stubGlobal('window', { isSecureContext: true });
    vi.stubGlobal('navigator', {
      serviceWorker: {
        getRegistration: vi.fn().mockResolvedValue(undefined),
        get ready() {
          readyAccessed();
          return Promise.resolve({ active: null });
        },
      },
    });

    await expect(prepareFarmerOfflineResources()).rejects.toThrow(
      'No MaizeCare service worker is registered',
    );
    expect(readyAccessed).not.toHaveBeenCalled();
  });
});
