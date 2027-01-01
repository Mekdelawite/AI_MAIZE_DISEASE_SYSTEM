/**
 * Admin Outbreak Dashboard
 *
 * Centralised outbreak management for administrators.
 * Extension agents have a separate dashboard at /extension/outbreaks.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  BellRing,
  CheckCircle2,
  ChevronDown,
  Clock,
  MapPin,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from '../components/common/FeedbackStates';
import { AppShell } from '../components/layout/AppShell';
import { useApp } from '../context/AppContext';
import { adminService } from '../services/adminService';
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
  value: number;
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

// ─── constants ──────────────────────────────────────────

const ALLOWED_STATUSES = ['pending', 'processing', 'sent', 'partially_sent', 'failed', 'resolved', 'monitoring'];

// ─── component ──────────────────────────────────────────

export const OutbreakManagementPage: React.FC = () => {
  const { t, notify } = useApp();

  const [alerts, setAlerts] = useState<OutbreakAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [searchInput, setSearchInput] = useState('');
  const [regionFilter, setRegionFilter] = useState('');
  const [woredaFilter, setWoredaFilter] = useState('');
  const [kebeleFilter, setKebeleFilter] = useState('');
  const [diseaseFilter, setDiseaseFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [riskFilter, setRiskFilter] = useState('');

  // Detail & status management
  const [selectedAlert, setSelectedAlert] = useState<OutbreakAlert | null>(null);
  const [statusUpdateOpen, setStatusUpdateOpen] = useState(false);
  const [pendingStatus, setPendingStatus] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Manual alert form
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manDisease, setManDisease] = useState('');
  const [manRegion, setManRegion] = useState('Oromia');
  const [manWoreda, setManWoreda] = useState('');
  const [manKebele, setManKebele] = useState('');
  const [manRiskLevel, setManRiskLevel] = useState('high');
  const [manRiskScore, setManRiskScore] = useState('');
  const [manMessage, setManMessage] = useState('');
  const [confirmManualOpen, setConfirmManualOpen] = useState(false);
  const [submittingManual, setSubmittingManual] = useState(false);

  // Automatic evaluation form
  const [autoModalOpen, setAutoModalOpen] = useState(false);
  const [autoDisease, setAutoDisease] = useState('');
  const [autoRegion, setAutoRegion] = useState('Oromia');
  const [autoWoreda, setAutoWoreda] = useState('');
  const [autoDays, setAutoDays] = useState('14');
  const [confirmAutoOpen, setConfirmAutoOpen] = useState(false);
  const [submittingAuto, setSubmittingAuto] = useState(false);

  const [lastOutcomeMessage, setLastOutcomeMessage] = useState<string | null>(null);

  // ── load ──────────────────────────────────────────────

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await outbreakService.getAlerts({
        region: regionFilter.trim() || undefined,
        woreda: woredaFilter.trim() || undefined,
        kebele: kebeleFilter.trim() || undefined,
        disease_class: diseaseFilter.trim() || undefined,
        risk_level: riskFilter || undefined,
        status: statusFilter || undefined,
      });
      setAlerts(list);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to load outbreak alerts.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [regionFilter, woredaFilter, kebeleFilter, diseaseFilter, riskFilter, statusFilter]);

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  // ── derived ───────────────────────────────────────────

  const summary = outbreakService.buildSummary(alerts);

  const normalizedSearch = searchInput.trim().toLowerCase();
  const visibleAlerts = normalizedSearch
    ? alerts.filter((a) =>
        [a.disease_class, a.region, a.woreda, a.kebele, a.risk_level, a.status, a.trigger_type]
          .some((v) => String(v ?? '').toLowerCase().includes(normalizedSearch))
      )
    : alerts;

  // ── detail / status ───────────────────────────────────

  const handleInspectAlert = async (alertId: string | number) => {
    try {
      const detail = await outbreakService.getAlert(alertId);
      setSelectedAlert(detail);
      setPendingStatus(detail.status || 'pending');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not load outbreak alert detail.', 'error');
    }
  };

  const handleUpdateStatus = async () => {
    if (!selectedAlert) return;
    const alertId = selectedAlert.id;
    setUpdatingStatus(true);
    try {
      const updated = await outbreakService.updateStatus(alertId, pendingStatus);
      setSelectedAlert((prev) => prev ? { ...prev, status: updated.status } : prev);
      setAlerts((prev) => prev.map((a) => (a.id === alertId ? { ...a, status: updated.status } : a)));
      notify(`Status updated to "${pendingStatus}".`, 'success');
      setStatusUpdateOpen(false);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Status update failed.', 'error');
    } finally {
      setUpdatingStatus(false);
    }
  };

  // ── manual alert ──────────────────────────────────────

  const executeManualAlert = async () => {
    setSubmittingManual(true);
    setLastOutcomeMessage(null);
    try {
      const res = await outbreakService.createManual({
        disease_class: manDisease.trim(),
        region: manRegion.trim(),
        woreda: manWoreda.trim() || undefined,
        kebele: manKebele.trim() || undefined,
        risk_level: manRiskLevel || undefined,
        risk_score: manRiskScore.trim() ? Number(manRiskScore) : undefined,
        message: manMessage.trim() || undefined,
      });
      const outcome = (res as any)?.message || 'Manual outbreak alert created.';
      setLastOutcomeMessage(outcome);
      notify(outcome, 'success');
      setConfirmManualOpen(false);
      setManualModalOpen(false);
      void loadAlerts();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Manual outbreak creation failed.', 'error');
      setConfirmManualOpen(false);
    } finally {
      setSubmittingManual(false);
    }
  };

  // ── automatic evaluation ──────────────────────────────

  const executeAutoEvaluation = async () => {
    setSubmittingAuto(true);
    setLastOutcomeMessage(null);
    try {
      const res = await outbreakService.runAutomatic({
        disease_class: autoDisease.trim(),
        region: autoRegion.trim(),
        woreda: autoWoreda.trim() || undefined,
        analysis_period_days: autoDays.trim() ? Number(autoDays) : undefined,
      });
      const r = res as any;
      const analysis = r?.analysis || {};
      const riskSummary = analysis?.risk_level
        ? ` Risk: ${analysis.risk_level} (score ${analysis.outbreak_risk_score ?? '—'}).`
        : '';
      const outcome = r?.alert_created
        ? `Alert${r?.alert_id ? ` #${r.alert_id}` : ''} created.${riskSummary}`
        : r?.duplicate
          ? `No new alert — a matching alert is within cooldown.${riskSummary}`
          : r?.alert_required === false
            ? `No threshold met. ${analysis.total_diagnoses ?? 0} diagnoses, ${analysis.affected_farmers ?? 0} affected farmers.${riskSummary}`
            : r?.message || 'Evaluation completed.';
      setLastOutcomeMessage(outcome);
      notify(outcome, 'info');
      setConfirmAutoOpen(false);
      setAutoModalOpen(false);
      await loadAlerts();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Automatic evaluation failed.', 'error');
      setConfirmAutoOpen(false);
    } finally {
      setSubmittingAuto(false);
    }
  };

  // ── render ────────────────────────────────────────────

  const inputClass = 'px-3 py-1.5 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 w-full';

  return (
    <AppShell
      title={t('navAdminOutbreaks')}
      subtitle="Centralised outbreak management — monitor alerts, manage statuses, trigger notifications."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/admin/regional-alerts"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-600 rounded-lg whitespace-nowrap"
          >
            <BellRing className="w-3.5 h-3.5" />
            <span>Regional Alert</span>
          </Link>
          <Link
            to="/admin/outbreaks/sms"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-800 hover:bg-sky-700 rounded-lg whitespace-nowrap"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>SMS Dispatch</span>
          </Link>
          <button
            type="button"
            onClick={loadAlerts}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 border border-stone-300 dark:border-stone-700 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{t('refresh')}</span>
          </button>
          <button
            type="button"
            onClick={() => setAutoModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-stone-800 dark:text-stone-100 border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
            <span>Auto Evaluation</span>
          </button>
          <button
            type="button"
            onClick={() => setManualModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Manual Alert</span>
          </button>
        </div>
      }
    >
      {/* Outcome banner */}
      {lastOutcomeMessage && (
        <div className="mb-5 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-3">
          <span>{lastOutcomeMessage}</span>
          <button type="button" onClick={() => setLastOutcomeMessage(null)} className="shrink-0 cursor-pointer text-stone-500 hover:text-stone-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Summary Cards */}
      <div className="mb-6 grid grid-cols-2 md:grid-cols-4 gap-3">
        <SummaryCard
          label="Total Outbreaks"
          value={summary.total}
          icon={<AlertOctagon className="w-5 h-5 text-stone-600 dark:text-stone-300" />}
        />
        <SummaryCard
          label="Active Alerts"
          value={summary.active_alerts}
          icon={<Clock className="w-5 h-5 text-amber-600" />}
          accent="text-amber-700 dark:text-amber-400"
        />
        <SummaryCard
          label="Affected Regions"
          value={summary.affected_regions}
          icon={<MapPin className="w-5 h-5 text-sky-600" />}
          accent="text-sky-700 dark:text-sky-400"
        />
        <SummaryCard
          label="Affected Kebeles"
          value={summary.affected_kebeles}
          icon={<Users className="w-5 h-5 text-purple-600" />}
          accent="text-purple-700 dark:text-purple-400"
        />
      </div>

      {/* Filters */}
      <div className="mb-6 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
        <div className="relative col-span-2 sm:col-span-3 lg:col-span-2">
          <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search alerts…"
            aria-label="Search outbreak alerts"
            className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 w-full"
          />
        </div>
        <input type="text" value={regionFilter} onChange={(e) => setRegionFilter(e.target.value)} placeholder="Region" className={inputClass} />
        <input type="text" value={woredaFilter} onChange={(e) => setWoredaFilter(e.target.value)} placeholder="Woreda" className={inputClass} />
        <input type="text" value={kebeleFilter} onChange={(e) => setKebeleFilter(e.target.value)} placeholder="Kebele" className={inputClass} />
        <input type="text" value={diseaseFilter} onChange={(e) => setDiseaseFilter(e.target.value)} placeholder="Disease" className={inputClass} />
        <div className="col-span-1 flex gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className={`${inputClass} flex-1`}
          >
            <option value="">All Statuses</option>
            {ALLOWED_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <select
          value={riskFilter}
          onChange={(e) => setRiskFilter(e.target.value)}
          aria-label="Filter by risk level"
          className={inputClass}
        >
          <option value="">All Risk Levels</option>
          <option value="low">Low</option>
          <option value="moderate">Moderate</option>
          <option value="high">High</option>
          <option value="critical">Critical</option>
          <option value="possible">Possible</option>
        </select>
        <button
          type="button"
          onClick={loadAlerts}
          className="col-span-2 sm:col-span-1 py-1.5 px-3 text-xs font-semibold text-white bg-emerald-800 rounded-lg cursor-pointer"
        >
          Apply
        </button>
      </div>

      {/* Alert table */}
      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState title="Could not load outbreak alerts" message={error} onRetry={loadAlerts} />
      ) : visibleAlerts.length === 0 ? (
        <EmptyState
          title={alerts.length === 0 ? 'No outbreak alerts recorded' : 'No matching alerts'}
          description={
            alerts.length === 0
              ? 'Alerts appear here as the system detects or admins create them.'
              : 'Adjust filters or search to find alerts.'
          }
        />
      ) : (
        <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-stone-200 dark:border-stone-800 text-xs font-semibold text-stone-500 bg-stone-50/60 dark:bg-stone-900/40">
                  <th className="py-3 px-4">ID</th>
                  <th className="py-3 px-4">Disease</th>
                  <th className="py-3 px-4">Location</th>
                  <th className="py-3 px-4">Risk</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Farmers</th>
                  <th className="py-3 px-4">Trigger</th>
                  <th className="py-3 px-4">Detected</th>
                  <th className="py-3 px-4 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200 dark:divide-stone-800">
                {visibleAlerts.map((al) => {
                  const alertId = al.id;
                  return (
                    <tr
                      key={String(alertId)}
                      onClick={() => void handleInspectAlert(alertId)}
                      className="hover:bg-stone-50/80 dark:hover:bg-stone-800/40 cursor-pointer"
                    >
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-stone-500">#{alertId}</td>
                      <td className="py-3 px-4 font-semibold text-stone-900 dark:text-stone-100 text-xs">
                        {al.disease_class.replace(/_/g, ' ')}
                      </td>
                      <td className="py-3 px-4 text-xs text-stone-600 dark:text-stone-400">
                        <span>{al.region}</span>
                        {al.woreda && <span className="text-stone-400 dark:text-stone-500"> · {al.woreda}</span>}
                        {al.kebele && <span className="text-stone-400 dark:text-stone-500"> · {al.kebele}</span>}
                      </td>
                      <td className="py-3 px-4"><RiskBadge level={al.risk_level} /></td>
                      <td className="py-3 px-4"><StatusBadge status={al.status} /></td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-stone-600 dark:text-stone-400">
                        {al.affected_farmers ?? '—'}
                      </td>
                      <td className="py-3 px-4 text-xs text-stone-500">{al.trigger_type || '—'}</td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-stone-500">
                        {al.created_at ? formatDateTime(al.created_at) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right text-xs font-semibold text-emerald-800 dark:text-emerald-400">
                        View
                      </td>
                    </tr>
                  );
                })}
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
          <div className="w-full max-w-lg rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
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
              <div className="space-y-1.5">
                <p className="text-stone-500 font-medium uppercase tracking-wide text-[10px]">Location</p>
                <p className="text-stone-800 dark:text-stone-100">
                  {selectedAlert.region}
                  {selectedAlert.woreda ? ` · ${selectedAlert.woreda}` : ''}
                  {selectedAlert.kebele ? ` · ${selectedAlert.kebele}` : ''}
                </p>
              </div>
              <div className="space-y-1.5">
                <p className="text-stone-500 font-medium uppercase tracking-wide text-[10px]">Risk</p>
                <RiskBadge level={selectedAlert.risk_level} />
                {selectedAlert.risk_score !== undefined && (
                  <p className="text-stone-500 font-mono tabular-nums">Score: {selectedAlert.risk_score}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <p className="text-stone-500 font-medium uppercase tracking-wide text-[10px]">Status</p>
                <StatusBadge status={selectedAlert.status} />
              </div>
              <div className="space-y-1.5">
                <p className="text-stone-500 font-medium uppercase tracking-wide text-[10px]">Trigger</p>
                <p className="text-stone-800 dark:text-stone-100">{selectedAlert.trigger_type || '—'}</p>
              </div>
              <div className="space-y-1.5">
                <p className="text-stone-500 font-medium uppercase tracking-wide text-[10px]">Affected Farmers</p>
                <p className="text-stone-800 dark:text-stone-100 font-mono tabular-nums">{selectedAlert.affected_farmers ?? '—'}</p>
              </div>
              <div className="space-y-1.5">
                <p className="text-stone-500 font-medium uppercase tracking-wide text-[10px]">Affected Kebeles</p>
                <p className="text-stone-800 dark:text-stone-100 font-mono tabular-nums">{selectedAlert.affected_kebeles ?? '—'}</p>
              </div>
              <div className="space-y-1.5">
                <p className="text-stone-500 font-medium uppercase tracking-wide text-[10px]">SMS Sent</p>
                <p className="text-stone-800 dark:text-stone-100 font-mono tabular-nums">
                  {selectedAlert.sms_sent ?? 0} / {selectedAlert.total_recipients ?? 0}
                  {(selectedAlert.sms_failed ?? 0) > 0 && (
                    <span className="ml-2 text-red-600 dark:text-red-400">{selectedAlert.sms_failed} failed</span>
                  )}
                </p>
              </div>
              <div className="space-y-1.5">
                <p className="text-stone-500 font-medium uppercase tracking-wide text-[10px]">Detected</p>
                <p className="text-stone-800 dark:text-stone-100 font-mono tabular-nums">{selectedAlert.created_at ? formatDateTime(selectedAlert.created_at) : '—'}</p>
              </div>
            </div>

            {/* Status management */}
            <div className="border-t border-stone-200 dark:border-stone-800 pt-4 space-y-3">
              <p className="text-xs font-semibold text-stone-700 dark:text-stone-200">Update Status</p>
              {statusUpdateOpen ? (
                <div className="flex items-center gap-2">
                  <select
                    value={pendingStatus}
                    onChange={(e) => setPendingStatus(e.target.value)}
                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900"
                  >
                    {ALLOWED_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <button
                    type="button"
                    disabled={updatingStatus}
                    onClick={() => void handleUpdateStatus()}
                    className="px-3 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-700 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    {updatingStatus ? 'Saving…' : 'Save'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusUpdateOpen(false)}
                    className="px-3 py-2 text-xs text-stone-600 dark:text-stone-300 bg-stone-100 dark:bg-stone-800 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setStatusUpdateOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 border border-stone-300 dark:border-stone-700 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                  Change Status
                </button>
              )}
            </div>

            {/* SMS quick-links */}
            <div className="border-t border-stone-200 dark:border-stone-800 pt-4 flex flex-wrap gap-2">
              <Link
                to="/admin/outbreaks/sms"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-sky-800 hover:bg-sky-700 rounded-lg"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Go to SMS Dispatch
              </Link>
              <Link
                to="/admin/regional-alerts"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-600 rounded-lg"
              >
                <BellRing className="w-3.5 h-3.5" />
                Send Regional Alert
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* ── Manual Alert Modal ─────────────────────────────── */}
      {manualModalOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <AlertOctagon className="w-4 h-4 text-red-700" />
                <h3 className="text-base font-bold text-stone-900 dark:text-stone-100 font-display">
                  Create Manual Outbreak Alert
                </h3>
              </div>
              <button type="button" onClick={() => setManualModalOpen(false)} className="text-stone-400 hover:text-stone-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!manDisease.trim() || !manRegion.trim()) {
                  notify('Disease class and region are required.', 'warning');
                  return;
                }
                setConfirmManualOpen(true);
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Disease Class *</label>
                  <input type="text" required value={manDisease} onChange={(e) => setManDisease(e.target.value)} placeholder="e.g. Northern_Leaf_Blight" className="w-full px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Region *</label>
                  <input type="text" required value={manRegion} onChange={(e) => setManRegion(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Woreda (optional)</label>
                  <input type="text" value={manWoreda} onChange={(e) => setManWoreda(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Kebele (optional)</label>
                  <input type="text" value={manKebele} onChange={(e) => setManKebele(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Risk Level</label>
                  <select value={manRiskLevel} onChange={(e) => setManRiskLevel(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900">
                    <option value="low">Low</option>
                    <option value="moderate">Moderate</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Risk Score (optional)</label>
                  <input type="number" step="0.01" value={manRiskScore} onChange={(e) => setManRiskScore(e.target.value)} placeholder="0–100" className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Advisory Message (optional)</label>
                <textarea rows={2} value={manMessage} onChange={(e) => setManMessage(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900" />
              </div>
              <div className="flex items-center justify-end gap-3 pt-2">
                <button type="button" onClick={() => setManualModalOpen(false)} className="px-4 py-2 text-xs font-medium text-stone-700 dark:text-stone-300 bg-stone-100 dark:bg-stone-800 rounded-lg cursor-pointer">{t('cancel')}</button>
                <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-600 rounded-lg cursor-pointer">Review & Send</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Auto Evaluation Modal ──────────────────────────── */}
      {autoModalOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-stone-900 dark:text-stone-100 font-display">
                Automatic Outbreak Evaluation
              </h3>
              <button type="button" onClick={() => setAutoModalOpen(false)} className="text-stone-400 hover:text-stone-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!autoDisease.trim() || !autoRegion.trim()) {
                  notify('Disease class and region are required.', 'warning');
                  return;
                }
                setConfirmAutoOpen(true);
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-medium mb-1">Disease Class *</label>
                <input type="text" required value={autoDisease} onChange={(e) => setAutoDisease(e.target.value)} placeholder="e.g. Gray_Leaf_Spot" className="w-full px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Region *</label>
                <input type="text" required value={autoRegion} onChange={(e) => setAutoRegion(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Woreda (optional)</label>
                  <input type="text" value={autoWoreda} onChange={(e) => setAutoWoreda(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Analysis Window (days)</label>
                  <input type="number" min="1" max="90" value={autoDays} onChange={(e) => setAutoDays(e.target.value)} className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900" />
                </div>
              </div>
              <div className="flex items-center justify-end gap-3 pt-2">
                <button type="button" onClick={() => setAutoModalOpen(false)} className="px-4 py-2 text-xs font-medium text-stone-700 dark:text-stone-300 bg-stone-100 dark:bg-stone-800 rounded-lg cursor-pointer">{t('cancel')}</button>
                <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 rounded-lg cursor-pointer">Run Evaluation</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Confirm Dialogs ────────────────────────────────── */}
      <ConfirmDialog
        open={confirmManualOpen}
        title="Confirm Manual Outbreak Alert"
        description={`Trigger a ${manRiskLevel.toUpperCase()} outbreak alert for ${manDisease} in ${manRegion}${manWoreda ? ` (${manWoreda})` : ''}? This may send notifications to opted-in farmers and extension agents.`}
        confirmLabel="Create Alert"
        variant="danger"
        loading={submittingManual}
        onConfirm={() => void executeManualAlert()}
        onCancel={() => setConfirmManualOpen(false)}
      />
      <ConfirmDialog
        open={confirmAutoOpen}
        title="Confirm Automatic Evaluation"
        description={`Run automatic outbreak threshold analysis for ${autoDisease} in ${autoRegion} over the past ${autoDays} day(s)?`}
        confirmLabel="Run Evaluation"
        variant="primary"
        loading={submittingAuto}
        onConfirm={() => void executeAutoEvaluation()}
        onCancel={() => setConfirmAutoOpen(false)}
      />
    </AppShell>
  );
};
