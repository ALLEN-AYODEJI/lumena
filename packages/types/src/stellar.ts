/**
 * Supported Stellar networks.
 *
 * @remarks
 * - `"testnet"` — Stellar test network, safe for development and testing.
 * - `"mainnet"` — Stellar public network, real assets and real value.
 * - `"local"` — A locally running Stellar network (e.g. via Docker or `stellar quickstart`).
 * - `"futurenet"` — Stellar's experimental network for upcoming protocol features.
 *
 * @example
 * ```ts
 * const network: StellarNetwork = "testnet";
 * ```
 */
export type StellarNetwork = "testnet" | "mainnet" | "local" | "futurenet";

/**
 * Configuration for a transaction signer.
 *
 * @remarks
 * A signer is identified by its public key and carries a weight that
 * contributes to meeting the account's signing thresholds.
 *
 * @example
 * ```ts
 * const signer: SignerConfig = {
 *   publicKey: "GABCD...XYZ",
 *   weight: 1,
 * };
 * ```
 */
export interface SignerConfig {
  /**
   * The Stellar public key (account ID) of the signer, e.g. `"GABCD...XYZ"`.
   */
  publicKey: string;

  /**
   * The signing weight of this signer. Higher weights contribute more toward
   * meeting the account's signing thresholds.
   */
  weight: number;
}

/**
 * The result of a submitted Stellar transaction.
 *
 * @example
 * ```ts
 * const result: TransactionResult = {
 *   hash: "abc123...",
 *   ledger: 123456,
 *   success: true,
 * };
 * ```
 */
export interface TransactionResult {
  /**
   * The transaction hash.
   */
  hash: string;

  /**
   * The ledger sequence number in which the transaction was included.
   */
  ledger: number;

  /**
   * Whether the transaction succeeded.
   */
  success: boolean;

  /**
   * An optional error message describing why the transaction failed.
   * Present only when {@link TransactionResult.success} is `false`.
   */
  error?: string;
}

/**
 * Network configuration describing the endpoints and passphrase for a
 * Stellar network. This is the canonical shape reused by the core
 * `networks.ts` module and downstream packages.
 */
export interface NetworkConfig {
  network: StellarNetwork;

  /**
   * The base URL of the Horizon API for the selected network.
   *
   * @example
   * ```ts
   * const horizonUrl = "https://horizon-testnet.stellar.org";
   * ```
   */
  horizonUrl: string;

  /**
   * The base URL of the Soroban RPC endpoint for the selected network.
   *
   * @example
   * ```ts
   * const rpcUrl = "https://soroban-testnet.stellar.org";
   * ```
   */
  rpcUrl: string;

  /**
   * The network passphrase used to sign transactions for the selected network.
   *
   * @example
   * ```ts
   * const networkPassphrase = "Test SDF Network ; September 2015";
   * ```
   */
  networkPassphrase: string;
}

/**
 * Stellar configuration. Kept structurally compatible with
 * `NetworkConfig` so downstream packages can import either type from
 * `@lumen/types`.
 */
export interface StellarConfig extends NetworkConfig {}

/**
 * Options controlling how a fee-bump bid is estimated from recent ledger
 * fee statistics.
 *
 * @remarks
 * All fields are optional; omitted fields fall back to the defaults
 * documented below. Values outside the documented bounds are rejected by
 * the estimator (it throws a `RangeError` rather than silently clamping).
 *
 * @example
 * ```ts
 * const options: FeeBumpBidOptions = {
 *   targetPercentile: 75,
 *   surgeMultiplier: 2,
 *   floorStroops: 100,
 *   maxFeeStroops: 10_000,
 * };
 * ```
 */
export interface FeeBumpBidOptions {
  /**
   * The percentile of recent ledger fee statistics to target, in the
   * inclusive range `0`–`100`. Defaults to `75`.
   */
  targetPercentile?: number;

  /**
   * Multiplier applied to the selected percentile fee when the network is
   * in surge pricing. Must be `>= 1`. Defaults to `1`.
   */
  surgeMultiplier?: number;

  /**
   * Minimum bid, in stroops, regardless of observed fee statistics. Must be
   * a non-negative integer. Defaults to `100`.
   */
  floorStroops?: number;

  /**
   * Optional hard cap on the resulting bid, in stroops. Must be a
   * non-negative integer when provided. Defaults to no cap (`undefined`).
   */
  maxFeeStroops?: number;
}

/**
 * The result of estimating a fee-bump bid from recent ledger fee statistics.
 *
 * @example
 * ```ts
 * const estimate: FeeBumpBidEstimate = {
 *   bidStroops: 250,
 *   appliedCapStroops: 10_000,
 *   isSurge: false,
 *   sourceStats: { ledgerCount: 5, percentileStroops: 250 },
 * };
 * ```
 */
export interface FeeBumpBidEstimate {
  /**
   * The estimated bid, in stroops, after applying the floor and any cap.
   */
  bidStroops: number;

  /**
   * The cap that was applied to the bid, in stroops, or `undefined` when no
   * cap was configured.
   */
  appliedCapStroops?: number;

  /**
   * Whether the estimate was derived under surge pricing.
   */
  isSurge: boolean;

  /**
   * Summary of the ledger fee statistics used to derive the bid.
   */
  sourceStats: {
    /**
     * The number of recent ledgers inspected.
     */
    ledgerCount: number;

    /**
     * The fee, in stroops, at the configured target percentile before the
     * surge multiplier, floor, and cap were applied.
     */
    percentileStroops: number;
  };
}