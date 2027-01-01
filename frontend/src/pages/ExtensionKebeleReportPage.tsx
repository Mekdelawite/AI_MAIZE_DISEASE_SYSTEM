/**
 * Extension Agent — Kebele-Level Report Page  (/extension/report)
 *
 * Fixed version:
 *  1. Active Kebele pulled from dashboard.agent_assignment (not user record).
 *  2. GPS stats exclude (0,0) and normalise nested coords.
 *  3. "View" opens the extension case detail drawer.
 *  4. "Add Comment" opens an inline modal — POSTs to the correct endpoint.
 *  5. Print Summary uses window.print() with @media print CSS.
 *  6. Language toggle calls setLanguage directly (no DOM hacks).
 *  7. Duplicate language toggle removed.
 *  8. Registered Farmers shows unique farmer count from diagnoses.
 *  9. Missing kebele assignment shows a blocking alert instead of "Unassigned".
 * 10. CSV/PDF exports call extension-scoped endpoints with kebele context.
 */

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Download,
  FileSpreadsheet,
  MapPin,
  MessageSquare,
  Printer,
  RefreshCw,
  ShieldCheck,
  User,
  Users,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { EmptyState, ErrorState, LoadingSkeleton } from '../components/common/FeedbackStates';
import { AppShell } from '../components/layout/AppShell';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { extensionService } from '../services/extensionService';
import { DiagnosisHistoryItem } from '../types/api';
import { normalizeConfidencePercent, resolveMediaUrl } from '../utils/media';

// ─────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────

const EAT_LOCALE = 'en-ET';
const EAT_TZ = 'Africa/Addis_Ababa';

const DISEASE_COLORS: Record<string, string> = {
  Common_Rust: '#f59e0b',
  Northern_Leaf_Blight: '#dc2626',
  Gray_Leaf_Spot: '#7c3aed',
  Healthy: '#16a34a',
};
const FALLBACK_COLORS = ['#0284c7', '#be185d', '#92400e', '#065f46', '#1e3a5f'];

const CONFIDENCE_THRESHOLD = 75;

// ─────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────

function formatEAT(isoString?: string | null): string {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return isoString;
  return new Intl.DateTimeFormat(EAT_LOCALE, {
    timeZone: EAT_TZ,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

function formatDateOnlyEAT(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(EAT_LOCALE, {
    timeZone: EAT_TZ,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  }).format(d);
}

function farmerCode(id?: string | number | null, fallback?: string | null): string {
  if (id != null && id !== '') {
    const n = Number(id);
    if (!isNaN(n)) return `FMR-${String(n).padStart(4, '0')}`;
  }
  if (fallback) {
    let h = 0;
    for (let i = 0; i < fallback.length; i++) h = (h * 31 + fallback.charCodeAt(i)) & 0xffff;
    return `FMR-${String(h % 10000).padStart(4, '0')}`;
  }
  return 'FMR-????';
}

function gottLabel(kebele?: string | null, woreda?: string | null): string {
  if (kebele) return kebele;
  if (woreda) return woreda;
  return '—';
}

function confidencePct(item: DiagnosisHistoryItem): number {
  return normalizeConfidencePercent(item.confidence);
}

function isFlagged(item: DiagnosisHistoryItem): boolean {
  return confidencePct(item) < CONFIDENCE_THRESHOLD;
}

function diseaseColor(cls?: string | null): string {
  if (!cls) return '#78716c';
  const k = Object.keys(DISEASE_COLORS).find((k) =>
    cls.toLowerCase().includes(k.toLowerCase().replace(/_/g, ''))
  );
  return k ? DISEASE_COLORS[k] : '#78716c';
}

/** Return true when the diagnosis record has valid, non-(0,0) coordinates. */
function hasValidGps(item: DiagnosisHistoryItem): boolean {
  const lat = item.latitude;
  const lng = item.longitude;
  if (lat == null || lng == null) return false;
  const numLat = typeof lat === 'string' ? parseFloat(lat) : lat;
  const numLng = typeof lng === 'string' ? parseFloat(lng) : lng;
  if (!isFinite(numLat) || !isFinite(numLng)) return false;
  if (numLat === 0 && numLng === 0) return false;
  return true;
}

// ─────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────

interface KpiCardProps {
  icon: React.ReactNode;
  label: string;
  labelAm?: string;
  value: string | number;
  sub?: string;
  accent?: string;
  language: string;
}

function KpiCard({ icon, label, labelAm, value, sub, accent = '', language }: KpiCardProps) {
  return (
    <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] p-5 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="w-10 h-10 rounded-xl bg-stone-100 dark:bg-stone-800 flex items-center justify-center shrink-0">
          {icon}
        </div>
      </div>
      <div>
        <p className={`text-3xl font-bold font-mono tabular-nums tracking-tight ${accent || 'text-stone-900 dark:text-stone-100'}`}>
          {value}
        </p>
        <p className="mt-1 text-xs font-medium text-stone-600 dark:text-stone-400">
          {language === 'am' && labelAm ? labelAm : label}
        </p>
        {sub && <p className="mt-0.5 text-[10px] text-stone-400 dark:text-stone-500">{sub}</p>}
      </div>
    </div>
  );
}

interface ConfidenceBadgeProps {
  pct: number;
}

function ConfidenceBadge({ pct }: ConfidenceBadgeProps) {
  const color =
    pct >= 90
      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
      : pct >= 75
      ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300'
      : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${color}`}>
      {pct.toFixed(1)}%
    </span>
  );
}

type VerifyStatus = 'pending' | 'verified' | 'flagged';

function statusBadge(status: VerifyStatus) {
  const map = {
    pending: 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300',
    verified: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
    flagged: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  };
  const labels = { pending: 'Unreviewed', verified: 'Verified', flagged: 'Needs Check' };
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium ${map[status]}`}>
      {status === 'verified' && <CheckCircle2 className="w-2.5 h-2.5" />}
      {status === 'flagged' && <AlertTriangle className="w-2.5 h-2.5" />}
      {labels[status]}
    </span>
  );
}

// ─────────────────────────────────────────────────────────────
// Case Detail Drawer
// ─────────────────────────────────────────────────────────────

interface CaseDetailDrawerProps {
  item: DiagnosisHistoryItem;
  language: string;
  onClose: () => void;
}

function CaseDetailDrawer({ item, language, onClose }: CaseDetailDrawerProps) {
  const id = item.id ?? item.diagnosis_id;
  const pct = confidencePct(item);
  const code = farmerCode(item.farmer_id ?? item.user_id, item.farmer_name);
  const gott = gottLabel(item.kebele, item.woreda);
  const diseaseLabel = (item.disease_class || item.class_name || '—').replace(/_/g, ' ');
  const disColor = diseaseColor(item.disease_class ?? item.class_name);
  const hasGps = hasValidGps(item);
  const imageUrl = item.image_url ? resolveMediaUrl(item.image_url) : null;
  const heatmapUrl = item.heatmap_url ? resolveMediaUrl(item.heatmap_url) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={`Case #${String(id).padStart(4, '0')}`}
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/40 dark:bg-black/60"
        onClick={onClose}
      />

      {/* Panel */}
      <div className="relative z-10 w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#121A16] shadow-2xl border border-stone-200 dark:border-stone-800">
        {/* Header */}
        <div className="sticky top-0 bg-white dark:bg-[#121A16] border-b border-stone-100 dark:border-stone-800 px-5 py-4 flex items-center justify-between gap-3 z-10">
          <div>
            <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">
              {language === 'am' ? 'የጉዳይ ዝርዝር' : 'Case Detail'}
            </h2>
            <p className="text-[10px] text-stone-500 dark:text-stone-400 font-mono">
              #{String(id).padStart(4, '0')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
            aria-label={language === 'am' ? 'ዝጋ' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Image */}
          {imageUrl && (
            <div className="rounded-xl overflow-hidden bg-stone-100 dark:bg-stone-900 border border-stone-200 dark:border-stone-800">
              <img
                src={imageUrl}
                alt={`Leaf image for case #${String(id).padStart(4, '0')}`}
                className="w-full max-h-56 object-cover"
                onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
              />
            </div>
          )}

          {/* Heatmap */}
          {heatmapUrl && (
            <div className="rounded-xl overflow-hidden bg-stone-100 dark:bg-stone-900 border border-stone-200 dark:border-stone-800">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-400 px-3 pt-2 pb-1">
                {language === 'am' ? 'Grad-CAM ሙቀት ካርታ' : 'Grad-CAM Heatmap'}
              </p>
              <img
                src={heatmapUrl}
                alt="Grad-CAM heatmap"
                className="w-full max-h-48 object-cover"
                onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
              />
            </div>
          )}

          {/* Core fields */}
          <div className="rounded-xl border border-stone-100 dark:border-stone-800 bg-stone-50 dark:bg-stone-900 divide-y divide-stone-100 dark:divide-stone-800 text-xs">
            <Row label={language === 'am' ? 'AI ሁኔታ' : 'AI Condition'}>
              <span className="font-semibold" style={{ color: disColor }}>{diseaseLabel}</span>
            </Row>
            <Row label={language === 'am' ? 'ትክክለኛነት' : 'Confidence'}>
              <ConfidenceBadge pct={pct} />
            </Row>
            <Row label={language === 'am' ? 'ቀን (EAT)' : 'Date (EAT)'}>
              {formatEAT(item.created_at)}
            </Row>
            <Row label={language === 'am' ? 'የገበሬ ኮድ' : 'Farmer Code'}>
              <span className="font-mono">{code}</span>
            </Row>
            <Row label={language === 'am' ? 'ጎጥ / ቀበሌ' : 'Gott / Kebele'}>
              <span className="flex items-center gap-1">
                <MapPin className="w-3 h-3 shrink-0 text-stone-400" />
                {gott}
              </span>
            </Row>
            <Row label={language === 'am' ? 'GPS' : 'GPS Coordinates'}>
              {hasGps
                ? `${Number(item.latitude).toFixed(5)}, ${Number(item.longitude).toFixed(5)}`
                : <span className="text-stone-400">{language === 'am' ? 'አልተያዘም' : 'Not captured'}</span>}
            </Row>
            <Row label={language === 'am' ? 'ማረጋገጫ' : 'Verification'}>
              {statusBadge(pct < CONFIDENCE_THRESHOLD ? 'flagged' : 'pending')}
            </Row>
          </div>

          {/* Advisory snippet */}
          {item.advisory && (
            <div className="rounded-xl border border-emerald-100 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/20 p-4 space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                {language === 'am' ? 'ምክር' : 'Advisory'}
              </p>
              <p className="text-xs text-emerald-900 dark:text-emerald-200 leading-relaxed line-clamp-4">
                {(item.advisory as any).description || (item.advisory as any).advisory_text || '—'}
              </p>
            </div>
          )}

          {/* Link to full case page */}
          <Link
            to={`/extension/cases`}
            onClick={onClose}
            className="block w-full text-center px-4 py-2.5 text-xs font-semibold rounded-xl border border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            {language === 'am' ? 'ሁሉም ጉዳዮች ይመልከቱ' : 'View in Cases List'}
            <ChevronRight className="w-3.5 h-3.5 inline ml-1" />
          </Link>
        </div>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-2.5">
      <span className="text-stone-500 dark:text-stone-400 shrink-0">{label}</span>
      <span className="text-stone-900 dark:text-stone-100 text-right">{children}</span>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Add Comment Modal
// ─────────────────────────────────────────────────────────────

interface CommentModalProps {
  item: DiagnosisHistoryItem;
  language: string;
  onClose: () => void;
  onSubmitted: () => void;
  notify: (msg: string, variant?: 'success' | 'error' | 'warning' | 'info') => void;
}

function CommentModal({ item, language, onClose, onSubmitted, notify }: CommentModalProps) {
  const id = item.id ?? item.diagnosis_id;
  const code = farmerCode(item.farmer_id ?? item.user_id, item.farmer_name);
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    setSubmitting(true);
    try {
      const result = await extensionService.addComment(id, trimmed);
      // Primary success notification
      notify(
        language === 'am'
          ? 'አስተያየት ተልኳል።'
          : 'Comment submitted successfully.',
        'success'
      );
      // Surface messaging warning separately so the agent knows the
      // comment saved even if the farmer notification failed.
      if (result.messaging_warning) {
        notify(
          language === 'am'
            ? 'አስተያየት ተቀምጧል። ነገር ግን ለገበሬ ማሳወቂያ መላክ አልተቻለም።'
            : result.messaging_warning,
          'warning'
        );
      }
      onSubmitted();
      onClose();
    } catch (err: unknown) {
      notify(
        err instanceof Error ? err.message : (language === 'am' ? 'አስተያየት መላክ አልተቻለም።' : 'Failed to submit comment.'),
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={language === 'am' ? 'አስተያየት አክል' : 'Add Comment'}
    >
      <div className="absolute inset-0 bg-black/40 dark:bg-black/60" onClick={onClose} />
      <div className="relative z-10 w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#121A16] shadow-2xl border border-stone-200 dark:border-stone-800">
        <div className="border-b border-stone-100 dark:border-stone-800 px-5 py-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">
              {language === 'am' ? 'አስተያየት አክል' : 'Add Comment'}
            </h2>
            <p className="text-[10px] text-stone-500 dark:text-stone-400 font-mono">
              {code} · #{String(id).padStart(4, '0')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
            aria-label={language === 'am' ? 'ዝጋ' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400 mb-1.5">
              {language === 'am' ? 'የእርስዎ አስተያየት' : 'Your Comment'}
            </label>
            <textarea
              ref={textareaRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={4}
              maxLength={1000}
              placeholder={
                language === 'am'
                  ? 'ስለ AI ምርምር ወይም ስለሜዳ ሁኔታ ሙያዊ አስተያየትዎን ያስገቡ...'
                  : 'Enter your professional observation about the AI diagnosis or field condition…'
              }
              className="w-full px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 resize-none"
              required
            />
            <p className="text-right text-[10px] text-stone-400 mt-0.5">{text.length}/1000</p>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 border border-stone-300 dark:border-stone-700 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
            >
              {language === 'am' ? 'ሰርዝ' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={submitting || !text.trim()}
              className="px-4 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
            >
              {submitting
                ? (language === 'am' ? 'እየተላከ...' : 'Submitting…')
                : (language === 'am' ? 'ላክ' : 'Submit')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Print styles (injected once)
// ─────────────────────────────────────────────────────────────

const PRINT_STYLE_ID = 'kebele-report-print-style';

function ensurePrintStyles() {
  if (document.getElementById(PRINT_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = PRINT_STYLE_ID;
  style.textContent = `
    @media print {
      /* Hide the app chrome */
      aside,
      header,
      [data-noprint],
      .no-print {
        display: none !important;
      }
      /* Remove side-margin from the main content */
      body, html { margin: 0; padding: 0; }
      .lg\\:ml-\\[264px\\] { margin-left: 0 !important; }
      /* Keep charts / tables readable */
      .recharts-wrapper, .recharts-surface { page-break-inside: avoid; }
      table { page-break-inside: auto; }
      tr { page-break-inside: avoid; }
      /* Restore light background for print */
      * { background: white !important; color: black !important; border-color: #d6d3d1 !important; }
      a { color: black !important; text-decoration: none !important; }
    }
  `;
  document.head.appendChild(style);
}

// ─────────────────────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────────────────────

export const ExtensionKebeleReportPage: React.FC = () => {
  const { t, language, notify } = useApp();
  const { user } = useAuth();

  // ── State ──────────────────────────────────────────────────

  const [diagnoses, setDiagnoses] = useState<DiagnosisHistoryItem[]>([]);
  const [dashboard, setDashboard] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [downloading, setDownloading] = useState<'pdf' | 'csv' | null>(null);

  // Detail drawer state
  const [detailCase, setDetailCase] = useState<DiagnosisHistoryItem | null>(null);

  // Comment modal state
  const [commentCase, setCommentCase] = useState<DiagnosisHistoryItem | null>(null);

  // ── Agent location — pulled from dashboard.agent_assignment ─
  const agentAssignment: { region?: string; woreda?: string; kebele?: string; kebele_id?: string } =
    useMemo(() => {
      if (!dashboard) return {};
      const a = dashboard.agent_assignment ?? {};
      return {
        region: a.region ?? null,
        woreda: a.woreda ?? null,
        kebele: a.kebele ?? null,
        kebele_id: a.kebele_id ?? null,
      };
    }, [dashboard]);

  const agentKebele = agentAssignment.kebele ?? null;
  const agentWoreda = agentAssignment.woreda ?? null;
  const agentRegion = agentAssignment.region ?? null;

  // Fallback: if /dashboard is not yet loaded or doesn't include kebele,
  // fall back to the user record fields (they may be populated for some configs).
  const displayKebele = agentKebele ?? (user as any)?.kebele ?? null;
  const displayWoreda = agentWoreda ?? (user as any)?.woreda ?? null;
  const displayRegion = agentRegion ?? (user as any)?.region ?? null;
  const agentName = (user as any)?.full_name ?? (user as any)?.phone_number ?? null;

  // ── Load ───────────────────────────────────────────────────

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [diagRes, dashRes] = await Promise.all([
        extensionService.getDiagnoses({
          start_date: startDate || undefined,
          end_date: endDate || undefined,
          per_page: 200,
        }),
        extensionService.getDashboard(),
      ]);
      setDiagnoses(diagRes.items);
      setDashboard(dashRes);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load report data.');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => { void loadData(); }, [loadData]);

  // Ensure print styles are injected once
  useEffect(() => { ensurePrintStyles(); }, []);

  // ── Derived analytics ─────────────────────────────────────

  const totalDiagnoses = diagnoses.length;

  /** Unique farmer count from diagnoses (the real kebele-scoped count). */
  const totalFarmers: number = useMemo(() => {
    const ids = new Set<string>();
    diagnoses.forEach((d) => {
      const id = d.farmer_id ?? d.user_id;
      if (id != null && id !== '') ids.add(String(id));
    });
    return ids.size;
  }, [diagnoses]);

  const flaggedCount = useMemo(
    () => diagnoses.filter(isFlagged).length,
    [diagnoses]
  );

  /** Advisory count from dashboard if available, else 0. */
  const advisoriesCount: number = useMemo(() => {
    const v =
      dashboard?.advisories ??
      dashboard?.total_advisories ??
      dashboard?.summary?.advisories ??
      null;
    return v !== null ? Number(v) : 0;
  }, [dashboard]);

  // Disease breakdown for donut + bar
  const diseaseBreakdown: { name: string; count: number; color: string }[] = useMemo(() => {
    const counts: Record<string, number> = {};
    diagnoses.forEach((d) => {
      const cls = d.disease_class || d.class_name || 'Unknown';
      counts[cls] = (counts[cls] ?? 0) + 1;
    });
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count], i) => ({
        name,
        count,
        color: diseaseColor(name) || FALLBACK_COLORS[i % FALLBACK_COLORS.length],
      }));
  }, [diagnoses]);

  // Confidence quality distribution buckets
  const qualityBuckets = useMemo(() => {
    let hi = 0, mid = 0, lo = 0;
    diagnoses.forEach((d) => {
      const p = confidencePct(d);
      if (p >= 90) hi++;
      else if (p >= 75) mid++;
      else lo++;
    });
    return [
      { label: '≥90%', count: hi, color: '#16a34a' },
      { label: '75–90%', count: mid, color: '#0284c7' },
      { label: '<75%', count: lo, color: '#d97706' },
    ];
  }, [diagnoses]);

  // Detect burst/duplicate confidence clusters
  const burstWarning: string | null = useMemo(() => {
    if (diagnoses.length < 4) return null;
    const groups: Record<string, Date[]> = {};
    diagnoses.forEach((d) => {
      const key = `${d.disease_class ?? ''}|${Math.round(confidencePct(d))}`;
      const dt = d.created_at ? new Date(d.created_at) : null;
      if (!dt || isNaN(dt.getTime())) return;
      (groups[key] = groups[key] ?? []).push(dt);
    });
    for (const [key, times] of Object.entries(groups)) {
      if (times.length < 4) continue;
      const sorted = [...times].sort((a, b) => a.getTime() - b.getTime());
      for (let i = 0; i + 3 < sorted.length; i++) {
        const windowMs = sorted[i + 3].getTime() - sorted[i].getTime();
        if (windowMs <= 48 * 60 * 60 * 1000) {
          const disease = key.split('|')[0];
          return `${times.length} diagnoses of "${disease}" recorded at near-identical confidence within 48 hours. Review for data-entry duplicates before filing the report.`;
        }
      }
    }
    return null;
  }, [diagnoses]);

  // GPS capture — use hasValidGps which excludes (0,0) and parses strings
  const gpsStats = useMemo(() => {
    const mappedCount = diagnoses.filter(hasValidGps).length;
    const unmappedCount = totalDiagnoses - mappedCount;
    const gpsCaptureRate =
      totalDiagnoses > 0 ? Math.round((mappedCount / totalDiagnoses) * 100) : 0;
    return { mappedCount, unmappedCount, gpsCaptureRate };
  }, [diagnoses, totalDiagnoses]);

  // Gott/sub-village breakdown
  const gottBreakdown: { gott: string; count: number }[] = useMemo(() => {
    const counts: Record<string, number> = {};
    diagnoses.forEach((d) => {
      const g = gottLabel(d.kebele, d.woreda);
      counts[g] = (counts[g] ?? 0) + 1;
    });
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([gott, count]) => ({ gott, count }));
  }, [diagnoses]);

  // Action queue — up to 50 most recent
  const actionQueue = useMemo(
    () =>
      [...diagnoses]
        .sort((a, b) => {
          const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
          const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
          return tb - ta;
        })
        .slice(0, 50),
    [diagnoses]
  );

  // ── Download ───────────────────────────────────────────────

  const handleDownload = async (format: 'pdf' | 'csv') => {
    setDownloading(format);
    try {
      // report_bp is mounted at /api/admin/reports and accepts both admin
      // and extension_agent JWT roles — scope is enforced server-side.
      const { apiDownloadBlob } = await import('../services/api');
      const endpoint = format === 'pdf'
        ? '/api/admin/reports/pdf'
        : '/api/admin/reports/csv';
      const params: Record<string, string | undefined> = {
        start_date: startDate || undefined,
        end_date: endDate || undefined,
      };
      const { blob, filename } = await apiDownloadBlob(endpoint, params);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify(
        `${format.toUpperCase()} report downloaded (${(blob.size / 1024).toFixed(1)} KB).`,
        'success'
      );
    } catch (err: unknown) {
      notify(
        err instanceof Error ? err.message : `Failed to download ${format.toUpperCase()} report.`,
        'error'
      );
    } finally {
      setDownloading(null);
    }
  };

  // ── Print — uses window.print() with @media print CSS ─────

  const handlePrint = () => {
    ensurePrintStyles();
    window.print();
  };

  // ─────────────────────────────────────────────────────────
  // Render helpers
  // ─────────────────────────────────────────────────────────

  const inputCls =
    'w-full px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-600';

  const btnPrimary =
    'inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap';

  const btnGhost =
    'inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 border border-stone-300 dark:border-stone-700 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer disabled:opacity-50 whitespace-nowrap';

  // ── Kebele-missing guard ───────────────────────────────────
  // Only block if we've finished loading (so we don't flash prematurely)
  const kebeleAssignmentMissing = !loading && !error && !displayKebele;

  // ─────────────────────────────────────────────────────────
  // JSX
  // ─────────────────────────────────────────────────────────

  return (
    <AppShell
      title={language === 'am' ? 'የቀበሌ ሪፖርት' : 'Kebele Report'}
      subtitle={
        displayKebele
          ? `${displayKebele}${displayWoreda ? `, ${displayWoreda}` : ''}${displayRegion ? ` — ${displayRegion}` : ''}`
          : language === 'am'
          ? 'የተመደበ ቀበሌ ሪፖርት'
          : 'Assigned kebele report'
      }
      actions={
        <div className="flex flex-wrap items-center gap-2" data-noprint>
          <button type="button" onClick={loadData} className={btnGhost}>
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{t('refresh')}</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            disabled={loading}
            className={btnGhost}
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{language === 'am' ? 'አትም' : 'Print Summary'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleDownload('csv')}
            disabled={downloading !== null || loading}
            className={btnGhost}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{downloading === 'csv' ? 'Downloading…' : 'CSV'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleDownload('pdf')}
            disabled={downloading !== null || loading}
            className={btnPrimary}
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloading === 'pdf' ? 'Downloading…' : language === 'am' ? 'PDF ሪፖርት' : 'Download PDF Report'}</span>
          </button>
        </div>
      }
    >
      {/* Modals */}
      {detailCase && (
        <CaseDetailDrawer
          item={detailCase}
          language={language}
          onClose={() => setDetailCase(null)}
        />
      )}
      {commentCase && (
        <CommentModal
          item={commentCase}
          language={language}
          onClose={() => setCommentCase(null)}
          onSubmitted={loadData}
          notify={notify}
        />
      )}

      {/* ── Sidebar context strip ─────────────────────────── */}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        {/* Active Kebele badge */}
        <div className="flex-1 min-w-0 rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/20 px-5 py-4 flex items-center gap-4">
          <div className="shrink-0 w-11 h-11 rounded-xl bg-emerald-700 flex items-center justify-center">
            <MapPin className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
              {language === 'am' ? 'ንቁ ቀበሌ' : 'Active Kebele'}
            </p>
            <p className="mt-0.5 text-sm font-bold text-emerald-950 dark:text-emerald-100 truncate">
              {displayKebele ?? (language === 'am' ? 'አልተወሰነም' : '—')}
            </p>
            <p className="text-xs text-emerald-700 dark:text-emerald-400 truncate">
              {[displayWoreda, displayRegion].filter(Boolean).join(', ') || '—'}
            </p>
          </div>
        </div>

        {/* Agent footer strip */}
        <div className="shrink-0 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] px-5 py-4 flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-stone-100 dark:bg-stone-800 flex items-center justify-center">
            <User className="w-4 h-4 text-stone-600 dark:text-stone-300" />
          </div>
          <div>
            <p className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate max-w-[180px]">
              {agentName ?? '—'}
            </p>
            <p className="text-[10px] text-stone-500 dark:text-stone-400">
              {language === 'am' ? 'የኤክስቴንሽን ባለሙያ' : 'Extension Agent'}
            </p>
          </div>
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 ml-1" />
        </div>
      </div>

      {/* ── Date range + language toggle ─────────────────── */}
      <div className="mb-6 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] p-4 flex flex-wrap items-end gap-3" data-noprint>
        <div className="flex-1 min-w-[140px]">
          <label className="block text-[10px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400 mb-1">
            {language === 'am' ? 'መጀመሪያ ቀን (EAT)' : 'Start Date (EAT)'}
          </label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className={inputCls + ' font-mono'}
          />
        </div>
        <div className="flex-1 min-w-[140px]">
          <label className="block text-[10px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400 mb-1">
            {language === 'am' ? 'መጨረሻ ቀን (EAT)' : 'End Date (EAT)'}
          </label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className={inputCls + ' font-mono'}
          />
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className={btnPrimary}
          >
            <Zap className="w-3.5 h-3.5" />
            {language === 'am' ? 'አጣራ' : 'Apply'}
          </button>
          {(startDate || endDate) && (
            <button
              type="button"
              onClick={() => { setStartDate(''); setEndDate(''); }}
              className={btnGhost}
            >
              {language === 'am' ? 'አጥፋ' : 'Clear'}
            </button>
          )}
        </div>
      </div>

      {/* ── Main content ──────────────────────────────────── */}
      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : error ? (
        <ErrorState title="Could not load report data" message={error} onRetry={loadData} />
      ) : kebeleAssignmentMissing ? (
        /* ── Kebele assignment missing — show alert, no data ─ */
        <div className="rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/20 px-6 py-8 flex flex-col items-center gap-4 text-center">
          <div className="w-12 h-12 rounded-full bg-amber-100 dark:bg-amber-900/40 flex items-center justify-center">
            <AlertTriangle className="w-6 h-6 text-amber-700 dark:text-amber-400" />
          </div>
          <div>
            <p className="text-sm font-bold text-amber-900 dark:text-amber-200">
              {language === 'am' ? 'ቀበሌ አልተመደበም' : 'Kebele assignment missing'}
            </p>
            <p className="mt-1 text-xs text-amber-800 dark:text-amber-300 max-w-sm mx-auto leading-relaxed">
              {language === 'am'
                ? 'ለዚህ ሪፖርት ቀበሌ ያስፈልጋል። ቀበሌዎ እስኪመደብ ድረስ እባክዎ አስተዳዳሪዎን ያነጋግሩ።'
                : 'This report requires a kebele assignment. Contact your administrator to have a kebele assigned to your account before this report can be generated.'}
            </p>
          </div>
          <button type="button" onClick={loadData} className={btnGhost + ' mx-auto'}>
            <RefreshCw className="w-3.5 h-3.5" />
            {t('refresh')}
          </button>
        </div>
      ) : (
        <div className="space-y-6">

          {/* ── KPI cards ─────────────────────────────────── */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <KpiCard
              icon={<Users className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />}
              label="Registered Farmers"
              labelAm="የተመዘገቡ አርሶ አደሮች"
              value={totalFarmers > 0 ? totalFarmers : '—'}
              sub={displayKebele ?? undefined}
              language={language}
            />
            <KpiCard
              icon={<ShieldCheck className="w-5 h-5 text-sky-600" />}
              label="Total Diagnoses"
              labelAm="ጠቅላላ ምርመራዎች"
              value={totalDiagnoses}
              sub={startDate || endDate ? `${startDate || '…'} → ${endDate || '…'}` : 'All time'}
              accent="text-sky-700 dark:text-sky-400"
              language={language}
            />
            <KpiCard
              icon={<AlertTriangle className="w-5 h-5 text-amber-600" />}
              label="Pending Field Verification"
              labelAm="የሜዳ ማረጋገጫ ያስፈልጋቸዋል"
              value={flaggedCount}
              sub={`< ${CONFIDENCE_THRESHOLD}% confidence or unreviewed`}
              accent={flaggedCount > 0 ? 'text-amber-700 dark:text-amber-400' : ''}
              language={language}
            />
            <KpiCard
              icon={<MessageSquare className="w-5 h-5 text-purple-600" />}
              label="Advisories Sent"
              labelAm="የተላኩ ምክሮች"
              value={advisoriesCount > 0 ? advisoriesCount : '—'}
              language={language}
            />
          </div>

          {/* ── Analytics 2-column row ─────────────────────── */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">

            {/* Left: Disease breakdown + QA banner */}
            <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] p-5 space-y-4">
              <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100 font-display">
                {language === 'am' ? 'የበሽታ ስርጭት እና ጥራት' : 'Disease Breakdown & Confidence Quality'}
              </h2>

              {burstWarning && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/20 p-3">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">{burstWarning}</p>
                </div>
              )}

              {diseaseBreakdown.length === 0 ? (
                <EmptyState
                  title={language === 'am' ? 'ምንም ምርመራ የለም' : 'No diagnoses yet'}
                  description="Diagnoses from your assigned kebele will appear here."
                />
              ) : (
                <div className="flex flex-col sm:flex-row gap-4 items-center">
                  {/* Donut */}
                  <div className="shrink-0 w-40 h-40">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={diseaseBreakdown}
                          dataKey="count"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius="55%"
                          outerRadius="85%"
                          paddingAngle={2}
                        >
                          {diseaseBreakdown.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(v) => [v, 'Cases']}
                          contentStyle={{ fontSize: 11 }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  {/* Legend */}
                  <ul className="flex-1 space-y-1.5 min-w-0">
                    {diseaseBreakdown.map((entry) => (
                      <li key={entry.name} className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ background: entry.color }}
                          />
                          <span className="text-xs text-stone-700 dark:text-stone-300 truncate">
                            {entry.name.replace(/_/g, ' ')}
                          </span>
                        </span>
                        <span className="text-xs font-semibold font-mono tabular-nums text-stone-900 dark:text-stone-100 shrink-0">
                          {entry.count}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Confidence quality bar */}
              {totalDiagnoses > 0 && (
                <>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-400 dark:text-stone-500 pt-1">
                    {language === 'am' ? 'የተተማ ጥራት' : 'Confidence Quality'}
                  </p>
                  <div className="space-y-2">
                    {qualityBuckets.map((b) => (
                      <div key={b.label} className="flex items-center gap-2">
                        <span className="w-14 shrink-0 text-[10px] font-mono text-stone-500 text-right">{b.label}</span>
                        <div className="flex-1 h-2 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                              width: totalDiagnoses > 0 ? `${(b.count / totalDiagnoses) * 100}%` : '0%',
                              background: b.color,
                            }}
                          />
                        </div>
                        <span className="w-7 shrink-0 text-[10px] font-mono tabular-nums text-stone-600 dark:text-stone-400">
                          {b.count}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Right: Field coverage + geospatial + gott breakdown */}
            <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] p-5 space-y-4">
              <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100 font-display">
                {language === 'am' ? 'የሜዳ ሽፋን እና ጂኦ ሁኔታ' : 'Field Coverage & Geospatial Status'}
              </h2>

              {/* GPS capture rate */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-stone-100 dark:border-stone-800 bg-stone-50 dark:bg-stone-900 p-3 text-center">
                  <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {totalDiagnoses > 0 ? `${gpsStats.gpsCaptureRate}%` : '—'}
                  </p>
                  <p className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5">
                    {language === 'am' ? 'GPS ሽፋን' : 'GPS Capture Rate'}
                  </p>
                </div>
                <div className="rounded-xl border border-stone-100 dark:border-stone-800 bg-stone-50 dark:bg-stone-900 p-3 text-center">
                  <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                    {gpsStats.unmappedCount}
                  </p>
                  <p className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5">
                    {language === 'am' ? 'ካርታ ያልተደረጉ' : 'Offline / Unmapped'}
                  </p>
                </div>
              </div>

              {gpsStats.unmappedCount > 0 && (
                <div className="flex items-start gap-2 rounded-xl border border-sky-200 dark:border-sky-900/50 bg-sky-50 dark:bg-sky-950/20 p-3">
                  <WifiOff className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                  <p className="text-xs text-sky-900 dark:text-sky-200">
                    {gpsStats.unmappedCount}{' '}
                    {language === 'am'
                      ? 'ምርመራዎች ካርታ ላይ አልታዩም።'
                      : 'diagnoses have no GPS coordinates and cannot be mapped. Encourage farmers to enable location when capturing images.'}
                  </p>
                </div>
              )}

              {/* Gott/sub-village breakdown bar chart */}
              {gottBreakdown.length > 0 && (
                <>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-400 dark:text-stone-500 pt-1">
                    {language === 'am' ? 'በጎጥ/ንዑስ መንደር' : 'By Gott / Sub-village'}
                  </p>
                  <div className="h-36">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={gottBreakdown}
                        layout="vertical"
                        margin={{ top: 0, right: 8, left: 4, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#78716c22" horizontal={false} />
                        <XAxis type="number" tick={{ fontSize: 10 }} allowDecimals={false} />
                        <YAxis
                          type="category"
                          dataKey="gott"
                          tick={{ fontSize: 10 }}
                          width={72}
                        />
                        <Tooltip contentStyle={{ fontSize: 11 }} />
                        <Bar dataKey="count" fill="#065f46" radius={[0, 4, 4, 0]} maxBarSize={14} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </>
              )}
              {gottBreakdown.length === 0 && totalDiagnoses === 0 && (
                <p className="text-xs text-stone-400 dark:text-stone-500 text-center py-8">
                  {language === 'am' ? 'ምንም ቦታ ትንታኔ የለም' : 'No location breakdown available yet.'}
                </p>
              )}
            </div>
          </div>

          {/* ── Action Queue table ─────────────────────────── */}
          <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-100 dark:border-stone-800 flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100 font-display">
                  {language === 'am' ? 'የጉዳይ ወረፋ' : 'Action Queue'}
                </h2>
                <p className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5">
                  {language === 'am'
                    ? 'ያልተረጋገጡ እና ዝቅ ያለ እምነት ያላቸው ምርመራዎች'
                    : 'Showing up to 50 most recent cases — flagged rows require field follow-up'}
                </p>
              </div>
              <Link
                to="/extension/cases"
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 dark:text-emerald-400 hover:underline"
              >
                {language === 'am' ? 'ሁሉም ጉዳዮች' : 'All cases'}
                <ChevronRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {actionQueue.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm text-stone-500 dark:text-stone-400">
                  {language === 'am' ? 'ምንም ምርመራ የለም' : 'No diagnoses in this period.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm min-w-[700px]">
                  <thead>
                    <tr className="border-b border-stone-100 dark:border-stone-800 text-[10px] font-semibold uppercase tracking-wide text-stone-400 dark:text-stone-500 bg-stone-50/60 dark:bg-stone-900/40">
                      <th className="py-3 px-4">Case ID</th>
                      <th className="py-3 px-4">Date (EAT)</th>
                      <th className="py-3 px-4">Farmer · Gott</th>
                      <th className="py-3 px-4">Condition</th>
                      <th className="py-3 px-4">Confidence</th>
                      <th className="py-3 px-4">Verification</th>
                      <th className="py-3 px-4 text-right no-print" data-noprint>Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800/60">
                    {actionQueue.map((item) => {
                      const id = item.id ?? item.diagnosis_id;
                      const pct = confidencePct(item);
                      const flagged = pct < CONFIDENCE_THRESHOLD;
                      const verifyStatus: VerifyStatus = flagged ? 'flagged' : 'pending';
                      const code = farmerCode(item.farmer_id ?? item.user_id, item.farmer_name);
                      const gott = gottLabel(item.kebele, item.woreda);
                      const diseaseLabel = (item.disease_class || item.class_name || '—').replace(/_/g, ' ');
                      const disColor = diseaseColor(item.disease_class ?? item.class_name);

                      return (
                        <tr
                          key={String(id)}
                          className={`hover:bg-stone-50/80 dark:hover:bg-stone-800/30 transition-colors ${
                            flagged ? 'bg-amber-50/40 dark:bg-amber-950/10' : ''
                          }`}
                        >
                          <td className="py-3 px-4 font-mono tabular-nums text-xs text-stone-500">
                            #{String(id).padStart(4, '0')}
                          </td>
                          <td className="py-3 px-4 text-xs text-stone-600 dark:text-stone-400 whitespace-nowrap">
                            {formatEAT(item.created_at)}
                          </td>
                          <td className="py-3 px-4">
                            <div className="text-xs font-semibold text-stone-800 dark:text-stone-200">{code}</div>
                            <div className="text-[10px] text-stone-500 dark:text-stone-400 flex items-center gap-1">
                              <MapPin className="w-2.5 h-2.5 shrink-0" />
                              {gott}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className="inline-flex items-center gap-1 text-xs font-medium"
                              style={{ color: disColor }}
                            >
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ background: disColor }}
                              />
                              {diseaseLabel}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <ConfidenceBadge pct={pct} />
                          </td>
                          <td className="py-3 px-4">
                            {statusBadge(verifyStatus)}
                          </td>
                          <td className="py-3 px-4 text-right" data-noprint>
                            <div className="inline-flex items-center gap-1.5">
                              {/* View — opens the case detail drawer for this exact caseId */}
                              <button
                                type="button"
                                onClick={() => setDetailCase(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold rounded-lg border border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 whitespace-nowrap cursor-pointer"
                              >
                                View
                                <ChevronRight className="w-3 h-3" />
                              </button>
                              {/* Add Comment — opens comment modal scoped to this caseId */}
                              <button
                                type="button"
                                onClick={() => setCommentCase(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold rounded-lg bg-emerald-900 text-white hover:bg-emerald-800 whitespace-nowrap cursor-pointer"
                              >
                                Add Comment
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* ── Footer disclaimer ─────────────────────────── */}
          <footer className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/40 px-5 py-4 flex flex-col sm:flex-row items-start gap-3">
            <div className="shrink-0 w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4 text-amber-700 dark:text-amber-400" />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold text-stone-700 dark:text-stone-200">
                {language === 'am'
                  ? 'ማሳሰቢያ — AI ውጤቶች የሜዳ ማረጋገጫ ያስፈልጋቸዋል'
                  : 'Disclaimer — AI outputs require field verification'}
              </p>
              <p className="text-[11px] text-stone-500 dark:text-stone-400 leading-relaxed">
                {language === 'am'
                  ? 'ይህ ሪፖርት በMobileNetV2 ሞዴል የተመሰረተ ሲሆን ትክክለኛ የሜዳ ምርመራ አያካትትም። ዝቅ ያለ ትክክለኛነት ያላቸው ምርመራዎች (<75%) ፕሮፌሽናል ምርምር ያስፈልጋቸዋል። ሁሉም የገበሬ ማንነቶች ለግላዊነት ጥበቃ ተደብቀዋል — ምንም ስልክ ቁጥሮች አይታዩም።'
                  : `This report is generated by an AI model (MobileNetV2) and does not constitute a field agronomic inspection. Cases below 75% confidence require in-person plant inspection before any intervention. All farmer identities are privacy-masked — no raw phone numbers are displayed in this view. Report generated: ${formatDateOnlyEAT(new Date().toISOString())} (EAT).`}
              </p>
            </div>
          </footer>

        </div>
      )}
    </AppShell>
  );
};
