/**
 * Outbreak Alert Service
 *
 * Shared API client for both the admin and extension-agent
 * outbreak dashboards. All requests require a valid JWT and
 * are authorised on the backend by role.
 */

import { apiRequest } from './api';
import { OutbreakAlert } from '../types/api';

export interface OutbreakListParams {
  region?: string;
  zone?: string;
  woreda?: string;
  kebele?: string;
  disease_class?: string;
  risk_level?: string;
  trigger_type?: string;
  status?: string;
}

export interface OutbreakSummary {
  total: number;
  active_alerts: number;
  affected_regions: number;
  affected_kebeles: number;
}

function extractAlerts(res: unknown): OutbreakAlert[] {
  if (Array.isArray(res)) return res as OutbreakAlert[];
  if (res && typeof res === 'object') {
    const r = res as Record<string, unknown>;
    if (Array.isArray(r.data)) return r.data as OutbreakAlert[];
    if (Array.isArray(r.alerts)) return r.alerts as OutbreakAlert[];
    if (Array.isArray(r.outbreak_alerts)) return r.outbreak_alerts as OutbreakAlert[];
    if (Array.isArray(r.items)) return r.items as OutbreakAlert[];
  }
  return [];
}

export const outbreakService = {
  /**
   * Retrieve outbreak alerts. Admins see all; extension agents see only
   * alerts inside their assigned area (enforced server-side).
   */
  async getAlerts(params?: OutbreakListParams): Promise<OutbreakAlert[]> {
    const res = await apiRequest<unknown>('/api/outbreak-alerts', {
      method: 'GET',
      params: params as Record<string, string | undefined>,
    });
    return extractAlerts(res);
  },

  /**
   * Retrieve a single outbreak alert. Extension agents receive 404 for
   * alerts outside their area (enforced server-side).
   */
  async getAlert(alertId: string | number): Promise<OutbreakAlert> {
    const res = await apiRequest<unknown>(
      `/api/outbreak-alerts/${encodeURIComponent(String(alertId))}`,
      { method: 'GET' },
    );
    if (res && typeof res === 'object') {
      const r = res as Record<string, unknown>;
      if (r.data && typeof r.data === 'object') return r.data as OutbreakAlert;
      if (r.alert && typeof r.alert === 'object') return r.alert as OutbreakAlert;
    }
    return res as OutbreakAlert;
  },

  /**
   * Update the status of an outbreak alert. Admin only.
   */
  async updateStatus(
    alertId: string | number,
    status: string,
  ): Promise<OutbreakAlert> {
    const res = await apiRequest<unknown>(
      `/api/outbreak-alerts/${encodeURIComponent(String(alertId))}/status`,
      { method: 'PATCH', body: { status } },
    );
    if (res && typeof res === 'object') {
      const r = res as Record<string, unknown>;
      if (r.data && typeof r.data === 'object') return r.data as OutbreakAlert;
    }
    return res as OutbreakAlert;
  },

  /**
   * Create a manual outbreak alert. Admin only.
   */
  async createManual(payload: {
    disease_class: string;
    region: string;
    woreda?: string;
    kebele?: string;
    risk_level?: string;
    risk_score?: number;
    message?: string;
  }): Promise<unknown> {
    return apiRequest('/api/outbreak-alerts/manual', {
      method: 'POST',
      body: payload,
    });
  },

  /**
   * Run an automatic outbreak evaluation. Admin only.
   */
  async runAutomatic(payload: {
    disease_class: string;
    region: string;
    woreda?: string;
    analysis_period_days?: number;
  }): Promise<unknown> {
    return apiRequest('/api/outbreak-alerts/automatic', {
      method: 'POST',
      body: payload,
    });
  },

  /**
   * Build a summary from a list of alerts for the summary cards.
   */
  buildSummary(alerts: OutbreakAlert[]): OutbreakSummary {
    const activeStatuses = new Set(['pending', 'processing', 'sent', 'partially_sent', 'monitoring']);
    const regions = new Set<string>();
    const kebeles = new Set<string>();
    let active = 0;

    for (const a of alerts) {
      if (a.region) regions.add(a.region);
      if (a.kebele) kebeles.add(a.kebele);
      if (a.status && activeStatuses.has(a.status)) active++;
    }

    return {
      total: alerts.length,
      active_alerts: active,
      affected_regions: regions.size,
      affected_kebeles: kebeles.size,
    };
  },
};
