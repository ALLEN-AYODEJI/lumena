# Policy Engine Configuration Spec

The Lumen `PolicyEngine` allows integrators to enforce rules on wallets before the co-signer service signs any transaction. This document describes the typescript interfaces, JSON schemas, and API payloads for configuring spend limits, transaction velocity, and destination allowlists.

---

## Table of Contents
1. [TypeScript Interfaces](#1-typescript-interfaces)
2. [JSON Schema](#2-json-schema)
3. [API Reference](#3-api-reference)
   - [POST /policy](#post-policy)
   - [GET /policy/:walletId](#get-policywalletid)
   - [GET /policy/:walletId/export](#get-policywalletidexport)
   - [POST /policy/import](#post-policyimport)
   - [POST /policy/:walletId/rollback](#post-policywalletidrollback)
4. [Example Configurations](#4-example-configurations)
   - [Spend Limit Policy](#spend-limit-policy)
   - [USD Spend Limit Policy](#usd-spend-limit-policy)
   - [Velocity Check Policy](#velocity-check-policy)
   - [Allowlist Policy](#allowlist-policy)
   - [Combined Multi-Rule Policy](#combined-multi-rule-policy)
5. [Worked Examples for Every Rule Type](#5-worked-examples-for-every-rule-type)
   - [Example Fixtures](#example-fixtures)
   - [Rule Type Matrix](#rule-type-matrix)
   - [Running the Examples in CI](#running-the-examples-in-ci)
6. [Evaluation Reason Codes](#6-evaluation-reason-codes)
7. [Policy Export and Import](#7-policy-export-and-import)
8. [Rollback to a Previously Approved Policy Version](#8-rollback-to-a-previously-approved-policy-version)

---

## 1. TypeScript Interfaces

The policy-related types are exported by the `@lumen/types` package:

```typescript
export interface Policy {
  id: string;          // Automatically generated UUID
  walletId: string;    // The public Stellar address of the user wallet
  rules: PolicyRule[]; // Array of active rules applied to this wallet
  createdAt: Date;     // Server creation timestamp
}

export type PolicyRule =
  | SpendLimit
  | UsdSpendLimit
  | VelocityRule
  | AllowlistRule
  | SessionKeyPolicyRule
  | TimeBoundsRule;

/**
 * Limits spend amounts for specific assets.
 */
export interface SpendLimit {
  type: "spend_limit";
  asset: string;       // "native" (for XLM) or a specific asset code
  maxPerTx: string;    // Decimal string representing max amount per transaction
  maxDaily: string;    // Decimal string representing max cumulative amount per day
}

/**
 * Limits spend amounts expressed in USD, using an on-chain oracle price feed
 * (e.g. Reflector/Band/Pyth or a mock Soroban oracle) to convert asset amounts
 * to their USD equivalent before authorizing a payment.
 *
 * The oracle consumer contract lives in `contracts/oracle-spend-limit/`.
 */
export interface UsdSpendLimit {
  type: "usd_spend_limit";
  asset: string;          // "native" (for XLM) or a specific asset code
  maxPerTxUsd: string;    // Decimal string, max USD value per transaction
  maxDailyUsd: string;    // Decimal string, max cumulative USD value per day
  oracle: OracleConfig;   // Price feed the consumer reads from
}

/**
 * Configuration for the oracle price feed consumed by the USD spend limit.
 */
export interface OracleConfig {
  contractId: string;     // Address of the oracle contract (e.g. Reflector)
  assetKey: string;       // Asset identifier the oracle prices (e.g. "XLM")
  maxPriceAgeSeconds: number; // Max acceptable age of a price before it is stale
}

/**
 * Prevents transaction spam or limits transaction frequency.
 */
export interface VelocityRule {
  type: "velocity";
  maxTransactions: number; // Max number of transactions permitted
  windowMinutes: number;   // Rolling window size in minutes
}

/**
 * Restricts outgoing payments only to pre-approved destinations.
 */
export interface AllowlistRule {
  type: "allowlist";
  destinations: string[]; // List of allowed destination Stellar G... public keys
}

export interface SessionKeyPolicyRule {
  type: "session_key";
  sessionPublicKey: string;
  maxSpend: string;
  expiresAt: number;
}

export interface TimeBoundsRule {
  type: "timebounds";
  maxWindowSeconds?: number;
  allowUnbounded?: boolean;
}
```

---

## 2. JSON Schema

Integrators can use the JSON schema below to validate payloads or autogenerate client models. This schema defines the structure for the `POST /policy` request body.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "CreatePolicyRequest",
  "type": "object",
  "required": ["walletId", "rules"],
  "properties": {
    "walletId": {
      "type": "string",
      "pattern": "^G[A-Z2-7]{55}$",
      "description": "The Stellar G-address representing the user's wallet."
    },
    "rules": {
      "type": "array",
      "minItems": 1,
      "items": {
        "$ref": "#/definitions/PolicyRule"
      },
      "description": "An array of rules to evaluate before co-signing a transaction."
    }
  },
  "definitions": {
    "PolicyRule": {
      "type": "object",
      "discriminator": {
        "propertyName": "type"
      },
      "oneOf": [
        {
          "title": "SpendLimit",
          "type": "object",
          "required": ["type", "asset", "maxPerTx", "maxDaily"],
          "properties": {
            "type": {
              "type": "string",
              "const": "spend_limit"
            },
            "asset": {
              "type": "string",
              "description": "Asset identifier. Use 'native' for XLM."
            },
            "maxPerTx": {
              "type": "string",
              "pattern": "^[0-9]+(?:\\.[0-9]+)?$",
              "description": "Maximum amount permitted in a single transaction (decimal string)."
            },
            "maxDaily": {
              "type": "string",
              "pattern": "^[0-9]+(?:\\.[0-9]+)?$",
              "description": "Maximum aggregate amount permitted within 24 hours (decimal string)."
            }
          }
        },
        {
          "title": "UsdSpendLimit",
          "type": "object",
          "required": ["type", "asset", "maxPerTxUsd", "maxDailyUsd", "oracle"],
          "properties": {
            "type": {
              "type": "string",
              "const": "usd_spend_limit"
            },
            "asset": {
              "type": "string",
              "description": "Asset identifier. Use 'native' for XLM."
            },
            "maxPerTxUsd": {
              "type": "string",
              "pattern": "^[0-9]+(?:\\.[0-9]+)?$",
              "description": "Maximum USD value permitted in a single transaction (decimal string)."
            },
            "maxDailyUsd": {
              "type": "string",
              "pattern": "^[0-9]+(?:\\.[0-9]+)?$",
              "description": "Maximum aggregate USD value permitted within 24 hours (decimal string)."
            },
            "oracle": {
              "type": "object",
              "required": ["contractId", "assetKey", "maxPriceAgeSeconds"],
              "properties": {
                "contractId": {
                  "type": "string",
                  "description": "Address of the oracle contract (e.g. Reflector)."
                },
                "assetKey": {
                  "type": "string",
                  "description": "Asset identifier the oracle prices (e.g. 'XLM')."
                },
                "maxPriceAgeSeconds": {
                  "type": "integer",
                  "minimum": 1,
                  "description": "Maximum acceptable age of a price before it is treated as stale."
                }
              }
            }
          }
        },
        {
          "title": "VelocityRule",
          "type": "object",
          "required": ["type", "maxTransactions", "windowMinutes"],
          "properties": {
            "type": {
              "type": "string",
              "const": "velocity"
            },
            "maxTransactions": {
              "type": "integer",
              "minimum": 1,
              "description": "Maximum number of transactions allowed in the window."
            },
            "windowMinutes": {
              "type": "integer",
              "minimum": 1,
              "description": "Rolling window size in minutes."
            }
          }
        },
        {
          "title": "AllowlistRule",
          "type": "object",
          "required": ["type", "destinations"],
          "properties": {
            "type": {
              "type": "string",
              "const": "allowlist"
            },
            "destinations": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^G[A-Z2-7]{55}$",
                "description": "Stellar public address (G...)."
              },
              "description": "Approved destination addresses."
            }
          }
        }
      ]
    }
  }
}
```

---

## 3. API Reference

### POST `/policy`

Registers or updates the co-signing policy rules associated with a wallet.

- **URL**: `/policy`
- **Method**: `POST`
- **Headers**:
  - `Content-Type: application/json`

#### Request Body
```json
{
  "walletId": "GB2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    {
      "type": "spend_limit",
      "asset": "native",
      "maxPerTx": "100.0",
      "maxDaily": "500.0"
    }
  ]
}
```

#### Response (200 OK)
Returns the created policy containing the generated `id` and `createdAt` timestamp.
```json
{
  "id": "c1a2e3f4-5b6c-7d8e-9f0a-1b2c3d4e5f6a",
  "walletId": "GB2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    {
      "type": "spend_limit",
      "asset": "native",
      "maxPerTx": "100.0",
      "maxDaily": "500.0"
    }
  ],
  "createdAt": "2026-07-16T13:40:00.000Z"
}
```

### GET `/policy/:walletId`

Retrieves the policy currently configured for the specified wallet.

- **URL**: `/policy/:walletId`
- **Method**: `GET`

#### Response (200 OK)
```json
{
  "id": "c1a2e3f4-5b6c-7d8e-9f0a-1b2c3d4e5f6a",
  "walletId": "GB2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    {
      "type": "spend_limit",
      "asset": "native",
      "maxPerTx": "100.0",
      "maxDaily": "500.0"
    }
  ],
  "createdAt": "2026-07-16T13:40:00.000Z"
}
```

#### Response (404 Not Found)
Returned when no policy configuration exists for the provided `walletId`.
```json
{
  "error": "No policy found"
}
```

### GET `/policy/:walletId/export`

Exports the currently active policy for a wallet as a portable, versioned
document. The exported document is self-describing and can be re-imported on
another wallet or environment via `POST /policy/import`.

- **URL**: `/policy/:walletId/export`
- **Method**: `GET`

#### Response (200 OK)
```json
{
  "schemaVersion": 1,
  "exportedAt": "2026-07-16T13:40:00.000Z",
  "policy": {
    "id": "c1a2e3f4-5b6c-7d8e-9f0a-1b2c3d4e5f6a",
    "walletId": "GB2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
    "version": 3,
    "rules": [
      {
        "type": "spend_limit",
        "asset": "native",
        "maxPerTx": "100.0",
        "maxDaily": "500.0"
      }
    ],
    "createdAt": "2026-07-16T13:40:00.000Z"
  }
}
```

#### Response (404 Not Found)
Returned when no policy configuration exists for the provided `walletId`.
```json
{
  "error": "No policy found"
}
```

### POST `/policy/import`

Imports a policy document produced by `GET /policy/:walletId/export`. The
document is validated against the policy JSON schema (see
[Policy Export and Import](#7-policy-export-and-import)) before it is stored.

- **URL**: `/policy/import`
- **Method**: `POST`
- **Headers**:
  - `Content-Type: application/json`

#### Request Body
```json
{
  "schemaVersion": 1,
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    {
      "type": "spend_limit",
      "asset": "native",
      "maxPerTx": "50",
      "maxDaily": "200"
    }
  ]
}
```

#### Response (200 OK)
Returns the imported policy, including the newly assigned `id` and `version`.
```json
{
  "id": "d2b3f4a5-6c7d-8e9f-0a1b-2c3d4e5f6a7b",
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "version": 1,
  "rules": [
    {
      "type": "spend_limit",
      "asset": "native",
      "maxPerTx": "50",
      "maxDaily": "200"
    }
  ],
  "createdAt": "2026-07-16T13:45:00.000Z"
}
```

#### Response (400 Bad Request)
Returned when the document fails schema validation. The `errors` array lists
each validation failure with a JSON pointer to the offending field.
```json
{
  "error": "Invalid policy document",
  "errors": [
    {
      "path": "/rules/0/maxPerTx",
      "message": "must match pattern ^[0-9]+(?:\\.[0-9]+)?$"
    }
  ]
}
```

### POST `/policy/:walletId/rollback`

Restores a previously approved policy version for the wallet. The target
version must exist in the wallet's approved version history; rollback creates a
new version whose contents match the target version, so history is never
rewritten.

- **URL**: `/policy/:walletId/rollback`
- **Method**: `POST`
- **Headers**:
  - `Content-Type: application/json`

#### Request Body
```json
{
  "version": 2
}
```

#### Response (200 OK)
```json
{
  "id": "c1a2e3f4-5b6c-7d8e-9f0a-1b2c3d4e5f6a",
  "walletId": "GB2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "version": 4,
  "rolledBackFrom": 2,
  "rules": [
    {
      "type": "spend_limit",
      "asset": "native",
      "maxPerTx": "50",
      "maxDaily": "200"
    }
  ],
  "createdAt": "2026-07-16T14:00:00.000Z"
}
```

#### Response (404 Not Found)
Returned when the wallet has no policy or the requested version does not exist.
```json
{
  "error": "Policy version not found"
}
```

#### Response (409 Conflict)
Returned when the requested version is not in an approved state and therefore
cannot be rolled back to.
```json
{
  "error": "Policy version is not approved"
}
```

---

## 4. Example Configurations

### Spend Limit Policy

Limits user transactions to a maximum of 50 XLM per transaction, and an aggregate of 200 XLM per day.

#### Request Payload
```json
{
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    {
      "type": "spend_limit",
      "asset": "native",
      "maxPerTx": "50",
      "maxDaily": "200"
    }
  ]
}
```

### USD Spend Limit Policy

Limits spend by **USD value** rather than a static asset amount, so limits stay
stable when the fiat value of XLM fluctuates. The oracle consumer contract
(`contracts/oracle-spend-limit/`) reads the price feed, converts the payment
amount to USD using standard precision math, and compares the result against
`maxPerTxUsd` and `maxDailyUsd`.

- `oracle.contractId` — address of the price feed contract (e.g. Reflector).
- `oracle.assetKey` — the asset the oracle prices (e.g. `XLM`).
- `oracle.maxPriceAgeSeconds` — a price older than this is considered **stale**.

**Fail-safe behavior:** if the oracle price is stale (older than
`maxPriceAgeSeconds`) or missing (no price published for the asset), the rule
**fails closed** — the transaction is rejected and never co-signed. The consumer
does not fall back to a cached or default price.

#### Request Payload
```json
{
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    {
      "type": "usd_spend_limit",
      "asset": "native",
      "maxPerTxUsd": "25.00",
      "maxDailyUsd": "100.00",
      "oracle": {
        "contractId": "CBX2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
        "assetKey": "XLM",
        "maxPriceAgeSeconds": 300
      }
    }
  ]
}
```

### Velocity Check Policy

Allows a maximum of 5 transactions every 60 minutes.

#### Request Payload
```json
{
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    {
      "type": "velocity",
      "maxTransactions": 5,
      "windowMinutes": 60
    }
  ]
}
```

### Allowlist Policy

Restricts outgoing payments to a specific set of safe addresses (e.g. withdrawal endpoints or internal storage).

#### Request Payload
```json
{
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    {
      "type": "allowlist",
      "destinations": [
        "GBL7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2KGD3Y2Z5XQ7Y6F3",
        "GC2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K"
      ]
    }
  ]
}
```

### Combined Multi-Rule Policy

All rules in the array are evaluated sequentially. A transaction will only be co-signed if it passes **every** rule.

In the example below:
1. Max transaction size is 10 XLM, max daily is 50 XLM.
2. Max 3 transactions are allowed every 10 minutes.
3. Transactions can only send to the listed addresses.

#### Request Payload
```json
{
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    {
      "type": "spend_limit",
      "asset": "native",
      "maxPerTx": "10",
      "maxDaily": "50"
    },
    {
      "type": "velocity",
      "maxTransactions": 3,
      "windowMinutes": 10
    },
    {
      "type": "allowlist",
      "destinations": [
        "GC2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K"
      ]
    }
  ]
}
```

---

## 5. Worked Examples for Every Rule Type

Every `PolicyRule` variant has a worked example: a policy JSON, a sample
transaction that **passes** the rule, and a sample transaction that is
**denied**. The examples are stored as JSON fixtures under
[`docs/examples/policy/`](./examples/policy/) and are loaded and evaluated by
the test `test/policy/examples.test.ts`, so they are verified on every CI run.

### Example Fixtures

Each rule type has three files in `docs/examples/policy/`:

| File | Contents |
| --- | --- |
| `<rule>.policy.json` | A `CreatePolicyRequest` body containing a single rule of that type. |
| `<rule>.pass.json` | A sample transaction that satisfies the rule. |
| `<rule>.deny.json` | A sample transaction that violates the rule. |

Sample transactions share a common shape:

```json
{
  "source": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "destination": "GC2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "asset": "native",
  "amount": "10",
  "operations": 1,
  "feeStroops": 100,
  "contractId": "CBX2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "function": "transfer",
  "timeBounds": { "minTime": 0, "maxTime": 600 },
  "sessionPublicKey": "GB2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "usdValue": "5.00",
  "usdDailyTotal": "20.00",
  "transactionsInWindow": 1,
  "dailyTotal": "10"
}
```

Only the fields relevant to a given rule need to be present; the evaluator
ignores the rest.

### Rule Type Matrix

| Rule type | Policy fixture | Passing transaction | Denied transaction | Why the denied case fails |
| --- | --- | --- | --- | --- |
| `spend_limit` | [`spend_limit.policy.json`](./examples/policy/spend_limit.policy.json) | [`spend_limit.pass.json`](./examples/policy/spend_limit.pass.json) | [`spend_limit.deny.json`](./examples/policy/spend_limit.deny.json) | `amount` exceeds `maxPerTx` |
| `velocity` | [`velocity.policy.json`](./examples/policy/velocity.policy.json) | [`velocity.pass.json`](./examples/policy/velocity.pass.json) | [`velocity.deny.json`](./examples/policy/velocity.deny.json) | `transactionsInWindow` exceeds `maxTransactions` |
| `allowlist` | [`allowlist.policy.json`](./examples/policy/allowlist.policy.json) | [`allowlist.pass.json`](./examples/policy/allowlist.pass.json) | [`allowlist.deny.json`](./examples/policy/allowlist.deny.json) | `destination` is not in `destinations` |
| `blocklist` | [`blocklist.policy.json`](./examples/policy/blocklist.policy.json) | [`blocklist.pass.json`](./examples/policy/blocklist.pass.json) | [`blocklist.deny.json`](./examples/policy/blocklist.deny.json) | `destination` is in `destinations` |
| `asset_allowlist` | [`asset_allowlist.policy.json`](./examples/policy/asset_allowlist.policy.json) | [`asset_allowlist.pass.json`](./examples/policy/asset_allowlist.pass.json) | [`asset_allowlist.deny.json`](./examples/policy/asset_allowlist.deny.json) | `asset` is not in `assets` |
| `session_key` | [`session_key.policy.json`](./examples/policy/session_key.policy.json) | [`session_key.pass.json`](./examples/policy/session_key.pass.json) | [`session_key.deny.json`](./examples/policy/session_key.deny.json) | `sessionPublicKey` does not match or `amount` exceeds `maxSpend` |
| `timebounds` | [`timebounds.policy.json`](./examples/policy/timebounds.policy.json) | [`timebounds.pass.json`](./examples/policy/timebounds.pass.json) | [`timebounds.deny.json`](./examples/policy/timebounds.deny.json) | `timeBounds` window exceeds `maxWindowSeconds` |
| `max_operations` | [`max_operations.policy.json`](./examples/policy/max_operations.policy.json) | [`max_operations.pass.json`](./examples/policy/max_operations.pass.json) | [`max_operations.deny.json`](./examples/policy/max_operations.deny.json) | `operations` exceeds `maxOperations` |
| `fee_limit` | [`fee_limit.policy.json`](./examples/policy/fee_limit.policy.json) | [`fee_limit.pass.json`](./examples/policy/fee_limit.pass.json) | [`fee_limit.deny.json`](./examples/policy/fee_limit.deny.json) | `feeStroops` exceeds `maxFeeStroops` |
| `contract_allowlist` | [`contract_allowlist.policy.json`](./examples/policy/contract_allowlist.policy.json) | [`contract_allowlist.pass.json`](./examples/policy/contract_allowlist.pass.json) | [`contract_allowlist.deny.json`](./examples/policy/contract_allowlist.deny.json) | `contractId` is not in `contracts` |
| `contract_invocation` | [`contract_invocation.policy.json`](./examples/policy/contract_invocation.policy.json) | [`contract_invocation.pass.json`](./examples/policy/contract_invocation.pass.json) | [`contract_invocation.deny.json`](./examples/policy/contract_invocation.deny.json) | `function` is not in `allowedFunctions` |
| `usd_spend_limit` | [`usd_spend_limit.policy.json`](./examples/policy/usd_spend_limit.policy.json) | [`usd_spend_limit.pass.json`](./examples/policy/usd_spend_limit.pass.json) | [`usd_spend_limit.deny.json`](./examples/policy/usd_spend_limit.deny.json) | `usdValue` exceeds `maxPerTxUsd` (or the price is stale) |

#### Example: `spend_limit`

Policy (`docs/examples/policy/spend_limit.policy.json`):

```json
{
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    { "type": "spend_limit", "asset": "native", "maxPerTx": "50", "maxDaily": "200" }
  ]
}
```

Passing transaction (`spend_limit.pass.json`) — 10 XLM is under both limits:

```json
{ "asset": "native", "amount": "10", "dailyTotal": "10" }
```

Denied transaction (`spend_limit.deny.json`) — 75 XLM exceeds `maxPerTx`:

```json
{ "asset": "native", "amount": "75", "dailyTotal": "10" }
```

#### Example: `velocity`

Policy (`velocity.policy.json`):

```json
{
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    { "type": "velocity", "maxTransactions": 5, "windowMinutes": 60 }
  ]
}
```

Passing transaction (`velocity.pass.json`) — 2 transactions in the window:

```json
{ "transactionsInWindow": 2 }
```

Denied transaction (`velocity.deny.json`) — 6 transactions in the window:

```json
{ "transactionsInWindow": 6 }
```

#### Example: `allowlist`

Policy (`allowlist.policy.json`):

```json
{
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    {
      "type": "allowlist",
      "destinations": ["GC2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K"]
    }
  ]
}
```

Passing transaction (`allowlist.pass.json`) — destination is approved:

```json
{ "destination": "GC2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K" }
```

Denied transaction (`allowlist.deny.json`) — destination is not approved:

```json
{ "destination": "GBL7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2KGD3Y2Z5XQ7Y6F3" }
```

#### Example: `blocklist`

Policy (`blocklist.policy.json`):

```json
{
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    {
      "type": "blocklist",
      "destinations": ["GBL7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2KGD3Y2Z5XQ7Y6F3"]
    }
  ]
}
```

Passing transaction (`blocklist.pass.json`) — destination is not blocked:

```json
{ "destination": "GC2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K" }
```

Denied transaction (`blocklist.deny.json`) — destination is blocked:

```json
{ "destination": "GBL7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2KGD3Y2Z5XQ7Y6F3" }
```

#### Example: `asset_allowlist`

Policy (`asset_allowlist.policy.json`):

```json
{
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    { "type": "asset_allowlist", "assets": ["native", "USDC"] }
  ]
}
```

Passing transaction (`asset_allowlist.pass.json`) — asset is approved:

```json
{ "asset": "USDC", "amount": "10" }
```

Denied transaction (`asset_allowlist.deny.json`) — asset is not approved:

```json
{ "asset": "AQUA", "amount": "10" }
```

#### Example: `session_key`

Policy (`session_key.policy.json`):

```json
{
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    {
      "type": "session_key",
      "sessionPublicKey": "GB2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
      "maxSpend": "25",
      "expiresAt": 1893456000
    }
  ]
}
```

Passing transaction (`session_key.pass.json`) — matching key, within spend:

```json
{
  "sessionPublicKey": "GB2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "amount": "10"
}
```

Denied transaction (`session_key.deny.json`) — spend exceeds `maxSpend`:

```json
{
  "sessionPublicKey": "GB2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "amount": "40"
}
```

#### Example: `timebounds`

Policy (`timebounds.policy.json`):

```json
{
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    { "type": "timebounds", "maxWindowSeconds": 3600, "allowUnbounded": false }
  ]
}
```

Passing transaction (`timebounds.pass.json`) — 10 minute window:

```json
{ "timeBounds": { "minTime": 0, "maxTime": 600 } }
```

Denied transaction (`timebounds.deny.json`) — 2 hour window:

```json
{ "timeBounds": { "minTime": 0, "maxTime": 7200 } }
```

#### Example: `max_operations`

Policy (`max_operations.policy.json`):

```json
{
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    { "type": "max_operations", "maxOperations": 3 }
  ]
}
```

Passing transaction (`max_operations.pass.json`):

```json
{ "operations": 2 }
```

Denied transaction (`max_operations.deny.json`):

```json
{ "operations": 5 }
```

#### Example: `fee_limit`

Policy (`fee_limit.policy.json`):

```json
{
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    { "type": "fee_limit", "maxFeeStroops": 1000 }
  ]
}
```

Passing transaction (`fee_limit.pass.json`):

```json
{ "feeStroops": 100 }
```

Denied transaction (`fee_limit.deny.json`):

```json
{ "feeStroops": 5000 }
```

#### Example: `contract_allowlist`

Policy (`contract_allowlist.policy.json`):

```json
{
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    {
      "type": "contract_allowlist",
      "contracts": ["CBX2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K"]
    }
  ]
}
```

Passing transaction (`contract_allowlist.pass.json`) — contract is approved:

```json
{ "contractId": "CBX2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K" }
```

Denied transaction (`contract_allowlist.deny.json`) — contract is not approved:

```json
{ "contractId": "CD4Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K" }
```

#### Example: `contract_invocation`

Policy (`contract_invocation.policy.json`):

```json
{
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    {
      "type": "contract_invocation",
      "contractId": "CBX2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
      "allowedFunctions": ["transfer"]
    }
  ]
}
```

Passing transaction (`contract_invocation.pass.json`) — allowed function:

```json
{
  "contractId": "CBX2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "function": "transfer"
}
```

Denied transaction (`contract_invocation.deny.json`) — function not allowed:

```json
{
  "contractId": "CBX2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "function": "admin_withdraw"
}
```

#### Example: `usd_spend_limit`

Policy (`usd_spend_limit.policy.json`):

```json
{
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    {
      "type": "usd_spend_limit",
      "asset": "native",
      "maxPerTxUsd": "25.00",
      "maxDailyUsd": "100.00",
      "oracle": {
        "contractId": "CBX2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
        "assetKey": "XLM",
        "maxPriceAgeSeconds": 300
      }
    }
  ]
}
```

Passing transaction (`usd_spend_limit.pass.json`) — USD value under the limit:

```json
{ "asset": "native", "amount": "10", "usdValue": "5.00", "usdDailyTotal": "20.00" }
```

Denied transaction (`usd_spend_limit.deny.json`) — USD value over the limit:

```json
{ "asset": "native", "amount": "100", "usdValue": "50.00", "usdDailyTotal": "20.00" }
```

### Running the Examples in CI

The fixtures above are exercised by `test/policy/examples.test.ts`. The test:

1. Reads every `*.policy.json` file in `docs/examples/policy/`.
2. Loads the matching `*.pass.json` and `*.deny.json` sample transactions.
3. Evaluates each transaction against the policy with the `PolicyEngine`.
4. Asserts the pass sample is allowed and the deny sample is rejected.
5. Asserts that every `PolicyRule` type has a fixture set, so a new rule type
   cannot be added without a worked example.

Run it locally with:

```bash
npm test -- test/policy/examples.test.ts
```

Because the test runs as part of the default `npm test` suite, the examples are
validated on every CI run.

---

## 6. Evaluation Reason Codes

Every policy evaluation returns a stable, machine-readable `reasonCode` in
addition to the human-readable `reason`. SDK consumers should branch on
`reasonCode` only — the `reason` string is informational and may change.

```typescript
export type PolicyEvaluationReasonCode =
  | "POLICY_ALLOWED"
  | "POLICY_DENIED"
  | "RULE_SPEND_LIMIT_EXCEEDED"
  | "RULE_USD_SPEND_LIMIT_EXCEEDED"
  | "RULE_ORACLE_PRICE_STALE"
  | "RULE_VELOCITY_EXCEEDED"
  | "RULE_DESTINATION_NOT_ALLOWED"
  | "RULE_DESTINATION_BLOCKED"
  | "RULE_ASSET_NOT_ALLOWED"
  | "RULE_SESSION_KEY_INVALID"
  | "RULE_SESSION_KEY_EXPIRED"
  | "RULE_SESSION_KEY_SPEND_EXCEEDED"
  | "RULE_TIMEBOUNDS_EXCEEDED"
  | "RULE_MAX_OPERATIONS_EXCEEDED"
  | "RULE_FEE_LIMIT_EXCEEDED"
  | "RULE_CONTRACT_NOT_ALLOWED"
  | "RULE_CONTRACT_FUNCTION_NOT_ALLOWED"
  | "RULE_INVALID_INPUT";

export interface PolicyEvaluationResult {
  allowed: boolean;
  reasonCode: PolicyEvaluationReasonCode;
  reason: string;
  ruleType?: PolicyRule["type"];
  ruleIndex?: number;
}
```

### Semantics

| `reasonCode` | `allowed` | Meaning |
| --- | --- | --- |
| `POLICY_ALLOWED` | `true` | Every rule passed. |
| `POLICY_DENIED` | `false` | Generic denial not attributable to a specific rule. |
| `RULE_SPEND_LIMIT_EXCEEDED` | `false` | `amount` or `dailyTotal` exceeds the configured asset limits. |
| `RULE_USD_SPEND_LIMIT_EXCEEDED` | `false` | `usdValue` or `usdDailyTotal` exceeds the configured USD limits. |
| `RULE_ORACLE_PRICE_STALE` | `false` | Oracle price is missing or older than `maxPriceAgeSeconds` (fails closed). |
| `RULE_VELOCITY_EXCEEDED` | `false` | `transactionsInWindow` exceeds `maxTransactions`. |
| `RULE_DESTINATION_NOT_ALLOWED` | `false` | `destination` is not in an `allowlist` rule. |
| `RULE_DESTINATION_BLOCKED` | `false` | `destination` is in a `blocklist` rule. |
| `RULE_ASSET_NOT_ALLOWED` | `false` | `asset` is not in an `asset_allowlist` rule. |
| `RULE_SESSION_KEY_INVALID` | `false` | `sessionPublicKey` does not match the rule. |
| `RULE_SESSION_KEY_EXPIRED` | `false` | The session key is past `expiresAt`. |
| `RULE_SESSION_KEY_SPEND_EXCEEDED` | `false` | `amount` exceeds the session key `maxSpend`. |
| `RULE_TIMEBOUNDS_EXCEEDED` | `false` | The transaction time window exceeds `maxWindowSeconds` or is unbounded when disallowed. |
| `RULE_MAX_OPERATIONS_EXCEEDED` | `false` | `operations` exceeds `maxOperations`. |
| `RULE_FEE_LIMIT_EXCEEDED` | `false` | `feeStroops` exceeds `maxFeeStroops`. |
| `RULE_CONTRACT_NOT_ALLOWED` | `false` | `contractId` is not in a `contract_allowlist` rule. |
| `RULE_CONTRACT_FUNCTION_NOT_ALLOWED` | `false` | `function` is not in `allowedFunctions`. |
| `RULE_INVALID_INPUT` | `false` | The transaction or rule payload is malformed (e.g. non-numeric amount). |

### Failure semantics

- Reason codes are **stable**: existing codes are never renamed or removed;
  new codes may be added in future releases.
- Rules are evaluated in order and evaluation stops at the first failing rule,
  so `ruleIndex` identifies the first rule that denied the transaction.
- Invalid input fails closed with `RULE_INVALID_INPUT`; it never falls through
  to `POLICY_ALLOWED`.
- `reasonCode` is always present on a result, including when `allowed` is
  `true`.

### Example

```typescript
const result = engine.evaluate(policy, transaction);

if (!result.allowed) {
  switch (result.reasonCode) {
    case "RULE_ORACLE_PRICE_STALE":
      // Prompt the user to retry once the oracle refreshes.
      break;
    case "RULE_SPEND_LIMIT_EXCEEDED":
      // Surface the remaining daily allowance.
      break;
    default:
      // Generic denial handling.
      break;
  }
}
```

---

## 7. Policy Export and Import

Policies can be exported as a portable JSON document and imported into another
wallet or environment. Import always runs full schema validation before the
policy is persisted.

### Export payload format

```json
{
  "schemaVersion": 1,
  "exportedAt": "2026-07-16T13:40:00.000Z",
  "policy": {
    "id": "c1a2e3f4-5b6c-7d8e-9f0a-1b2c3d4e5f6a",
    "walletId": "GB2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
    "version": 3,
    "rules": [
      {
        "type": "spend_limit",
        "asset": "native",
        "maxPerTx": "100.0",
        "maxDaily": "500.0"
      }
    ],
    "createdAt": "2026-07-16T13:40:00.000Z"
  }
}
```

| Field | Type | Description |
| --- | --- | --- |
| `schemaVersion` | integer | Export document schema version. Currently `1`. |
| `exportedAt` | string (ISO 8601) | Timestamp the export was generated. |
| `policy.id` | string | Source policy id (informational; a new id is assigned on import). |
| `policy.walletId` | string | Source wallet address (informational; the import request supplies the target wallet). |
| `policy.version` | integer | Source policy version (informational). |
| `policy.rules` | `PolicyRule[]` | The rules to import. |
| `policy.createdAt` | string (ISO 8601) | Source creation timestamp (informational). |

### Import payload format

```json
{
  "schemaVersion": 1,
  "walletId": "GD3Y2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "rules": [
    {
      "type": "spend_limit",
      "asset": "native",
      "maxPerTx": "50",
      "maxDaily": "200"
    }
  ]
}
```

### Schema validation rules

The import document is validated against the `CreatePolicyRequest` schema in
[Section 2](#2-json-schema) plus the following constraints:

- `schemaVersion` is required and must be an integer equal to a supported
  version (`1`). Unknown versions are rejected.
- `walletId` is required and must match `^G[A-Z2-7]{55}$`.
- `rules` is required, must be a non-empty array, and every item must match one
  of the `PolicyRule` variants.
- Decimal string fields (`maxPerTx`, `maxDaily`, `maxPerTxUsd`, `maxDailyUsd`,
  `maxSpend`) must match `^[0-9]+(?:\.[0-9]+)?$`.
- Integer fields (`maxTransactions`, `windowMinutes`, `maxPriceAgeSeconds`,
  `maxOperations`, `maxFeeStroops`) must be integers within their documented
  minimums.
- Unknown properties on rule objects are rejected.

### Failure semantics

- Validation failures return `400 Bad Request` with an `errors` array of
  `{ path, message }` entries; nothing is persisted.
- Importing a policy for a wallet that already has one creates a new version
  rather than overwriting history.
- Import never bypasses the signing or network validation boundaries: the
  imported policy is subject to the same evaluation rules as a policy created
  via `POST /policy`.

### Example

```typescript
const exported = await client.exportPolicy(walletId);
const imported = await client.importPolicy({
  schemaVersion: exported.schemaVersion,
  walletId: targetWalletId,
  rules: exported.policy.rules,
});
```

---

## 8. Rollback to a Previously Approved Policy Version

`POST /policy/:walletId/rollback` restores the contents of a previously
approved policy version. Rollback is append-only: it creates a **new** version
whose rules match the target version, leaving the full version history intact.

### Request

```json
{
  "version": 2
}
```

### Response

```json
{
  "id": "c1a2e3f4-5b6c-7d8e-9f0a-1b2c3d4e5f6a",
  "walletId": "GB2X2Z5XQ7Y6F3T3C7F5N5YUXW2QZQXUYQ7C5W4F5A6S7D8F9G0H1J2K",
  "version": 4,
  "rolledBackFrom": 2,
  "rules": [
    {
      "type": "spend_limit",
      "asset": "native",
      "maxPerTx": "50",
      "maxDaily": "200"
    }
  ],
  "createdAt": "2026-07-16T14:00:00.000Z"
}
```

### Behavior

- `version` is required and must be a positive integer.
- The target version must exist in the wallet's version history and must have
  been approved; unapproved or rejected versions cannot be rolled back to.
- Rolling back to the currently active version is a no-op that still returns
  the current policy (no new version is created).
- Rollback does not re-run approval; it reuses the approval recorded for the
  target version.

### Failure semantics

| Status | Condition | Body |
| --- | --- | --- |
| `400 Bad Request` | `version` missing or not a positive integer | `{ "error": "Invalid version" }` |
| `404 Not Found` | Wallet has no policy, or the version does not exist | `{ "error": "Policy version not found" }` |
| `409 Conflict` | Target version exists but is not approved | `{ "error": "Policy version is not approved" }` |

### Example

```typescript
// Roll back to version 2 after a bad policy change in version 3.
const restored = await client.rollbackPolicy(walletId, 2);
console.log(restored.version, restored.rolledBackFrom); // 4, 2
```
