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
  PortfolioAccount,
  PriceAlert,
  PsxHolding,
  TaxFilerStatus,
  TradeTransaction,
  UserProfile,
} from '../types/portfolio';

const LOCAL_STORAGE_KEY = 'mizan_psx_portfolio_v1';
const DISMISSED_DIVIDENDS_KEY = 'mizan_psx_dismissed_divs_v1';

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
}

export interface CloudPortfolioSnapshot {
  portfolios: PortfolioAccount[];
  holdings: PsxHolding[];
  funds: FundAccount[];
  dividends: DividendRecord[];
  alerts: PriceAlert[];
  trades: TradeTransaction[];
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
  };
  const loaded = {
    portfolios: false,
    holdings: false,
    funds: false,
    dividends: false,
    alerts: false,
    trades: false,
  };

  const emitIfReady = () => {
    if (
      loaded.portfolios &&
      loaded.holdings &&
      loaded.funds &&
      loaded.dividends &&
      loaded.alerts &&
      loaded.trades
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
    const [portfoliosSnap, holdingsSnap, fundsSnap, divSnap, alertSnap, tradesSnap] =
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

    return {
      portfolios,
      holdings: holdingsSnap.docs.map((d) => ({ ...(d.data() as PsxHolding), id: d.id })),
      funds: fundsSnap.docs.map((d) => ({ ...(d.data() as FundAccount), id: d.id })),
      dividends: divSnap.docs.map((d) => ({ ...(d.data() as DividendRecord), id: d.id })),
      alerts: alertSnap.docs.map((d) => ({ ...(d.data() as PriceAlert), id: d.id })),
      trades: tradesSnap.docs.map((d) => ({ ...(d.data() as TradeTransaction), id: d.id })),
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
