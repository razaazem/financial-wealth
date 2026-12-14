import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  DEFAULT_PORTFOLIO_ID,
  DEMO_ALERTS,
  DEMO_DIVIDENDS,
  DEMO_FUNDS,
  DEMO_HOLDINGS,
  DEMO_PORTFOLIOS,
} from '../data/kmi30Universe';
import type {
  DividendRecord,
  FundAccount,
  LoanRecord,
  PersonalAsset,
  PersonalAssetCategory,
  PortfolioAccount,
  PriceAlert,
  PsxHolding,
  TaxFilerStatus,
  TradeTransaction,
  UserProfile,
  WealthSettings,
} from '../types/portfolio';

const LOCAL_STORAGE_KEY = 'mizan_psx_portfolio_v1';
const DISMISSED_DIVIDENDS_KEY = 'mizan_psx_dismissed_divs_v1';

export const DEFAULT_WEALTH_SETTINGS: WealthSettings = {
  id: 'default',
  ownerId: 'demo',
  emergencyFundManual: 0,
  emergencyTargetMonths: 6,
  retirementFundManual: 0,
  monthlySalary: 300000,
  monthlyExpenses: 165000,
  extraMonthlyInvestment: 60000,
  currentAge: 32,
  retirementAge: 60,
  expectedAnnualReturnPct: 18,
  inflationPct: 10,
  safeWithdrawalPct: 4,
};

export interface LocalPortfolioState {
  taxFilerStatus: TaxFilerStatus;
  minStockTarget: number;
  maxStockCap: number;
  portfolios: PortfolioAccount[];
  activePortfolioId: string;
  holdings: PsxHolding[];
  funds: FundAccount[];
  dividends: DividendRecord[];
  alerts: PriceAlert[];
  trades: TradeTransaction[];
  loans: LoanRecord[];
  personalAssets: PersonalAsset[];
  wealthSettings: WealthSettings;
}

export interface CloudPortfolioSnapshot {
  portfolios: PortfolioAccount[];
  holdings: PsxHolding[];
  funds: FundAccount[];
  dividends: DividendRecord[];
  alerts: PriceAlert[];
  trades: TradeTransaction[];
  loans: LoanRecord[];
  personalAssets: PersonalAsset[];
  wealthSettings: WealthSettings;
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
  return cleaned || `id_${Date.now()}`;
}

export function createRecordId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeId(`${prefix}_${Date.now()}_${rand}`);
}

export function loadDismissedDividendKeys(): Set<string> {
  try {
    const raw = window.localStorage.getItem(DISMISSED_DIVIDENDS_KEY);
    if (!raw) return new Set<string>();
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) {
      return new Set(arr.filter((v): v is string => typeof v === 'string'));
    }
  } catch {
    // Ignore storage errors
  }
  return new Set<string>();
}

export function saveDismissedDividendKeys(keys: Set<string>): void {
  try {
    window.localStorage.setItem(DISMISSED_DIVIDENDS_KEY, JSON.stringify(Array.from(keys)));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalPortfolio(): LocalPortfolioState {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalPortfolioState>;
      if (Array.isArray(parsed.holdings) && Array.isArray(parsed.funds)) {
        const rawPortfolios =
          Array.isArray(parsed.portfolios) && parsed.portfolios.length > 0
            ? parsed.portfolios
            : DEMO_PORTFOLIOS;
        const portfolios = rawPortfolios.map((p) => ({
          ...p,
          strategyType:
            p.strategyType === 'TRADING_SWING' ||
            p.strategyType === 'DIVIDEND_INCOME' ||
            p.strategyType === 'RETIREMENT'
              ? p.strategyType
              : ('LONG_TERM' as const),
          freeCash:
            typeof p.freeCash === 'number' && Number.isFinite(p.freeCash) && p.freeCash >= 0
              ? p.freeCash
              : 0,
        }));
        const activePortfolioId =
          parsed.activePortfolioId && portfolios.some((p) => p.id === parsed.activePortfolioId)
            ? parsed.activePortfolioId
            : portfolios[0].id;
        return {
          taxFilerStatus: parsed.taxFilerStatus === 'NON_FILER' ? 'NON_FILER' : 'FILER',
          minStockTarget: Number(parsed.minStockTarget) || 10,
          maxStockCap: Number(parsed.maxStockCap) || 12,
          portfolios,
          activePortfolioId,
          holdings: parsed.holdings,
          funds: parsed.funds,
          dividends: Array.isArray(parsed.dividends) ? parsed.dividends : DEMO_DIVIDENDS,
          alerts: Array.isArray(parsed.alerts) ? parsed.alerts : DEMO_ALERTS,
          trades: Array.isArray(parsed.trades) ? parsed.trades : [],
          loans: Array.isArray(parsed.loans) ? parsed.loans : [],
          personalAssets: Array.isArray(parsed.personalAssets) ? parsed.personalAssets : [],
          wealthSettings: parsed.wealthSettings
            ? { ...DEFAULT_WEALTH_SETTINGS, ...parsed.wealthSettings }
            : { ...DEFAULT_WEALTH_SETTINGS },
        };
      }
    }
  } catch {
    // Use default starter portfolio
  }

  return {
    taxFilerStatus: 'FILER',
    minStockTarget: 10,
    maxStockCap: 12,
    portfolios: DEMO_PORTFOLIOS,
    activePortfolioId: DEFAULT_PORTFOLIO_ID,
    holdings: DEMO_HOLDINGS,
    funds: DEMO_FUNDS,
    dividends: DEMO_DIVIDENDS,
    alerts: DEMO_ALERTS,
    trades: [],
    loans: [],
    personalAssets: [],
    wealthSettings: { ...DEFAULT_WEALTH_SETTINGS },
  };
}

export function saveLocalPortfolio(state: LocalPortfolioState): void {
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in private mode
  }
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const d = snap.data();
      return {
        uid: user.uid,
        email: String(d.email ?? user.email ?? 'user@example.com'),
        displayName: String(d.displayName ?? user.displayName ?? 'Investor'),
        taxFilerStatus: d.taxFilerStatus === 'NON_FILER' ? 'NON_FILER' : 'FILER',
        minStockTarget: Number(d.minStockTarget ?? 10),
        maxStockCap: Number(d.maxStockCap ?? 12),
      };
    }

    const profile: UserProfile = {
      uid: user.uid,
      email: (user.email || 'investor@example.com').slice(0, 200),
      displayName: (user.displayName || 'PSX Investor').slice(0, 120),
      taxFilerStatus: 'FILER',
      minStockTarget: 10,
      maxStockCap: 12,
    };

    await setDoc(ref, {
      ...profile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateCloudUserSettings(
  uid: string,
  updates: Pick<UserProfile, 'taxFilerStatus' | 'minStockTarget' | 'maxStockCap' | 'displayName'>,
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: updates.displayName.slice(0, 120),
      taxFilerStatus: updates.taxFilerStatus,
      minStockTarget: Math.max(1, Math.min(30, Math.round(updates.minStockTarget))),
      maxStockCap: Math.max(1, Math.min(30, Math.round(updates.maxStockCap))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function normalizeStrategyType(val: unknown): PortfolioAccount['strategyType'] {
  if (
    val === 'LONG_TERM' ||
    val === 'TRADING_SWING' ||
    val === 'DIVIDEND_INCOME' ||
    val === 'RETIREMENT'
  ) {
    return val;
  }
  return 'LONG_TERM';
}

function mapPortfolioDoc(id: string, data: DocumentData, uid: string): PortfolioAccount {
  const freeCashNum = Number(data.freeCash ?? 0);
  return {
    id: String(data.id ?? id),
    ownerId: String(data.ownerId ?? uid),
    name: String(data.name ?? 'Main Long-Term Portfolio'),
    description: String(data.description ?? ''),
    strategyType: normalizeStrategyType(data.strategyType),
    freeCash: Number.isFinite(freeCashNum) && freeCashNum >= 0 ? freeCashNum : 0,
    createdAt:
      typeof data.createdAt === 'string'
        ? data.createdAt
        : new Date().toISOString(),
  };
}

export async function ensureDefaultCloudPortfolio(uid: string): Promise<void> {
  try {
    const q = query(
      collection(db, `users/${uid}/portfolios`),
      where('ownerId', '==', uid),
      limit(1),
    );
    const snap = await getDocs(q);
    if (snap.empty) {
      await upsertCloudPortfolio(
        uid,
        {
          id: DEFAULT_PORTFOLIO_ID,
          ownerId: uid,
          name: 'Main Long-Term Portfolio',
          description: 'Core KMI-30 equities, PQFT Low-Risk Shariah, and Mahaana VPS',
          strategyType: 'LONG_TERM',
          freeCash: 0,
          createdAt: new Date().toISOString(),
        },
        true,
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}/portfolios`);
  }
}

export function subscribeCloudPortfolio(
  uid: string,
  onUpdate: (snapshot: CloudPortfolioSnapshot) => void,
  onError: (errMsg: string) => void,
): () => void {
  const state: CloudPortfolioSnapshot = {
    portfolios: [],
    holdings: [],
    funds: [],
    dividends: [],
    alerts: [],
    trades: [],
    loans: [],
    personalAssets: [],
    wealthSettings: { ...DEFAULT_WEALTH_SETTINGS, ownerId: uid },
  };
  const loaded = {
    portfolios: false,
    holdings: false,
    funds: false,
    dividends: false,
    alerts: false,
    trades: false,
    loans: false,
    personalAssets: false,
    wealthSettings: false,
  };

  const emitIfReady = () => {
    if (
      loaded.portfolios &&
      loaded.holdings &&
      loaded.funds &&
      loaded.dividends &&
      loaded.alerts &&
      loaded.trades &&
      loaded.loans &&
      loaded.personalAssets &&
      loaded.wealthSettings
    ) {
      onUpdate({
        portfolios:
          state.portfolios.length > 0
            ? [...state.portfolios]
            : [
                {
                  id: DEFAULT_PORTFOLIO_ID,
                  ownerId: uid,
                  name: 'Main Long-Term Portfolio',
                  description: 'Core KMI-30 equities, PQFT Low-Risk Shariah, and Mahaana VPS',
                  strategyType: 'LONG_TERM',
                  freeCash: 0,
                  createdAt: new Date().toISOString(),
                },
              ],
        holdings: [...state.holdings],
        funds: [...state.funds],
        dividends: [...state.dividends],
        alerts: [...state.alerts],
        trades: [...state.trades],
        loans: [...state.loans],
        personalAssets: [...state.personalAssets],
        wealthSettings: { ...state.wealthSettings },
      });
    }
  };

  const reportError = (path: string, err: unknown) => {
    try {
      handleFirestoreError(err, OperationType.LIST, path);
    } catch (wrapped) {
      onError(wrapped instanceof Error ? wrapped.message : String(err));
    }
  };

  const unsubs = [
    onSnapshot(
      query(collection(db, `users/${uid}/portfolios`), where('ownerId', '==', uid), limit(50)),
      (snap) => {
        state.portfolios = snap.docs.map((d) => mapPortfolioDoc(d.id, d.data(), uid));
        loaded.portfolios = true;
        emitIfReady();
      },
      (err) => reportError(`users/${uid}/portfolios`, err),
    ),
    onSnapshot(
      query(collection(db, `users/${uid}/holdings`), where('ownerId', '==', uid), limit(150)),
      (snap) => {
        state.holdings = snap.docs.map((d) => ({ ...(d.data() as PsxHolding), id: d.id }));
        loaded.holdings = true;
        emitIfReady();
      },
      (err) => reportError(`users/${uid}/holdings`, err),
    ),
    onSnapshot(
      query(collection(db, `users/${uid}/funds`), where('ownerId', '==', uid), limit(100)),
      (snap) => {
        state.funds = snap.docs.map((d) => ({ ...(d.data() as FundAccount), id: d.id }));
        loaded.funds = true;
        emitIfReady();
      },
      (err) => reportError(`users/${uid}/funds`, err),
    ),
    onSnapshot(
      query(collection(db, `users/${uid}/dividends`), where('ownerId', '==', uid), limit(150)),
      (snap) => {
        state.dividends = snap.docs.map((d) => ({ ...(d.data() as DividendRecord), id: d.id }));
        loaded.dividends = true;
        emitIfReady();
      },
      (err) => reportError(`users/${uid}/dividends`, err),
    ),
    onSnapshot(
      query(collection(db, `users/${uid}/alerts`), where('ownerId', '==', uid), limit(100)),
      (snap) => {
        state.alerts = snap.docs.map((d) => ({ ...(d.data() as PriceAlert), id: d.id }));
        loaded.alerts = true;
        emitIfReady();
      },
      (err) => reportError(`users/${uid}/alerts`, err),
    ),
    onSnapshot(
      query(collection(db, `users/${uid}/trades`), where('ownerId', '==', uid), limit(200)),
      (snap) => {
        state.trades = snap.docs.map((d) => ({ ...(d.data() as TradeTransaction), id: d.id }));
        loaded.trades = true;
        emitIfReady();
      },
      (err) => reportError(`users/${uid}/trades`, err),
    ),
    onSnapshot(
      query(collection(db, `users/${uid}/loans`), where('ownerId', '==', uid), limit(200)),
      (snap) => {
        state.loans = snap.docs.map((d) => ({ ...(d.data() as LoanRecord), id: d.id }));
        loaded.loans = true;
        emitIfReady();
      },
      (err) => reportError(`users/${uid}/loans`, err),
    ),
    onSnapshot(
      query(collection(db, `users/${uid}/assets`), where('ownerId', '==', uid), limit(200)),
      (snap) => {
        state.personalAssets = snap.docs.map((d) => ({ ...(d.data() as PersonalAsset), id: d.id }));
        loaded.personalAssets = true;
        emitIfReady();
      },
      (err) => reportError(`users/${uid}/assets`, err),
    ),
    onSnapshot(
      query(collection(db, `users/${uid}/wealthSettings`), where('ownerId', '==', uid), limit(10)),
      (snap) => {
        const docSnap = snap.docs[0];
        state.wealthSettings = docSnap
          ? { ...DEFAULT_WEALTH_SETTINGS, ...(docSnap.data() as WealthSettings), id: docSnap.id, ownerId: uid }
          : { ...DEFAULT_WEALTH_SETTINGS, ownerId: uid };
        loaded.wealthSettings = true;
        emitIfReady();
      },
      (err) => reportError(`users/${uid}/wealthSettings`, err),
    ),
  ];

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}

export async function syncLocalPortfolioToCloud(
  uid: string,
  localState: LocalPortfolioState,
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const writes: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];

    for (const p of localState.portfolios) {
      const id = sanitizeId(p.id);
      writes.push({
        ref: doc(db, `users/${uid}/portfolios`, id),
        data: {
          id,
          ownerId: uid,
          name: p.name.trim().slice(0, 80) || 'Untitled Portfolio',
          description: (p.description || '').trim().slice(0, 200),
          strategyType: normalizeStrategyType(p.strategyType),
          freeCash: Math.max(0, Number(p.freeCash ?? 0) || 0),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }

    for (const h of localState.holdings) {
      const id = sanitizeId(h.id);
      writes.push({
        ref: doc(db, `users/${uid}/holdings`, id),
        data: {
          id,
          ownerId: uid,
          portfolioId: sanitizeId(h.portfolioId || DEFAULT_PORTFOLIO_ID),
          symbol: h.symbol.toUpperCase().slice(0, 16),
          name: h.name.slice(0, 140),
          sector: h.sector.slice(0, 80),
          shariahCategory: h.shariahCategory.slice(0, 80),
          shares: Math.max(0.01, Number(h.shares)),
          avgCost: Math.max(0, Number(h.avgCost)),
          currentPrice: Math.max(0, Number(h.currentPrice)),
          isKmi30: Boolean(h.isKmi30),
          source: h.source,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }

    for (const f of localState.funds) {
      const id = sanitizeId(f.id);
      const cleanPurchaseDate = (f.purchaseDate || '').trim().slice(0, 24);
      const cleanMufapCode = (f.mufapFundCode || '').trim().slice(0, 48);
      writes.push({
        ref: doc(db, `users/${uid}/funds`, id),
        data: {
          id,
          ownerId: uid,
          portfolioId: sanitizeId(f.portfolioId || DEFAULT_PORTFOLIO_ID),
          provider: f.provider,
          fundName: f.fundName.slice(0, 140),
          accountType: f.accountType,
          riskProfile: f.riskProfile,
          units: Math.max(0, Number(f.units)),
          nav: Math.max(0, Number(f.nav)),
          investedAmount: Math.max(0, Number(f.investedAmount)),
          currentValue: Math.max(0, Number(f.currentValue)),
          ...(cleanPurchaseDate.length >= 4 ? { purchaseDate: cleanPurchaseDate } : {}),
          ...(cleanMufapCode.length >= 1 ? { mufapFundCode: cleanMufapCode } : {}),
          ...(typeof f.manualNavLocked === 'boolean' ? { manualNavLocked: f.manualNavLocked } : {}),
          lastUpdatedSource: f.lastUpdatedSource,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }

    for (const d of localState.dividends) {
      const id = sanitizeId(d.id);
      writes.push({
        ref: doc(db, `users/${uid}/dividends`, id),
        data: {
          id,
          ownerId: uid,
          portfolioId: sanitizeId(d.portfolioId || DEFAULT_PORTFOLIO_ID),
          symbol: d.symbol.toUpperCase().slice(0, 16),
          exDate: d.exDate.slice(0, 24),
          payoutDate: d.payoutDate.slice(0, 24),
          dps: Math.max(0, Number(d.dps)),
          sharesHeld: Math.max(0.01, Number(d.sharesHeld)),
          grossAmount: Math.max(0, Number(d.grossAmount)),
          whtRate: Math.max(0, Math.min(1, Number(d.whtRate))),
          netAmount: Math.max(0, Number(d.netAmount)),
          status: d.status,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }

    for (const a of localState.alerts) {
      const id = sanitizeId(a.id);
      writes.push({
        ref: doc(db, `users/${uid}/alerts`, id),
        data: {
          id,
          ownerId: uid,
          portfolioId: sanitizeId(a.portfolioId || DEFAULT_PORTFOLIO_ID),
          symbol: a.symbol.toUpperCase().slice(0, 24),
          alertType: a.alertType,
          threshold: Math.max(0, Number(a.threshold)),
          isActive: Boolean(a.isActive),
          note: (a.note || '').slice(0, 240),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }

    for (const t of localState.trades) {
      const id = sanitizeId(t.id);
      writes.push({
        ref: doc(db, `users/${uid}/trades`, id),
        data: {
          id,
          ownerId: uid,
          portfolioId: sanitizeId(t.portfolioId || DEFAULT_PORTFOLIO_ID),
          symbol: t.symbol.toUpperCase().slice(0, 16),
          side: t.side,
          shares: Math.max(0.0001, Number(t.shares)),
          price: Math.max(0.01, Number(t.price)),
          totalAmount: Math.max(0, Number(t.totalAmount)),
          realizedPnl: Number(t.realizedPnl),
          tradeDate: t.tradeDate.slice(0, 24),
          note: (t.note || '').slice(0, 200),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }

    for (const l of localState.loans) {
      const id = sanitizeId(l.id);
      writes.push({
        ref: doc(db, `users/${uid}/loans`, id),
        data: {
          id,
          ownerId: uid,
          direction: l.direction === 'BORROWED' ? 'BORROWED' : 'GIVEN',
          counterparty: l.counterparty.trim().slice(0, 120) || 'Counterparty',
          principalAmount: Math.max(0, Number(l.principalAmount) || 0),
          remainingAmount: Math.max(0, Number(l.remainingAmount) || 0),
          loanDate: (l.loanDate || new Date().toISOString().slice(0, 10)).slice(0, 24),
          dueDate: (l.dueDate || '').slice(0, 24),
          profitRatePct: Math.max(0, Math.min(100, Number(l.profitRatePct) || 0)),
          status: l.status === 'SETTLED' ? 'SETTLED' : 'ACTIVE',
          note: (l.note || '').slice(0, 240),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }

    for (const asset of localState.personalAssets ?? []) {
      const id = sanitizeId(asset.id);
      const cleanDate = (asset.purchaseDate || new Date().toISOString().slice(0, 10)).trim().slice(0, 24);
      writes.push({
        ref: doc(db, `users/${uid}/assets`, id),
        data: {
          id,
          ownerId: uid,
          category: normalizeAssetCategory(asset.category),
          name: asset.name.trim().slice(0, 140) || 'Personal Asset',
          quantity: Math.max(0, Number(asset.quantity) || 0),
          unitLabel: asset.unitLabel.trim().slice(0, 32) || 'Unit',
          unitPricePkr: Math.max(0, Number(asset.unitPricePkr) || 0),
          currentValue: Math.max(0, Number(asset.currentValue) || 0),
          investedAmount: Math.max(0, Number(asset.investedAmount) || 0),
          institutionOrLocation: (asset.institutionOrLocation || '').trim().slice(0, 120),
          purchaseDate: cleanDate.length >= 4 ? cleanDate : new Date().toISOString().slice(0, 10),
          autoSyncMarket: Boolean(asset.autoSyncMarket),
          note: (asset.note || '').trim().slice(0, 240),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }

    if (localState.wealthSettings) {
      const ws = localState.wealthSettings;
      const wsId = sanitizeId(ws.id || 'default');
      writes.push({
        ref: doc(db, `users/${uid}/wealthSettings`, wsId),
        data: {
          id: wsId,
          ownerId: uid,
          emergencyFundManual: Math.max(0, Number(ws.emergencyFundManual) || 0),
          emergencyTargetMonths: Math.max(1, Math.min(36, Number(ws.emergencyTargetMonths) || 6)),
          retirementFundManual: Math.max(0, Number(ws.retirementFundManual) || 0),
          monthlySalary: Math.max(0, Number(ws.monthlySalary) || 0),
          monthlyExpenses: Math.max(0, Number(ws.monthlyExpenses) || 0),
          extraMonthlyInvestment: Math.max(0, Number(ws.extraMonthlyInvestment) || 0),
          currentAge: Math.max(15, Math.min(90, Number(ws.currentAge) || 32)),
          retirementAge: Math.max(25, Math.min(100, Number(ws.retirementAge) || 60)),
          expectedAnnualReturnPct: Math.max(-20, Math.min(100, Number(ws.expectedAnnualReturnPct) || 18)),
          inflationPct: Math.max(0, Math.min(50, Number(ws.inflationPct) || 10)),
          safeWithdrawalPct: Math.max(1, Math.min(15, Number(ws.safeWithdrawalPct) || 4)),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }

    for (let i = 0; i < writes.length; i += 400) {
      const batch = writeBatch(db);
      for (const item of writes.slice(i, i + 400)) {
        batch.set(item.ref, item.data);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchCloudPortfolio(uid: string): Promise<CloudPortfolioSnapshot> {
  try {
    const [portfoliosSnap, holdingsSnap, fundsSnap, divSnap, alertSnap, tradesSnap, loansSnap, assetsSnap, wsSnap] =
      await Promise.all([
        getDocs(
          query(collection(db, `users/${uid}/portfolios`), where('ownerId', '==', uid), limit(50)),
        ),
        getDocs(
          query(collection(db, `users/${uid}/holdings`), where('ownerId', '==', uid), limit(150)),
        ),
        getDocs(
          query(collection(db, `users/${uid}/funds`), where('ownerId', '==', uid), limit(100)),
        ),
        getDocs(
          query(collection(db, `users/${uid}/dividends`), where('ownerId', '==', uid), limit(150)),
        ),
        getDocs(
          query(collection(db, `users/${uid}/alerts`), where('ownerId', '==', uid), limit(100)),
        ),
        getDocs(
          query(collection(db, `users/${uid}/trades`), where('ownerId', '==', uid), limit(200)),
        ),
        getDocs(
          query(collection(db, `users/${uid}/loans`), where('ownerId', '==', uid), limit(200)),
        ),
        getDocs(
          query(collection(db, `users/${uid}/assets`), where('ownerId', '==', uid), limit(200)),
        ),
        getDocs(
          query(collection(db, `users/${uid}/wealthSettings`), where('ownerId', '==', uid), limit(10)),
        ),
      ]);

    let portfolios = portfoliosSnap.docs.map((d) => mapPortfolioDoc(d.id, d.data(), uid));

    if (portfolios.length === 0) {
      const defaultAccount: PortfolioAccount = {
        id: DEFAULT_PORTFOLIO_ID,
        ownerId: uid,
        name: 'Main Long-Term Portfolio',
        description: 'Core KMI-30 equities, PQFT Low-Risk Shariah, and Mahaana VPS',
        strategyType: 'LONG_TERM',
        freeCash: 0,
        createdAt: new Date().toISOString(),
      };
      await upsertCloudPortfolio(uid, defaultAccount, true);
      portfolios = [defaultAccount];
    }

    const wsDoc = wsSnap.docs[0];
    const wealthSettings: WealthSettings = wsDoc
      ? { ...DEFAULT_WEALTH_SETTINGS, ...(wsDoc.data() as WealthSettings), id: wsDoc.id, ownerId: uid }
      : { ...DEFAULT_WEALTH_SETTINGS, ownerId: uid };

    return {
      portfolios,
      holdings: holdingsSnap.docs.map((d) => ({ ...(d.data() as PsxHolding), id: d.id })),
      funds: fundsSnap.docs.map((d) => ({ ...(d.data() as FundAccount), id: d.id })),
      dividends: divSnap.docs.map((d) => ({ ...(d.data() as DividendRecord), id: d.id })),
      alerts: alertSnap.docs.map((d) => ({ ...(d.data() as PriceAlert), id: d.id })),
      trades: tradesSnap.docs.map((d) => ({ ...(d.data() as TradeTransaction), id: d.id })),
      loans: loansSnap.docs.map((d) => ({ ...(d.data() as LoanRecord), id: d.id })),
      personalAssets: assetsSnap.docs.map((d) => ({ ...(d.data() as PersonalAsset), id: d.id })),
      wealthSettings,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}`);
  }
}

export async function upsertCloudPortfolio(
  uid: string,
  portfolio: PortfolioAccount,
  isNew: boolean,
): Promise<void> {
  const id = sanitizeId(portfolio.id);
  const path = `users/${uid}/portfolios/${id}`;
  const ref = doc(db, `users/${uid}/portfolios`, id);
  const strategyType = normalizeStrategyType(portfolio.strategyType);
  const freeCash = Math.max(0, Number(portfolio.freeCash ?? 0) || 0);
  try {
    if (isNew) {
      await setDoc(ref, {
        id,
        ownerId: uid,
        name: portfolio.name.trim().slice(0, 80) || 'Untitled Portfolio',
        description: portfolio.description.trim().slice(0, 200),
        strategyType,
        freeCash,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: portfolio.name.trim().slice(0, 80) || 'Untitled Portfolio',
        description: portfolio.description.trim().slice(0, 200),
        strategyType,
        freeCash,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCloudPortfolioCascade(
  uid: string,
  portfolioId: string,
  childIds: {
    holdingIds: string[];
    fundIds: string[];
    dividendIds: string[];
    alertIds: string[];
    tradeIds: string[];
  },
): Promise<void> {
  const cleanPortfolioId = sanitizeId(portfolioId);
  const path = `users/${uid}/portfolios/${cleanPortfolioId}`;
  try {
    const refs = [
      doc(db, `users/${uid}/portfolios`, cleanPortfolioId),
      ...childIds.holdingIds.map((id) => doc(db, `users/${uid}/holdings`, sanitizeId(id))),
      ...childIds.fundIds.map((id) => doc(db, `users/${uid}/funds`, sanitizeId(id))),
      ...childIds.dividendIds.map((id) => doc(db, `users/${uid}/dividends`, sanitizeId(id))),
      ...childIds.alertIds.map((id) => doc(db, `users/${uid}/alerts`, sanitizeId(id))),
      ...childIds.tradeIds.map((id) => doc(db, `users/${uid}/trades`, sanitizeId(id))),
    ];

    for (let i = 0; i < refs.length; i += 400) {
      const batch = writeBatch(db);
      for (const ref of refs.slice(i, i + 400)) {
        batch.delete(ref);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function seedSamplePortfolioToCloud(
  uid: string,
  portfolioId = DEFAULT_PORTFOLIO_ID,
): Promise<void> {
  const cleanPortfolioId = sanitizeId(portfolioId);
  const batch = writeBatch(db);
  try {
    for (const h of DEMO_HOLDINGS.slice(0, 10)) {
      const id = sanitizeId(
        cleanPortfolioId === DEFAULT_PORTFOLIO_ID ? h.id : `${h.id}_${cleanPortfolioId}`,
      );
      batch.set(doc(db, `users/${uid}/holdings`, id), {
        ...h,
        id,
        ownerId: uid,
        portfolioId: cleanPortfolioId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const f of DEMO_FUNDS) {
      const id = sanitizeId(
        cleanPortfolioId === DEFAULT_PORTFOLIO_ID ? f.id : `${f.id}_${cleanPortfolioId}`,
      );
      batch.set(doc(db, `users/${uid}/funds`, id), {
        ...f,
        id,
        ownerId: uid,
        portfolioId: cleanPortfolioId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const d of DEMO_DIVIDENDS) {
      const id = sanitizeId(
        cleanPortfolioId === DEFAULT_PORTFOLIO_ID ? d.id : `${d.id}_${cleanPortfolioId}`,
      );
      batch.set(doc(db, `users/${uid}/dividends`, id), {
        ...d,
        id,
        ownerId: uid,
        portfolioId: cleanPortfolioId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const a of DEMO_ALERTS) {
      const id = sanitizeId(
        cleanPortfolioId === DEFAULT_PORTFOLIO_ID ? a.id : `${a.id}_${cleanPortfolioId}`,
      );
      batch.set(doc(db, `users/${uid}/alerts`, id), {
        ...a,
        id,
        ownerId: uid,
        portfolioId: cleanPortfolioId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

export async function upsertCloudHolding(
  uid: string,
  holding: PsxHolding,
  isNew: boolean,
): Promise<void> {
  const id = isNew ? sanitizeId(holding.id) : holding.id.trim();
  const portfolioId = sanitizeId(holding.portfolioId || DEFAULT_PORTFOLIO_ID);
  const path = `users/${uid}/holdings/${id}`;
  const ref = doc(db, `users/${uid}/holdings`, id);
  const cleanSymbol = holding.symbol.trim().toUpperCase().slice(0, 16) || 'PSX';
  const cleanName = holding.name.trim().slice(0, 140) || cleanSymbol;
  const cleanSector = holding.sector.trim().slice(0, 80) || 'PSX Equity';
  const cleanCategory = holding.shariahCategory.trim().slice(0, 80) || 'Other Shariah';
  const cleanShares = Math.max(0.0001, Number(holding.shares) || 0.0001);
  const cleanAvgCost = Math.max(0, Number(holding.avgCost) || 0);
  const cleanCurrentPrice = Math.max(0, Number(holding.currentPrice) || 0);
  const validSources = new Set(['MANUAL', 'INVESTIFY_SNAP', 'INVESTIFY_CSV', 'SCREENER']);
  const cleanSource = validSources.has(holding.source) ? holding.source : 'MANUAL';

  const createPayload = {
    id,
    ownerId: uid,
    portfolioId,
    symbol: cleanSymbol,
    name: cleanName,
    sector: cleanSector,
    shariahCategory: cleanCategory,
    shares: cleanShares,
    avgCost: cleanAvgCost,
    currentPrice: cleanCurrentPrice,
    isKmi30: Boolean(holding.isKmi30),
    source: cleanSource,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    if (isNew) {
      await setDoc(ref, createPayload);
    } else {
      try {
        await updateDoc(ref, {
          name: cleanName,
          shares: cleanShares,
          avgCost: cleanAvgCost,
          currentPrice: cleanCurrentPrice,
          sector: cleanSector,
          shariahCategory: cleanCategory,
          isKmi30: Boolean(holding.isKmi30),
          source: cleanSource,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
        if (code === 'not-found') {
          await setDoc(ref, createPayload);
        } else {
          throw err;
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCloudHolding(uid: string, holdingId: string): Promise<void> {
  const id = holdingId.trim();
  const path = `users/${uid}/holdings/${id}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/holdings`, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertCloudFund(uid: string, fund: FundAccount, isNew: boolean): Promise<void> {
  const id = isNew ? sanitizeId(fund.id) : fund.id.trim();
  const portfolioId = sanitizeId(fund.portfolioId || DEFAULT_PORTFOLIO_ID);
  const path = `users/${uid}/funds/${id}`;
  const ref = doc(db, `users/${uid}/funds`, id);
  const cleanFundName = fund.fundName.trim().slice(0, 140) || 'Islamic Mutual Fund';
  const cleanUnits = Math.max(0, Number(fund.units) || 0);
  const cleanNav = Math.max(0, Number(fund.nav) || 0);
  const cleanInvested = Math.max(0, Number(fund.investedAmount) || 0);
  const cleanCurrentValue = Math.max(0, Number(fund.currentValue) || 0);
  const validProviders = new Set(['PQFT', 'MAHAANA', 'OTHER']);
  const cleanProvider = validProviders.has(fund.provider) ? fund.provider : 'OTHER';
  const validAccountTypes = new Set(['MUTUAL_FUND', 'RETIREMENT_VPS']);
  const cleanAccountType = validAccountTypes.has(fund.accountType) ? fund.accountType : 'MUTUAL_FUND';
  const validProfiles = new Set(['LOW_RISK_SHARIAH', 'BALANCED_SHARIAH', 'EQUITY_SHARIAH']);
  const cleanRiskProfile = validProfiles.has(fund.riskProfile) ? fund.riskProfile : 'LOW_RISK_SHARIAH';
  const validSources = new Set(['MANUAL', 'SNAP_UPLOAD', 'MUFAP_SYNC']);
  const cleanSource = validSources.has(fund.lastUpdatedSource) ? fund.lastUpdatedSource : 'MANUAL';
  const cleanPurchaseDate = (fund.purchaseDate || '').trim().slice(0, 24);
  const cleanMufapCode = (fund.mufapFundCode || '').trim().slice(0, 48);

  const createPayload = {
    id,
    ownerId: uid,
    portfolioId,
    provider: cleanProvider,
    fundName: cleanFundName,
    accountType: cleanAccountType,
    riskProfile: cleanRiskProfile,
    units: cleanUnits,
    nav: cleanNav,
    investedAmount: cleanInvested,
    currentValue: cleanCurrentValue,
    ...(cleanPurchaseDate.length >= 4 ? { purchaseDate: cleanPurchaseDate } : {}),
    ...(cleanMufapCode.length >= 1 ? { mufapFundCode: cleanMufapCode } : {}),
    ...(typeof fund.manualNavLocked === 'boolean' ? { manualNavLocked: fund.manualNavLocked } : {}),
    lastUpdatedSource: cleanSource,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    if (isNew) {
      await setDoc(ref, createPayload);
    } else {
      try {
        await updateDoc(ref, {
          fundName: cleanFundName,
          provider: cleanProvider,
          accountType: cleanAccountType,
          riskProfile: cleanRiskProfile,
          units: cleanUnits,
          nav: cleanNav,
          investedAmount: cleanInvested,
          currentValue: cleanCurrentValue,
          ...(cleanPurchaseDate.length >= 4 ? { purchaseDate: cleanPurchaseDate } : {}),
          ...(cleanMufapCode.length >= 1 ? { mufapFundCode: cleanMufapCode } : {}),
          ...(typeof fund.manualNavLocked === 'boolean' ? { manualNavLocked: fund.manualNavLocked } : {}),
          lastUpdatedSource: cleanSource,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
        if (code === 'not-found') {
          await setDoc(ref, createPayload);
        } else {
          throw err;
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCloudFund(uid: string, fundId: string): Promise<void> {
  const id = sanitizeId(fundId);
  const path = `users/${uid}/funds/${id}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/funds`, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertCloudDividend(
  uid: string,
  record: DividendRecord,
  isNew: boolean,
): Promise<void> {
  const id = sanitizeId(record.id);
  const portfolioId = sanitizeId(record.portfolioId || DEFAULT_PORTFOLIO_ID);
  const path = `users/${uid}/dividends/${id}`;
  const ref = doc(db, `users/${uid}/dividends`, id);
  try {
    if (isNew) {
      await setDoc(ref, {
        id,
        ownerId: uid,
        portfolioId,
        symbol: record.symbol.toUpperCase().slice(0, 16),
        exDate: record.exDate.slice(0, 24),
        payoutDate: record.payoutDate.slice(0, 24),
        dps: Math.max(0, Number(record.dps)),
        sharesHeld: Math.max(0.01, Number(record.sharesHeld)),
        grossAmount: Math.max(0, Number(record.grossAmount)),
        whtRate: Math.max(0, Math.min(1, Number(record.whtRate))),
        netAmount: Math.max(0, Number(record.netAmount)),
        status: record.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        dps: Math.max(0, Number(record.dps)),
        sharesHeld: Math.max(0.01, Number(record.sharesHeld)),
        grossAmount: Math.max(0, Number(record.grossAmount)),
        whtRate: Math.max(0, Math.min(1, Number(record.whtRate))),
        netAmount: Math.max(0, Number(record.netAmount)),
        status: record.status,
        exDate: record.exDate.slice(0, 24),
        payoutDate: record.payoutDate.slice(0, 24),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCloudDividend(uid: string, dividendId: string): Promise<void> {
  const id = sanitizeId(dividendId);
  const path = `users/${uid}/dividends/${id}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/dividends`, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertCloudAlert(uid: string, alert: PriceAlert, isNew: boolean): Promise<void> {
  const id = sanitizeId(alert.id);
  const portfolioId = sanitizeId(alert.portfolioId || DEFAULT_PORTFOLIO_ID);
  const path = `users/${uid}/alerts/${id}`;
  const ref = doc(db, `users/${uid}/alerts`, id);
  try {
    if (isNew) {
      await setDoc(ref, {
        id,
        ownerId: uid,
        portfolioId,
        symbol: alert.symbol.toUpperCase().slice(0, 24),
        alertType: alert.alertType,
        threshold: Math.max(0, Number(alert.threshold)),
        isActive: Boolean(alert.isActive),
        note: alert.note.slice(0, 240),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        alertType: alert.alertType,
        threshold: Math.max(0, Number(alert.threshold)),
        isActive: Boolean(alert.isActive),
        note: alert.note.slice(0, 240),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCloudAlert(uid: string, alertId: string): Promise<void> {
  const id = sanitizeId(alertId);
  const path = `users/${uid}/alerts/${id}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/alerts`, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function recordCloudTrade(uid: string, trade: TradeTransaction): Promise<void> {
  const id = sanitizeId(trade.id);
  const path = `users/${uid}/trades/${id}`;
  const ref = doc(db, `users/${uid}/trades`, id);
  try {
    await setDoc(ref, {
      id,
      ownerId: uid,
      portfolioId: sanitizeId(trade.portfolioId || DEFAULT_PORTFOLIO_ID),
      symbol: trade.symbol.toUpperCase().slice(0, 16),
      side: trade.side,
      shares: Math.max(0.0001, Number(trade.shares)),
      price: Math.max(0.01, Number(trade.price)),
      totalAmount: Math.max(0, Number(trade.totalAmount)),
      realizedPnl: Number(trade.realizedPnl),
      tradeDate: trade.tradeDate.slice(0, 24),
      note: trade.note.slice(0, 200),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCloudTrade(uid: string, tradeId: string): Promise<void> {
  const id = sanitizeId(tradeId);
  const path = `users/${uid}/trades/${id}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/trades`, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertCloudLoan(uid: string, loan: LoanRecord, isNew: boolean): Promise<void> {
  const id = isNew ? sanitizeId(loan.id) : loan.id.trim();
  const path = `users/${uid}/loans/${id}`;
  const ref = doc(db, `users/${uid}/loans`, id);
  const cleanDirection = loan.direction === 'BORROWED' ? 'BORROWED' : 'GIVEN';
  const cleanCounterparty = loan.counterparty.trim().slice(0, 120) || 'Counterparty';
  const cleanPrincipal = Math.max(0, Number(loan.principalAmount) || 0);
  const cleanRemaining = Math.max(0, Number(loan.remainingAmount) || 0);
  const cleanLoanDate = (loan.loanDate || new Date().toISOString().slice(0, 10)).trim().slice(0, 24);
  const cleanDueDate = (loan.dueDate || '').trim().slice(0, 24);
  const cleanProfit = Math.max(0, Math.min(100, Number(loan.profitRatePct) || 0));
  const cleanStatus = loan.status === 'SETTLED' ? 'SETTLED' : 'ACTIVE';
  const cleanNote = (loan.note || '').trim().slice(0, 240);

  const createPayload = {
    id,
    ownerId: uid,
    direction: cleanDirection,
    counterparty: cleanCounterparty,
    principalAmount: cleanPrincipal,
    remainingAmount: cleanRemaining,
    loanDate: cleanLoanDate.length >= 4 ? cleanLoanDate : new Date().toISOString().slice(0, 10),
    dueDate: cleanDueDate,
    profitRatePct: cleanProfit,
    status: cleanStatus,
    note: cleanNote,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    if (isNew) {
      await setDoc(ref, createPayload);
    } else {
      try {
        await updateDoc(ref, {
          counterparty: cleanCounterparty,
          principalAmount: cleanPrincipal,
          remainingAmount: cleanRemaining,
          loanDate: createPayload.loanDate,
          dueDate: cleanDueDate,
          profitRatePct: cleanProfit,
          status: cleanStatus,
          note: cleanNote,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
        if (code === 'not-found') {
          await setDoc(ref, createPayload);
        } else {
          throw err;
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCloudLoan(uid: string, loanId: string): Promise<void> {
  const id = sanitizeId(loanId);
  const path = `users/${uid}/loans/${id}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/loans`, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertCloudWealthSettings(uid: string, settings: WealthSettings): Promise<void> {
  const id = sanitizeId(settings.id || 'default');
  const path = `users/${uid}/wealthSettings/${id}`;
  const ref = doc(db, `users/${uid}/wealthSettings`, id);
  const payload = {
    emergencyFundManual: Math.max(0, Number(settings.emergencyFundManual) || 0),
    emergencyTargetMonths: Math.max(1, Math.min(36, Number(settings.emergencyTargetMonths) || 6)),
    retirementFundManual: Math.max(0, Number(settings.retirementFundManual) || 0),
    monthlySalary: Math.max(0, Number(settings.monthlySalary) || 0),
    monthlyExpenses: Math.max(0, Number(settings.monthlyExpenses) || 0),
    extraMonthlyInvestment: Math.max(0, Number(settings.extraMonthlyInvestment) || 0),
    currentAge: Math.max(15, Math.min(90, Number(settings.currentAge) || 32)),
    retirementAge: Math.max(25, Math.min(100, Number(settings.retirementAge) || 60)),
    expectedAnnualReturnPct: Math.max(-20, Math.min(100, Number(settings.expectedAnnualReturnPct) || 18)),
    inflationPct: Math.max(0, Math.min(50, Number(settings.inflationPct) || 10)),
    safeWithdrawalPct: Math.max(1, Math.min(15, Number(settings.safeWithdrawalPct) || 4)),
  };

  try {
    try {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === 'not-found') {
        await setDoc(ref, {
          id,
          ownerId: uid,
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        throw err;
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

const VALID_ASSET_CATEGORIES = new Set<PersonalAssetCategory>([
  'GOLD_SILVER',
  'BANK_CASH',
  'NATIONAL_SAVINGS',
  'PRIZE_BONDS',
  'REAL_ESTATE',
  'CRYPTO_FOREX',
  'VEHICLES_BUSINESS',
  'OTHER_ASSET',
]);

function normalizeAssetCategory(cat: unknown): PersonalAssetCategory {
  if (typeof cat === 'string' && VALID_ASSET_CATEGORIES.has(cat as PersonalAssetCategory)) {
    return cat as PersonalAssetCategory;
  }
  return 'OTHER_ASSET';
}

export async function upsertCloudAsset(
  uid: string,
  asset: PersonalAsset,
  isNew: boolean,
): Promise<void> {
  const id = isNew ? sanitizeId(asset.id) : asset.id.trim();
  const path = `users/${uid}/assets/${id}`;
  const ref = doc(db, `users/${uid}/assets`, id);
  const cleanCat = normalizeAssetCategory(asset.category);
  const cleanName = asset.name.trim().slice(0, 140) || 'Personal Asset';
  const cleanQty = Math.max(0, Number(asset.quantity) || 0);
  const cleanUnitLabel = asset.unitLabel.trim().slice(0, 32) || 'Unit';
  const cleanUnitPrice = Math.max(0, Number(asset.unitPricePkr) || 0);
  const cleanValue = Math.max(0, Number(asset.currentValue) || 0);
  const cleanInvested = Math.max(0, Number(asset.investedAmount) || 0);
  const cleanLoc = (asset.institutionOrLocation || '').trim().slice(0, 120);
  const cleanDate = (asset.purchaseDate || new Date().toISOString().slice(0, 10)).trim().slice(0, 24);
  const cleanNote = (asset.note || '').trim().slice(0, 240);

  const createPayload = {
    id,
    ownerId: uid,
    category: cleanCat,
    name: cleanName,
    quantity: cleanQty,
    unitLabel: cleanUnitLabel,
    unitPricePkr: cleanUnitPrice,
    currentValue: cleanValue,
    investedAmount: cleanInvested,
    institutionOrLocation: cleanLoc,
    purchaseDate: cleanDate.length >= 4 ? cleanDate : new Date().toISOString().slice(0, 10),
    autoSyncMarket: Boolean(asset.autoSyncMarket),
    note: cleanNote,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    if (isNew) {
      await setDoc(ref, createPayload);
    } else {
      try {
        await updateDoc(ref, {
          category: cleanCat,
          name: cleanName,
          quantity: cleanQty,
          unitLabel: cleanUnitLabel,
          unitPricePkr: cleanUnitPrice,
          currentValue: cleanValue,
          investedAmount: cleanInvested,
          institutionOrLocation: cleanLoc,
          purchaseDate: createPayload.purchaseDate,
          autoSyncMarket: Boolean(asset.autoSyncMarket),
          note: cleanNote,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
        if (code === 'not-found') {
          await setDoc(ref, createPayload);
        } else {
          throw err;
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCloudAsset(uid: string, assetId: string): Promise<void> {
  const id = sanitizeId(assetId);
  const path = `users/${uid}/assets/${id}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/assets`, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}


