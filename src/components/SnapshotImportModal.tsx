import { useMemo, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  ImageUp,
  Loader2,
  X,
} from 'lucide-react';
import type {
  ExtractedFundDraft,
  ExtractedHoldingDraft,
  ExtractedPersonalAssetDraft,
  HoldingImportResolution,
  Kmi30Stock,
  PsxHolding,
  SnapshotExtractionResponse,
} from '../types/portfolio';
import {
  parseSpreadsheetArrayBuffer,
  parseStructuredTabularRows,
  type HoldingImportMergeItem,
} from '../utils/fileImportParsers';
import { formatPkr, parseInvestifyCsv } from '../utils/portfolioMath';

export interface SnapshotCommitPayload {
  holdingItems: HoldingImportMergeItem[];
  funds: ExtractedFundDraft[];
  personalAssets: ExtractedPersonalAssetDraft[];
  source: 'INVESTIFY_SNAP' | 'INVESTIFY_CSV';
}

interface SnapshotImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingHoldings: PsxHolding[];
  universeMap: Record<string, Kmi30Stock>;
  maxStockCap: number;
  onCommitImport: (payload: SnapshotCommitPayload) => Promise<void>;
}

export function SnapshotImportModal({
  isOpen,
  onClose,
  existingHoldings,
  universeMap,
  onCommitImport,
}: SnapshotImportModalProps) {
  const [mode, setMode] = useState<'FILE' | 'TEXT'>('FILE');
  const [hint, setHint] = useState<
    'AUTO' | 'INVESTIFY_PSX' | 'PQFT_MUTUAL_FUND' | 'MAHAANA_RETIREMENT'
  >('AUTO');
  const [rawText, setRawText] = useState(
    'MEBL, 250, 218.00, 242.80\nOGDC, 400, 175.00, 198.40',
  );
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [summaryNote, setSummaryNote] = useState<string | null>(null);
  const [draftHoldings, setDraftHoldings] = useState<ExtractedHoldingDraft[]>([]);
  const [resolutions, setResolutions] = useState<Record<number, HoldingImportResolution>>({});
  const [draftFunds, setDraftFunds] = useState<ExtractedFundDraft[]>([]);
  const [draftAssets, setDraftAssets] = useState<ExtractedPersonalAssetDraft[]>([]);
  const [saving, setSaving] = useState(false);

  const existingBySymbol = useMemo(() => {
    const map = new Map<string, PsxHolding>();
    for (const h of existingHoldings) {
      map.set(h.symbol.trim().toUpperCase(), h);
    }
    return map;
  }, [existingHoldings]);

  const overlappingCount = draftHoldings.filter((h) =>
    existingBySymbol.has(h.symbol.trim().toUpperCase()),
  ).length;

  const projectedStockCount = useMemo(() => {
    const symbols = new Set(existingHoldings.map((h) => h.symbol.trim().toUpperCase()));
    draftHoldings.forEach((h, idx) => {
      if (resolutions[idx] !== 'SKIP' && h.symbol.trim()) {
        symbols.add(h.symbol.trim().toUpperCase());
      }
    });
    return symbols.size;
  }, [existingHoldings, draftHoldings, resolutions]);

  if (!isOpen) return null;

  function applyExtractionResult(data: SnapshotExtractionResponse) {
    const nextHoldings = data.holdings ?? [];
    const initialResolutions: Record<number, HoldingImportResolution> = {};
    nextHoldings.forEach((row, idx) => {
      const sym = row.symbol.trim().toUpperCase();
      // Default overlapping ticker to REPLACE_TOTAL so old already-held shares are never double-added
      initialResolutions[idx] = existingBySymbol.has(sym) ? 'REPLACE_TOTAL' : 'ADD_NEW_ONLY';
    });
    setDraftHoldings(nextHoldings);
    setResolutions(initialResolutions);
    setDraftFunds(data.funds ?? []);
    setDraftAssets(data.personalAssets ?? []);
    setSummaryNote(data.summaryNote);
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setSummaryNote(null);
    setPreviewUrl(null);
    setUploadedFileName(file.name);

    const lowerName = file.name.toLowerCase();

    // 1. Excel / CSV spreadsheets parsed instantly client-side
    if (
      lowerName.endsWith('.xlsx') ||
      lowerName.endsWith('.xls') ||
      lowerName.endsWith('.csv') ||
      file.type === 'text/csv' ||
      file.type.includes('spreadsheet') ||
      file.type.includes('excel')
    ) {
      setAnalyzing(true);
      try {
        if (lowerName.endsWith('.csv') || file.type === 'text/csv') {
          const text = await file.text();
          const lines = text
            .split(/\r?\n/)
            .map((l) => l.split(',').map((c) => c.trim()))
            .filter((r) => r.some(Boolean));
          const parsed = parseStructuredTabularRows(lines, universeMap, file.name);
          if (
            parsed.holdings.length === 0 &&
            parsed.funds.length === 0 &&
            (parsed.personalAssets?.length ?? 0) === 0
          ) {
            // Try AI text extraction fallback for unstructured CSV/text statements
            const res = await fetch('/api/extract-snapshot', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                textContent: text.slice(0, 18000),
                fileName: file.name,
                snapshotTypeHint: hint,
              }),
            });
            const aiData = (await res.json()) as SnapshotExtractionResponse & { error?: string };
            if (!res.ok) throw new Error(aiData.error || 'CSV extraction failed.');
            applyExtractionResult(aiData);
          } else {
            applyExtractionResult(parsed);
          }
        } else {
          const buf = await file.arrayBuffer();
          const { extraction, rawPreviewText } = parseSpreadsheetArrayBuffer(
            buf,
            universeMap,
            file.name,
          );
          if (
            extraction.holdings.length === 0 &&
            extraction.funds.length === 0 &&
            (extraction.personalAssets?.length ?? 0) === 0 &&
            rawPreviewText.trim()
          ) {
            const res = await fetch('/api/extract-snapshot', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                textContent: rawPreviewText,
                fileName: file.name,
                snapshotTypeHint: hint,
              }),
            });
            const aiData = (await res.json()) as SnapshotExtractionResponse & { error?: string };
            if (!res.ok) throw new Error(aiData.error || 'Spreadsheet extraction failed.');
            applyExtractionResult(aiData);
          } else {
            applyExtractionResult(extraction);
          }
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to parse spreadsheet file.');
      } finally {
        setAnalyzing(false);
      }
      return;
    }

    // 2. Images (PNG/JPG/WEBP) and PDF documents sent to /api/extract-snapshot
    const isImage = ['image/png', 'image/jpeg', 'image/webp'].includes(file.type);
    const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');
    if (!isImage && !isPdf) {
      setErrorMsg(
        'Unsupported format. Upload PNG/JPG/WEBP screenshot, PDF statement, Excel (.xlsx/.xls), or CSV.',
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result ?? '');
      if (isImage) setPreviewUrl(dataUrl);
      const base64 = dataUrl.split(',')[1];
      if (!base64) {
        setErrorMsg('Could not read file contents.');
        return;
      }

      setAnalyzing(true);
      try {
        const res = await fetch('/api/extract-snapshot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: base64,
            mimeType: isPdf ? 'application/pdf' : file.type,
            fileName: file.name,
            snapshotTypeHint: hint,
          }),
        });
        const data = (await res.json()) as SnapshotExtractionResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Document extraction failed.');
        }
        applyExtractionResult(data);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to extract statement data.');
      } finally {
        setAnalyzing(false);
      }
    };
    reader.readAsDataURL(file);
  }

  function handleParseText() {
    setErrorMsg(null);
    const rows = rawText
      .split(/\r?\n/)
      .map((line) => line.split(/[,\t]/).map((c) => c.trim()))
      .filter((r) => r.some(Boolean));

    const structured = parseStructuredTabularRows(rows, universeMap, 'Pasted Table');
    if (
      structured.holdings.length > 0 ||
      structured.funds.length > 0 ||
      (structured.personalAssets?.length ?? 0) > 0
    ) {
      applyExtractionResult(structured);
      return;
    }

    const fallback = parseInvestifyCsv(rawText, universeMap);
    if (fallback.length === 0) {
      setErrorMsg(
        'No valid rows detected. Format: SYMBOL, SHARES, AVG_COST, CURRENT_PRICE or include column headers.',
      );
      return;
    }
    applyExtractionResult({
      snapshotType: 'EXCEL_CSV',
      summaryNote: `Parsed ${fallback.length} PSX holdings from tabular text input.`,
      holdings: fallback,
      funds: [],
      personalAssets: [],
    });
  }

  async function handleConfirm() {
    setErrorMsg(null);
    const activeItems: HoldingImportMergeItem[] = draftHoldings.map((draft, idx) => ({
      draft,
      resolution: resolutions[idx] ?? 'REPLACE_TOTAL',
    }));
    const hasHoldingsToApply = activeItems.some((item) => item.resolution !== 'SKIP' && item.draft.shares > 0);
    if (!hasHoldingsToApply && draftFunds.length === 0 && draftAssets.length === 0) {
      setErrorMsg('Select or extract at least one holding, fund, or personal asset to save.');
      return;
    }
    setSaving(true);
    try {
      await onCommitImport({
        holdingItems: activeItems,
        funds: draftFunds,
        personalAssets: draftAssets,
        source: mode === 'FILE' ? 'INVESTIFY_SNAP' : 'INVESTIFY_CSV',
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save imported data.');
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
      <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full p-6 space-y-5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="snap-modal-title" className="text-lg font-semibold text-slate-900">
              Universal Portfolio Statement, Excel, PDF &amp; Snapshot Import
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload screenshots (PNG/JPG), PDF account statements, Excel workbooks (.xlsx/.xls), or CSV exports. Existing positions are checked before saving so shares are never double-counted.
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
            onClick={() => setMode('FILE')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'FILE' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <ImageUp className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Upload File (Snap / PDF / Excel / CSV)</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('TEXT')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'TEXT' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Paste CSV / Tabular Data</span>
          </button>
        </div>

        {mode === 'FILE' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="snap-source-hint" className="block text-xs font-medium text-slate-700 mb-1">
                  Document / Statement Type
                </label>
                <select
                  id="snap-source-hint"
                  value={hint}
                  onChange={(e) => setHint(e.target.value as typeof hint)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="AUTO">Auto-Detect (Stocks, Funds, Bank, Gold, Property)</option>
                  <option value="INVESTIFY_PSX">PSX Brokerage Statement / Portfolio Snap</option>
                  <option value="PQFT_MUTUAL_FUND">Shariah Mutual Fund / Takaful Statement</option>
                  <option value="MAHAANA_RETIREMENT">Islamic Retirement Plan (VPS) Statement</option>
                </select>
              </div>
              <div>
                <label htmlFor="snap-file-input" className="block text-xs font-medium text-slate-700 mb-1">
                  Choose File (PNG, JPG, PDF, XLSX, XLS, CSV)
                </label>
                <input
                  id="snap-file-input"
                  data-testid="universal-import-file-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf,.xlsx,.xls,.csv,text/csv"
                  onChange={handleFileUpload}
                  className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-slate-300 file:text-xs file:font-medium file:bg-slate-50 file:text-slate-700 hover:file:bg-slate-100"
                />
              </div>
            </div>

            {analyzing && (
              <div className="flex items-center gap-2 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3">
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Analyzing {uploadedFileName || 'document'} and verifying positions...</span>
              </div>
            )}

            {uploadedFileName && !previewUrl && !analyzing && (
              <div className="flex items-center gap-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                <FileText className="w-4 h-4 text-emerald-700" />
                <span className="font-medium">Loaded file: {uploadedFileName}</span>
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
            <label htmlFor="tabular-import-input" className="block text-xs font-medium text-slate-700">
              Paste CSV or Excel rows (Symbol, Shares, Avg Cost, Price — or Category, Name, Quantity, Price, Value)
            </label>
            <textarea
              id="tabular-import-input"
              data-testid="tabular-import-textarea"
              rows={5}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              className="w-full p-3 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
            <button
              type="button"
              data-testid="parse-tabular-btn"
              onClick={handleParseText}
              className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200"
            >
              Parse &amp; Verify Rows
            </button>
          </div>
        )}

        {summaryNote && (
          <p className="text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
            <span>{summaryNote}</span>
          </p>
        )}

        {errorMsg && (
          <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {errorMsg}
          </p>
        )}

        {/* Duplicate / New-Purchase Verification Alert */}
        {overlappingCount > 0 && (
          <div
            data-testid="duplicate-verification-banner"
            className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-2 text-xs text-amber-950"
          >
            <div className="flex items-start gap-2 font-semibold">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                {overlappingCount} ticker{overlappingCount > 1 ? 's' : ''} already exist in your portfolio — please confirm how each row should update:
              </span>
            </div>
            <p className="text-[11px] text-amber-900 pl-6">
              Choose <strong>Sync Total Snapshot</strong> if the uploaded statement/screenshot already shows your full total shares (prevents adding old shares twice), or choose <strong>Add New Shares</strong> if the file only lists today&apos;s new buy trade.
            </p>
          </div>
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
                    <th className="py-2 px-3">Already Held</th>
                    <th className="py-2 px-3">File Qty</th>
                    <th className="py-2 px-3">Avg Cost</th>
                    <th className="py-2 px-3">Verification Action</th>
                    <th className="py-2 px-3 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {draftHoldings.map((row, idx) => {
                    const sym = row.symbol.trim().toUpperCase();
                    const existing = existingBySymbol.get(sym);
                    const resolution = resolutions[idx] ?? (existing ? 'REPLACE_TOTAL' : 'ADD_NEW_ONLY');
                    return (
                      <tr key={`${sym}-${idx}`} data-testid={`import-holding-row-${sym}`}>
                        <td className="py-2 px-3 font-semibold text-slate-900">{sym}</td>
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-600">
                          {existing ? `${existing.shares.toLocaleString()} sh @ ${existing.avgCost.toFixed(2)}` : 'New Stock'}
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="number"
                            aria-label={`Shares for ${sym}`}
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
                            aria-label={`Avg Cost for ${sym}`}
                            value={row.avgCost}
                            onChange={(e) => {
                              const next = [...draftHoldings];
                              next[idx] = { ...row, avgCost: Number(e.target.value) || 0 };
                              setDraftHoldings(next);
                            }}
                            className="w-24 px-2 py-1 border border-slate-300 rounded font-mono tabular-nums"
                          />
                        </td>
                        <td className="py-2 px-3">
                          {existing ? (
                            <select
                              aria-label={`Verification action for ${sym}`}
                              data-testid={`import-resolution-${sym}`}
                              value={resolution}
                              onChange={(e) =>
                                setResolutions((prev) => ({
                                  ...prev,
                                  [idx]: e.target.value as HoldingImportResolution,
                                }))
                              }
                              className="px-2 py-1 text-xs font-medium bg-amber-50 border border-amber-300 rounded text-amber-950"
                            >
                              <option value="REPLACE_TOTAL">
                                Sync Total Snapshot (= {row.shares} sh)
                              </option>
                              <option value="ADD_NEW_ONLY">
                                Add New Purchase (+{row.shares} → {(existing.shares + row.shares).toLocaleString()} sh)
                              </option>
                              <option value="SKIP">Skip Row (Keep {existing.shares} sh)</option>
                            </select>
                          ) : (
                            <span className="inline-flex px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-medium">
                              Create New Position
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setDraftHoldings(draftHoldings.filter((_, i) => i !== idx));
                            }}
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
                        {formatPkr(f.currentValue)}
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

        {/* Extracted Personal Assets Review */}
        {draftAssets.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Extracted Personal Assets ({draftAssets.length})
            </h3>
            <div className="border border-slate-200 rounded-lg overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 px-3">Category</th>
                    <th className="py-2 px-3">Asset Name</th>
                    <th className="py-2 px-3">Quantity</th>
                    <th className="py-2 px-3 text-right">Current Value</th>
                    <th className="py-2 px-3 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {draftAssets.map((a, idx) => (
                    <tr key={`${a.name}-${idx}`}>
                      <td className="py-2 px-3 font-semibold">{a.category}</td>
                      <td className="py-2 px-3">{a.name}</td>
                      <td className="py-2 px-3 font-mono tabular-nums">
                        {a.quantity} {a.unitLabel}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        {formatPkr(a.currentValue)}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => setDraftAssets(draftAssets.filter((_, i) => i !== idx))}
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
            data-testid="confirm-import-save-btn"
            disabled={
              saving ||
              (draftHoldings.length === 0 && draftFunds.length === 0 && draftAssets.length === 0)
            }
            onClick={handleConfirm}
            className="px-4 py-2 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 disabled:bg-slate-300 disabled:text-slate-600"
          >
            {saving ? 'Saving Verified Data...' : 'Confirm & Save Verified Data'}
          </button>
        </div>
      </div>
    </div>
  );
}
