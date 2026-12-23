import { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { formatShortDateTime } from '../lib/pricing';
import type { AuditEntry, AuditModule } from '../types/pos';

interface AuditTrailViewProps {
  entries: AuditEntry[];
}

const MODULES: Array<'All' | AuditModule> = [
  'All',
  'POS',
  'Quotations',
  'Inventory',
  'Expenses',
  'Shift',
  'Services',
  'Customers',
  'Staff',
  'Settings',
];

export function AuditTrailView({ entries }: AuditTrailViewProps) {
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState<'All' | AuditModule>('All');
  const [severityFilter, setSeverityFilter] = useState<'all' | 'info' | 'warning' | 'critical'>('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (moduleFilter !== 'All' && entry.module !== moduleFilter) return false;
      if (severityFilter !== 'all' && entry.severity !== severityFilter) return false;
      if (!q) return true;
      return (
        entry.actor.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q) ||
        entry.details.toLowerCase().includes(q) ||
        entry.module.toLowerCase().includes(q)
      );
    });
  }, [entries, search, moduleFilter, severityFilter]);

  const exportCsv = () => {
    const header = ['Timestamp', 'Actor', 'Role', 'Module', 'Action', 'Severity', 'Details'];
    const rows = filtered.map((e) => [
      e.timestamp,
      `"${e.actor.replace(/"/g, '""')}"`,
      e.role,
      e.module,
      `"${e.action.replace(/"/g, '""')}"`,
      e.severity,
      `"${e.details.replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ais-audit-trail-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 p-3 sm:p-4 gap-3 bg-[#F3F4F6] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-lg font-bold text-slate-900 tracking-tight">
            System Audit Trail
          </h1>
          <p className="text-xs text-slate-500">
            Immutable operational record of sales, voided invoices, stock adjustments, expenses, and permission changes.
          </p>
        </div>
        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-white hover:bg-gray-50 border border-gray-300 text-slate-800 text-xs font-semibold cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Export Audit CSV
        </button>
      </div>

      {/* Filters */}
      <div className="shrink-0 bg-white border border-gray-200 rounded p-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search actor, action, or event details..."
              className="w-full pl-8 pr-3 py-1.5 border border-gray-300 rounded text-xs"
            />
          </div>
          <select
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value as 'All' | AuditModule)}
            aria-label="Filter by module"
            className="px-2.5 py-1.5 border border-gray-300 rounded text-xs bg-white"
          >
            {MODULES.map((m) => (
              <option key={m} value={m}>
                {m === 'All' ? 'All Modules' : m}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 bg-gray-100 p-0.5 rounded border border-gray-200 w-full sm:w-auto overflow-x-auto no-scrollbar">
          {(['all', 'info', 'warning', 'critical'] as const).map((sev) => (
            <button
              key={sev}
              type="button"
              onClick={() => setSeverityFilter(sev)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium capitalize cursor-pointer ${
                severityFilter === sev
                  ? 'bg-white text-slate-900 border border-gray-200 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {sev}
            </button>
          ))}
        </div>
      </div>

      {/* Audit Table */}
      <div className="flex-1 min-h-0 bg-white border border-gray-200 rounded overflow-hidden flex flex-col">
        <div className="flex-1 overflow-auto">
          <table className="w-full min-w-[680px] text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-slate-600">
              <tr>
                <th className="py-2.5 pl-3 pr-2 whitespace-nowrap">Timestamp</th>
                <th className="py-2.5 px-2 whitespace-nowrap">Actor / Role</th>
                <th className="py-2.5 px-2 whitespace-nowrap">Module</th>
                <th className="py-2.5 px-2 whitespace-nowrap">Action</th>
                <th className="py-2.5 px-2">Details</th>
                <th className="py-2.5 pl-2 pr-3 whitespace-nowrap text-right">Severity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-500">
                    No audit records match your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((entry) => (
                  <tr key={entry.id} className="hover:bg-gray-50">
                    <td className="py-2 pl-3 pr-2 font-mono text-[11px] text-slate-600 whitespace-nowrap tabular-nums">
                      {formatShortDateTime(entry.timestamp)}
                    </td>
                    <td className="py-2 px-2 whitespace-nowrap">
                      <div className="font-semibold text-slate-900">{entry.actor}</div>
                      <div className="text-[10px] text-slate-500">{entry.role}</div>
                    </td>
                    <td className="py-2 px-2 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                      {entry.module}
                    </td>
                    <td className="py-2 px-2 font-semibold text-slate-900 whitespace-nowrap">
                      {entry.action}
                    </td>
                    <td className="py-2 px-2 text-slate-700">{entry.details}</td>
                    <td className="py-2 pl-2 pr-3 text-right whitespace-nowrap text-[11px] font-semibold capitalize">
                      <span
                        className={
                          entry.severity === 'critical'
                            ? 'text-red-700'
                            : entry.severity === 'warning'
                              ? 'text-amber-700'
                              : 'text-slate-600'
                        }
                      >
                        {entry.severity}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
