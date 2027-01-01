import { apiRequest } from './api';
import { DiagnosisHistoryItem } from '../types/api';

export interface ExtensionDiagnosesFilter {
  farmer_id?: string | number;
  disease_class?: string;
  woreda?: string;
  start_date?: string;
  end_date?: string;
  page?: number;
  per_page?: number;
  limit?: number;
}

function normalizeDiagnosis(item: any): DiagnosisHistoryItem {
  const farmer = item?.farmer || {};
  const location = item?.farmer_location || item?.location || {};

  // Resolve latitude/longitude: top-level first, then farmer_location, then farmer_profile
  const rawLat =
    item?.latitude ??
    location?.latitude ??
    item?.farmer_profile?.latitude ??
    null;
  const rawLng =
    item?.longitude ??
    location?.longitude ??
    item?.farmer_profile?.longitude ??
    null;

  // Parse string coords (some backends serialise as strings)
  const parsedLat = rawLat !== null && rawLat !== undefined ? Number(rawLat) : null;
  const parsedLng = rawLng !== null && rawLng !== undefined ? Number(rawLng) : null;

  // Treat (0, 0) and NaN as unmapped
  const latitude =
    parsedLat !== null && !isNaN(parsedLat) && !(parsedLat === 0 && parsedLng === 0)
      ? parsedLat
      : null;
  const longitude =
    parsedLng !== null && !isNaN(parsedLng) && !(parsedLat === 0 && parsedLng === 0)
      ? parsedLng
      : null;

  return {
    ...item,
    id: item?.id ?? item?.diagnosis_id,
    diagnosis_id: item?.diagnosis_id ?? item?.id,
    farmer_id: item?.farmer_id ?? farmer.id,
    farmer_name: item?.farmer_name ?? farmer.full_name ?? farmer.name,
    farmer_phone: item?.farmer_phone ?? farmer.phone_number ?? farmer.phone,
    region: item?.region ?? location.region,
    woreda: item?.woreda ?? location.woreda,
    kebele: item?.kebele ?? location.kebele,
    heatmap_url: item?.heatmap_url ?? item?.heatmap_path,
    latitude,
    longitude,
  };
}

export interface CommentResult {
  comment: {
    id: number;
    diagnosis_id: number;
    comment: string;
    created_at: string;
  };
  farmer_notified: boolean;
  messaging_warning?: string;
}

export const extensionService = {
  async getDashboard(): Promise<any> {
    return apiRequest<any>('/api/extension/dashboard', {
      method: 'GET',
    });
  },

  async getDiagnoses(filters: ExtensionDiagnosesFilter = {}): Promise<{
    items: DiagnosisHistoryItem[];
    total: number;
    pages: number;
  }> {
    const res = await apiRequest<any>('/api/extension/diagnoses', {
      method: 'GET',
      params: filters as Record<string, string | number | undefined>,
    });

    const rawItems = Array.isArray(res)
      ? res
      : Array.isArray(res?.diagnoses)
      ? res.diagnoses
      : Array.isArray(res?.items)
      ? res.items
      : [];
    const items = rawItems.map(normalizeDiagnosis);

    return {
      items,
      total: Number(res?.total ?? res?.pagination?.total ?? items.length),
      pages: Number(res?.pages ?? res?.pagination?.pages ?? 1),
    };
  },

  async getDiagnosisDetail(diagnosisId: string | number): Promise<DiagnosisHistoryItem> {
    const res = await apiRequest<any>(`/api/extension/diagnoses/${encodeURIComponent(String(diagnosisId))}`, {
      method: 'GET',
    });
    return normalizeDiagnosis(res?.diagnosis || res);
  },

  async addComment(caseId: string | number, comment: string): Promise<CommentResult> {
    // extension_agent_bp is mounted at /api/extension-agent
    const res = await apiRequest<any>(
      `/api/extension-agent/diagnoses/${encodeURIComponent(String(caseId))}/comments`,
      {
        method: 'POST',
        body: { comment },
      }
    );
    // Normalise response regardless of envelope shape
    const data = res?.data ?? res;
    return {
      comment: data?.comment,
      farmer_notified: Boolean(data?.farmer_notified ?? false),
      messaging_warning: data?.messaging_warning ?? undefined,
    };
  },

  async getGeoDiseases(filters?: { disease_class?: string; start_date?: string; end_date?: string }): Promise<any[]> {
    const res = await apiRequest<any>('/api/extension/geo-diseases', {
      method: 'GET',
      params: filters,
    });
    const items = Array.isArray(res)
      ? res
      : Array.isArray(res?.cases)
      ? res.cases
      : Array.isArray(res?.locations)
      ? res.locations
      : Array.isArray(res?.geo_diseases)
      ? res.geo_diseases
      : [];

    return items.map((item: any) => normalizeDiagnosis(item));
  },
};
