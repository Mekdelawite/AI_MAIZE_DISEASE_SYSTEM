import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, setOnUnauthorized, setStoredToken } from './api';
import { diagnosisService } from './diagnosisService';

function createStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  } as Storage;
}

const fetchMock = vi.fn();

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function leafFile(): File {
  return new File(['image-bytes'], 'leaf.png', { type: 'image/png' });
}

const SYNC_ENVELOPE = {
  success: true,
  data: {
    operation_id: 'op-1',
    operation_type: 'diagnosis',
    status: 'completed',
    attempts: 1,
    diagnosis_id: 12,
    result: {
      diagnosis: {
        prediction: {
          class_name: 'Common_Rust',
          confidence: 93.61,
          model_name: 'MobileNetV2',
          prediction_time: 0.42,
        },
        top_predictions: [
          {
            class_id: 2,
            class_name: 'Common_Rust',
            display_name: 'Common Rust',
            confidence: 93.61,
          },
          {
            class_id: 1,
            class_name: 'Blight',
            display_name: 'Blight',
            confidence: 4.12,
          },
        ],
        database_id: 12,
        outbreak: { status: 'queued' },
      },
      advisory: {
        language: 'en',
        description: 'Remove affected leaves.',
      },
      database: { diagnosis_id: 12, advisory_id: 9 },
    },
  },
};

beforeEach(() => {
  vi.stubGlobal('localStorage', createStorage());
  vi.stubGlobal('sessionStorage', createStorage());
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  setStoredToken('test-token');
});

afterEach(() => {
  vi.unstubAllGlobals();
  setOnUnauthorized(null);
});

describe('POST /api/sync request contract', () => {
  it('uploads the image with the JWT and lets the browser set the multipart boundary', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(SYNC_ENVELOPE));

    await diagnosisService.runCompleteDiagnosis({
      image: leafFile(),
      language: 'en',
      explain: true,
      operationId: 'op-1',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(String(url).endsWith('/api/sync')).toBe(true);
    expect(init.method).toBe('POST');

    const headers = init.headers as Headers;

    expect(headers.get('Authorization')).toBe('Bearer test-token');
    // The browser must add the multipart boundary itself.
    expect(headers.has('Content-Type')).toBe(false);

    const form = init.body as FormData;

    expect(form.get('operation_id')).toBe('op-1');
    expect(form.get('operation_type')).toBe('diagnosis');
    expect(form.get('language')).toBe('en');
    expect(form.get('explain')).toBe('true');
    expect(form.get('image')).toBeInstanceOf(File);
  });

  it('creates a single request per submitted diagnosis', async () => {
    fetchMock.mockResolvedValue(jsonResponse(SYNC_ENVELOPE));

    await diagnosisService.runCompleteDiagnosis({
      image: leafFile(),
      language: 'en',
      explain: false,
      operationId: 'op-1',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('diagnosis response compatibility', () => {
  it('reads the real backend envelope', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(SYNC_ENVELOPE));

    const result = await diagnosisService.runCompleteDiagnosis({
      image: leafFile(),
      language: 'en',
      explain: true,
      operationId: 'op-1',
    });

    expect(result.diagnosis.prediction.class_name).toBe('Common_Rust');
    expect(result.diagnosis.prediction.confidence).toBe(93.61);
    expect(result.advisory?.description).toBe('Remove affected leaves.');
    expect(result.database?.diagnosis_id).toBe(12);
    expect(result.database?.advisory_id).toBe(9);
  });

  it('maps top_predictions into the probabilities the result page renders', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(SYNC_ENVELOPE));

    const result = await diagnosisService.runCompleteDiagnosis({
      image: leafFile(),
      language: 'en',
      explain: true,
      operationId: 'op-1',
    });

    expect(result.diagnosis.prediction.probabilities).toEqual({
      'Common Rust': 93.61,
      Blight: 4.12,
    });
  });
});

describe('error handling', () => {
  it('surfaces a missing image as a backend validation error', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          error: {
            code: 'IMAGE_REQUIRED',
            message: 'No image file was provided. Use the image form field.',
          },
        },
        400
      )
    );

    const error = await diagnosisService
      .runCompleteDiagnosis({
        image: leafFile(),
        language: 'en',
        explain: false,
        operationId: 'op-1',
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(400);
    expect((error as ApiError).code).toBe('IMAGE_REQUIRED');
    expect((error as ApiError).isNetworkError).toBe(false);
  });

  it('surfaces backend prediction failures instead of a fake diagnosis', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          error: {
            code: 'OFFLINE_SYNC_ERROR',
            message: 'The diagnosis could not be completed.',
          },
        },
        500
      )
    );

    const error = await diagnosisService
      .runCompleteDiagnosis({
        image: leafFile(),
        language: 'en',
        explain: false,
        operationId: 'op-1',
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(500);
    expect((error as ApiError).code).toBe('OFFLINE_SYNC_ERROR');
  });

  it('flags backend unavailability as a network error for offline fallback', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const error = await diagnosisService
      .runCompleteDiagnosis({
        image: leafFile(),
        language: 'en',
        explain: false,
        operationId: 'op-1',
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('NETWORK_ERROR');
    expect((error as ApiError).isNetworkError).toBe(true);
  });

  it('flags a timeout separately from an offline network failure', async () => {
    fetchMock.mockRejectedValueOnce(
      Object.assign(new Error('aborted'), { name: 'AbortError' })
    );

    const error = await diagnosisService
      .runCompleteDiagnosis({
        image: leafFile(),
        language: 'en',
        explain: false,
        operationId: 'op-1',
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('TIMEOUT_ERROR');
    expect((error as ApiError).isNetworkError).toBe(true);
  });

  it('notifies the app once when the backend rejects the session', async () => {
    const onUnauthorized = vi.fn();
    setOnUnauthorized(onUnauthorized);

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ message: 'Token has expired' }, 401)
    );

    await diagnosisService
      .runCompleteDiagnosis({
        image: leafFile(),
        language: 'en',
        explain: false,
        operationId: 'op-1',
      })
      .catch(() => undefined);

    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});
