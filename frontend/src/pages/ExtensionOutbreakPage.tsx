/**
 * Extension Agent Outbreak Dashboard
 *
 * Shows possible outbreaks limited to the agent's assigned
 * geographical areas. All filtering is enforced server-side;
 * the frontend only presents the data returned by the API.
 *
 * Admin-only controls (manual alerts, auto evaluation, SMS
 * dispatch, regional alerts, national statistics) are
 * deliberately omitted from this interface.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  Bell,
  CheckCircle2,
  MapPin,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from '../components/common/FeedbackStates';
import { AppShell } from '../components/layout/AppShell';
import { useApp } from '../context/AppContext';
import { outbreakService } from '../services/outbreakService';
import { OutbreakAlert } from '../types/api';
import { formatDateTime } from '../utils/media';

// ─── helpers ────────────────────────────────────────────

const RISK_COLORS: Record<string, string> = {
  critical: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
  high: 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300',
  moderate: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  medium: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  low: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
  possible: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300',
};

const STATUS_COLORS: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  processing: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300',
  sent: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
  partially_sent: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  failed: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  resolved: 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300',
  monitoring: 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300',
};

function RiskBadge({ level }: { level?: string }) {
  const key = (level || 'low').toLowerCase();
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide ${RISK_COLORS[key] ?? 'bg-stone-100 text-stone-700'}`}>
      {level || '—'}
    </span>
  );
}

function StatusBadge({ status }: { status?: string }) {
  const key = (status || '').toLowerCase();
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium ${STATUS_COLORS[key] ?? 'bg-stone-100 text-stone-600'}`}>
      {status || '—'}
    </span>
  );
}

interface SummaryCardProps {
  label: string;
  value: number | string;
  icon: React.ReactNode;
  accent?: string;
}

function SummaryCard({ label, value, icon, accent = 'text-stone-700 dark:text-stone-200' }: SummaryCardProps) {
  return (
    <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] p-4 flex items-center gap-4">
      <div className="shrink-0 w-10 h-10 rounded-lg bg-stone-100 dark:bg-stone-800 flex items-center justify-center">
        {icon}
      </div>
      <div>
        <p className="text-xs text-stone-500 dark:text-stone-400">{label}</p>
        <p className={`text-2xl font-bold font-mono tabular-nums ${accent}`}>{value}</p>
      </div>
    </div>
  );
}

// ─── component ──────────────────────────────────────────

export const ExtensionOutbreakPage: React.FC = () => {
  const { t, notify } = useApp();

  const [alerts, setAlerts] = useState<OutbreakAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters (disease and status only — geography comes from server assignment)
  const [searchInput, setSearchInput] = useState('');
  const [diseaseFilter, setDiseaseFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Detail view
  const [selectedAlert, setSelectedAlert] = useState<OutbreakAlert | null>(null);

  // ── load ──────────────────────────────────────────────

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // The API enforces that agents only receive alerts for their assigned area.
      const list = await outbreakService.getAlerts({
        disease_class: diseaseFilter.trim() || undefined,
        status: statusFilter || undefined,
      });
      setAlerts(list);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to load outbreak alerts.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [diseaseFilter, statusFilter]);

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  // ── derived ───────────────────────────────────────────

  const unreadCount = alerts.filter((a) => a.status === 'pending').length;
  const affectedKebeles = new Set(alerts.filter((a) => a.kebele).map((a) => a.kebele!)).size;
  const totalFarmers = alerts.reduce((sum, a) => sum + (a.affected_farmers ?? 0), 0);

  const normalizedSearch = searchInput.trim().toLowerCase();
  const visibleAlerts = normalizedSearch
    ? alerts.filter((a) =>
        [a.disease_class, a.kebele, a.woreda, a.risk_level, a.status]
          .some((v) => String(v ?? '').toLowerCase().includes(normalizedSearch))
      )
    : alerts;

  // ── detail ────────────────────────────────────────────

  const handleInspectAlert = async (alertId: string | number) => {
    try {
      const detail = await outbreakService.getAlert(alertId);
      setSelectedAlert(detail);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not load outbreak details.', 'error');
    }
  };

  // ── render ────────────────────────────────────────────

  return (
    <AppShell
      title={t('navExtOutbreaks')}
      subtitle="Possible disease outbreaks in your assigned area. Investigate and follow up with affected farmers."
      actions={
        <button
          type="button"
          onClick={loadAlerts}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 border border-stone-300 dark:border-stone-700 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{t('refresh')}</span>
        </button>
      }
    >
      {/* Summary Cards */}
      <div className="mb-6 grid grid-cols-2 md:grid-cols-3 gap-3">
        <SummaryCard
          label="Unread Alerts"
          value={unreadCount}
          icon={<Bell className="w-5 h-5 text-amber-600" />}
          accent={unreadCount > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-stone-700 dark:text-stone-200'}
        />
        <SummaryCard
          label="Affected Kebeles"
          value={affectedKebeles}
          icon={<MapPin className="w-5 h-5 text-sky-600" />}
          accent="text-sky-700 dark:text-sky-400"
        />
        <SummaryCard
          label="Distinct Affected Farmers"
          value={totalFarmers}
          icon={<Users className="w-5 h-5 text-purple-600" />}
          accent="text-purple-700 dark:text-purple-400"
        />
      </div>

      {/* Filters */}
      <div className="mb-6 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] p-4 flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search disease, kebele, status…"
            aria-label="Search outbreak alerts"
            className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 w-full"
          />
        </div>
        <input
          type="text"
          value={diseaseFilter}
          onChange={(e) => setDiseaseFilter(e.target.value)}
          placeholder="Filter by disease…"
          className="flex-1 min-w-[150px] px-3 py-1.5 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
          className="px-3 py-1.5 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900"
        >
          <option value="">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="processing">Processing</option>
          <option value="sent">Sent</option>
          <option value="resolved">Resolved</option>
          <option value="monitoring">Monitoring</option>
        </select>
        <button
          type="button"
          onClick={loadAlerts}
          className="px-4 py-1.5 text-xs font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
        >
          Apply
        </button>
      </div>

      {/* Alert table */}
      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState title="Could not load outbreak alerts" message={error} onRetry={loadAlerts} />
      ) : visibleAlerts.length === 0 ? (
        <EmptyState
          title={alerts.length === 0 ? 'No outbreaks in your area' : 'No matching alerts'}
          description={
            alerts.length === 0
              ? 'No possible outbreaks have been detected in your assigned kebele.'
              : 'Adjust the search or filters to find alerts.'
          }
        />
      ) : (
        <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-stone-200 dark:border-stone-800 text-xs font-semibold text-stone-500 bg-stone-50/60 dark:bg-stone-900/40">
                  <th className="py-3 px-4">Disease</th>
                  <th className="py-3 px-4">Kebele</th>
                  <th className="py-3 px-4">Woreda</th>
                  <th className="py-3 px-4">Risk</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Affected Farmers</th>
                  <th className="py-3 px-4">Detected</th>
                  <th className="py-3 px-4 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200 dark:divide-stone-800">
                {visibleAlerts.map((al) => (
                  <tr
                    key={String(al.id)}
                    onClick={() => void handleInspectAlert(al.id)}
                    className="hover:bg-stone-50/80 dark:hover:bg-stone-800/40 cursor-pointer"
                  >
                    <td className="py-3 px-4 font-semibold text-stone-900 dark:text-stone-100 text-xs">
                      {al.disease_class.replace(/_/g, ' ')}
                    </td>
                    <td className="py-3 px-4 text-xs text-stone-700 dark:text-stone-300">
                      {al.kebele || <span className="text-stone-400">—</span>}
                    </td>
                    <td className="py-3 px-4 text-xs text-stone-600 dark:text-stone-400">
                      {al.woreda || <span className="text-stone-400">—</span>}
                    </td>
                    <td className="py-3 px-4"><RiskBadge level={al.risk_level} /></td>
                    <td className="py-3 px-4"><StatusBadge status={al.status} /></td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-stone-700 dark:text-stone-300">
                      {al.affected_farmers ?? '—'}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-stone-500">
                      {al.created_at ? formatDateTime(al.created_at) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right text-xs font-semibold text-emerald-800 dark:text-emerald-400">
                      View
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Alert Detail Modal ─────────────────────────────── */}
      {selectedAlert && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Outbreak alert details"
        >
          <div className="w-full max-w-md rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-xs font-mono text-stone-500">Alert #{selectedAlert.id}</span>
                <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100 font-display">
                  {selectedAlert.disease_class.replace(/_/g, ' ')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAlert(null)}
                className="text-stone-400 hover:text-stone-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="col-span-2 space-y-1">
                <p className="text-stone-500 font-medium uppercase tracking-wide text-[10px]">Location</p>
                <p className="text-stone-800 dark:text-stone-100">
                  {[selectedAlert.kebele, selectedAlert.woreda, selectedAlert.region]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <div className="space-y-1.5">
                <p className="text-stone-500 font-medium uppercase tracking-wide text-[10px]">Risk Level</p>
                <RiskBadge level={selectedAlert.risk_level} />
              </div>
              <div className="space-y-1.5">
                <p className="text-stone-500 font-medium uppercase tracking-wide text-[10px]">Status</p>
                <StatusBadge status={selectedAlert.status} />
              </div>
              <div className="space-y-1.5">
                <p className="text-stone-500 font-medium uppercase tracking-wide text-[10px]">Affected Farmers</p>
                <p className="text-stone-800 dark:text-stone-100 font-mono tabular-nums">{selectedAlert.affected_farmers ?? '—'}</p>
              </div>
              <div className="space-y-1.5">
                <p className="text-stone-500 font-medium uppercase tracking-wide text-[10px]">Total Diagnoses</p>
                <p className="text-stone-800 dark:text-stone-100 font-mono tabular-nums">{selectedAlert.total_diagnoses ?? '—'}</p>
              </div>
              <div className="space-y-1.5">
                <p className="text-stone-500 font-medium uppercase tracking-wide text-[10px]">Detection Date</p>
                <p className="text-stone-800 dark:text-stone-100 font-mono tabular-nums">
                  {selectedAlert.created_at ? formatDateTime(selectedAlert.created_at) : '—'}
                </p>
              </div>
              <div className="space-y-1.5">
                <p className="text-stone-500 font-medium uppercase tracking-wide text-[10px]">Trigger</p>
                <p className="text-stone-800 dark:text-stone-100">{selectedAlert.trigger_type || '—'}</p>
              </div>
              {selectedAlert.episode_active !== undefined && (
                <div className="col-span-2 space-y-1.5">
                  <p className="text-stone-500 font-medium uppercase tracking-wide text-[10px]">Episode Active</p>
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 className={`w-4 h-4 ${selectedAlert.episode_active ? 'text-amber-600' : 'text-emerald-600'}`} />
                    <span className="text-stone-800 dark:text-stone-100">
                      {selectedAlert.episode_active ? 'Active — investigate and follow up with affected farmers' : 'Closed'}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Permitted follow-up actions for agents */}
            {selectedAlert.episode_active && (
              <div className="border-t border-stone-200 dark:border-stone-800 pt-4 rounded-lg bg-amber-50 dark:bg-amber-950/20 p-3 space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <AlertOctagon className="w-4 h-4 text-amber-700" />
                  <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">Recommended Actions</p>
                </div>
                <ul className="text-xs text-amber-900 dark:text-amber-200 space-y-1 list-disc list-inside">
                  <li>Visit affected farms in {selectedAlert.kebele || selectedAlert.woreda}</li>
                  <li>Confirm disease identification with field inspection</li>
                  <li>Record additional cases via the Diagnosis tool</li>
                  <li>Provide management advice to affected farmers</li>
                  <li>Report findings to your supervisor</li>
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
};
