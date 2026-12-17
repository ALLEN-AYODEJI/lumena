import { Horizon, rpc as sorobanRpc } from "@stellar/stellar-sdk";
import type { StellarConfig, StellarNetwork } from "@lumen/types";
import { FUTURENET, LOCAL, PUBLIC, TESTNET, resolveNetwork } from "../networks.js";
import { SequenceNumberCache } from "./sequence-number-cache";
import { crypto } from "../crypto";
import { NetworkError } from "../errors.js";
import { retryStellar, type StellarRetryOptions } from "./retry.js";

type HorizonServer = InstanceType<typeof Horizon.Server>;
type RpcServer = InstanceType<typeof sorobanRpc.Server>;

const NETWORKS: Record<StellarNetwork, StellarConfig> = {
  testnet: TESTNET,
  mainnet: PUBLIC,
  local: LOCAL,
  futurenet: FUTURENET,
};

/**
 * Options accepted by the {@link StellarClient} constructor.
 *
 * All options are optional; sensible defaults are derived from the selected
 * {@link StellarClientOpts.network}.
 *
 * @example
 * ```ts
 * const client = new StellarClient({ network: "testnet" });
 * ```
 */
export interface StellarClientOpts {
  /**
   * The Stellar network to connect to. Determines the default Horizon and
   * Soroban RPC endpoints as well as the network passphrase.
   *
   * @defaultValue `"testnet"`
   * @example
   * ```ts
   * new StellarClient({ network: "mainnet" });
   * new StellarClient({ network: "futurenet" });
   * ```
   */
  network?: StellarNetwork;

  /**
   * Overrides the Horizon endpoint for the selected network. Useful for
   * self-hosted or proxied Horizon instances.
   *
   * @example
   * ```ts
   * new StellarClient({ horizonUrl: "https://horizon.example.com" });
   * ```
   */
  horizonUrl?: string;

  /**
   * Overrides the Soroban RPC endpoint for the selected network.
   *
   * @example
   * ```ts
   * new StellarClient({ rpcUrl: "https://rpc.example.com" });
   * ```
   */
  rpcUrl?: string;

  /**
   * Opt-in sequence number cache. Pass `true` for defaults or options to tune
   * the TTL.
   *
   * @example
   * ```ts
   * new StellarClient({ sequenceCache: true });
   * new StellarClient({ sequenceCache: { ttlMs: 30_000 } });
   * ```
   */
  sequenceCache?: boolean | { ttlMs?: number };

  /**
   * Per-request timeout in milliseconds applied to Horizon and Soroban RPC
   * calls.
   *
   * @defaultValue `30000`
   * @example
   * ```ts
   * new StellarClient({ timeoutMs: 10_000 });
   * ```
   */
  timeoutMs?: number;

  /**
   * Account ID of the fee sponsor used when building sponsored transactions.
   *
   * @example
   * ```ts
   * new StellarClient({ sponsor: "GSPONSOR..." });
   * ```
   */
  sponsor?: string;

  /**
   * Signer used to sign transactions built by this client. May be a secret
   * key, a keypair, or a custom signing callback.
   *
   * @example
   * ```ts
   * new StellarClient({ signer: Keypair.fromSecret(secret) });
   * ```
   */
  signer?: StellarSigner;

  /**
   * Bounded exponential backoff configuration applied to transient Stellar
   * network calls (e.g. Horizon account loading). When omitted, a
   * backwards-compatible default policy is used (a small number of attempts
   * with capped exponential delay). Pass `false` to disable retries entirely.
   *
   * Only transient failures (network errors, timeouts, 429/5xx responses) are
   * retried; non-retryable errors such as 4xx validation failures propagate
   * immediately. If an `AbortSignal` is supplied it is respected between
   * attempts and the abort error is rethrown.
   *
   * @example
   * ```ts
   * new StellarClient({ retry: { maxAttempts: 5, baseDelayMs: 100 } });
   * new StellarClient({ retry: false });
   * ```
   */
  retry?: StellarRetryOptions | false;
}

/**
 * A signer capable of producing a signature for a transaction payload.
 */
export interface StellarSigner {
  /** Returns the public key (account ID) associated with this signer. */
  publicKey(): string;
  /** Signs the given payload and returns the raw signature bytes. */
  sign(payload: Uint8Array): Promise<Uint8Array> | Uint8Array;
}

/**
 * Client for interacting with a Stellar network over Horizon and Soroban RPC.
 *
 * @example
 * ```ts
 * const client = new StellarClient({ network: "testnet" });
 * const seq = await client.loadSequenceNumber(accountId);
 * ```
 */
export class StellarClient {
  /** Resolved configuration for this client, including network passphrase. */
  readonly config: StellarConfig;
  /** Underlying Horizon server instance. */
  readonly horizon: HorizonServer;
  /** Underlying Soroban RPC server instance. */
  readonly rpc: RpcServer;
  /** Sequence number cache, present only when enabled via options. */
  readonly sequenceCache?: SequenceNumberCache;
  /** Resolved retry policy, or `undefined` when retries are disabled. */
  readonly retryOptions?: StellarRetryOptions;

  constructor(opts: StellarClientOpts = {}) {
    const network = opts.network ?? "testnet";
    const defaults = resolveNetwork(network) ?? NETWORKS[network];

    this.config = {
      ...defaults,
      horizonUrl: opts.horizonUrl ?? defaults.horizonUrl,
      rpcUrl: opts.rpcUrl ?? defaults.rpcUrl,
    };

    this.horizon = new Horizon.Server(this.config.horizonUrl, {
      allowHttp: this.config.network === "local" || this.config.horizonUrl.startsWith("http://"),
    });
    this.rpc = new sorobanRpc.Server(this.config.rpcUrl, { allowHttp: this.config.network === "local" });

    if (opts.sequenceCache) {
      this.sequenceCache = new SequenceNumberCache(
        typeof opts.sequenceCache === "object" ? opts.sequenceCache : {},
      );
    }

    if (opts.retry !== false) {
      this.retryOptions = opts.retry ?? {};
    }
  }

  /**
   * Generates a random identifier using the crypto adapter, which prefers
   * Web Crypto (`crypto.subtle`/`getRandomValues`) and falls back to Node.
   */
  randomId(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  /** The network passphrase for the configured network. */
  get networkPassphrase(): string {
    return this.config.networkPassphrase;
  }

  /**
   * Loads an account's current sequence number, using the sequence cache when
   * it is enabled and populated. Falls back to Horizon on a cache miss.
   *
   * Transient Horizon failures are retried according to the configured
   * {@link StellarClientOpts.retry} policy. Non-retryable errors (e.g. 404 for
   * a missing account) propagate immediately as a {@link NetworkError}.
   */
  async loadSequenceNumber(accountId: string, signal?: AbortSignal): Promise<string> {
    const cached = this.sequenceCache?.get(accountId);
    if (cached !== null && cached !== undefined) return cached;

    let account: Awaited<ReturnType<HorizonServer["loadAccount"]>>;
    try {
      account = await retryStellar(
        () => this.horizon.loadAccount(accountId),
        this.retryOptions,
        signal,
      );
    } catch (err) {
      throw new NetworkError(
        `Failed to load account ${accountId} from Horizon`,
        { cause: err },
      );
    }
    const sequence = account.sequenceNumber();
    this.sequenceCache?.set(accountId, sequence);
    return sequence;
  }

  /**
   * Records that a transaction for the account was submitted, advancing the
   * cached sequence number locally when the cache is enabled.
   */
  recordSequenceNumber(accountId: string): void {
    this.sequenceCache?.increment(accountId);
  }
}
