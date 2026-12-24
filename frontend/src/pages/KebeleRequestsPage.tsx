import React, { useCallback, useEffect, useState } from 'react';
import { AppShell } from '../components/layout/AppShell';
import { adminService } from '../services/adminService';

type RequestRow = { id: string; requested_name: string; region: string; zone: string; woreda: string };

export const KebeleRequestsPage: React.FC = () => {
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const refresh = useCallback(async () => {
    setLoading(true); setError('');
    try { setRows(await adminService.getPendingKebeleRequests()); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load requests.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const review = async (row: RequestRow, decision: 'verified' | 'rejected') => {
    const reason = decision === 'rejected' ? window.prompt('Reason for rejection (required):')?.trim() : undefined;
    if (decision === 'rejected' && !reason) return;
    if (decision === 'verified' && !window.confirm(`Approve “${row.requested_name}” in ${row.woreda}?`)) return;
    setBusy(row.id); setNotice(''); setError('');
    try { await adminService.reviewKebeleRequest(row.id, decision, reason); setNotice(`Request ${decision === 'verified' ? 'approved' : 'rejected'}.`); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Review failed.'); }
    finally { setBusy(null); }
  };
  return <AppShell title="Kebele Requests" subtitle="Review manually submitted Kebele names before they can be assigned.">
    <div className="space-y-4">
      {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {loading ? <p role="status">Loading pending requests…</p> : rows.length === 0 ? <p className="rounded-xl border p-6 text-sm">No pending Kebele requests.</p> : rows.map((row) => <article key={row.id} className="flex flex-col gap-3 rounded-xl border border-stone-200 bg-white p-4 sm:flex-row sm:items-center dark:border-stone-700 dark:bg-stone-900">
        <div className="min-w-0 flex-1"><h2 className="font-semibold">{row.requested_name}</h2><p className="text-sm text-stone-600">{row.region} → {row.zone} → {row.woreda}</p></div>
        <div className="flex gap-2"><button disabled={busy === row.id} onClick={() => void review(row, 'verified')} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm text-white disabled:opacity-50">Approve</button><button disabled={busy === row.id} onClick={() => void review(row, 'rejected')} className="rounded-lg bg-red-700 px-3 py-2 text-sm text-white disabled:opacity-50">Reject</button></div>
      </article>)}
    </div>
  </AppShell>;
};
