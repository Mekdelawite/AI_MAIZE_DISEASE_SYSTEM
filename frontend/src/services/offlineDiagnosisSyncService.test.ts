import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './api';
import { offlineDiagnosisStore } from './offlineDiagnosisStore';
import { syncPendingDiagnoses } from './offlineDiagnosisSyncService';

const mocks = vi.hoisted(() => ({
  token: null as string | null,
  apiRequest: vi.fn(),
  getStoredToken: vi.fn(() => mocks.token),
  isBackendAvailable: vi.fn(),
  getPending: vi.fn(),
  getReadyToSync: vi.fn(),
  markSynced: vi.fn(),
  recordSyncFailure: vi.fn(),
}));

vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>();
  return {
    ...actual,
    apiRequest: mocks.apiRequest,
    getStoredToken: mocks.getStoredToken,
  };
});

vi.mock('./diagnosisService', () => ({
  diagnosisService: { isBackendAvailable: mocks.isBackendAvailable },
}));

vi.mock('./offlineDiagnosisStore', () => ({
  offlineDiagnosisStore: {
    getPending: mocks.getPending,
    getReadyToSync: mocks.getReadyToSync,
    markSynced: mocks.markSynced,
    recordSyncFailure: mocks.recordSyncFailure,
  },
}));

vi.mock('./imagePreparation', () => ({
  MAX_DIAGNOSIS_IMAGE_BYTES: 5 * 1024 * 1024,
  prepareDiagnosisImage: vi.fn(async (_image: Blob, { filename, mimeType }) =>
    new File(['prepared-image'], filename, { type: mimeType }),
  ),
}));

function pendingDiagnosis(userId: string | number, operationId = 'op-1') {
  return {
    operation_id: operationId,
    user_id: userId,
    language: 'en' as const,
    explain: false,
    file_name: 'leaf.jpg',
    file_type: 'image/jpeg',
    image: new Blob(['image']),
    sync_status: 'pending' as const,
    sync_attempts: 0,
  };
}

function successResponse(operationId: string) {
  return {
    results: [
      {
        operation_id: operationId,
        success: true,
        data: { status: 'completed', diagnosis_id: 12 },
      },
    ],
  };
}

beforeEach(() => {
  mocks.token = 'farmer-token';
  mocks.apiRequest.mockReset();
  mocks.getStoredToken.mockClear();
  mocks.isBackendAvailable.mockReset().mockResolvedValue(true);
  mocks.getPending.mockReset();
  mocks.getReadyToSync.mockReset();
  mocks.markSynced.mockReset().mockResolvedValue(undefined);
  mocks.recordSyncFailure.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('window', new EventTarget());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('offline diagnosis synchronization after offline login', () => {
  it('syncs the current farmer queue after reconnecting with a valid session', async () => {
    const record = pendingDiagnosis('farmer-1');
    mocks.getPending
      .mockResolvedValueOnce([record])
      .mockResolvedValueOnce([]);
    mocks.getReadyToSync.mockResolvedValue([record]);
    mocks.apiRequest.mockResolvedValue(successResponse(record.operation_id));

    const summary = await syncPendingDiagnoses('farmer-1');

    expect(mocks.getPending).toHaveBeenCalledWith('farmer-1');
    expect(mocks.apiRequest).toHaveBeenCalledOnce();
    expect(mocks.markSynced).toHaveBeenCalledWith(record.operation_id, {
      status: 'completed',
      diagnosis_id: 12,
    });
    expect(summary).toEqual({ synced: 1, remaining: 0 });
  });

  it('keeps diagnoses pending and requests sign-in when no server token exists', async () => {
    const record = pendingDiagnosis('farmer-1');
    mocks.token = null;
    mocks.getPending.mockResolvedValue([record]);

    const statusHandler = vi.fn();
    window.addEventListener(
      'maizecare:offline-diagnosis-sync-status',
      statusHandler,
    );
    const summary = await syncPendingDiagnoses('farmer-1');

    expect(summary).toEqual({ synced: 0, remaining: 1 });
    expect(mocks.getReadyToSync).not.toHaveBeenCalled();
    expect(mocks.apiRequest).not.toHaveBeenCalled();
    expect(mocks.markSynced).not.toHaveBeenCalled();
    expect(statusHandler).toHaveBeenCalledOnce();
    expect(
      (statusHandler.mock.calls[0][0] as CustomEvent).detail.status,
    ).toBe('auth-required');
  });

  it('syncs the same farmer queue after a successful online sign-in', async () => {
    const record = pendingDiagnosis('farmer-1');
    mocks.token = null;
    mocks.getPending.mockResolvedValue([record]);

    await syncPendingDiagnoses('farmer-1');

    mocks.token = 'new-online-token';
    mocks.getReadyToSync.mockResolvedValue([record]);
    mocks.getPending.mockResolvedValueOnce([record]).mockResolvedValueOnce([]);
    mocks.apiRequest.mockResolvedValue(successResponse(record.operation_id));

    const summary = await syncPendingDiagnoses('farmer-1');

    expect(mocks.apiRequest).toHaveBeenCalledOnce();
    expect(mocks.markSynced).toHaveBeenCalledWith(
      record.operation_id,
      expect.anything(),
    );
    expect(summary).toEqual({ synced: 1, remaining: 0 });
  });

  it('leaves pending records untouched when the server rejects the session', async () => {
    const record = pendingDiagnosis('farmer-1');
    mocks.getPending.mockResolvedValue([record]);
    mocks.getReadyToSync.mockResolvedValue([record]);
    mocks.apiRequest.mockRejectedValue(new ApiError('Unauthorized', 401));

    const summary = await syncPendingDiagnoses('farmer-1');

    expect(mocks.recordSyncFailure).not.toHaveBeenCalled();
    expect(mocks.markSynced).not.toHaveBeenCalled();
    expect(summary).toEqual({ synced: 0, remaining: 1 });
  });

  it('never requests another farmer’s pending records', async () => {
    const record = pendingDiagnosis('farmer-2');
    mocks.getPending.mockResolvedValue([]);

    await syncPendingDiagnoses('farmer-1');

    expect(mocks.getPending).toHaveBeenCalledWith('farmer-1');
    expect(mocks.getReadyToSync).not.toHaveBeenCalled();
    expect(mocks.apiRequest).not.toHaveBeenCalled();
  });
});
