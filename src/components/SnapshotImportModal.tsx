import { useState, type ChangeEvent } from 'react';
import { FileSpreadsheet, ImageUp, Loader2, X } from 'lucide-react';
import type {
  ExtractedFundDraft,
  ExtractedHoldingDraft,
  Kmi30Stock,
  PsxHolding,
  SnapshotExtractionResponse,
} from '../types/portfolio';
import { canAddNewStock, parseInvestifyCsv } from '../utils/portfolioMath';

interface SnapshotImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingHoldings: PsxHolding[];
  universeMap: Record<string, Kmi30Stock>;
  maxStockCap: number;
  onCommitImport: (
    holdings: ExtractedHoldingDraft[],
    funds: ExtractedFundDraft[],
    source: 'INVESTIFY_SNAP' | 'INVESTIFY_CSV',
  ) => Promise<void>;
}

export function SnapshotImportModal({
  isOpen,
  onClose,
  existingHoldings,
  universeMap,
  maxStockCap,
  onCommitImport,
}: SnapshotImportModalProps) {
  const [mode, setMode] = useState<'SNAP' | 'CSV'>('SNAP');
  const [hint, setHint] = useState<'AUTO' | 'INVESTIFY_PSX' | 'PQFT_MUTUAL_FUND' | 'MAHAANA_RETIREMENT'>('AUTO');
  const [csvText, setCsvText] = useState(
    'MEBL, 250, 218.00, 242.80\nOGDC, 400, 175.00, 198.40',
  );
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [summaryNote, setSummaryNote] = useState<string | null>(null);
  const [draftHoldings, setDraftHoldings] = useState<ExtractedHoldingDraft[]>([]);
  const [draftFunds, setDraftFunds] = useState<ExtractedFundDraft[]>([]);
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  async function handleImageUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setSummaryNote(null);

    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setErrorMsg('Please upload a PNG, JPEG, or WEBP screenshot.');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result ?? '');
      setPreviewUrl(dataUrl);
      const base64 = dataUrl.split(',')[1];
      if (!base64) {
        setErrorMsg('Could not read image contents.');
        return;
      }

      setAnalyzing(true);
      try {
        const res = await fetch('/api/extract-snapshot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: base64,
            mimeType: file.type,
            snapshotTypeHint: hint,
          }),
        });
        const data = (await res.json()) as SnapshotExtractionResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Snapshot extraction failed.');
        }
        setSummaryNote(data.summaryNote);
        setDraftHoldings(data.holdings ?? []);
        setDraftFunds(data.funds ?? []);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to parse screenshot.');
      } finally {
        setAnalyzing(false);
      }
    };
    reader.readAsDataURL(file);
  }

  function handleParseCsv() {
    setErrorMsg(null);
    const parsed = parseInvestifyCsv(csvText, universeMap);
    if (parsed.length === 0) {
      setErrorMsg('No valid rows detected. Format: SYMBOL, SHARES, AVG_COST, CURRENT_PRICE');
      return;
    }
    setSummaryNote(`Parsed ${parsed.length} PSX holdings from Investify.pk tabular input.`);
    setDraftHoldings(parsed);
    setDraftFunds([]);
  }

  function computePostImportCount(): number {
    const symbols = new Set(existingHoldings.map((h) => h.symbol));
    for (const h of draftHoldings) {
      if (h.symbol) symbols.add(h.symbol.toUpperCase());
    }
    return symbols.size;
  }

  const projectedStockCount = computePostImportCount();

  async function handleConfirm() {
    setErrorMsg(null);
    if (draftHoldings.length === 0 && draftFunds.length === 0) {
      setErrorMsg('Extract or parse at least one holding or fund account first.');
      return;
    }
    setSaving(true);
    try {
      await onCommitImport(
        draftHoldings,
        draftFunds,
        mode === 'SNAP' ? 'INVESTIFY_SNAP' : 'INVESTIFY_CSV',
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save imported positions.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="snap-modal-title"
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full p-6 space-y-5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="snap-modal-title" className="text-lg font-semibold text-slate-900">
              Import Portfolio Snapshot or Investify.pk Export
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload a screenshot of Investify.pk, PQFT Low-Risk Shariah Fund, or Mahaana Retirement Plan
            </p>
          </div>
          <button
            type="button"
            aria-label="Close import modal"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mode Switch */}
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setMode('SNAP')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'SNAP' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <ImageUp className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Upload Snap (AI)</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('CSV')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'CSV' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Paste Investify CSV</span>
          </button>
        </div>

        {mode === 'SNAP' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="snap-source-hint" className="block text-xs font-medium text-slate-700 mb-1">
                  Snapshot Source Hint
                </label>
                <select
                  id="snap-source-hint"
                  value={hint}
                  onChange={(e) => setHint(e.target.value as typeof hint)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="AUTO">Auto-Detect (Investify / PQFT / Mahaana)</option>
                  <option value="INVESTIFY_PSX">Investify.pk PSX Holdings</option>
                  <option value="PQFT_MUTUAL_FUND">PQFT Low-Risk Shariah Mutual Fund</option>
                  <option value="MAHAANA_RETIREMENT">Mahaana Retirement Plan (VPS)</option>
                </select>
              </div>
              <div>
                <label htmlFor="snap-file-input" className="block text-xs font-medium text-slate-700 mb-1">
                  Select Screenshot (PNG / JPG / WEBP)
                </label>
                <input
                  id="snap-file-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleImageUpload}
                  className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-slate-300 file:text-xs file:font-medium file:bg-slate-50 file:text-slate-700 hover:file:bg-slate-100"
                />
              </div>
            </div>

            {analyzing && (
              <div className="flex items-center gap-2 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3">
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Reading portfolio snapshot with Gemini Vision...</span>
              </div>
            )}

            {previewUrl && !analyzing && (
              <div className="border border-slate-200 rounded-lg p-2 bg-slate-50 max-h-44 overflow-hidden flex justify-center">
                <img
                  src={previewUrl}
                  alt="Uploaded portfolio snapshot preview"
                  referrerPolicy="no-referrer"
                  className="max-h-40 object-contain rounded"
                />
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <label htmlFor="investify-csv-input" className="block text-xs font-medium text-slate-700">
              Paste Investify.pk rows (Symbol, Shares, Avg Cost, Current Price)
            </label>
            <textarea
              id="investify-csv-input"
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full p-3 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
            <button
              type="button"
              onClick={handleParseCsv}
              className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200"
            >
              Parse Rows
            </button>
          </div>
        )}

        {summaryNote && (
          <p className="text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
            {summaryNote}
          </p>
        )}

        {errorMsg && (
          <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {errorMsg}
          </p>
        )}

        {/* Extracted Holdings Review */}
        {draftHoldings.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Extracted PSX Holdings ({draftHoldings.length})
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-600">
                Post-Import Distinct Stocks: {projectedStockCount}
              </span>
            </div>
            <div className="border border-slate-200 rounded-lg overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 px-3">Symbol</th>
                    <th className="py-2 px-3">Shares</th>
                    <th className="py-2 px-3">Avg Cost</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {draftHoldings.map((row, idx) => {
                    const exists = existingHoldings.some(
                      (h) => h.symbol.toUpperCase() === row.symbol.toUpperCase(),
                    );
                    const capStatus = canAddNewStock(existingHoldings, row.symbol, maxStockCap);
                    return (
                      <tr key={`${row.symbol}-${idx}`}>
                        <td className="py-2 px-3 font-semibold">{row.symbol}</td>
                        <td className="py-2 px-3">
                          <input
                            type="number"
                            aria-label={`Shares for ${row.symbol}`}
                            value={row.shares}
                            onChange={(e) => {
                              const next = [...draftHoldings];
                              next[idx] = { ...row, shares: Number(e.target.value) || 0 };
                              setDraftHoldings(next);
                            }}
                            className="w-20 px-2 py-1 border border-slate-300 rounded font-mono tabular-nums"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="number"
                            aria-label={`Avg Cost for ${row.symbol}`}
                            value={row.avgCost}
                            onChange={(e) => {
                              const next = [...draftHoldings];
                              next[idx] = { ...row, avgCost: Number(e.target.value) || 0 };
                              setDraftHoldings(next);
                            }}
                            className="w-24 px-2 py-1 border border-slate-300 rounded font-mono tabular-nums"
                          />
                        </td>
                        <td className="py-2 px-3 text-slate-600">
                          {capStatus.allowed ? (exists ? 'Merge Shares' : 'New Stock') : 'Invalid'}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setDraftHoldings(draftHoldings.filter((_, i) => i !== idx))
                            }
                            className="text-red-700 hover:underline"
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Extracted Funds Review */}
        {draftFunds.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Extracted Mutual Fund / Retirement Accounts ({draftFunds.length})
            </h3>
            <div className="border border-slate-200 rounded-lg overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 px-3">Provider</th>
                    <th className="py-2 px-3">Fund Name</th>
                    <th className="py-2 px-3">Units</th>
                    <th className="py-2 px-3">NAV</th>
                    <th className="py-2 px-3">Current Value</th>
                    <th className="py-2 px-3">Purchase Date</th>
                    <th className="py-2 px-3 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {draftFunds.map((f, idx) => (
                    <tr key={`${f.fundName}-${idx}`}>
                      <td className="py-2 px-3 font-semibold">{f.provider}</td>
                      <td className="py-2 px-3">{f.fundName}</td>
                      <td className="py-2 px-3 font-mono tabular-nums">{f.units.toFixed(2)}</td>
                      <td className="py-2 px-3 font-mono tabular-nums">{f.nav.toFixed(2)}</td>
                      <td className="py-2 px-3 font-mono tabular-nums">
                        PKR {f.currentValue.toLocaleString()}
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="date"
                          aria-label={`Purchase Date for ${f.fundName}`}
                          value={f.purchaseDate || new Date().toISOString().slice(0, 10)}
                          onChange={(e) => {
                            const next = [...draftFunds];
                            next[idx] = { ...f, purchaseDate: e.target.value };
                            setDraftFunds(next);
                          }}
                          className="px-2 py-1 border border-slate-300 rounded font-mono text-xs"
                        />
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => setDraftFunds(draftFunds.filter((_, i) => i !== idx))}
                          className="text-red-700 hover:underline"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || (draftHoldings.length === 0 && draftFunds.length === 0)}
            onClick={handleConfirm}
            className="px-4 py-2 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 disabled:bg-slate-300 disabled:text-slate-600"
          >
            {saving ? 'Importing...' : 'Confirm & Save to Portfolio'}
          </button>
        </div>
      </div>
    </div>
  );
}
