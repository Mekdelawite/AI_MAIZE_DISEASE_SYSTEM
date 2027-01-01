/**
 * Admin Report Page  (/admin/reports)
 *
 * Full hierarchical drill-down: Region → Zone → Woreda → Kebele.
 * Preserves all existing routes, auth, brand theme, and PDF/CSV logic.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart2,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Home,
  Loader2,
  MapPin,
  Printer,
  RefreshCw,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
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
import { AppShell } from '../components/layout/AppShell';
import { useApp } from '../context/AppContext';
import { adminService } from '../services/adminService';

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

type Level = 'region' | 'zone' | 'woreda' | 'kebele';

interface GeoOption { id: string; name_en: string; parent_id?: string }

interface HierRow {
  id: string;
  name: string;
  parent_id: string | null;
  parent_name: string | null;
  total_diagnoses: number;
  healthy_cases: number;
  diseased_cases: number;
  total_farmers: number;
  active_agents: number;
  disease_breakdown: { disease_class: string; count: number; pct: number }[];
  last_activity: string | null;
}

interface HierData {
  level: string;
  summary: {
    total_units: number;
    units_with_activity: number;
    reporting_rate: number;
    total_diagnoses: number;
    healthy_cases: number;
    diseased_cases: number;
    total_farmers: number;
    active_agents: number;
  };
  disease_breakdown: { disease_class: string; count: number; pct: number }[];
  rows: HierRow[];
}

interface BreadcrumbItem {
  level: Level;
  id: string;
  name: string;
}

type SortKey = keyof Pick<HierRow,
  'name' | 'total_diagnoses' | 'diseased_cases' | 'healthy_cases' |
  'total_farmers' | 'active_agents'>;

type ReportPreview =
  | { kind: 'pdf'; url: string; filename: string }
  | { kind: 'csv'; filename: string; rows: string[][] }
  | null;

// ─────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────

const LEVEL_ORDER: Level[] = ['region', 'zone', 'woreda', 'kebele'];
const LEVEL_LABELS: Record<Level, string> = {
  region: 'Region', zone: 'Zone', woreda: 'Woreda', kebele: 'Kebele',
};
const DISEASE_PALETTE: Record<string, string> = {
  Common_Rust: '#f59e0b',
  Northern_Leaf_Blight: '#dc2626',
  Gray_Leaf_Spot: '#7c3aed',
  Healthy: '#16a34a',
};
const FALLBACK = ['#0284c7', '#be185d', '#92400e', '#065f46', '#1e3a5f'];

function dColor(cls: string, idx: number): string {
  return DISEASE_PALETTE[cls] ?? FALLBACK[idx % FALLBACK.length];
}

// ─────────────────────────────────────────────────────────────
// CSV helper
// ─────────────────────────────────────────────────────────────

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (c === ',' && !quoted) { row.push(field); field = ''; }
    else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      if (row.some(v => v.length > 0)) rows.push(row);
      row = []; field = '';
    } else field += c;
  }
  if (field.length || row.length) { row.push(field); if (row.some(v => v.length > 0)) rows.push(row); }
  return rows;
}

// ─────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────

function KpiCard({ icon, label, value, sub, accent }: {
  icon: React.ReactNode; label: string; value: string | number;
  sub?: string; accent?: string;
}) {
  return (
    <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] p-5 flex flex-col gap-2 min-w-0">
      <div className="w-9 h-9 rounded-xl bg-stone-100 dark:bg-stone-800 flex items-center justify-center shrink-0">{icon}</div>
      <p className={`text-2xl sm:text-3xl font-bold font-mono tabular-nums tracking-tight truncate ${accent ?? 'text-stone-900 dark:text-stone-100'}`}>{value}</p>
      <p className="text-xs font-medium text-stone-600 dark:text-stone-400 truncate">{label}</p>
      {sub && <p className="text-[10px] text-stone-400 dark:text-stone-500 line-clamp-2">{sub}</p>}
    </div>
  );
}

function StatusPill({ value, total }: { value: number; total: number }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  const color = pct === 0
    ? 'bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400'
    : pct < 30
    ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${color}`}>
      {value} <span className="ml-1 opacity-60">({pct}%)</span>
    </span>
  );
}

// ─────────────────────────────────────────────────────────────
// Main Page
// ─────────────────────────────────────────────────────────────

export const ReportsPage: React.FC = () => {
  const { notify } = useApp();

  // ── Cascading geography selectors ─────────────────────────
  const [regions, setRegions] = useState<GeoOption[]>([]);
  const [zones, setZones] = useState<GeoOption[]>([]);
  const [woredas, setWoredas] = useState<GeoOption[]>([]);

  const [selectedRegionId, setSelectedRegionId] = useState('');
  const [selectedZoneId, setSelectedZoneId] = useState('');
  const [selectedWoredaId, setSelectedWoredaId] = useState('');

  // ── Date / disease filters ──────────────────────────────
  const [diseaseClass, setDiseaseClass] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // ── View level + drill-down breadcrumbs ─────────────────
  const [viewLevel, setViewLevel] = useState<Level>('region');
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>([]);

  // ── Table sort ──────────────────────────────────────────
  const [sortKey, setSortKey] = useState<SortKey>('total_diagnoses');
  const [sortAsc, setSortAsc] = useState(false);

  // ── Stats data ──────────────────────────────────────────
  const [hierData, setHierData] = useState<HierData | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);

  // ── Export / preview ────────────────────────────────────
  const [downloadingFormat, setDownloadingFormat] = useState<'pdf' | 'csv' | null>(null);
  const [previewingFormat, setPreviewingFormat] = useState<'pdf' | 'csv' | null>(null);
  const [preview, setPreview] = useState<ReportPreview>(null);
  const [reportOutcome, setReportOutcome] = useState<string | null>(null);

  // ─────────────────────────────────────────────────────────
  // Load geography options
  // ─────────────────────────────────────────────────────────

  useEffect(() => {
    adminService.getExtensionAgentGeography('regions').then(setRegions).catch(() => {});
  }, []);

  useEffect(() => {
    setSelectedZoneId(''); setSelectedWoredaId(''); setZones([]); setWoredas([]);
    if (!selectedRegionId) return;
    adminService.getExtensionAgentGeography('zones', selectedRegionId).then(setZones).catch(() => {});
  }, [selectedRegionId]);

  useEffect(() => {
    setSelectedWoredaId(''); setWoredas([]);
    if (!selectedZoneId) return;
    adminService.getExtensionAgentGeography('woredas', selectedZoneId).then(setWoredas).catch(() => {});
  }, [selectedZoneId]);

  // ─────────────────────────────────────────────────────────
  // Load hierarchical stats
  // ─────────────────────────────────────────────────────────

  const loadStats = useCallback(async (
    level: Level,
    regionId: string,
    zoneId: string,
    woredaId: string,
  ) => {
    setStatsLoading(true);
    setStatsError(null);
    try {
      const data = await adminService.getHierarchicalStats({
        level,
        region_id: regionId || undefined,
        zone_id: zoneId || undefined,
        woreda_id: woredaId || undefined,
        disease_class: diseaseClass.trim() || undefined,
        start_date: startDate || undefined,
        end_date: endDate || undefined,
      });
      setHierData(data);
    } catch (err: unknown) {
      setStatsError(err instanceof Error ? err.message : 'Unable to load statistics.');
    } finally {
      setStatsLoading(false);
    }
  }, [diseaseClass, startDate, endDate]);

  // Auto-load on filter/level change
  useEffect(() => {
    void loadStats(viewLevel, selectedRegionId, selectedZoneId, selectedWoredaId);
  }, [loadStats, viewLevel, selectedRegionId, selectedZoneId, selectedWoredaId]);

  // ─────────────────────────────────────────────────────────
  // Drill-down
  // ─────────────────────────────────────────────────────────

  const drillDown = useCallback((row: HierRow) => {
    const currentIdx = LEVEL_ORDER.indexOf(viewLevel);
    if (currentIdx >= LEVEL_ORDER.length - 1) return; // already at kebele
    const nextLevel = LEVEL_ORDER[currentIdx + 1];

    setBreadcrumbs(prev => [...prev, { level: viewLevel, id: row.id, name: row.name }]);
    setViewLevel(nextLevel);

    // Set the parent filter for the next level
    if (viewLevel === 'region') { setSelectedRegionId(row.id); setSelectedZoneId(''); setSelectedWoredaId(''); }
    else if (viewLevel === 'zone') { setSelectedZoneId(row.id); setSelectedWoredaId(''); }
    else if (viewLevel === 'woreda') { setSelectedWoredaId(row.id); }
  }, [viewLevel]);

  const navigateBreadcrumb = useCallback((idx: number) => {
    // idx === -1 means "home" (back to top-level region view)
    const crumb = breadcrumbs[idx];
    const newCrumbs = breadcrumbs.slice(0, idx + 1);
    setBreadcrumbs(newCrumbs);

    if (idx === -1 || !crumb) {
      setViewLevel('region');
      setSelectedRegionId(''); setSelectedZoneId(''); setSelectedWoredaId('');
    } else {
      setViewLevel(LEVEL_ORDER[LEVEL_ORDER.indexOf(crumb.level) + 1] as Level);
      if (crumb.level === 'region') { setSelectedRegionId(crumb.id); setSelectedZoneId(''); setSelectedWoredaId(''); }
      else if (crumb.level === 'zone') { setSelectedZoneId(crumb.id); setSelectedWoredaId(''); }
      else if (crumb.level === 'woreda') { setSelectedWoredaId(crumb.id); }
    }
  }, [breadcrumbs]);

  // ─────────────────────────────────────────────────────────
  // Sorted table rows
  // ─────────────────────────────────────────────────────────

  const sortedRows = useMemo(() => {
    if (!hierData) return [];
    return [...hierData.rows].sort((a, b) => {
      const av = a[sortKey], bv = b[sortKey];
      if (typeof av === 'number' && typeof bv === 'number') return sortAsc ? av - bv : bv - av;
      return sortAsc
        ? String(av).localeCompare(String(bv))
        : String(bv).localeCompare(String(av));
    });
  }, [hierData, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc(a => !a);
    else { setSortKey(key); setSortAsc(false); }
  };

  // ─────────────────────────────────────────────────────────
  // Export helpers
  // ─────────────────────────────────────────────────────────

  const exportFilters = useMemo(() => ({
    disease_class: diseaseClass.trim() || undefined,
    start_date: startDate || undefined,
    end_date: endDate || undefined,
    level: viewLevel,
    region_id: selectedRegionId || undefined,
    zone_id: selectedZoneId || undefined,
    woreda_id: selectedWoredaId || undefined,
  }), [diseaseClass, startDate, endDate, viewLevel, selectedRegionId, selectedZoneId, selectedWoredaId]);

  const handlePreview = async (format: 'pdf' | 'csv') => {
    setPreviewingFormat(format);
    setPreview(null);
    try {
      const { blob, filename } = format === 'pdf'
        ? await adminService.downloadPdfReport(exportFilters)
        : await adminService.downloadCsvReport(exportFilters);
      if (format === 'pdf') setPreview({ kind: 'pdf', url: URL.createObjectURL(blob), filename });
      else setPreview({ kind: 'csv', rows: parseCsv(await blob.text()), filename });
    } catch (err: any) {
      notify(err?.message ?? `Failed to preview ${format.toUpperCase()} report.`, 'error');
    } finally {
      setPreviewingFormat(null);
    }
  };

  const handleDownload = async (format: 'pdf' | 'csv') => {
    setDownloadingFormat(format);
    setReportOutcome(null);
    try {
      const { blob, filename } = format === 'pdf'
        ? await adminService.downloadPdfReport(exportFilters)
        : await adminService.downloadCsvReport(exportFilters);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      setReportOutcome(`Downloaded ${format.toUpperCase()} (${filename}, ${(blob.size / 1024).toFixed(1)} KB).`);
      notify(`${format.toUpperCase()} downloaded successfully.`, 'success');
    } catch (err: any) {
      notify(err?.message ?? `Failed to download ${format.toUpperCase()} report.`, 'error');
    } finally {
      setDownloadingFormat(null);
    }
  };

  const handlePrint = () => window.print();

  // Clean up preview blob URL
  useEffect(() => {
    const url = preview?.kind === 'pdf' ? preview.url : null;
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [preview]);

  // ── Inject print styles once ─────────────────────────────
  useEffect(() => {
    const STYLE_ID = 'admin-reports-print-style';
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      @media print {
        /* Hide chrome: sidebar, header, toolbar, filter panel, export panel */
        aside,
        header,
        .no-print,
        [class*="no-print"] {
          display: none !important;
        }
        /* Remove sidebar offset */
        body, html { margin: 0; padding: 0; }
        .lg\\:ml-\\[264px\\] { margin-left: 0 !important; }
        /* Restore light backgrounds */
        * { background: white !important; color: black !important; border-color: #d6d3d1 !important; }
        a { color: black !important; text-decoration: none !important; }
        /* KPI cards: print 2-up */
        .grid { display: grid !important; }
        /* Charts: keep on one page */
        .recharts-wrapper, .recharts-surface { page-break-inside: avoid; }
        /* Tables */
        table { page-break-inside: auto; width: 100% !important; }
        tr { page-break-inside: avoid; }
        th, td { white-space: normal !important; }
        /* Overflow containers must be visible in print */
        .overflow-x-auto { overflow: visible !important; }
      }
    `;
    document.head.appendChild(style);
  }, []);

  // ─────────────────────────────────────────────────────────
  // Styles
  // ─────────────────────────────────────────────────────────

  const inputCls = 'w-full px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-600';
  const btnPrimary = 'inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-900 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap';
  const btnGhost = 'inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 border border-stone-300 dark:border-stone-700 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer disabled:opacity-50 whitespace-nowrap';
  const selectCls = 'w-full px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 appearance-none';

  const thCls = (key: SortKey) =>
    `py-2.5 px-3 text-left text-[10px] font-semibold uppercase tracking-wide cursor-pointer select-none whitespace-nowrap ${
      sortKey === key ? 'text-emerald-800 dark:text-emerald-300' : 'text-stone-400 dark:text-stone-500'
    }`;

  const summary = hierData?.summary;

  // ─────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────

  return (
    <AppShell
      title="Administrative Diagnostic Reports"
      subtitle="Hierarchical statistics at Region, Zone, Woreda, and Kebele level."
      actions={
        <div className="flex flex-wrap items-center gap-2 no-print" role="toolbar" aria-label="Report actions">
          <button type="button" onClick={() => void loadStats(viewLevel, selectedRegionId, selectedZoneId, selectedWoredaId)} disabled={statsLoading} className={btnGhost}>
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${statsLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button type="button" onClick={handlePrint} className={btnGhost}>
            <Printer className="w-3.5 h-3.5 shrink-0" />
            <span>Print Summary</span>
          </button>
          <button type="button" disabled={downloadingFormat !== null} onClick={() => void handleDownload('csv')} className={btnGhost}>
            <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            <span>{downloadingFormat === 'csv' ? 'Downloading…' : 'CSV'}</span>
          </button>
          <button type="button" disabled={downloadingFormat !== null} onClick={() => void handleDownload('pdf')} className={btnPrimary}>
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>{downloadingFormat === 'pdf' ? 'Downloading…' : 'Download PDF Report'}</span>
          </button>
        </div>
      }
    >
      <div className="space-y-5">

        {/* ── Filters panel ──────────────────────────────── */}
        <section className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] p-5 no-print">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Region */}
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400 mb-1">Region</label>
              <div className="relative">
                <select value={selectedRegionId} onChange={e => { setSelectedRegionId(e.target.value); setBreadcrumbs([]); setViewLevel('zone'); }} className={selectCls}>
                  <option value="">All regions</option>
                  {regions.map(r => <option key={r.id} value={r.id}>{r.name_en}</option>)}
                </select>
                <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-stone-400 pointer-events-none" />
              </div>
            </div>
            {/* Zone */}
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400 mb-1">Zone</label>
              <div className="relative">
                <select value={selectedZoneId} onChange={e => { setSelectedZoneId(e.target.value); setBreadcrumbs(prev => prev.filter(b => b.level === 'region')); setViewLevel('woreda'); }} disabled={!selectedRegionId} className={selectCls + ' disabled:opacity-50'}>
                  <option value="">All zones</option>
                  {zones.map(z => <option key={z.id} value={z.id}>{z.name_en}</option>)}
                </select>
                <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-stone-400 pointer-events-none" />
              </div>
            </div>
            {/* Woreda */}
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400 mb-1">Woreda</label>
              <div className="relative">
                <select value={selectedWoredaId} onChange={e => { setSelectedWoredaId(e.target.value); setBreadcrumbs(prev => prev.filter(b => b.level !== 'woreda')); setViewLevel('kebele'); }} disabled={!selectedZoneId} className={selectCls + ' disabled:opacity-50'}>
                  <option value="">All woredas</option>
                  {woredas.map(w => <option key={w.id} value={w.id}>{w.name_en}</option>)}
                </select>
                <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-stone-400 pointer-events-none" />
              </div>
            </div>
            {/* Disease class */}
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400 mb-1">Disease Class</label>
              <input type="text" value={diseaseClass} onChange={e => setDiseaseClass(e.target.value)} placeholder="e.g. Common_Rust" className={inputCls} />
            </div>
            {/* Start date */}
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400 mb-1">Start Date</label>
              <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className={inputCls + ' font-mono'} />
            </div>
            {/* End date */}
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400 mb-1">End Date</label>
              <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className={inputCls + ' font-mono'} />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void loadStats(viewLevel, selectedRegionId, selectedZoneId, selectedWoredaId)} disabled={statsLoading} className={btnPrimary}>
              {statsLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <RefreshCw className="w-3.5 h-3.5 shrink-0" />}
              Apply Filters
            </button>
            {(startDate || endDate || diseaseClass) && (
              <button type="button" onClick={() => { setStartDate(''); setEndDate(''); setDiseaseClass(''); }} className={btnGhost}>
                <X className="w-3 h-3 shrink-0" /> Clear Filters
              </button>
            )}
          </div>
        </section>

        {/* ── KPI cards ──────────────────────────────────── */}
        {summary && (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <KpiCard icon={<MapPin className="w-4.5 h-4.5 text-emerald-700 dark:text-emerald-400" />}
              label={`Total ${LEVEL_LABELS[viewLevel]}s`} value={summary.total_units}
              sub={`${summary.units_with_activity} with activity · ${summary.reporting_rate}% reporting`} />
            <KpiCard icon={<BarChart2 className="w-4.5 h-4.5 text-sky-600" />}
              label="Total Diagnoses" value={summary.total_diagnoses}
              accent="text-sky-700 dark:text-sky-400"
              sub={`${summary.healthy_cases} healthy · ${summary.diseased_cases} diseased`} />
            <KpiCard icon={<Users className="w-4.5 h-4.5 text-purple-600" />}
              label="Unique Farmers" value={summary.total_farmers} />
            <KpiCard icon={<TrendingUp className="w-4.5 h-4.5 text-amber-600" />}
              label="Active Agents" value={summary.active_agents}
              sub={`Reporting rate: ${summary.reporting_rate}%`} />
          </div>
        )}

        {/* ── Main content: chart + table ─────────────────── */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">

          {/* Disease Prevalence chart */}
          <div className="min-w-0 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] p-5">
            <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100 mb-4">Disease Prevalence</h2>
            {statsLoading ? (
              <div className="flex items-center justify-center h-40"><Loader2 className="w-5 h-5 animate-spin text-stone-400" /></div>
            ) : !hierData?.disease_breakdown.length ? (
              <div className="flex items-center justify-center h-40 text-xs text-stone-400">No data</div>
            ) : (
              <div className="space-y-4">
                <div className="w-full h-40">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={hierData.disease_breakdown} dataKey="count" nameKey="disease_class"
                        cx="50%" cy="50%" innerRadius="50%" outerRadius="80%" paddingAngle={2}>
                        {hierData.disease_breakdown.map((e, i) => (
                          <Cell key={e.disease_class} fill={dColor(e.disease_class, i)} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(v, n) => [v, String(n).replace(/_/g, ' ')]} contentStyle={{ fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <ul className="space-y-1 min-w-0">
                  {hierData.disease_breakdown.map((e, i) => (
                    <li key={e.disease_class} className="flex items-center justify-between gap-2 text-xs min-w-0">
                      <span className="flex items-center gap-1.5 min-w-0 truncate">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: dColor(e.disease_class, i) }} />
                        <span className="truncate">{e.disease_class.replace(/_/g, ' ')}</span>
                      </span>
                      <span className="font-mono tabular-nums font-semibold shrink-0">{e.count} <span className="font-normal text-stone-400">({e.pct}%)</span></span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Drill-down table */}
          <div className="xl:col-span-2 min-w-0 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] overflow-hidden">
            {/* Breadcrumbs + level tabs */}
            <div className="px-5 py-3 border-b border-stone-100 dark:border-stone-800 flex flex-wrap items-center gap-2">
              {/* Breadcrumb trail */}
              <nav className="flex items-center gap-1 text-xs flex-1 min-w-0 flex-wrap overflow-hidden" aria-label="Drill-down breadcrumbs">
                <button type="button" onClick={() => { setBreadcrumbs([]); setViewLevel('region'); setSelectedRegionId(''); setSelectedZoneId(''); setSelectedWoredaId(''); }}
                  className="inline-flex items-center gap-0.5 text-emerald-800 dark:text-emerald-400 hover:underline font-medium shrink-0">
                  <Home className="w-3 h-3" /> All
                </button>
                {breadcrumbs.map((crumb, idx) => (
                  <React.Fragment key={crumb.id}>
                    <ChevronRight className="w-3 h-3 text-stone-400 shrink-0" />
                    <button type="button" onClick={() => navigateBreadcrumb(idx)}
                      className="text-emerald-800 dark:text-emerald-400 hover:underline truncate max-w-[80px] sm:max-w-[120px]">
                      {crumb.name}
                    </button>
                  </React.Fragment>
                ))}
                {breadcrumbs.length > 0 && (
                  <>
                    <ChevronRight className="w-3 h-3 text-stone-400 shrink-0" />
                    <span className="text-stone-700 dark:text-stone-200 font-semibold truncate max-w-[80px] sm:max-w-[120px]">{LEVEL_LABELS[viewLevel]}</span>
                  </>
                )}
              </nav>
              {/* Level tabs (manual override) */}
              <div className="flex items-center gap-0.5 rounded-lg border border-stone-200 dark:border-stone-700 p-0.5 no-print shrink-0">
                {LEVEL_ORDER.map(l => (
                  <button key={l} type="button" onClick={() => { setViewLevel(l); setBreadcrumbs([]); }}
                    className={`px-2.5 py-1 text-[10px] font-semibold rounded-md cursor-pointer transition-colors ${
                      viewLevel === l ? 'bg-emerald-900 text-white' : 'text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800'
                    }`}>
                    {LEVEL_LABELS[l]}
                  </button>
                ))}
              </div>
            </div>

            {/* Table */}
            {statsLoading ? (
              <div className="flex items-center justify-center p-12"><Loader2 className="w-6 h-6 animate-spin text-stone-400" /></div>
            ) : statsError ? (
              <div className="flex flex-col items-center gap-3 p-8 text-center">
                <AlertTriangle className="w-6 h-6 text-amber-600" />
                <p className="text-sm text-stone-600 dark:text-stone-400">{statsError}</p>
                <button type="button" onClick={() => void loadStats(viewLevel, selectedRegionId, selectedZoneId, selectedWoredaId)} className={btnGhost}>
                  <RefreshCw className="w-3.5 h-3.5" /> Retry
                </button>
              </div>
            ) : !sortedRows.length ? (
              <div className="flex items-center justify-center p-10 text-sm text-stone-400">
                No {LEVEL_LABELS[viewLevel].toLowerCase()}s found for the current filters.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm min-w-[600px]">
                  <thead>
                    <tr className="border-b border-stone-100 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-900/40">
                      <th className={thCls('name')} onClick={() => toggleSort('name')}>
                        {LEVEL_LABELS[viewLevel]} {sortKey === 'name' ? (sortAsc ? '↑' : '↓') : ''}
                      </th>
                      <th className={thCls('total_diagnoses')} onClick={() => toggleSort('total_diagnoses')}>
                        Diagnoses {sortKey === 'total_diagnoses' ? (sortAsc ? '↑' : '↓') : ''}
                      </th>
                      <th className={thCls('diseased_cases')} onClick={() => toggleSort('diseased_cases')}>
                        Diseased {sortKey === 'diseased_cases' ? (sortAsc ? '↑' : '↓') : ''}
                      </th>
                      <th className={thCls('total_farmers')} onClick={() => toggleSort('total_farmers')}>
                        Farmers {sortKey === 'total_farmers' ? (sortAsc ? '↑' : '↓') : ''}
                      </th>
                      <th className={thCls('active_agents')} onClick={() => toggleSort('active_agents')}>
                        Agents {sortKey === 'active_agents' ? (sortAsc ? '↑' : '↓') : ''}
                      </th>
                      <th className="py-2.5 px-3 text-left text-[10px] font-semibold uppercase tracking-wide text-stone-400 dark:text-stone-500 whitespace-nowrap">
                        Top Disease
                      </th>
                      <th className="py-2.5 px-3 text-right text-[10px] font-semibold uppercase tracking-wide text-stone-400 dark:text-stone-500 whitespace-nowrap no-print">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800/60">
                    {sortedRows.map(row => {
                      const top = row.disease_breakdown[0];
                      const canDrillDown = LEVEL_ORDER.indexOf(viewLevel) < LEVEL_ORDER.length - 1;
                      return (
                        <tr key={row.id} className="hover:bg-stone-50/80 dark:hover:bg-stone-800/30 transition-colors">
                          <td className="py-2.5 px-3">
                            <div className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate max-w-[140px] sm:max-w-none">{row.name}</div>
                            {row.parent_name && (
                              <div className="text-[10px] text-stone-400 flex items-center gap-0.5 truncate">
                                <MapPin className="w-2.5 h-2.5 shrink-0" />{row.parent_name}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <StatusPill value={row.total_diagnoses} total={hierData?.summary.total_diagnoses ?? 1} />
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-xs text-stone-700 dark:text-stone-300 tabular-nums">
                            {row.diseased_cases > 0 ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-50 text-red-800 dark:bg-red-950/30 dark:text-red-300">
                                {row.diseased_cases}
                              </span>
                            ) : <span className="text-stone-400">0</span>}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-xs tabular-nums font-mono text-stone-700 dark:text-stone-300">{row.total_farmers}</td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-xs tabular-nums font-mono text-stone-700 dark:text-stone-300">{row.active_agents}</td>
                          <td className="py-2.5 px-3 max-w-[140px]">
                            {top ? (
                              <span className="text-xs truncate block" style={{ color: dColor(top.disease_class, 0) }}>
                                {top.disease_class.replace(/_/g, ' ')} <span className="text-stone-400">({top.pct}%)</span>
                              </span>
                            ) : <span className="text-xs text-stone-400">—</span>}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap no-print">
                            {canDrillDown && (
                              <button type="button" onClick={() => drillDown(row)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold rounded-lg border border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer whitespace-nowrap">
                                Drill down <ChevronRight className="w-3 h-3" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* ── Bar chart: top 12 units ─────────────────────── */}
        {sortedRows.length > 0 && !statsLoading && (
          <div className="w-full min-w-0 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] p-5">
            <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100 mb-4">
              Diagnoses by {LEVEL_LABELS[viewLevel]} (top 12)
            </h2>
            <div className="w-full min-w-0 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={sortedRows.slice(0, 12)} margin={{ top: 0, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#78716c22" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 9 }} interval={0} angle={-30} textAnchor="end" height={44} />
                  <YAxis tick={{ fontSize: 10 }} allowDecimals={false} />
                  <Tooltip contentStyle={{ fontSize: 11 }} />
                  <Bar dataKey="total_diagnoses" name="Total" fill="#065f46" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="diseased_cases" name="Diseased" fill="#dc2626" radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* ── Export panel ──────────────────────────────── */}
        <section className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] p-5 no-print">
          <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100 mb-1">Export</h2>
          <p className="text-xs text-stone-500 dark:text-stone-400 mb-4">
            Exports include the active level ({LEVEL_LABELS[viewLevel]}), all applied filters, and the selected date range.
          </p>
          {reportOutcome && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
              <span>{reportOutcome}</span>
            </div>
          )}
          <div className="grid gap-2 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
            <button type="button" disabled={previewingFormat !== null} onClick={() => void handlePreview('pdf')} className={btnGhost + ' justify-center'}>
              <Eye className="w-3.5 h-3.5 shrink-0" />{previewingFormat === 'pdf' ? 'Loading…' : 'Preview PDF'}
            </button>
            <button type="button" disabled={downloadingFormat !== null} onClick={() => void handleDownload('pdf')} className={btnPrimary + ' justify-center'}>
              <FileText className="w-3.5 h-3.5 shrink-0" />{downloadingFormat === 'pdf' ? 'Downloading…' : 'Download PDF'}
            </button>
            <button type="button" disabled={previewingFormat !== null} onClick={() => void handlePreview('csv')} className={btnGhost + ' justify-center'}>
              <Eye className="w-3.5 h-3.5 shrink-0" />{previewingFormat === 'csv' ? 'Loading…' : 'Preview CSV'}
            </button>
            <button type="button" disabled={downloadingFormat !== null} onClick={() => void handleDownload('csv')} className={btnGhost + ' justify-center'}>
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />{downloadingFormat === 'csv' ? 'Downloading…' : 'Download CSV'}
            </button>
          </div>
        </section>

        {/* ── Report preview pane ─────────────────────────── */}
        {preview && (
          <section className="no-print rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] overflow-hidden">
            <header className="flex items-center justify-between gap-3 border-b border-stone-200 px-4 sm:px-5 py-4 dark:border-stone-800">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">Preview</h2>
                <p className="text-xs text-stone-500 truncate">{preview.filename} · {preview.kind.toUpperCase()}</p>
              </div>
              <button type="button" onClick={() => setPreview(null)} className="rounded-lg p-2 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 shrink-0">
                <X className="w-4 h-4" />
              </button>
            </header>
            {preview.kind === 'pdf' ? (
              <iframe title={preview.filename} src={preview.url} className="w-full min-h-[520px] bg-stone-100 dark:bg-stone-900" />
            ) : (
              <div className="overflow-auto p-3 sm:p-4 min-h-[400px]">
                {preview.rows.length === 0 ? (
                  <p className="text-sm text-stone-500">Empty CSV.</p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-stone-200 dark:border-stone-800">
                    <table className="min-w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 bg-stone-100 dark:bg-stone-800">
                        <tr>{preview.rows[0].map((h, i) => <th key={i} className="whitespace-nowrap border-b px-3 py-2 font-semibold border-stone-200 dark:border-stone-700">{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {preview.rows.slice(1, 101).map((row, ri) => (
                          <tr key={ri} className="odd:bg-white even:bg-stone-50 dark:odd:bg-[#121A16] dark:even:bg-stone-900">
                            {preview.rows[0].map((_, ci) => <td key={ci} className="px-3 py-2 border-b border-stone-100 dark:border-stone-800 max-w-[200px] truncate align-top">{row[ci] ?? ''}</td>)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

      </div>
    </AppShell>
  );
};
