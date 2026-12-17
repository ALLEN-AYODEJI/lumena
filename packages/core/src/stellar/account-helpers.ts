import type { Asset, Keypair } from "@stellar/stellar-sdk";
import { BASE_FEE, Claimant, Operation, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import type { StellarClient } from "./client.js";

export interface TrustlineOpts {
  client: StellarClient;
  sourceKeypair: Keypair;
  asset: Asset;
  limit?: string;
}

export async function changeTrust(opts: TrustlineOpts): Promise<{ hash: string }> {
  const { client, sourceKeypair, asset, limit } = opts;
  const account = await client.horizon.loadAccount(sourceKeypair.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: client.networkPassphrase,
  })
    .addOperation(Operation.changeTrust({ asset, limit }))
    .setTimeout(180)
    .build();
  tx.sign(sourceKeypair);
  const result = await client.horizon.submitTransaction(tx);
  return { hash: result.hash };
}

export type EnsureTrustlineResult =
  | { status: "not-required" }
  | { status: "existing"; authorized: boolean }
  | { status: "created"; authorized: boolean; hash: string };

/**
 * Set up the signer's own trustline before receiving a payment. Existing
 * lines are never changed. An unauthorized line still needs issuer approval.
 * Throws on invalid limits or network/transaction failure. No payment is submitted.
 */
export async function ensurePaymentTrustline(opts: TrustlineOpts): Promise<EnsureTrustlineResult> {
  const { client, sourceKeypair, asset, limit } = opts;
  const address = sourceKeypair.publicKey();
  if (asset.isNative() || asset.getIssuer() === address) return { status: "not-required" };

  if (limit !== undefined) {
    if (limit.trim() !== limit || !/^\d{1,12}(?:\.\d{1,7})?$/.test(limit)) {
      throw new Error("Trustline limit must be a positive Stellar amount");
    }
    const [whole = "", fraction = ""] = limit.split(".");
    const stroops = BigInt(whole + fraction.padEnd(7, "0"));
    if (stroops === 0n || stroops > 9223372036854775807n) {
      throw new Error("Trustline limit is outside the positive Stellar amount range");
    }
  }

  const findLine = (account: Awaited<ReturnType<typeof client.horizon.loadAccount>>) =>
    account.balances.find((balance) =>
      "asset_code" in balance && "asset_issuer" in balance
      && balance.asset_code === asset.getCode() && balance.asset_issuer === asset.getIssuer(),
    );
  const account = await client.horizon.loadAccount(address);
  const existing = findLine(account);
  if (existing) {
    return { status: "existing", authorized: "is_authorized" in existing && existing.is_authorized === true };
  }

  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: client.networkPassphrase,
  }).addOperation(Operation.changeTrust({ asset, limit })).setTimeout(180).build();
  tx.sign(sourceKeypair);
  const result = await client.horizon.submitTransaction(tx);
  if (!result.successful) throw new Error("Trustline setup transaction failed");
  const created = findLine(await client.horizon.loadAccount(address));
  if (!created) throw new Error("Submitted trustline is not visible in Horizon");
  return {
    status: "created",
    authorized: "is_authorized" in created && created.is_authorized === true,
    hash: result.hash,
  };
}

export interface CreateClaimableBalanceOpts {
  client: StellarClient;
  sourceKeypair: Keypair;
  asset: Asset;
  amount: string;
  claimants: Array<{
    destination: string;
    predicate?: any; // ClaimantPredicate
  }>;
}

export async function createClaimableBalance(
  opts: CreateClaimableBalanceOpts,
): Promise<{ hash: string; balanceId?: string }> {
  const { client, sourceKeypair, asset, amount, claimants } = opts;
  const account = await client.horizon.loadAccount(sourceKeypair.publicKey());
  const claimantList = claimants.map((c) =>
    c instanceof Claimant
      ? c
      : new Claimant(c.destination, c.predicate ?? Claimant.predicateUnconditional()),
  );
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: client.networkPassphrase,
  })
    .addOperation(
      Operation.createClaimableBalance({
        asset,
        amount,
        claimants: claimantList,
      }),
    )
    .setTimeout(180)
    .build();
  tx.sign(sourceKeypair);
  const result = await client.horizon.submitTransaction(tx);

  let balanceId: string | undefined =
    (result as any).balanceId ?? (result as any).claimable_balance_id;

  if (!balanceId) {
    try {
      const txResultXdr = (result as any).result_xdr ?? (result as any).resultXdr;
      if (txResultXdr) {
        const txResult = xdr.TransactionResult.fromXDR(txResultXdr, "base64");
        const resultVal = (txResult as any).result?.();
        const opResults = (typeof resultVal?.results === "function" ? resultVal.results() : []) as any[];
        for (const opResult of opResults) {
          const tr = typeof opResult.tr === "function" ? opResult.tr() : undefined;
          if (tr) {
            try {
              const createResult = typeof tr.createClaimableBalanceResult === "function"
                ? tr.createClaimableBalanceResult()
                : undefined;
              if (
                createResult &&
                createResult.switch?.().name === "createClaimableBalanceSuccess"
              ) {
                const idXdr = createResult.balanceId();
                balanceId = typeof idXdr.toXDR === "function" ? idXdr.toXDR("hex") : String(idXdr);
                break;
              }
            } catch {
              // Not createClaimableBalance op result
            }
          }
        }
      }
    } catch {
      // Parsing error ignored
    }
  }

  return { hash: result.hash, balanceId };
}

export interface ClaimClaimableBalanceOpts {
  client: StellarClient;
  claimantKeypair: Keypair;
  balanceId: string;
}

export async function claimClaimableBalance(
  opts: ClaimClaimableBalanceOpts,
): Promise<{ hash: string }> {
  const { client, claimantKeypair, balanceId } = opts;
  const account = await client.horizon.loadAccount(claimantKeypair.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: client.networkPassphrase,
  })
    .addOperation(Operation.claimClaimableBalance({ balanceId }))
    .setTimeout(180)
    .build();
  tx.sign(claimantKeypair);
  const result = await client.horizon.submitTransaction(tx);
  return { hash: result.hash };
}

export interface MergeAccountOpts {
  client: StellarClient;
  sourceKeypair: Keypair;
  destination: string;
}

export async function mergeAccount(opts: MergeAccountOpts): Promise<{ hash: string }> {
  const { client, sourceKeypair, destination } = opts;
  const account = await client.horizon.loadAccount(sourceKeypair.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: client.networkPassphrase,
  })
    .addOperation(Operation.accountMerge({ destination }))
    .setTimeout(180)
    .build();
  tx.sign(sourceKeypair);
  const result = await client.horizon.submitTransaction(tx);
  return { hash: result.hash };
}
