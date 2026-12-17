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
 * A single Horizon endpoint participating in failover selection.
 *
 * @remarks
 * Endpoints are tried in the order they are configured. Each endpoint may
 * carry an optional weight used by health-aware selection to prefer
 * healthier endpoints when multiple are available.
 *
 * @example
 * ```ts
 * const endpoint: HorizonEndpointConfig = {
 *   url: "https://horizon-testnet.stellar.org",
 *   weight: 1,
 * };
 * ```
 */
export interface HorizonEndpointConfig {
  /**
   * The base URL of the Horizon endpoint.
   */
  url: string;

  /**
   * Optional relative weight used for health-aware selection. Must be a
   * positive finite number. Defaults to `1` when omitted.
   */
  weight?: number;
}

/**
 * Health state tracked for a single Horizon endpoint.
 *
 * @remarks
 * - `"healthy"` — the endpoint responded successfully within the configured
 *   timeout and is eligible for selection.
 * - `"degraded"` — the endpoint recently failed but may still be tried as a
 *   fallback.
 * - `"unhealthy"` — the endpoint is considered unavailable and is skipped
 *   until its cooldown period elapses.
 */
export type HorizonEndpointHealth = "healthy" | "degraded" | "unhealthy";

/**
 * Options controlling Horizon endpoint failover and health-aware selection.
 *
 * @remarks
 * All fields are optional; omitted fields fall back to backwards-compatible
 * defaults (single endpoint, no retries, conservative timeouts).
 *
 * @example
 * ```ts
 * const options: HorizonFailoverOptions = {
 *   endpoints: [
 *     { url: "https://horizon-testnet.stellar.org" },
 *     { url: "https://horizon-testnet-backup.stellar.org" },
 *   ],
 *   maxRetries: 2,
 *   timeoutMs: 5000,
 *   failureThreshold: 3,
 *   cooldownMs: 30000,
 * };
 * ```
 */
export interface HorizonFailoverOptions {
  /**
   * Ordered list of Horizon endpoints to use for failover. When omitted or
   * empty, the single `horizonUrl` from the network configuration is used.
   */
  endpoints?: HorizonEndpointConfig[];

  /**
   * Maximum number of retry attempts across endpoints after the initial
   * request fails. Defaults to `0`.
   */
  maxRetries?: number;

  /**
   * Per-request timeout in milliseconds. Defaults to `10000`.
   */
  timeoutMs?: number;

  /**
   * Number of consecutive failures after which an endpoint is marked
   * `"unhealthy"`. Defaults to `3`.
   */
  failureThreshold?: number;

  /**
   * Duration in milliseconds an `"unhealthy"` endpoint is skipped before it
   * becomes eligible again. Defaults to `30000`.
   */
  cooldownMs?: number;
}