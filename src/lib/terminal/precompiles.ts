// The catalogue of Elysium precompile reads shown on the Lab page: what each one takes, returns and is used for.
// Shapes follow Kinetiq's public helper library (elysium-lib: IEL1Read, EL1Read, IEL1Write, IEL1WriteRegistry).
// TESTNET ONLY. Nothing here signs or sends a transaction.

export type InType = "address" | "uint8" | "uint16" | "uint32" | "uint64" | "uint128" | "bytes";
export interface ReadInput { name: string; type: InType; label: string; def: string }
export type ReadGroup = "feed" | "core" | "elysium" | "write";
export interface ReadSpec {
  id: string;
  group: ReadGroup;
  /** Precompile address as a number, e.g. 0x806. */
  at: number;
  fn: string;
  /** true: called with a 4-byte selector like a contract. false: raw ABI-encoded input, no selector. */
  selector: boolean;
  inputs: ReadInput[];
  /** ABI parameter list of the answer. */
  out: string;
  /** The same read from Solidity with the helper library. */
  sol: string;
  /** What HYLQ uses it for, or plans to. */
  use: string;
}

// Public testnet example accounts. None of them is ours.
export const EX = {
  user: "0xfc1e58db628f96f05938a0982577d445c4a301d2",
  vault: "0xa15099a30bbf2e68942d6f4c43d70d04faeab0a0",
  /** Hyperliquid's own testnet vault: it trades all day, so fills and orders are never empty. */
  active: "0xc64cc00b46101bd40aa1c3121195e85c0b0918d8",
  /** A contract linked to a HyperCore account on testnet. */
  emitter: "0xf24d4d63f6bf207405d9b50dc54f32c39c30d903",
} as const;

export const LANES = { canonical: 0x3333, attested: 0x3334, registry: 0x3335 } as const;
export const GROUPS: { id: ReadGroup; title: string; lead: string }[] = [
  { id: "feed", title: "Feed health", lead: "How old the HyperCore data is, which HyperCore block an Elysium block carries, and what a read costs. A contract should check this before it trusts a price." },
  { id: "core", title: "HyperCore reads", lead: "The same 21 reads HyperEVM has, at the same addresses: prices, markets, tokens, accounts and positions." },
  { id: "elysium", title: "Books, orders, fills and history", lead: "The reads Elysium adds: order book levels, an account's orders and fills, funding, and prices at earlier HyperCore blocks." },
  { id: "write", title: "Orders to HyperCore (EL1Write)", lead: "View calls of the write side: which HyperCore account a contract trades for, the lanes, and the callback escrow. These calls only read." },
];

const perp: ReadInput = { name: "perp", type: "uint32", label: "perp index", def: "3" };
const user = (def: string = EX.user): ReadInput => ({ name: "user", type: "address", label: "account", def });
const POSITION = "(int64 szi, uint64 entryNtl, int64 isolatedRawUsd, uint32 leverage, bool isIsolated) position";
const ANCHOR = "(uint64 height, bytes32 digest, uint64 windowMs, uint64 maxItems, uint64 sinceMs) anchor";
const SNAPSHOT = "uint64 height, uint64 timestampMs, uint64 pinnedAt, uint64 pinnedBlock, uint64 epoch";
const ORDER = "(uint128 cloid, uint64 oid, bool isBuy, uint64 sz, uint64 limitPx, uint8 state, bytes32 status, uint64 origSz, uint64 filledSz, uint64 statusHeight)";
const FILL = "(uint32 asset, uint64 px, uint64 sz, bool isBuy, uint64 time, int128 startPosition, bytes32 dir, int64 closedPnl, bytes32 hash, uint64 oid, bool crossed, int64 fee, uint64 tid, uint64 feeToken, uint64 twapId, uint128 cloid, int64 builderFee, address liquidatedUser, address builder, int64 deployerFee)";
const STATUS = "(uint32 asset, bool isBuy, uint64 limitPx, uint64 sz, uint64 origSz, uint64 oid, uint64 timestamp, uint64 statusTimestamp, bytes32 status, bytes32 orderType, bytes32 tif, bool reduceOnly, uint128 cloid, bool isTrigger, uint64 triggerPx, bytes32 triggerCondition, bool isPositionTpsl, uint64 height)";
const FUNDING = "(int64 rate, uint64 timeMs, uint64 height)";

export const READS: ReadSpec[] = [
  // Feed health, 0xE15
  { id: "status", group: "feed", at: 0xe15, fn: "status", selector: true, inputs: [], out: "uint8 status, uint8 reason, uint64 since, uint64 coreHeight, uint64 coreTimeMs, uint64 blocksSincePin, uint64 coreAgeMs, uint64 epoch", sol: "EL1Read.status()", use: "Shown at the top of this page; gates every signal." },
  { id: "requireLive", group: "feed", at: 0xe15, fn: "requireLive", selector: true, inputs: [{ name: "maxCoreAgeMs", type: "uint64", label: "max age, ms", def: "2000" }], out: "uint64 coreHeight, uint64 coreTimeMs", sol: "EL1Read.requireLive(2_000)", use: "First line of the hedge vault before it reads a price: reverts when data is older than allowed." },
  { id: "coreBlock", group: "feed", at: 0xe15, fn: "coreBlock", selector: true, inputs: [{ name: "pinsAgo", type: "uint64", label: "pins ago", def: "1" }], out: SNAPSHOT, sol: "EL1Read.coreBlock(1)", use: "Maps an Elysium block to the HyperCore block it carries." },
  { id: "coreBlockAt", group: "feed", at: 0xe15, fn: "coreBlockAt", selector: true, inputs: [{ name: "at", type: "uint64", label: "HyperCore height", def: "latest-10" }], out: SNAPSHOT, sol: "EL1Read.coreBlockAt(height)", use: "Finds the pinned snapshot at or before a HyperCore height." },
  { id: "blockTimeMs", group: "feed", at: 0xe15, fn: "blockTimeMs", selector: true, inputs: [], out: "uint64 timeMs", sol: "EL1Read.blockTimeMs()", use: "Millisecond clock for contracts; block.timestamp is whole seconds." },
  { id: "readCost", group: "feed", at: 0xe15, fn: "readCost", selector: true, inputs: [{ name: "read", type: "address", label: "precompile", def: "0x0000000000000000000000000000000000000807" }, { name: "inputLen", type: "uint64", label: "bytes in", def: "32" }, { name: "outputLen", type: "uint64", label: "bytes out", def: "32" }], out: "uint64 gas, uint64 calldataGas", sol: "IEL1Read(0xE15).readCost(read, inLen, outLen)", use: "Source of the gas column on this page." },

  // HyperCore reads, 0x800 to 0x814
  { id: "l1BlockNumber", group: "core", at: 0x809, fn: "l1BlockNumber", selector: false, inputs: [], out: "uint64 height", sol: "EL1Read.l1BlockNumber()", use: "HyperCore height a contract sees." },
  { id: "markPx", group: "core", at: 0x806, fn: "markPx", selector: false, inputs: [perp], out: "uint64 px", sol: "EL1Read.markPx(perp)", use: "Reference price next to every pool price; entry price of a hedge." },
  { id: "oraclePx", group: "core", at: 0x807, fn: "oraclePx", selector: false, inputs: [perp], out: "uint64 px", sol: "EL1Read.oraclePx(perp)", use: "Mark versus oracle gap signal." },
  { id: "spotPx", group: "core", at: 0x808, fn: "spotPx", selector: false, inputs: [{ name: "spot", type: "uint32", label: "spot index", def: "1035" }], out: "uint64 px", sol: "EL1Read.spotPx(spot)", use: "Spot reference for tokens that trade on HyperCore spot." },
  { id: "bbo", group: "core", at: 0x80e, fn: "bbo", selector: false, inputs: [{ name: "asset", type: "uint32", label: "asset", def: "3" }], out: "uint64 bid, uint64 ask", sol: "EL1Read.bbo(asset)", use: "Spread signal; the price a hedge would cross." },
  { id: "perpAssetInfo", group: "core", at: 0x80a, fn: "perpAssetInfo", selector: false, inputs: [perp], out: "(string coin, uint32 marginTableId, uint8 szDecimals, uint8 maxLeverage, bool onlyIsolated) info", sol: "EL1Read.perpAssetInfo(perp)", use: "Size decimals and leverage cap; needed to read every price." },
  { id: "spotInfo", group: "core", at: 0x80b, fn: "spotInfo", selector: false, inputs: [{ name: "spot", type: "uint32", label: "spot index", def: "1035" }], out: "(string name, uint64[2] tokens) info", sol: "EL1Read.spotInfo(spot)", use: "Which two tokens a spot market pairs." },
  { id: "tokenInfo", group: "core", at: 0x80c, fn: "tokenInfo", selector: false, inputs: [{ name: "token", type: "uint32", label: "token index", def: "1105" }], out: "(string name, uint64[] spots, uint64 deployerTradingFeeShare, address deployer, address evmContract, uint8 szDecimals, uint8 weiDecimals, int8 evmExtraWeiDecimals) info", sol: "EL1Read.tokenInfo(token)", use: "Links a HyperCore token to its EVM contract and decimals." },
  { id: "tokenSupply", group: "core", at: 0x80d, fn: "tokenSupply", selector: false, inputs: [{ name: "token", type: "uint32", label: "token index", def: "1105" }], out: "(uint64 maxSupply, uint64 totalSupply, uint64 circulatingSupply, uint64 futureEmissions, (address user, uint64 balance)[] nonCirculatingUserBalances) supply", sol: "EL1Read.tokenSupply(token)", use: "Supply figures on a token page." },
  { id: "coreUserExists", group: "core", at: 0x810, fn: "coreUserExists", selector: false, inputs: [user()], out: "bool exists", sol: "EL1Read.coreUserExists(user)", use: "Checks a hedge account exists before funds move." },
  { id: "withdrawable", group: "core", at: 0x803, fn: "withdrawable", selector: false, inputs: [user()], out: "uint64 withdrawable", sol: "EL1Read.withdrawable(user)", use: "Free margin of a hedge account." },
  { id: "accountMarginSummary", group: "core", at: 0x80f, fn: "accountMarginSummary", selector: false, inputs: [{ name: "perpDexIndex", type: "uint32", label: "perp dex", def: "0" }, user()], out: "int64 accountValue, uint64 marginUsed, uint64 ntlPos, int64 rawUsd", sol: "EL1Read.accountMarginSummary(0, user)", use: "Margin health of a hedge: account value against margin used." },
  { id: "position", group: "core", at: 0x800, fn: "position", selector: false, inputs: [user(), { name: "perp", type: "uint16", label: "perp index", def: "3" }], out: POSITION, sol: "EL1Read.position(user, perp)", use: "Size of the short that offsets an LP position." },
  { id: "position2", group: "core", at: 0x813, fn: "position2", selector: false, inputs: [user(), perp], out: POSITION, sol: "EL1Read.position2(user, perp)", use: "Same as position, for perp indices above 65,535 (builder markets)." },
  { id: "spotBalance", group: "core", at: 0x801, fn: "spotBalance", selector: false, inputs: [user(), { name: "token", type: "uint64", label: "token index", def: "1105" }], out: "uint64 total, uint64 hold, uint64 entryNtl", sol: "EL1Read.spotBalance(user, token)", use: "HyperCore spot balances in Portfolio." },
  { id: "userVaultEquity", group: "core", at: 0x802, fn: "userVaultEquity", selector: false, inputs: [user(), { name: "vault", type: "address", label: "vault", def: EX.vault }], out: "uint64 equity, uint64 lockedUntilTimestamp", sol: "EL1Read.userVaultEquity(user, vault)", use: "Vault deposits on HyperCore in Portfolio." },
  { id: "delegations", group: "core", at: 0x804, fn: "delegations", selector: false, inputs: [user()], out: "(address validator, uint64 amount, uint64 lockedUntilTimestamp)[] delegations", sol: "EL1Read.delegations(user)", use: "Staked HYPE per validator." },
  { id: "delegatorSummary", group: "core", at: 0x805, fn: "delegatorSummary", selector: false, inputs: [user()], out: "uint64 delegated, uint64 undelegated, uint64 totalPendingWithdrawal, uint64 nPendingWithdrawals", sol: "EL1Read.delegatorSummary(user)", use: "Staking totals in Portfolio." },
  { id: "borrowLendUserState", group: "core", at: 0x811, fn: "borrowLendUserState", selector: false, inputs: [user(), { name: "token", type: "uint64", label: "token index", def: "1105" }], out: "(uint64 basis, uint64 value) borrow, (uint64 basis, uint64 value) supply", sol: "EL1Read.borrowLendUserState(user, token)", use: "Borrow and supply of an account." },
  { id: "borrowLendReserveState", group: "core", at: 0x812, fn: "borrowLendReserveState", selector: false, inputs: [{ name: "token", type: "uint64", label: "token index", def: "1105" }], out: "uint64 borrowYearlyRateBps, uint64 supplyYearlyRateBps, uint64 balance, uint64 utilizationBps, uint64 oraclePx, uint64 ltvBps, uint64 totalSupplied, uint64 totalBorrowed", sol: "EL1Read.borrowLendReserveState(token)", use: "Lending rates beside pool APR." },
  { id: "outcomeStatus", group: "core", at: 0x814, fn: "outcomeStatus", selector: false, inputs: [{ name: "outcome", type: "uint32", label: "outcome", def: "0" }], out: "uint8 status, uint64 settledValue, uint32 question", sol: "EL1Read.outcomeStatus(outcome)", use: "Settlement state of an outcome market." },

  // Elysium additions, 0x8EF to 0x8FF
  { id: "l2Book", group: "elysium", at: 0x8f0, fn: "l2Book", selector: false, inputs: [{ name: "asset", type: "uint32", label: "asset", def: "3" }, { name: "side", type: "uint8", label: "side (0 bids, 1 asks)", def: "0" }, { name: "page", type: "uint64", label: "page", def: "0" }], out: "(uint64 px, uint64 sz, uint64 n)[] levels", sol: "EL1Read.l2Book(asset, EL1Read.BOOK_SIDE_BID, 0)", use: "Depth a hedge order would meet, 20 levels a page." },
  { id: "l2BookInfo", group: "elysium", at: 0x8f1, fn: "l2BookInfo", selector: false, inputs: [{ name: "asset", type: "uint32", label: "asset", def: "3" }], out: "uint8 pxDecimals, uint8 szDecimals, uint64 bidLevels, uint64 askLevels", sol: "EL1Read.l2BookInfo(asset)", use: "Decimals and page count of a book." },
  { id: "userFillsInfo", group: "elysium", at: 0x8f4, fn: "userFillsInfo", selector: false, inputs: [user(EX.active)], out: "uint64 first, uint64 next, uint64 twapFirst, uint64 twapNext, uint64 height", sol: "EL1Read.userFillsInfo(user)", use: "Cursor of the fills kept on chain for an account." },
  { id: "userFills", group: "elysium", at: 0x8f2, fn: "userFills", selector: false, inputs: [user(EX.active), { name: "page", type: "uint64", label: "page", def: "latest" }], out: `${FILL}[] fills`, sol: "EL1Read.userFills(user, page)", use: "Proof on chain that a hedge order filled, with price and fee." },
  { id: "userTwapSliceFills", group: "elysium", at: 0x8f3, fn: "userTwapSliceFills", selector: false, inputs: [user(EX.active), { name: "page", type: "uint64", label: "page", def: "0" }], out: `${FILL}[] fills`, sol: "EL1Read.userTwapSliceFills(user, page)", use: "Fills of TWAP orders." },
  { id: "fillsAnchor", group: "elysium", at: 0x8f5, fn: "fillsAnchor", selector: false, inputs: [], out: ANCHOR, sol: "EL1Read.fillsAnchor()", use: "How far back fills are kept (window and item cap)." },
  { id: "userOrderStatusesInfo", group: "elysium", at: 0x8f7, fn: "userOrderStatusesInfo", selector: false, inputs: [user(EX.active)], out: "uint64 first, uint64 next", sol: "EL1Read.userOrderStatusesInfo(user)", use: "Cursor of order status changes kept for an account." },
  { id: "userOrderStatuses", group: "elysium", at: 0x8f6, fn: "userOrderStatuses", selector: false, inputs: [user(EX.active), { name: "page", type: "uint64", label: "page", def: "latest" }], out: `${STATUS}[] statuses`, sol: "EL1Read.userOrderStatuses(user, page)", use: "Order history of a hedge account." },
  { id: "orderStatusByOid", group: "elysium", at: 0x8f8, fn: "orderStatusByOid", selector: false, inputs: [user(EX.active), { name: "oid", type: "uint64", label: "order id", def: "1" }], out: "bool found, uint64 seq", sol: "EL1Read.orderStatusByOid(user, oid)", use: "Looks up one order by HyperCore's id." },
  { id: "orderStatusByCloid", group: "elysium", at: 0x8f9, fn: "orderStatusByCloid", selector: false, inputs: [user(EX.active), { name: "cloid", type: "uint128", label: "client order id", def: "1" }], out: "bool found, uint64 seq", sol: "EL1Read.orderStatusByCloid(user, cloid)", use: "Looks up one order by the id the contract chose." },
  { id: "orderStatusesAnchor", group: "elysium", at: 0x8fa, fn: "orderStatusesAnchor", selector: false, inputs: [], out: ANCHOR, sol: "EL1Read.orderStatusesAnchor()", use: "How far back order statuses are kept." },
  { id: "orderByCloid", group: "elysium", at: 0x8fb, fn: "orderByCloid", selector: false, inputs: [user(EX.active), { name: "asset", type: "uint32", label: "asset", def: "0" }, { name: "cloid", type: "uint128", label: "client order id", def: "1" }], out: `bool working, ${ORDER} order, uint64 height, uint64 completeSinceMs`, sol: "EL1Read.orderByCloid(user, asset, cloid)", use: "How a contract learns what happened to the order it sent through EL1Write." },
  { id: "openOrders", group: "elysium", at: 0x8fc, fn: "openOrders", selector: false, inputs: [user(EX.active), { name: "asset", type: "uint32", label: "asset", def: "3" }, { name: "limit", type: "uint16", label: "at most", def: "5" }], out: `${ORDER}[] orders, uint64 height, bool truncated`, sol: "EL1Read.openOrders(user, asset, 5)", use: "Resting orders of a hedge on one market." },
  { id: "userOpenOrders", group: "elysium", at: 0x8fd, fn: "userOpenOrders", selector: false, inputs: [user(EX.active), { name: "start", type: "uint32", label: "start", def: "0" }, { name: "limit", type: "uint16", label: "at most", def: "5" }], out: `(uint32 asset, ${ORDER} order)[] orders, uint64 height, uint32 total`, sol: "EL1Read.userOpenOrders(user, 0, 5)", use: "All resting orders of an account." },
  { id: "priceRange", group: "elysium", at: 0x8fe, fn: "priceRange", selector: false, inputs: [{ name: "kind", type: "uint8", label: "kind (0 mark, 1 oracle, 2 spot)", def: "0" }, { name: "index", type: "uint32", label: "index", def: "3" }, { name: "from", type: "uint64", label: "from height", def: "latest-14" }, { name: "to", type: "uint64", label: "to height", def: "latest-10" }], out: "(uint64 value, uint64 height, uint64 timestampMs)[] points", sol: "EL1Read.priceRange(EL1Read.PRICE_KIND_MARK, perp, from, to)", use: "Short on-chain price path: a time-weighted price a contract cannot be tricked on in one block." },
  { id: "bboRange", group: "elysium", at: 0x8ff, fn: "bboRange", selector: false, inputs: [{ name: "asset", type: "uint32", label: "asset", def: "3" }, { name: "from", type: "uint64", label: "from height", def: "latest-14" }, { name: "to", type: "uint64", label: "to height", def: "latest-10" }], out: "(uint64 bid, uint64 ask, uint64 height, uint64 timestampMs)[] points", sol: "EL1Read.bboRange(asset, from, to)", use: "Spread over the last blocks." },
  { id: "at", group: "elysium", at: 0x8ef, fn: "at", selector: true, inputs: [{ name: "read", type: "address", label: "precompile", def: "0x0000000000000000000000000000000000000807" }, { name: "height", type: "uint64", label: "HyperCore height", def: "latest-10" }, { name: "input", type: "bytes", label: "its input", def: "0x0000000000000000000000000000000000000000000000000000000000000003" }], out: "bytes answer", sol: "EL1Read.oraclePxAt(perp, height)", use: "Any read at an earlier HyperCore block." },
  { id: "fundingRate", group: "elysium", at: 0x8ef, fn: "fundingRate", selector: true, inputs: [perp], out: `${FUNDING} latest`, sol: "EL1Read.fundingRate(perp)", use: "Funding signal; what holding a hedge costs or earns." },
  { id: "fundingInfo", group: "elysium", at: 0x8ef, fn: "fundingInfo", selector: true, inputs: [perp], out: "bytes32 coin, uint64 first, uint64 next, uint64 height", sol: "EL1Read.fundingInfo(perp)", use: "Cursor of funding payments kept for a market." },
  { id: "fundingHistory", group: "elysium", at: 0x8ef, fn: "fundingHistory", selector: true, inputs: [perp, { name: "page", type: "uint64", label: "page", def: "latest" }], out: `${FUNDING}[] payments`, sol: "EL1Read.fundingHistory(perp, page)", use: "Average funding over a week, for the cost of a hedged vault." },
  { id: "fundingAnchor", group: "elysium", at: 0x8ef, fn: "fundingAnchor", selector: true, inputs: [], out: ANCHOR, sol: "EL1Read.fundingAnchor()", use: "How far back funding is kept." },

  // EL1Write views
  { id: "lanes", group: "write", at: 0x3335, fn: "lanes", selector: true, inputs: [], out: "address[] lanes", sol: "IEL1WriteRegistry(0x3335).lanes()", use: "The two order lanes: 0x3333 signs on the sequencer's word, 0x3334 waits for a second attestation." },
  { id: "linkOf", group: "write", at: 0x3335, fn: "linkOf", selector: true, inputs: [user(EX.emitter)], out: "uint256 link", sol: "IEL1WriteRegistry(0x3335).linkOf(contract)", use: "Which HyperCore account a contract trades for. A hedge vault sets this once." },
  { id: "callbackCollector", group: "write", at: 0x3335, fn: "callbackCollector", selector: true, inputs: [], out: "address collector", sol: "IEL1WriteRegistry(0x3335).callbackCollector()", use: "Where callback fees go." },
  { id: "minCallbackGasPrice", group: "write", at: 0x3335, fn: "minCallbackGasPrice", selector: true, inputs: [], out: "uint256 price", sol: "IEL1WriteRegistry(0x3335).minCallbackGasPrice()", use: "Floor price for the callback that reports an order's verdict." },
  { id: "maxCallbackGas", group: "write", at: 0x3335, fn: "maxCallbackGas", selector: true, inputs: [], out: "uint64 max", sol: "IEL1WriteRegistry(0x3335).maxCallbackGas()", use: "Upper bound for what a callback may spend." },
  { id: "callbackCost", group: "write", at: 0x3335, fn: "callbackCost", selector: true, inputs: [{ name: "gasLimit", type: "uint64", label: "callback gas", def: "200000" }, { name: "gasPrice", type: "uint64", label: "gas price, wei", def: "100000000" }], out: "uint256 cost", sol: "IEL1WriteRegistry(0x3335).callbackCost(gas, price)", use: "HYPE a vault must escrow for each order's callback." },
  { id: "submitterInForce", group: "write", at: 0x3333, fn: "submitterInForce", selector: true, inputs: [user(EX.emitter)], out: "bytes32 instance", sol: "IEL1Write(0x3333).submitterInForce(contract)", use: "Which submitter signs for a contract on the canonical lane." },
  { id: "callbackBalanceOf", group: "write", at: 0x3333, fn: "callbackBalanceOf", selector: true, inputs: [user(EX.emitter)], out: "uint256 balance", sol: "IEL1Write(0x3333).callbackBalanceOf(contract)", use: "Escrow left to pay for callbacks." },
  { id: "followsOperator", group: "write", at: 0x3333, fn: "followsOperator", selector: true, inputs: [user(EX.emitter)], out: "bool follows", sol: "IEL1Write(0x3333).followsOperator(contract)", use: "Whether a contract follows the operator's submitter by default." },
  { id: "submitterInForce2", group: "write", at: 0x3334, fn: "submitterInForce", selector: true, inputs: [user(EX.emitter)], out: "bytes32 instance", sol: "IEL1Write(0x3334).submitterInForce(contract)", use: "The same on the attested lane." },
  { id: "callbackBalanceOf2", group: "write", at: 0x3334, fn: "callbackBalanceOf", selector: true, inputs: [user(EX.emitter)], out: "uint256 balance", sol: "IEL1Write(0x3334).callbackBalanceOf(contract)", use: "Escrow on the attested lane." },
];

export const hexAt = (n: number) => "0x" + n.toString(16);
export interface ReadAnswer {
  ok: boolean;
  /** One-line, human reading of the answer, or why it was refused. */
  answer: string;
  /** Decoded fields, numbers as strings. */
  fields: unknown;
  gas: number | null;
  ms: number;
  /** Target and calldata, so the call can be repeated with any tool. */
  to: string;
  data: string;
  /** Inputs as they were used, with "latest" resolved. */
  used: string[];
}
