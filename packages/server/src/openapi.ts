export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "Lumen Server API",
    description:
      "API specification and documentation portal for @lumen/server co-signing, fee sponsorship, and policy engine services.",
    version: "0.1.0",
  },
  servers: [
    {
      url: "http://localhost:3000",
      description: "Local development server",
    },
  ],
  paths: {
    "/health": {
      get: {
        summary: "Health Check",
        description:
          "Public, minimal liveness probe. Returns only the overall status and never exposes " +
          "hostnames, dependency versions, or error details. Use GET /health/details for the " +
          "authenticated detailed view.",
        security: [],
        responses: {
          "200": {
            description: "Server is healthy",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    status: { type: "string", example: "ok" },
                  },
                  required: ["status"],
                },
              },
            },
          },
        },
      },
    },
    "/health/details": {
      get: {
        summary: "Detailed Health Check",
        description:
          "Returns per-dependency health information (database, Horizon, Redis, etc.). " +
          "Requires admin authentication; non-admin callers receive 403. " +
          "The public /health endpoint intentionally omits this information.",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": {
            description: "Detailed dependency health",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    status: { type: "string", example: "ok" },
                    dependencies: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          name: { type: "string", example: "database" },
                          status: {
                            type: "string",
                            enum: ["ok", "degraded", "down"],
                            example: "ok",
                          },
                          latencyMs: { type: "integer", example: 3 },
                          error: {
                            type: "string",
                            nullable: true,
                            description: "Error message when the dependency is not healthy.",
                          },
                        },
                        required: ["name", "status"],
                      },
                    },
                    uptimeSeconds: { type: "integer", example: 3600 },
                    version: { type: "string", example: "0.1.0" },
                  },
                  required: ["status", "dependencies"],
                },
              },
            },
          },
          "401": { description: "Missing or invalid tenant API key" },
          "403": { description: "Caller is not an admin" },
          "429": { $ref: "#/components/responses/QuotaExceeded" },
        },
      },
    },
    "/auth/challenge": {
      get: {
        summary: "SEP-10 Challenge",
        description:
          "Generates a SEP-10 challenge transaction envelope signed by the server for the given Stellar account. " +
          "The client must sign the challenge transaction and submit it to POST /auth/token to obtain a JWT.",
        security: [],
        parameters: [
          {
            name: "account",
            in: "query",
            required: true,
            schema: { type: "string" },
            description: "Stellar public key (G...) of the account requesting authentication.",
            example: "GAD7654...",
          },
        ],
        responses: {
          "200": {
            description: "SEP-10 challenge transaction envelope",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    transaction: {
                      type: "string",
                      description: "Base64 encoded challenge transaction envelope XDR.",
                      example: "AAAAAG...",
                    },
                    network_passphrase: {
                      type: "string",
                      description: "Stellar network passphrase the challenge is valid for.",
                      example: "Test SDF Network ; September 2015",
                    },
                  },
                  required: ["transaction", "network_passphrase"],
                },
              },
            },
          },
          "400": { description: "Missing or invalid account parameter" },
        },
      },
    },
    "/auth/token": {
      post: {
        summary: "SEP-10 Token Exchange",
        description:
          "Validates the client signature on a SEP-10 challenge transaction and issues a JWT valid for 24 hours.",
        security: [],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  transaction: {
                    type: "string",
                    description: "Base64 encoded signed challenge transaction envelope XDR.",
                    example: "AAAAAG...",
                  },
                },
                required: ["transaction"],
              },
            },
          },
        },
        responses: {
          "200": {
            description: "JWT issued successfully",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    token: {
                      type: "string",
                      description: "Signed JWT valid for 24 hours.",
                      example: "eyJhbGciOi...",
                    },
                  },
                  required: ["token"],
                },
              },
            },
          },
          "400": { description: "Invalid or malformed challenge transaction" },
          "401": { description: "Challenge signature verification failed or challenge expired" },
        },
      },
    },
    "/cosign": {
      post: {
        summary: "Cosign Transaction",
        description:
          "Validates transaction operations against active policy rules and appends co-signer signature if approved.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  xdr: {
                    type: "string",
                    description: "Base64 encoded Stellar transaction envelope XDR.",
                    example: "AAAAAG...",
                  },
                  walletAddress: {
                    type: "string",
                    description: "Stellar public key address of the originating wallet.",
                    example: "GAD7654...",
                  },
                },
                required: ["xdr", "walletAddress"],
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Transaction approved and co-signed",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    signedXdr: { type: "string", example: "AAAAAG..." },
                  },
                  required: ["signedXdr"],
                },
              },
            },
          },
          "400": { description: "Invalid request validation error" },
          "401": { description: "Missing or invalid tenant API key" },
          "403": { description: "Transaction denied by policy rules" },
          "422": {
            description:
              "Soroban simulation failed or the simulated resource fee exceeds the configured policy. " +
              "The transaction is not co-signed. The response includes the simulation summary and a machine-readable reason.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    error: { type: "string", example: "Soroban simulation failed" },
                    code: {
                      type: "string",
                      enum: ["SIMULATION_FAILED", "RESOURCE_FEE_EXCEEDED"],
                      example: "SIMULATION_FAILED",
                    },
                    reason: {
                      type: "string",
                      description: "Human-readable explanation of the simulation failure.",
                      example: "HostError: Error(Contract, #1)",
                    },
                    simulation: { $ref: "#/components/schemas/SimulationSummary" },
                  },
                  required: ["error", "code", "reason"],
                },
              },
            },
          },
          "429": { $ref: "#/components/responses/QuotaExceeded" },
        },
      },
    },
    "/cosign/batch": {
      post: {
        summary: "Batch Cosign Transactions",
        description:
          "Validates and co-signs multiple transactions in a single request. Policies are evaluated atomically across all items; the response reports per-item results, including item-level policy failures.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  transactions: {
                    type: "array",
                    description: "Transactions to evaluate and co-sign.",
                    minItems: 1,
                    items: {
                      type: "object",
                      properties: {
                        xdr: {
                          type: "string",
                          description: "Base64 encoded Stellar transaction envelope XDR.",
                          example: "AAAAAG...",
                        },
                        walletAddress: {
                          type: "string",
                          description: "Stellar public key address of the originating wallet.",
                          example: "GAD7654...",
                        },
                      },
                      required: ["xdr", "walletAddress"],
                    },
                  },
                },
                required: ["transactions"],
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Batch processed; per-item results returned",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    results: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          index: {
                            type: "integer",
                            description: "Position of the item in the request array.",
                            example: 0,
                          },
                          signedXdr: {
                            type: "string",
                            description: "Co-signed XDR, present when approved.",
                            example: "AAAAAG...",
                          },
                          approved: { type: "boolean", example: true },
                          reason: {
                            type: "string",
                            description: "Human-readable explanation when not approved.",
                            example: "Transaction denied by policy rules",
                          },
                          code: {
                            type: "string",
                            description: "Machine-readable error code when not approved.",
                            example: "POLICY_DENIED",
                          },
                        },
                        required: ["index", "approved"],
                      },
                    },
                  },
                  required: ["results"],
                },
              },
            },
          },
          "400": { description: "Invalid request validation error" },
          "401": { description: "Missing or invalid tenant API key" },
          "403": { description: "Batch denied by policy or fraud rules" },
          "429": { $ref: "#/components/responses/QuotaExceeded" },
        },
      },
    },
    "/fee-bump": {
      post: {
        summary: "Wrap Fee-Bump Transaction",
        description:
          "Wraps a transaction envelope in a FeeBumpTransaction signed by the fee sponsor account. " +
          "When multiple sponsor accounts are configured, the sponsor account is selected by the " +
          "optional network and workload parameters (see the sponsor account selection rules below); " +
          "if neither is supplied the default sponsor account for the request's network is used.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  xdr: {
                    type: "string",
                    description: "Base64 encoded Stellar transaction envelope XDR to wrap.",
                    example: "AAAAAG...",
                  },
                  network: {
                    type: "string",
                    description:
                      "Optional Stellar network identifier used to select the sponsor account " +
                      "(e.g. testnet, mainnet, or a configured network name). Defaults to the " +
                      "server's configured default network.",
                    example: "testnet",
                  },
                  workload: {
                    type: "string",
                    description:
                      "Optional workload identifier used to select a dedicated sponsor account " +
                      "(e.g. payroll, dapp-session). When omitted, the network's default sponsor " +
                      "account is used.",
                    example: "payroll",
                  },
                },
                required: ["xdr"],
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Fee bump transaction wrapped successfully",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    feeBumpXdr: { type: "string", example: "AAAAAG..." },
                    sponsorAccount: {
                      type: "string",
                      description: "Stellar public key of the sponsor account that signed the fee bump.",
                      example: "GAD7654...",
                    },
                    network: { type: "string", example: "testnet" },
                    workload: { type: "string", nullable: true, example: "payroll" },
                  },
                  required: ["feeBumpXdr"],
                },
              },
            },
          },
          "400": {
            description:
              "Invalid request validation error, including an unknown network or workload " +
              "identifier that does not match any configured sponsor account",
          },
          "401": { description: "Missing or invalid tenant API key" },
          "429": { $ref: "#/components/responses/QuotaExceeded" },
          "503": {
            description:
              "No sponsor account is configured for the requested network/workload combination",
          },
        },
      },
    },
    "/fee-bump/submit": {
      post: {
        summary: "Submit Fee-Bump Transaction",
        description:
          "Wraps and immediately submits a transaction to the Stellar network using the fee sponsor account. " +
          "Sponsor account selection follows the same network/workload rules as POST /fee-bump.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  xdr: {
                    type: "string",
                    description: "Base64 encoded Stellar transaction envelope XDR.",
                    example: "AAAAAG...",
                  },
                  network: {
                    type: "string",
                    description:
                      "Optional Stellar network identifier used to select the sponsor account. " +
                      "Defaults to the server's configured default network.",
                    example: "testnet",
                  },
                  workload: {
                    type: "string",
                    description:
                      "Optional workload identifier used to select a dedicated sponsor account.",
                    example: "payroll",
                  },
                },
                required: ["xdr"],
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Transaction submitted successfully",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    hash: { type: "string", example: "7f3b..." },
                    successful: { type: "boolean", example: true },
                    sponsorAccount: {
                      type: "string",
                      description: "Stellar public key of the sponsor account that signed the fee bump.",
                      example: "GAD7654...",
                    },
                  },
                },
              },
            },
          },
          "400": {
            description:
              "Invalid request validation error, including an unknown network or workload identifier",
          },
          "401": { description: "Missing or invalid tenant API key" },
          "429": { $ref: "#/components/responses/QuotaExceeded" },
          "503": {
            description:
              "No sponsor account is configured for the requested network/workload combination",
          },
        },
      },
    },
    "/sponsor/accounts": {
      get: {
        summary: "List Sponsor Accounts",
        description:
          "Lists the sponsor accounts configured on this server, grouped by network and workload. " +
          "Each entry reports the sponsor account public key, the network it operates on, the " +
          "optional workload it is dedicated to, and whether it is the default account for its " +
          "network. Requires admin RBAC; non-admin callers receive 403. " +
          "Failure semantics: if no sponsor accounts are configured the endpoint returns an empty " +
          "list with 200; if the sponsor configuration is invalid the endpoint returns 500.",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "network",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "Restrict the listing to sponsor accounts configured for this network.",
            example: "testnet",
          },
          {
            name: "workload",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "Restrict the listing to sponsor accounts dedicated to this workload.",
            example: "payroll",
          },
        ],
        responses: {
          "200": {
            description: "Configured sponsor accounts",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    accounts: {
                      type: "array",
                      items: { $ref: "#/components/schemas/SponsorAccount" },
                    },
                    count: { type: "integer", example: 2 },
                  },
                  required: ["accounts", "count"],
                },
              },
            },
          },
          "400": { description: "Invalid query parameter" },
          "401": { description: "Missing or invalid tenant API key" },
          "403": { description: "Caller is not an admin" },
          "429": { $ref: "#/components/responses/QuotaExceeded" },
          "500": { description: "Sponsor account configuration is invalid" },
        },
      },
    },
    "/sponsor/reserves/exposure": {
      get: {
        summary: "Sponsor Reserve Exposure Report by Wallet",
        description:
          "Reports the reserve exposure of the fee sponsor account broken down by sponsored wallet. " +
          "For each wallet the report includes the number of sponsored ledger entries (subentries), " +
          "the reserve amount those entries lock up on the sponsor account, and the share of the " +
          "sponsor's total exposure. Exposure is computed from the sponsor account's sponsorship " +
          "relationships as observed on the configured Stellar network. " +
          "Requires admin RBAC; non-admin callers receive 403. " +
          "Results are ordered by exposure descending, then by wallet address ascending, and can be " +
          "paginated with limit and offset. " +
          "When multiple sponsor accounts are configured, the report is scoped to the account " +
          "selected by the network and workload parameters; if neither is supplied the default " +
          "sponsor account for the server's default network is used. " +
          "Failure semantics: if the sponsor account is not configured the endpoint returns 503; " +
          "if Horizon is unreachable or returns an error the endpoint returns 502 and no partial " +
          "report is returned.",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "limit",
            in: "query",
            required: false,
            schema: { type: "integer", minimum: 1, maximum: 200, default: 50 },
            description: "Maximum number of wallet exposure entries to return.",
          },
          {
            name: "offset",
            in: "query",
            required: false,
            schema: { type: "integer", minimum: 0, default: 0 },
            description: "Number of wallet exposure entries to skip for pagination.",
          },
          {
            name: "wallet",
            in: "query",
            required: false,
            schema: { type: "string" },
            description:
              "Restrict the report to a single sponsored wallet address. Must be a valid Stellar public key (G...).",
            example: "GAD7654...",
          },
          {
            name: "minExposure",
            in: "query",
            required: false,
            schema: { type: "string", pattern: "^\\d+(\\.\\d+)?$" },
            description:
              "Only include wallets whose total reserve exposure is greater than or equal to this " +
              "amount, expressed as a decimal string in the native asset (XLM).",
            example: "1.5",
          },
          {
            name: "network",
            in: "query",
            required: false,
            schema: { type: "string" },
            description:
              "Select the sponsor account configured for this network. Defaults to the server's " +
              "configured default network.",
            example: "testnet",
          },
          {
            name: "workload",
            in: "query",
            required: false,
            schema: { type: "string" },
            description:
              "Select the sponsor account dedicated to this workload. When omitted, the network's " +
              "default sponsor account is used.",
            example: "payroll",
          },
        ],
        responses: {
          "200": {
            description: "Sponsor reserve exposure report",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/SponsorReserveExposureReport" },
              },
            },
          },
          "400": {
            description:
              "Invalid query parameter (malformed wallet address, non-numeric minExposure, " +
              "out-of-range pagination values, or an unknown network/workload identifier)",
          },
          "401": { description: "Missing or invalid tenant API key" },
          "403": { description: "Caller is not an admin" },
          "429": { $ref: "#/components/responses/QuotaExceeded" },
          "502": {
            description:
              "Upstream Stellar network (Horizon) request failed; no partial report is returned",
          },
          "503": {
            description:
              "Sponsor account is not configured on this server, or no sponsor account is " +
              "configured for the requested network/workload combination",
          },
        },
      },
    },
    "/sponsor/reconcile": {
      post: {
        summary: "Reconcile Sponsor Balances Against Internal Records",
        description:
          "Reconciles the on-chain balance of a sponsor account against the internal sponsorship " +
          "ledger (recorded top-ups, withdrawals, and reserve exposure). The response reports the " +
          "on-chain balance, the internally recorded balance, the signed difference, and a list of " +
          "discrepancies with per-entry explanations. " +
          "Requires admin RBAC; non-admin callers receive 403. " +
          "The reconciliation is read-only: it never mutates the internal ledger or submits " +
          "transactions. " +
          "When multiple sponsor accounts are configured, the reconciliation is scoped to the " +
          "account selected by the network and workload parameters; if neither is supplied the " +
          "default sponsor account for the server's default network is used. " +
          "Failure semantics: if the sponsor account is not configured the endpoint returns 503; " +
          "if Horizon is unreachable or returns an error the endpoint returns 502 and no partial " +
          "result is returned; if the internal ledger cannot be read the endpoint returns 500.",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  network: {
                    type: "string",
                    description:
                      "Select the sponsor account configured for this network. Defaults to the " +
                      "server's configured default network.",
                    example: "testnet",
                  },
                  workload: {
                    type: "string",
                    description:
                      "Select the sponsor account dedicated to this workload. When omitted, the " +
                      "network's default sponsor account is used.",
                    example: "payroll",
                  },
                  tolerance: {
                    type: "string",
                    pattern: "^\\d+(\\.\\d+)?$",
                    description:
                      "Absolute tolerance, expressed as a decimal string in the native asset (XLM). " +
                      "Differences whose absolute value is less than or equal to the tolerance are " +
                      "reported as reconciled. Defaults to 0 (exact match required).",
                    example: "0.0000001",
                  },
                },
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Reconciliation report",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/SponsorReconciliationReport" },
              },
            },
          },
          "400": {
            description:
              "Invalid request body (malformed tolerance, unknown network or workload identifier)",
          },
          "401": { description: "Missing or invalid tenant API key" },
          "403": { description: "Caller is not an admin" },
          "429": { $ref: "#/components/responses/QuotaExceeded" },
          "500": { description: "Internal sponsorship ledger could not be read" },
          "502": {
            description:
              "Upstream Stellar network (Horizon) request failed; no partial report is returned",
          },
          "503": {
            description:
              "Sponsor account is not configured on this server, or no sponsor account is " +
              "configured for the requested network/workload combination",
          },
        },
      },
    },
    "/sponsor/top-up": {
      post: {
        summary: "Sponsor Account Top-Up",
        description:
          "Records and submits a top-up transfer into a sponsor account. The request is idempotent: " +
          "supplying an idempotencyKey guarantees that retries of the same request return the " +
          "original result instead of creating a second transfer. " +
          "Duplicate transfer detection additionally rejects a top-up whose transaction hash or " +
          "source/destination/amount combination matches an already-recorded top-up, even when a " +
          "different idempotency key is supplied. " +
          "Requires admin RBAC; non-admin callers receive 403. " +
          "When multiple sponsor accounts are configured, the top-up targets the account selected " +
          "by the network and workload parameters; if neither is supplied the default sponsor " +
          "account for the server's default network is used. " +
          "Failure semantics: a replayed idempotency key with an identical payload returns 200 with " +
          "the original result and idempotentReplay=true; a replayed idempotency key with a " +
          "different payload returns 409; a duplicate transfer detected by hash or " +
          "source/destination/amount matching returns 409 with code DUPLICATE_TRANSFER and the " +
          "existing transfer reference; an unknown network/workload returns 400; an unconfigured " +
          "sponsor account returns 503; a Horizon failure returns 502.",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  idempotencyKey: {
                    type: "string",
                    minLength: 1,
                    maxLength: 128,
                    description:
                      "Client-supplied idempotency key. Retries with the same key and an identical " +
                      "payload return the original result; retries with the same key and a different " +
                      "payload are rejected with 409.",
                    example: "topup-2024-06-01-0001",
                  },
                  amount: {
                    type: "string",
                    pattern: "^\\d+(\\.\\d+)?$",
                    description:
                      "Top-up amount as a decimal string in the native asset (XLM). Must be greater than zero.",
                    example: "100.0",
                  },
                  sourceAccount: {
                    type: "string",
                    description:
                      "Stellar public key (G...) of the account funding the top-up.",
                    example: "GAD7654...",
                  },
                  transactionHash: {
                    type: "string",
                    description:
                      "Optional Stellar transaction hash of an already-submitted top-up transfer. " +
                      "When supplied, duplicate detection rejects a hash that has already been recorded.",
                    example: "7f3b...",
                  },
                  network: {
                    type: "string",
                    description:
                      "Select the sponsor account configured for this network. Defaults to the " +
                      "server's configured default network.",
                    example: "testnet",
                  },
                  workload: {
                    type: "string",
                    description:
                      "Select the sponsor account dedicated to this workload. When omitted, the " +
                      "network's default sponsor account is used.",
                    example: "payroll",
                  },
                },
                required: ["idempotencyKey", "amount", "sourceAccount"],
              },
            },
          },
        },
        responses: {
          "200": {
            description:
              "Top-up recorded (or replayed from a previous identical request when idempotentReplay is true)",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/SponsorTopUpResult" },
              },
            },
          },
          "201": {
            description: "Top-up recorded and submitted",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/SponsorTopUpResult" },
              },
            },
          },
          "400": {
            description:
              "Invalid request body (missing idempotencyKey, non-positive or malformed amount, " +
              "malformed source account, or unknown network/workload identifier)",
          },
          "401": { description: "Missing or invalid tenant API key" },
          "403": { description: "Caller is not an admin" },
          "409": {
            description:
              "Idempotency conflict or duplicate transfer. code is IDEMPOTENCY_KEY_REUSED when the " +
              "same idempotencyKey was previously used with a different payload, or " +
              "DUPLICATE_TRANSFER when the transfer matches an already-recorded top-up.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    error: { type: "string", example: "Duplicate transfer detected" },
                    code: {
                      type: "string",
                      enum: ["IDEMPOTENCY_KEY_REUSED", "DUPLICATE_TRANSFER"],
                      example: "DUPLICATE_TRANSFER",
                    },
                    reason: {
                      type: "string",
                      description: "Human-readable explanation of the conflict.",
                    },
                    existingTransferId: {
                      type: "string",
                      description:
                        "Identifier of the previously recorded transfer that caused the conflict, " +
                        "when available.",
                      example: "topup-2024-06-01-0001",
                    },
                  },
                  required: ["error", "code", "reason"],
                },
              },
            },
          },
          "429": { $ref: "#/components/responses/QuotaExceeded" },
          "502": {
            description:
              "Upstream Stellar network (Horizon) request failed; the top-up is not recorded",
          },
          "503": {
            description:
              "Sponsor account is not configured on this server, or no sponsor account is " +
              "configured for the requested network/workload combination",
          },
        },
      },
    },
    "/sponsor/withdrawals": {
      post: {
        summary: "Request Sponsor Withdrawal",
        description:
          "Requests a withdrawal from a sponsor account. Withdrawals are subject to approval " +
          "thresholds: withdrawals at or below the configured auto-approval threshold are approved " +
          "immediately, while withdrawals above it require the configured number of distinct " +
          "approver signatures before they can be executed. Every request, approval, rejection, " +
          "and execution writes an immutable audit record. " +
          "Requires admin RBAC; non-admin callers receive 403. " +
          "When multiple sponsor accounts are configured, the withdrawal targets the account " +
          "selected by the network and workload parameters; if neither is supplied the default " +
          "sponsor account for the server's default network is used. " +
          "Failure semantics: an amount that exceeds the sponsor account's available balance " +
          "returns 422; an unknown network/workload returns 400; an unconfigured sponsor account " +
          "returns 503; a Horizon failure returns 502.",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  idempotencyKey: {
                    type: "string",
                    minLength: 1,
                    maxLength: 128,
                    description:
                      "Client-supplied idempotency key. Retries with the same key and an identical " +
                      "payload return the original withdrawal request.",
                    example: "withdraw-2024-06-01-0001",
                  },
                  amount: {
                    type: "string",
                    pattern: "^\\d+(\\.\\d+)?$",
                    description:
                      "Withdrawal amount as a decimal string in the native asset (XLM). Must be greater than zero.",
                    example: "250.0",
                  },
                  destinationAccount: {
                    type: "string",
                    description:
                      "Stellar public key (G...) of the account receiving the withdrawal.",
                    example: "GCB2...",
                  },
                  reason: {
                    type: "string",
                    maxLength: 512,
                    description: "Operator-supplied justification recorded in the audit trail.",
                    example: "Quarterly treasury sweep",
                  },
                  network: {
                    type: "string",
                    description:
                      "Select the sponsor account configured for this network. Defaults to the " +
                      "server's configured default network.",
                    example: "testnet",
                  },
                  workload: {
                    type: "string",
                    description:
                      "Select the sponsor account dedicated to this workload. When omitted, the " +
                      "network's default sponsor account is used.",
                    example: "payroll",
                  },
                },
                required: ["idempotencyKey", "amount", "destinationAccount"],
              },
            },
          },
        },
        responses: {
          "201": {
            description:
              "Withdrawal request created. status is APPROVED when the amount is at or below the " +
              "auto-approval threshold, otherwise PENDING_APPROVAL.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/SponsorWithdrawal" },
              },
            },
          },
          "200": {
            description:
              "Replayed withdrawal request (identical idempotency key and payload); the original " +
              "withdrawal is returned with idempotentReplay=true.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/SponsorWithdrawal" },
              },
            },
          },
          "400": {
            description:
              "Invalid request body (missing idempotencyKey, non-positive or malformed amount, " +
              "malformed destination account, or unknown network/workload identifier)",
          },
          "401": { description: "Missing or invalid tenant API key" },
          "403": { description: "Caller is not an admin" },
          "409": {
            description:
              "Idempotency conflict: the idempotencyKey was previously used with a different payload",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    error: { type: "string", example: "Idempotency key reused with a different payload" },
                    code: { type: "string", enum: ["IDEMPOTENCY_KEY_REUSED"] },
                    reason: { type: "string" },
                  },
                  required: ["error", "code", "reason"],
                },
              },
            },
          },
          "422": {
            description:
              "Withdrawal amount exceeds the sponsor account's available balance or violates " +
              "configured withdrawal limits",
          },
          "429": { $ref: "#/components/responses/QuotaExceeded" },
          "502": {
            description:
              "Upstream Stellar network (Horizon) request failed; the withdrawal is not recorded",
          },
          "503": {
            description:
              "Sponsor account is not configured on this server, or no sponsor account is " +
              "configured for the requested network/workload combination",
          },
        },
      },
      get: {
        summary: "List Sponsor Withdrawals",
        description:
          "Lists sponsor withdrawal requests with their current status and approval progress. " +
          "Requires admin RBAC; non-admin callers receive 403. Results are ordered newest first " +
          "and can be paginated with limit and offset.",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "limit",
            in: "query",
            required: false,
            schema: { type: "integer", minimum: 1, maximum: 200, default: 50 },
            description: "Maximum number of withdrawal entries to return.",
          },
          {
            name: "offset",
            in: "query",
            required: false,
            schema: { type: "integer", minimum: 0, default: 0 },
            description: "Number of withdrawal entries to skip for pagination.",
          },
          {
            name: "status",
            in: "query",
            required: false,
            schema: {
              type: "string",
              enum: ["PENDING_APPROVAL", "APPROVED", "REJECTED", "EXECUTED", "FAILED"],
            },
            description