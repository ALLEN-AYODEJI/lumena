import {
  POLICY_REASON_CODES as SHARED_POLICY_REASON_CODES,
  POLICY_REASON_CODE_DESCRIPTIONS as SHARED_POLICY_REASON_CODE_DESCRIPTIONS,
  type PolicyReasonCode as SharedPolicyReasonCode,
} from "@lumen/types";

/**
 * Stable, documented reason codes returned alongside policy denial messages.
 *
 * Every policy rule that can deny a transaction returns exactly one of these
 * codes so that clients (web SDK, CLI, dashboards) can branch on a stable
 * identifier instead of parsing human-readable messages.
 *
 * The canonical list lives in `@lumen/types` so that server, SDK and CLI
 * consumers share a single source of truth. This module re-exports it for
 * backwards compatibility with existing server-side imports.
 */
export const POLICY_REASON_CODES = SHARED_POLICY_REASON_CODES;

export type PolicyReasonCode = SharedPolicyReasonCode;

/** Human-readable description for each reason code, used in the OpenAPI docs. */
export const POLICY_REASON_CODE_DESCRIPTIONS: Record<PolicyReasonCode, string> =
  SHARED_POLICY_REASON_CODE_DESCRIPTIONS;
