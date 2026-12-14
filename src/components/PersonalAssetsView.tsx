import { useMemo, useState, type FormEvent } from 'react';
import {
  Building2,
  Coins,
  CreditCard,
  Edit3,
  Landmark,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wallet,
} from 'lucide-react';
import type { PersonalAsset, PersonalAssetCategory } from '../types/portfolio';
import { formatPkr, resolvePersonalAssetValue } from '../utils/portfolioMath';
import { createRecordId } from '../services/portfolioStore';

interface PersonalAssetsViewProps {
  ownerId: string;
  assets: PersonalAsset[];
  goldTola24kPkr: number;
  silverTolaPkr: number;
  onUpsertAsset: (asset: PersonalAsset, isNew: boolean) => Promise<void>;
  onDeleteAsset: (assetId: string) => Promise<void>;
  onOpenImportModal: () => void;
}

const CATEGORY_META: {
  id: PersonalAssetCategory;
  label: string;
  shortLabel: string;
  defaultUnit: string;
  placeholderName: string;
  placeholderPlace: string;
}[] = [
  {
    id: 'GOLD_SILVER',
    label: 'Gold & Silver',
    shortLabel: 'Gold & Silver',
    defaultUnit: 'Tola',
    placeholderName: '24K Gold Biscuits / Jewelry',
    placeholderPlace: 'Home Safe / Bank Locker',
  },
  {
    id: 'BANK_CASH',
    label: 'Bank Accounts & Cash',
    shortLabel: 'Bank Cash',
    defaultUnit: 'PKR',
    placeholderName: 'Meezan Bank Asaan Saving Account',
    placeholderPlace: 'Meezan Bank',
  },
  {
    id: 'NATIONAL_SAVINGS',
    label: 'National Savings (CDNS)',
    shortLabel: 'National Savings',
    defaultUnit: 'Certificate',
    placeholderName: 'Behbood Savings Certificates',
    placeholderPlace: 'National Savings Centre',
  },
  {
    id: 'PRIZE_BONDS',
    label: 'Prize Bonds',
    shortLabel: 'Prize Bonds',
    defaultUnit: 'Bond',
    placeholderName: 'PKR 40,000 Premium Prize Bonds',
    placeholderPlace: 'State Bank / Commercial Bank',
  },
  {
    id: 'REAL_ESTATE',
    label: 'Real Estate & Plots',
    shortLabel: 'Real Estate',
    defaultUnit: 'Plot / Marla',
    placeholderName: 'Residential Plot / Apartment',
    placeholderPlace: 'Lahore / Islamabad / Karachi',
  },
  {
    id: 'CRYPTO_FOREX',
    label: 'Foreign Currency & Digital',
    shortLabel: 'FX / Digital',
    defaultUnit: 'Unit',
    placeholderName: 'USD Cash Reserve / SAR Savings',
    placeholderPlace: 'FCY Account / Wallet',
  },
  {
    id: 'VEHICLES_BUSINESS',
    label: 'Vehicles & Business Equity',
    shortLabel: 'Business / Auto',
    defaultUnit: 'Asset',
    placeholderName: 'Family Vehicle / Private Equity Share',
    placeholderPlace: 'Personal / Business',
  },
  {
    id: 'OTHER_ASSET',
    label: 'Other Personal Assets',
    shortLabel: 'Other Assets',
    defaultUnit: 'Unit',
    placeholderName: 'Committee / Insurance Cash Value',
    placeholderPlace: 'Personal Record',
  },
];

export function PersonalAssetsView({
  ownerId,
  assets,
  goldTola24kPkr,
  silverTolaPkr,
  onUpsertAsset,
  onDeleteAsset,
  onOpenImportModal,
}: PersonalAssetsViewProps) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const [filterCategory, setFilterCategory] = useState<'ALL' | PersonalAssetCategory>('ALL');
  const [editingAssetId, setEditingAssetId] = useState<string | null>(null);

  const [category, setCategory] = useState<PersonalAssetCategory>('GOLD_SILVER');
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unitLabel, setUnitLabel] = useState('Tola');
  const [unitPricePkr, setUnitPricePkr] = useState(String(goldTola24kPkr || 284500));
  const [investedAmount, setInvestedAmount] = useState('');
  const [currentValueInput, setCurrentValueInput] = useState('');
  const [institutionOrLocation, setInstitutionOrLocation] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayIso);
  const [autoSyncMarket, setAutoSyncMarket] = useState(true);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const selectedMeta =
    CATEGORY_META.find((m) => m.id === category) ?? CATEGORY_META[0];

  const handleCategorySwitch = (nextCat: PersonalAssetCategory) => {
    setCategory(nextCat);
    const meta = CATEGORY_META.find((m) => m.id === nextCat);
    if (!editingAssetId) {
      setUnitLabel(meta?.defaultUnit ?? 'Unit');
      if (nextCat === 'GOLD_SILVER') {
        setAutoSyncMarket(true);
        setUnitPricePkr(String(goldTola24kPkr || 284500));
      } else {
        setAutoSyncMarket(false);
        setUnitPricePkr('');
      }
    }
  };

  const resetForm = () => {
    setEditingAssetId(null);
    setCategory('GOLD_SILVER');
    setName('');
    setQuantity('1');
    setUnitLabel('Tola');
    setUnitPricePkr(String(goldTola24kPkr || 284500));
    setInvestedAmount('');
    setCurrentValueInput('');
    setInstitutionOrLocation('');
    setPurchaseDate(todayIso);
    setAutoSyncMarket(true);
    setNote('');
    setFormError(null);
  };

  const startEdit = (asset: PersonalAsset) => {
    setEditingAssetId(asset.id);
    setCategory(asset.category);
    setName(asset.name);
    setQuantity(String(asset.quantity));
    setUnitLabel(asset.unitLabel);
    setUnitPricePkr(String(asset.unitPricePkr));
    setInvestedAmount(String(asset.investedAmount));
    setCurrentValueInput(String(asset.currentValue));
    setInstitutionOrLocation(asset.institutionOrLocation || '');
    setPurchaseDate(asset.purchaseDate || todayIso);
    setAutoSyncMarket(Boolean(asset.autoSyncMarket));
    setNote(asset.note || '');
    setFormError(null);
  };

  const computedPreviewValue = useMemo(() => {
    const qty = Math.max(0, Number(quantity) || 0);
    const unitPx = Math.max(0, Number(unitPricePkr) || 0);
    const directVal = Math.max(0, Number(currentValueInput) || 0);
    const draft: PersonalAsset = {
      id: 'preview',
      ownerId,
      category,
      name: name || selectedMeta.placeholderName,
      quantity: qty,
      unitLabel: unitLabel || selectedMeta.defaultUnit,
      unitPricePkr: unitPx,
      currentValue: directVal > 0 ? directVal : qty * unitPx,
      investedAmount: Math.max(0, Number(investedAmount) || 0),
      institutionOrLocation,
      purchaseDate,
      autoSyncMarket,
      note,
    };
    return resolvePersonalAssetValue(draft, goldTola24kPkr, silverTolaPkr);
  }, [
    ownerId,
    category,
    name,
    selectedMeta,
    quantity,
    unitLabel,
    unitPricePkr,
    currentValueInput,
    investedAmount,
    institutionOrLocation,
    purchaseDate,
    autoSyncMarket,
    note,
    goldTola24kPkr,
    silverTolaPkr,
  ]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Please enter an asset title or account description.');
      return;
    }
    const qty = Math.max(0, Number(quantity) || 0);
    const unitPx = Math.max(0, Number(unitPricePkr) || 0);
    const directVal = Math.max(0, Number(currentValueInput) || 0);
    const resolvedVal =
      category === 'GOLD_SILVER' && autoSyncMarket
        ? computedPreviewValue
        : directVal > 0
          ? directVal
          : qty * unitPx;

    if (resolvedVal <= 0) {
      setFormError('Enter a valid quantity and rate or current value in PKR.');
      return;
    }
    const invested = Math.max(0, Number(investedAmount) || resolvedVal);

    const record: PersonalAsset = {
      id: editingAssetId || createRecordId('asset'),
      ownerId,
      category,
      name: trimmedName,
      quantity: qty > 0 ? qty : 1,
      unitLabel: unitLabel.trim() || selectedMeta.defaultUnit,
      unitPricePkr: Number((unitPx > 0 ? unitPx : resolvedVal / Math.max(1, qty)).toFixed(2)),
      currentValue: Number(resolvedVal.toFixed(2)),
      investedAmount: Number(invested.toFixed(2)),
      institutionOrLocation: institutionOrLocation.trim(),
      purchaseDate: purchaseDate || todayIso,
      autoSyncMarket: category === 'GOLD_SILVER' ? autoSyncMarket : false,
      note: note.trim(),
    };

    setSaving(true);
    try {
      await onUpsertAsset(record, !editingAssetId);
      resetForm();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save asset.');
    } finally {
      setSaving(false);
    }
  };

  const totals = useMemo(() => {
    let totalValue = 0;
    let totalInvested = 0;
    let goldSilver = 0;
    let bankCash = 0;
    let savingsAndBonds = 0;
    let realEstateOther = 0;

    for (const a of assets) {
      const val = resolvePersonalAssetValue(a, goldTola24kPkr, silverTolaPkr);
      totalValue += val;
      totalInvested += a.investedAmount || 0;
      if (a.category === 'GOLD_SILVER') goldSilver += val;
      else if (a.category === 'BANK_CASH') bankCash += val;
      else if (a.category === 'NATIONAL_SAVINGS' || a.category === 'PRIZE_BONDS')
        savingsAndBonds += val;
      else realEstateOther += val;
    }
    return {
      totalValue,
      totalInvested,
      pnl: totalValue - totalInvested,
      goldSilver,
      bankCash,
      savingsAndBonds,
      realEstateOther,
    };
  }, [assets, goldTola24kPkr, silverTolaPkr]);

  const filteredAssets = useMemo(
    () =>
      filterCategory === 'ALL'
        ? assets
        : assets.filter((a) => a.category === filterCategory),
    [assets, filterCategory],
  );

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-md">
              <Coins className="w-3.5 h-3.5" /> Multi-Asset Wealth Ledger
            </span>
            <span className="text-xs font-mono-num text-slate-500">
              Live Gold 24K: {formatPkr(goldTola24kPkr)}/Tola · Silver: {formatPkr(silverTolaPkr)}/Tola
            </span>
          </div>
          <h2 className="text-xl font-bold text-slate-900 mt-1.5">
            Gold, Bank Cash, National Savings & Other Personal Assets
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Track physical assets, liquid bank balances, prize bonds, real estate, and foreign currency alongside PSX and MUFAP holdings.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenImportModal}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold shadow-xs transition shrink-0"
        >
          <Upload className="w-4 h-4" /> Import Excel / PDF / Snap
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Total Other Assets
          </p>
          <p className="text-xl font-bold font-mono-num text-slate-900 mt-1">
            {formatPkr(totals.totalValue)}
          </p>
          <p
            className={`text-xs font-mono-num mt-1 font-medium ${
              totals.pnl >= 0 ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {totals.pnl >= 0 ? '+' : ''}
            {formatPkr(totals.pnl)} unrealized
          </p>
        </div>

        <div className="bg-white border border-amber-200 rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" /> Gold & Silver
          </p>
          <p className="text-xl font-bold font-mono-num text-slate-900 mt-1">
            {formatPkr(totals.goldSilver)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Auto-marks to Sarafa rate</p>
        </div>

        <div className="bg-white border border-emerald-200 rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5" /> Bank Cash Balances
          </p>
          <p className="text-xl font-bold font-mono-num text-slate-900 mt-1">
            {formatPkr(totals.bankCash)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Included in liquid reserve</p>
        </div>

        <div className="bg-white border border-sky-200 rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-800 flex items-center gap-1.5">
            <Landmark className="w-3.5 h-3.5" /> CDNS & Prize Bonds
          </p>
          <p className="text-xl font-bold font-mono-num text-slate-900 mt-1">
            {formatPkr(totals.savingsAndBonds)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Behbood, DSC, Prize Bonds</p>
        </div>

        <div className="bg-white border border-indigo-200 rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-800 flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5" /> Real Estate & Other
          </p>
          <p className="text-xl font-bold font-mono-num text-slate-900 mt-1">
            {formatPkr(totals.realEstateOther)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Property, FX, Business</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Add / Edit Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-xs"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              {editingAssetId ? (
                <>
                  <Edit3 className="w-4 h-4 text-emerald-700" /> Edit Asset Record
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4 text-emerald-700" /> Add Asset / Account
                </>
              )}
            </h3>
            {editingAssetId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-medium text-slate-500 hover:text-slate-800"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Asset Category
            </label>
            <select
              value={category}
              onChange={(e) => handleCategorySwitch(e.target.value as PersonalAssetCategory)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              {CATEGORY_META.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Asset / Account Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={selectedMeta.placeholderName}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 mb-1">
                Quantity
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 mb-1">
                Unit
              </label>
              {category === 'GOLD_SILVER' ? (
                <select
                  value={unitLabel}
                  onChange={(e) => setUnitLabel(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  <option value="Tola">Tola</option>
                  <option value="Gram">Gram</option>
                </select>
              ) : (
                <input
                  type="text"
                  value={unitLabel}
                  onChange={(e) => setUnitLabel(e.target.value)}
                  placeholder={selectedMeta.defaultUnit}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              )}
            </div>
          </div>

          {category === 'GOLD_SILVER' && (
            <label className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 border border-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSyncMarket}
                onChange={(e) => setAutoSyncMarket(e.target.checked)}
                className="mt-0.5 rounded border-amber-400 text-emerald-700 focus:ring-emerald-600"
              />
              <span className="text-xs text-amber-950 leading-snug">
                <strong className="block font-semibold">Auto-sync with Live Sarafa Rate</strong>
                Automatically values 24K/22K/21K/18K gold or silver by Tola/Gram ({formatPkr(computedPreviewValue)} live).
              </span>
            </label>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 mb-1">
                Rate / Unit (PKR)
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={unitPricePkr}
                onChange={(e) => setUnitPricePkr(e.target.value)}
                disabled={category === 'GOLD_SILVER' && autoSyncMarket}
                placeholder="e.g. 284500"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-num text-slate-900 disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 mb-1">
                Current Value (PKR)
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={
                  category === 'GOLD_SILVER' && autoSyncMarket
                    ? String(computedPreviewValue)
                    : currentValueInput
                }
                onChange={(e) => setCurrentValueInput(e.target.value)}
                disabled={category === 'GOLD_SILVER' && autoSyncMarket}
                placeholder="Auto or enter total"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-num text-slate-900 disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 mb-1">
                Cost / Invested (PKR)
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={investedAmount}
                onChange={(e) => setInvestedAmount(e.target.value)}
                placeholder="Purchase cost"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 mb-1">
                Purchase Date
              </label>
              <input
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Bank / Location / Institution
            </label>
            <input
              type="text"
              value={institutionOrLocation}
              onChange={(e) => setInstitutionOrLocation(e.target.value)}
              placeholder={selectedMeta.placeholderPlace}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Note (Optional)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Zakat verified, locker #14"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          {formError && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {formError}
            </p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold transition flex items-center justify-center gap-2"
          >
            {saving ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Saving...
              </>
            ) : editingAssetId ? (
              'Update Personal Asset'
            ) : (
              'Save Asset to Net Worth'
            )}
          </button>
        </form>

        {/* Assets Ledger */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFilterCategory('ALL')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  filterCategory === 'ALL'
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                All ({assets.length})
              </button>
              {CATEGORY_META.map((cat) => {
                const count = assets.filter((a) => a.category === cat.id).length;
                if (count === 0 && filterCategory !== cat.id) return null;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setFilterCategory(cat.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                      filterCategory === cat.id
                        ? 'bg-emerald-700 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {cat.shortLabel} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          {filteredAssets.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <CreditCard className="w-9 h-9 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-800">
                No personal assets recorded in this category yet
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Add Gold bullion/jewelry, Bank Cash savings accounts, National Savings certificates, Prize Bonds, or Real Estate using the form or import an Excel/CSV/PDF statement.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredAssets.map((asset) => {
                const resolvedVal = resolvePersonalAssetValue(
                  asset,
                  goldTola24kPkr,
                  silverTolaPkr,
                );
                const pnl = resolvedVal - (asset.investedAmount || 0);
                const pnlPct =
                  asset.investedAmount > 0 ? (pnl / asset.investedAmount) * 100 : 0;
                const meta = CATEGORY_META.find((m) => m.id === asset.category);
                return (
                  <div
                    key={asset.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 truncate">
                          {asset.name}
                        </span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          {meta?.shortLabel ?? asset.category}
                        </span>
                        {asset.autoSyncMarket && asset.category === 'GOLD_SILVER' && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                            <ShieldCheck className="w-3 h-3" /> Live Market Rate
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 font-mono-num">
                        {asset.quantity} {asset.unitLabel}
                        {asset.institutionOrLocation ? ` · ${asset.institutionOrLocation}` : ''}
                        {asset.purchaseDate ? ` · Added ${asset.purchaseDate}` : ''}
                      </p>
                      {asset.note && (
                        <p className="text-[11px] text-slate-500">{asset.note}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right">
                        <p className="text-sm font-bold font-mono-num text-slate-900">
                          {formatPkr(resolvedVal)}
                        </p>
                        <p className="text-[11px] font-mono-num text-slate-500">
                          Cost: {formatPkr(asset.investedAmount)} ·{' '}
                          <span
                            className={
                              pnl >= 0
                                ? 'text-emerald-700 font-semibold'
                                : 'text-rose-700 font-semibold'
                            }
                          >
                            {pnl >= 0 ? '+' : ''}
                            {formatPkr(pnl)} ({pnlPct >= 0 ? '+' : ''}
                            {pnlPct.toFixed(1)}%)
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEdit(asset)}
                          aria-label={`Edit ${asset.name}`}
                          className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-emerald-700 hover:border-emerald-300 transition"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteAsset(asset.id)}
                          aria-label={`Delete ${asset.name}`}
                          className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-rose-700 hover:border-rose-300 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
