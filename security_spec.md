# Security Specification & Hardened Firestore Rules Plan

## 1. Data Invariants
1. **Owner Isolation**: Every user profile (`/users/{userId}`) and subcollection record (`/users/{userId}/portfolios/{portfolioId}`, `holdings`, `funds`, `dividends`, `alerts`, `trades`, `loans`, `wealthSettings`, `assets`) belongs strictly to `userId` and must match `request.auth.uid` with `request.auth.token.email_verified == true`.
2. **No Blanket Listing**: Top-level `/users` listing is strictly denied (`allow list: if false`) to isolate PII (`email`, `displayName`). Subcollection listing requires `isOwner(userId)` and `resource.data.ownerId == request.auth.uid`.
3. **Immutable Ownership & Timestamps**: `ownerId`/`uid` and `createdAt` cannot be modified after creation. `createdAt == request.time` on create; `updatedAt == request.time` on update.
4. **Strict Payload Boundaries**: No shadow fields (`hasOnly`), bounded string sizes, regex-checked IDs (`^[a-zA-Z0-9_\-]+$`), numeric bounds (`shares > 0`, `avgCost >= 0`, `currentPrice >= 0`, `units >= 0`, `nav >= 0`, `price > 0`, `freeCash >= 0`, `strategyType in ['LONG_TERM', 'TRADING_SWING', 'DIVIDEND_INCOME', 'RETIREMENT']`, `side in ['BUY', 'SELL']`, `status in ['PENDING_CONFIRMATION', 'UPCOMING', 'RECEIVED']`, `PersonalAsset.category in ['GOLD_SILVER', 'BANK_CASH', 'NATIONAL_SAVINGS', 'PRIZE_BONDS', 'REAL_ESTATE', 'CRYPTO_FOREX', 'VEHICLES_BUSINESS', 'OTHER_ASSET']`).

## 2. Adversarial Payloads ("Dirty Dozen")
1. Unauthenticated `get` on `/users/uid1/holdings/h1` -> `PERMISSION_DENIED`
2. Authenticated user reading another user's `/users/uid2/portfolios/p1` -> `PERMISSION_DENIED`
3. Unverified email (`email_verified: false`) attempting `create` on `/users/uid1` -> `PERMISSION_DENIED`
4. Top-level `list` on `/users` -> `PERMISSION_DENIED`
5. Shadow field injection (`{ ..., isAdmin: true }`) on `/users/uid1/holdings/h1` or `/users/uid1/trades/t1` -> `PERMISSION_DENIED`
6. Identity spoofing (`ownerId: "victim_uid"`) inside `/users/uid1/portfolios/p1` -> `PERMISSION_DENIED`
7. Client-forged `createdAt` timestamp (not `request.time`) -> `PERMISSION_DENIED`
8. Mutating `ownerId` or `createdAt` on `update` -> `PERMISSION_DENIED`
9. Negative `shares: -50` or invalid `side: "SHORT"` on `TradeTransaction` -> `PERMISSION_DENIED`
10. Oversized 2000-character string in `portfolioId`, `tradeId`, or `note` -> `PERMISSION_DENIED`
11. Invalid `alertType: "SYSTEM_BYPASS"` outside enum allowlist -> `PERMISSION_DENIED`
12. `update` without updating `updatedAt == request.time` or touching immutable fields -> `PERMISSION_DENIED`
