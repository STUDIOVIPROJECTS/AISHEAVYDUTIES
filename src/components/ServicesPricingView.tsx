import { useMemo, useState } from 'react';
import { Plus, Search, ShoppingCart, Wrench, X } from 'lucide-react';
import { formatGHS, generateSafeId } from '../lib/pricing';
import type { ServiceItem } from '../types/pos';

interface ServicesPricingViewProps {
  services: ServiceItem[];
  onSaveService: (service: ServiceItem, isNew: boolean) => void;
  onAddServiceToCart: (service: ServiceItem) => void;
}

const EMPTY_SERVICE: Omit<ServiceItem, 'id'> = {
  code: '',
  name: '',
  category: 'Diagnostics',
  durationLabel: '60 mins',
  retailRate: 0,
  wholesaleRate: 0,
  fleetRate: 0,
  distributorRate: 0,
  active: true,
  description: '',
};

export function ServicesPricingView({
  services,
  onSaveService,
  onAddServiceToCart,
}: ServicesPricingViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Omit<ServiceItem, 'id'>>(EMPTY_SERVICE);

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(services.map((s) => s.category))).sort()],
    [services]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return services.filter((s) => {
      if (categoryFilter !== 'All' && s.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        s.code.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q)
      );
    });
  }, [services, search, categoryFilter]);

  const openNew = () => {
    setEditingId(null);
    setDraft(EMPTY_SERVICE);
    setModalOpen(true);
  };

  const openEdit = (svc: ServiceItem) => {
    setEditingId(svc.id);
    const { id: _id, ...rest } = svc;
    setDraft(rest);
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = draft.code.trim().toUpperCase().slice(0, 40);
    const cleanName = draft.name.trim().slice(0, 120);
    if (cleanCode.length < 2 || cleanName.length < 2) return;
    const cleanCategory = (draft.category.trim().length >= 2 ? draft.category.trim() : 'General').slice(0, 60);
    onSaveService(
      {
        id: editingId ?? generateSafeId('svc'),
        ...draft,
        code: cleanCode,
        name: cleanName,
        category: cleanCategory,
        durationLabel: (draft.durationLabel.trim() || '60 mins').slice(0, 40),
        description: draft.description.trim().slice(0, 240),
        retailRate: Math.max(0, Number(draft.retailRate) || 0),
        wholesaleRate: Math.max(0, Number(draft.wholesaleRate) || 0),
        fleetRate: Math.max(0, Number(draft.fleetRate) || 0),
        distributorRate: Math.max(0, Number(draft.distributorRate) || 0),
      },
      !editingId
    );
    setModalOpen(false);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 p-3 sm:p-4 gap-3 bg-[#F3F4F6] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-lg font-bold text-slate-900 tracking-tight">
            Services &amp; Tier Pricing Matrix
          </h1>
          <p className="text-xs text-slate-500">
            Workshop labor, diagnostics, and roadside service rates across Retail, Wholesale, Fleet, and Distributor tiers.
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Add Service
        </button>
      </div>

      {/* Filters */}
      <div className="shrink-0 bg-white border border-gray-200 rounded p-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search service code, name, or description..."
            className="w-full pl-8 pr-3 py-1.5 border border-gray-300 rounded text-xs"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter service category"
          className="px-2.5 py-1.5 border border-gray-300 rounded text-xs bg-white"
        >
          {categories.map((c) => (
            <option key={c} value={c}>
              {c === 'All' ? 'All Categories' : c}
            </option>
          ))}
        </select>
      </div>

      {/* Pricing Matrix Table */}
      <div className="flex-1 min-h-0 bg-white border border-gray-200 rounded overflow-hidden flex flex-col">
        <div className="flex-1 overflow-auto">
          <table className="w-full min-w-[740px] text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-slate-600">
              <tr>
                <th className="py-2.5 pl-3 pr-2 whitespace-nowrap">Code</th>
                <th className="py-2.5 px-2">Service &amp; Scope</th>
                <th className="py-2.5 px-2 whitespace-nowrap">Duration</th>
                <th className="py-2.5 px-2 text-right whitespace-nowrap">Retail (GHS)</th>
                <th className="py-2.5 px-2 text-right whitespace-nowrap">Wholesale</th>
                <th className="py-2.5 px-2 text-right whitespace-nowrap">Fleet</th>
                <th className="py-2.5 px-2 text-right whitespace-nowrap">Distributor</th>
                <th className="py-2.5 px-2 whitespace-nowrap">Status</th>
                <th className="py-2.5 pl-2 pr-3 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-500">
                    <Wrench className="w-6 h-6 mx-auto text-slate-300 mb-1" />
                    No services match your search criteria.
                  </td>
                </tr>
              ) : (
                filtered.map((svc) => (
                  <tr key={svc.id} className="hover:bg-gray-50">
                    <td className="py-2.5 pl-3 pr-2 font-mono font-semibold text-slate-800 whitespace-nowrap">
                      {svc.code}
                    </td>
                    <td className="py-2.5 px-2">
                      <div className="font-semibold text-slate-900">{svc.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {svc.category} · {svc.description}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                      {svc.durationLabel}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                      {formatGHS(svc.retailRate, false)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatGHS(svc.wholesaleRate, false)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatGHS(svc.fleetRate, false)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatGHS(svc.distributorRate, false)}
                    </td>
                    <td className="py-2.5 px-2 text-[11px] font-semibold whitespace-nowrap">
                      <span className={svc.active ? 'text-emerald-700' : 'text-slate-400'}>
                        {svc.active ? 'Active' : 'Paused'}
                      </span>
                    </td>
                    <td className="py-2.5 pl-2 pr-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!svc.active}
                          onClick={() => onAddServiceToCart(svc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 disabled:bg-gray-300 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          <ShoppingCart className="w-3 h-3" />
                          Bill
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(svc)}
                          className="px-2 py-1 rounded border border-gray-300 bg-white hover:bg-gray-100 text-slate-700 text-[11px] font-medium cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Service Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-2.5 sm:p-4">
          <form
            onSubmit={handleSubmit}
            className="bg-white border border-gray-200 rounded-md shadow-xl w-full max-w-lg overflow-hidden flex flex-col max-h-[92dvh]"
          >
            <div className="bg-white border-b border-gray-200 text-slate-900 px-4 py-3 flex items-center justify-between shrink-0">
              <h2 className="text-sm font-semibold">
                {editingId ? 'Edit Service Rate Card' : 'Add New Service'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Service Code *</label>
                <input
                  required
                  minLength={2}
                  maxLength={40}
                  value={draft.code}
                  onChange={(e) => setDraft({ ...draft, code: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Category</label>
                <input
                  minLength={2}
                  maxLength={60}
                  value={draft.category}
                  onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Service Name *</label>
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Retail Rate (GHS)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={draft.retailRate}
                  onChange={(e) => setDraft({ ...draft, retailRate: parseFloat(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Wholesale Rate</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={draft.wholesaleRate}
                  onChange={(e) => setDraft({ ...draft, wholesaleRate: parseFloat(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Fleet Rate</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={draft.fleetRate}
                  onChange={(e) => setDraft({ ...draft, fleetRate: parseFloat(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Distributor Rate</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={draft.distributorRate}
                  onChange={(e) => setDraft({ ...draft, distributorRate: parseFloat(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Duration Estimate</label>
                <input
                  maxLength={40}
                  value={draft.durationLabel}
                  onChange={(e) => setDraft({ ...draft, durationLabel: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded"
                />
              </div>
              <div className="flex items-center gap-2 pt-5">
                <input
                  id="svc-active"
                  type="checkbox"
                  checked={draft.active}
                  onChange={(e) => setDraft({ ...draft, active: e.target.checked })}
                />
                <label htmlFor="svc-active" className="font-medium text-slate-700">
                  Available for billing
                </label>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded"
                />
              </div>
            </div>
            <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-3.5 py-1.5 rounded border border-gray-300 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save Service
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
