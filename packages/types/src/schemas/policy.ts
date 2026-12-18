import { z } from "zod";

export const SpendLimitSchema = z.object({
  type: z.literal("spend_limit"),
  asset: z.string(),
  maxPerTx: z.string(),
  maxDaily: z.string(),
});

export const PolicyRuleSchema = z.discriminatedUnion("type", [
  SpendLimitSchema,
  z.object({ type: z.literal("velocity"), maxTransactions: z.number(), windowMinutes: z.number() }),
  z.object({ type: z.literal("timebounds"), notBefore: z.string().optional(), notAfter: z.string().optional() }),
]);

export const PolicySchema = z.object({
  id: z.string(),
  walletId: z.string(),
  rules: z.array(PolicyRuleSchema),
  version: z.number().int().positive(),
});

export type PolicyFromSchema = z.infer<typeof PolicySchema>;

/**
 * Current schema version for exported policy documents.
 * Bump when the export envelope changes in a backwards-incompatible way.
 */
export const POLICY_EXPORT_SCHEMA_VERSION = 1 as const;

/**
 * Versioned, self-describing policy export document.
 *
 * - `schemaVersion` identifies the export envelope format (currently `1`).
 * - `walletId` is the wallet the policy belongs to; imports must target the same wallet.
 * - `policyVersion` is the approved policy version being exported.
 * - `createdAt` is an ISO-8601 timestamp of when the export was produced.
 * - `rules` are validated against the full `PolicyRuleSchema` discriminated union.
 */
export const PolicyExportSchema = z.object({
  schemaVersion: z.literal(POLICY_EXPORT_SCHEMA_VERSION),
  walletId: z.string().min(1),
  policyVersion: z.number().int().positive(),
  createdAt: z.string().datetime(),
  rules: z.array(PolicyRuleSchema),
});

export type PolicyExport = z.infer<typeof PolicyExportSchema>;

/**
 * Result of importing a policy export document.
 *
 * - `policy` is the persisted policy after a successful import.
 * - `imported` indicates whether a new policy version was created.
 * - `warnings` carries non-fatal notes (e.g. no-op imports of identical rules).
 */
export const PolicyImportResultSchema = z.object({
  policy: PolicySchema,
  imported: z.boolean(),
  warnings: z.array(z.string()).default([]),
});

export type PolicyImportResult = z.infer<typeof PolicyImportResultSchema>;

/**
 * Request to roll a wallet's policy back to a previously approved version.
 *
 * - `walletId` is the wallet whose policy is being rolled back.
 * - `targetVersion` is the previously approved policy version to restore.
 * - `reason` is an optional human-readable audit note.
 */
export const PolicyRollbackRequestSchema = z.object({
  walletId: z.string().min(1),
  targetVersion: z.number().int().positive(),
  reason: z.string().min(1).optional(),
});

export type PolicyRollbackRequest = z.infer<typeof PolicyRollbackRequestSchema>;

/**
 * Result of a policy rollback.
 *
 * - `policy` is the newly created policy version reflecting the rolled-back rules.
 * - `rolledBackFrom` is the version that was active before the rollback.
 * - `rolledBackTo` is the previously approved version whose rules were restored.
 */
export const PolicyRollbackResultSchema = z.object({
  policy: PolicySchema,
  rolledBackFrom: z.number().int().positive(),
  rolledBackTo: z.number().int().positive(),
});

export type PolicyRollbackResult = z.infer<typeof PolicyRollbackResultSchema>;