import { StrKey, type StellarClient } from "@lumen/core";

export interface SponsorReserveOpts {
  client: StellarClient;
  sponsorPublicKey: string;
  /** Network base reserve in XLM. Defaults to 0.5. */
  baseReserveXlm?: number;
  /** Fetch implementation used to read data entry sponsors. Defaults to global fetch. */
  fetchImpl?: typeof fetch;
  /** Optional maximum exposure in XLM before the report flags a limit breach. */
  maxExposureXlm?: number;
  /**
   * Tolerance in XLM used when reconciling internal sponsorship records against
   * on-chain reserves. Differences whose absolute value is less than or equal to
   * this tolerance are not reported as discrepancies. Defaults to 0.
   */
  reconciliationToleranceXlm?: number;
}

/**
 * Internal sponsorship record used as the source of truth when reconciling
 * sponsor balances against on-chain reserves.
 */
export interface InternalSponsorshipRecord {
  /** Wallet address the sponsor has sponsored reserves for. */
  wallet: string;
  /** Number of base reserves recorded internally for this wallet. */
  reserves: number;
}

/** A single mismatch between internal sponsorship records and on-chain reserves. */
export interface SponsorReconciliationDiscrepancy {
  /** Wallet address the discrepancy applies to. */
  wallet: string;
  /** Reserves recorded internally, or 0 when the wallet is missing internally. */
  internalReserves: number;
  /** Reserves observed on-chain, or 0 when the wallet is missing on-chain. */
  onChainReserves: number;
  /** `internalReserves - onChainReserves`. */
  difference: number;
  /** Difference expressed in XLM. */
  differenceXlm: number;
  /** Classification of the discrepancy. */
  kind: "missing-on-chain" | "missing-internal" | "amount-mismatch";
}

/** Result of reconciling internal sponsorship records against on-chain reserves. */
export interface SponsorReconciliationResult {
  sponsor: string;
  /** Horizon `num_sponsoring` for the sponsor account. */
  numSponsoring: number;
  /** Sum of reserves recorded internally across all reported wallets. */
  internalReserves: number;
  /** Sum of reserves observed on-chain across all reported wallets. */
  onChainReserves: number;
  /** Sponsored reserves not attributed to any reported wallet. */
  untrackedReserves: number;
  baseReserveXlm: number;
  /** Tolerance in XLM applied when comparing reserves. */
  toleranceXlm: number;
  /** Whether the internal records and on-chain reserves agree within tolerance. */
  reconciled: boolean;
  discrepancies: SponsorReconciliationDiscrepancy[];
  /** ISO-8601 timestamp of when the reconciliation was generated. */
  generatedAt: string;
}

/** Thrown when an internal sponsorship record is malformed. */
export class InvalidSponsorshipRecordError extends Error {
  readonly wallet: string;

  constructor(wallet: string, message: string) {
    super(message);
    this.name = "InvalidSponsorshipRecordError";
    this.wallet = wallet;
  }
}

/** Thrown when a wallet address passed to the exposure report is not a valid Ed25519 public key. */
export class InvalidWalletAddressError extends Error {
  readonly address: string;

  constructor(address: string) {
    super(`Invalid wallet address: "${address}"`);
    this.name = "InvalidWalletAddressError";
    this.address = address;
  }
}

/** Thrown when the sponsor account cannot be loaded from Horizon. */
export class SponsorAccountLoadError extends Error {
  readonly sponsor: string;
  readonly status?: number;

  constructor(sponsor: string, message: string, status?: number) {
    super(message);
    this.name = "SponsorAccountLoadError";
    this.sponsor = sponsor;
    this.status = status;
  }
}

/** Thrown when a wallet account cannot be loaded from Horizon for a reason other than 404. */
export class WalletAccountLoadError extends Error {
  readonly address: string;
  readonly status?: number;

  constructor(address: string, message: string, status?: number) {
    super(message);
    this.name = "WalletAccountLoadError";
    this.address = address;
    this.status = status;
  }
}

/** Exposure limit evaluation for a sponsor reserve report. */
export interface SponsorExposureLimits {
  /** Configured maximum exposure in XLM, if any. */
  maxExposureXlm?: number;
  /** Whether the tracked locked XLM exceeds `maxExposureXlm`. */
  exceeded: boolean;
  /** Remaining headroom in XLM (`maxExposureXlm - lockedXlm`), or undefined when no limit is set. */
  remainingXlm?: number;
}

/** Per-wallet sponsor reserve exposure report. */
export interface SponsorExposureReport {
  sponsor: string;
  /** Horizon `num_sponsoring` for the sponsor account. */
  numSponsoring: number;
  /** Sum of reserves attributed to the reported wallets. */
  trackedReserves: number;
  /** Sponsored reserves not attributed to any reported wallet. */
  untrackedReserves: number;
  baseReserveXlm: number;
  /** Total locked XLM across all reported wallets. */
  lockedXlm: number;
  /** Total locked XLM including untracked reserves. */
  totalLockedXlm: number;
  limits: SponsorExposureLimits;
  /** ISO-8601 timestamp of when the report was generated. */
  generatedAt: string;
  wallets: WalletReserveEntry[];
}

/** Reserves the sponsor has locked up for a single wallet. */
export interface WalletReserveEntry {
  address: string;
  /** Whether the sponsor sponsors the account entry itself (2 base reserves). */
  accountSponsored: boolean;
  trustlines: number;
  signers: number;
  dataEntries: number;
  /** Total base reserves sponsored for this wallet. */
  reserves: number;
  lockedXlm: number;
}

export interface SponsorReserveReport {
  sponsor: string;
  /** Horizon `num_sponsoring` for the sponsor account. */
  numSponsoring: number;
  /** Sum of reserves attributed to the reported wallets. */
  trackedReserves: number;
  /** Sponsored reserves not attributed to any reported wallet. */
  untrackedReserves: number;
  baseReserveXlm: number;
  lockedXlm: number;
  wallets: WalletReserveEntry[];
}

interface SponsoredAccountRecord {
  sponsor?: string;
  num_sponsoring?: number;
  balances?: Array<{ asset_type: string; sponsor?: string }>;
  signers?: Array<{ key: string; sponsor?: string }>;
  data_attr?: Record<string, string>;
}

function getErrorStatus(error: unknown): number | undefined {
  return (error as { response?: { status?: number } } | null)?.response?.status;
}

function isNotFound(error: unknown): boolean {
  return getErrorStatus(error) === 404;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toXlm(reserves: number, baseReserveXlm: number): number {
  return Number((reserves * baseReserveXlm).toFixed(7));
}

/**
 * Per-wallet accounting of base reserves paid by the sponsor account for
 * accounts, trustlines, signers and data entries.
 */
export class SponsorReserveService {
  private client: StellarClient;
  private sponsorPublicKey: string;
  private baseReserveXlm: number;
  private fetchImpl: typeof fetch;
  private maxExposureXlm?: number;
  private reconciliationToleranceXlm: number;

  constructor(opts: SponsorReserveOpts) {
    this.client = opts.client;
    this.sponsorPublicKey = opts.sponsorPublicKey;
    this.baseReserveXlm = opts.baseReserveXlm ?? 0.5;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.maxExposureXlm = opts.maxExposureXlm;
    this.reconciliationToleranceXlm = opts.reconciliationToleranceXlm ?? 0;
  }

  async getWalletReserves(address: string): Promise<WalletReserveEntry> {
    let account: SponsoredAccountRecord;
    try {
      account = (await this.client.horizon.loadAccount(address)) as unknown as SponsoredAccountRecord;
    } catch (error) {
      if (isNotFound(error)) return this.entry(address, false, 0, 0, 0);
      throw error;
    }

    const sponsor = this.sponsorPublicKey;
    const accountSponsored = account.sponsor === sponsor;
    const trustlines = (account.balances ?? []).filter(
      (b) => b.asset_type !== "native" && b.sponsor === sponsor,
    ).length;
    const signers = (account.signers ?? []).filter((s) => s.sponsor === sponsor).length;

    let dataEntries = 0;
    for (const key of Object.keys(account.data_attr ?? {})) {
      if ((await this.getDataEntrySponsor(address, key)) === sponsor) dataEntries++;
    }

    return this.entry(address, accountSponsored, trustlines, signers, dataEntries);
  }

  async getReport(addresses: string[]): Promise<SponsorReserveReport> {
    const sponsorAccount = (await this.client.horizon.loadAccount(
      this.sponsorPublicKey,
    )) as unknown as SponsoredAccountRecord;
    const numSponsoring = sponsorAccount.num_sponsoring ?? 0;

    const wallets: WalletReserveEntry[] = [];
    for (const address of [...new Set(addresses)]) {
      wallets.push(await this.getWalletReserves(address));
    }

    const trackedReserves = wallets.reduce((sum, w) => sum + w.reserves, 0);
    return {
      sponsor: this.sponsorPublicKey,
      numSponsoring,
      trackedReserves,
      untrackedReserves: Math.max(0, numSponsoring - trackedReserves),
      baseReserveXlm: this.baseReserveXlm,
      lockedXlm: toXlm(trackedReserves, this.baseReserveXlm),
      wallets,
    };
  }

  /**
   * Builds a per-wallet sponsor reserve exposure report.
   *
   * - Every wallet address is validated as an Ed25519 public key; invalid input
   *   throws {@link InvalidWalletAddressError} before any network call is made.
   * - Duplicate addresses are de-duplicated while preserving order.
   * - A wallet account that does not exist on Horizon (404) is reported with
   *   zero reserves rather than failing the report.
   * - Failure to load the sponsor account throws {@link SponsorAccountLoadError};
   *   other wallet load failures throw {@link WalletAccountLoadError}.
   * - When `maxExposureXlm` is configured, `limits.exceeded` is set if the
   *   tracked locked XLM exceeds the limit.
   */
  async getExposureReport(wallets: string[]): Promise<SponsorExposureReport> {
    const uniqueWallets = [...new Set(wallets)];
    for (const address of uniqueWallets) {
      if (!StrKey.isValidEd25519PublicKey(address)) {
        throw new InvalidWalletAddressError(address);
      }
    }

    let sponsorAccount: SponsoredAccountRecord;
    try {
      sponsorAccount = (await this.client.horizon.loadAccount(
        this.sponsorPublicKey,
      )) as unknown as SponsoredAccountRecord;
    } catch (error) {
      const status = getErrorStatus(error);
      throw new SponsorAccountLoadError(
        this.sponsorPublicKey,
        `Failed to load sponsor account ${this.sponsorPublicKey}: ${errorMessage(error)}`,
        status,
      );
    }
    const numSponsoring = sponsorAccount.num_sponsoring ?? 0;

    const entries: WalletReserveEntry[] = [];
    for (const address of uniqueWallets) {
      try {
        entries.push(await this.getWalletReserves(address));
      } catch (error) {
        const status = getErrorStatus(error);
        throw new WalletAccountLoadError(
          address,
          `Failed to load wallet account ${address}: ${errorMessage(error)}`,
          status,
        );
      }
    }

    const trackedReserves = entries.reduce((sum, w) => sum + w.reserves, 0);
    const untrackedReserves = Math.max(0, numSponsoring - trackedReserves);
    const lockedXlm = toXlm(trackedReserves, this.baseReserveXlm);
    const totalLockedXlm = toXlm(trackedReserves + untrackedReserves, this.baseReserveXlm);

    const limits: SponsorExposureLimits = {
      maxExposureXlm: this.maxExposureXlm,
      exceeded:
        this.maxExposureXlm !== undefined && lockedXlm > this.maxExposureXlm,
      remainingXlm:
        this.maxExposureXlm !== undefined
          ? Number((this.maxExposureXlm - lockedXlm).toFixed(7))
          : undefined,
    };

    return {
      sponsor: this.sponsorPublicKey,
      numSponsoring,
      trackedReserves,
      untrackedReserves,
      baseReserveXlm: this.baseReserveXlm,
      lockedXlm,
      totalLockedXlm,
      limits,
      generatedAt: new Date().toISOString(),
      wallets: entries,
    };
  }

  /**
   * Reconciles internal sponsorship records against on-chain sponsor reserves.
   *
   * - Every wallet address (from both internal records and the on-chain report)
   *   is validated as an Ed25519 public key; invalid input throws
   *   {@link InvalidWalletAddressError} before any network call is made.
   * - Internal records must have a non-negative, finite `reserves` value;
   *   otherwise {@link InvalidSponsorshipRecordError} is thrown.
   * - Duplicate internal records for the same wallet are rejected with
   *   {@link InvalidSponsorshipRecordError} to avoid ambiguous accounting.
   * - Differences whose absolute XLM value is less than or equal to
   *   `reconciliationToleranceXlm` are ignored.
   * - Sponsor and wallet load failures propagate as
   *   {@link SponsorAccountLoadError} / {@link WalletAccountLoadError}, matching
   *   {@link getExposureReport}.
   */
  async reconcile(
    records: InternalSponsorshipRecord[],
    wallets: string[] = [],
  ): Promise<SponsorReconciliationResult> {
    const internalByWallet = new Map<string, number>();
    for (const record of records) {
      if (!StrKey.isValidEd25519PublicKey(record.wallet)) {
        throw new InvalidWalletAddressError(record.wallet);
      }
      if (!Number.isFinite(record.reserves) || record.reserves < 0) {
        throw new InvalidSponsorshipRecordError(
          record.wallet,
          `Invalid reserve count for wallet ${record.wallet}: ${record.reserves}`,
        );
      }
      if (internalByWallet.has(record.wallet)) {
        throw new InvalidSponsorshipRecordError(
          record.wallet,
          `Duplicate internal sponsorship record for wallet ${record.wallet}`,
        );
      }
      internalByWallet.set(record.wallet, record.reserves);
    }

    const allWallets = [...new Set([...internalByWallet.keys(), ...wallets])];
    const report = await this.getExposureReport(allWallets);
    const onChainByWallet = new Map<string, number>();
    for (const entry of report.wallets) {
      onChainByWallet.set(entry.address, entry.reserves);
    }

    const discrepancies: SponsorReconciliationDiscrepancy[] = [];
    let internalReserves = 0;
    let onChainReserves = 0;

    for (const wallet of allWallets) {
      const internal = internalByWallet.get(wallet) ?? 0;
      const onChain = onChainByWallet.get(wallet) ?? 0;
      internalReserves += internal;
      onChainReserves += onChain;

      const difference = internal - onChain;
      const differenceXlm = toXlm(difference, this.baseReserveXlm);
      if (Math.abs(differenceXlm) <= this.reconciliationToleranceXlm) continue;

      let kind: SponsorReconciliationDiscrepancy["kind"];
      if (onChain === 0 && internal > 0) kind = "missing-on-chain";
      else if (internal === 0 && onChain > 0) kind = "missing-internal";
      else kind = "amount-mismatch";

      discrepancies.push({
        wallet,
        internalReserves: internal,
        onChainReserves: onChain,
        difference,
        differenceXlm,
        kind,
      });
    }

    return {
      sponsor: this.sponsorPublicKey,
      numSponsoring: report.numSponsoring,
      internalReserves,
      onChainReserves,
      untrackedReserves: report.untrackedReserves,
      baseReserveXlm: this.baseReserveXlm,
      toleranceXlm: this.reconciliationToleranceXlm,
      reconciled: discrepancies.length === 0,
      discrepancies,
      generatedAt: new Date().toISOString(),
    };
  }

  private async getDataEntrySponsor(address: string, key: string): Promise<string | undefined> {
    const base = this.client.config.horizonUrl.replace(/\/$/, "");
    const response = await this.fetchImpl(
      `${base}/accounts/${address}/data/${encodeURIComponent(key)}`,
    );
    if (response.status === 404) return undefined;
    if (!response.ok) {
      throw new Error(`Failed to load data entry "${key}" for ${address}: HTTP ${response.status}`);
    }
    const body = (await response.json()) as { sponsor?: string };
    return body.sponsor;
  }

  private entry(
    address: string,
    accountSponsored: boolean,
    trustlines: number,
    signers: number,
    dataEntries: number,
  ): WalletReserveEntry {
    const reserves = (accountSponsored ? 2 : 0) + trustlines + signers + dataEntries;
    return {
      address,
      accountSponsored,
      trustlines,
      signers,
      dataEntries,
      reserves,
      lockedXlm: toXlm(reserves, this.baseReserveXlm),
    };
  }
}
