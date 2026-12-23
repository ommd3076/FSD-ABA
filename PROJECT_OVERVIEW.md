# RuleCanvas — Technical Product & System Reference (`FSD-ABA`)

## 1. Overview & Purpose

**RuleCanvas** is a minimal, full-stack **deterministic decision rule engine and policy governance prototype** built in pure **JavaScript (Node.js, Express 4, MongoDB/Mongoose, CommonJS)** with a single-file, zero-build HTML/SVG frontend (`public/index.html`).

The system lets users author, validate, version, simulate, evaluate, and audit rule graphs (decision flows) without hardcoding business logic into scattered `if/else` statements. It consolidates all **12 BISFS508 Full Stack Development Laboratory experiments** into one cohesive application and draws its domain model and rule-engine concepts from [`ommd3076/rulecanvas`](https://github.com/ommd3076/rulecanvas).

### Core Capabilities Implemented
- **Editable Policy Graphs**: Typed input schemas (`number`, `boolean`, `enum`, `string`), graph nodes (`start`, `condition`, `logic_group`, `outcome`), and directed branch edges (`next`, `true`, `false`) persisted in MongoDB.
- **4-Point Static Safety Checker**: `O(V + E)` pre-publish compiler catching unreachable rules (BFS), infinite loops (3-color DFS), missing branches/invalid fields, and strict numeric threshold equality gaps.
- **Immutable Version Publishing & SHA-256 Fingerprinting**: Freezes valid drafts into read-only `PolicyVersion` snapshots with a canonical, coordinate-independent SHA-256 hash.
- **Deterministic Runtime Evaluator**: Rejects wrong runtime types (no silent coercion), traverses edges from `start` to a terminal `outcome`, and emits an ordered step-by-step execution `trace[]`.
- **Shadow-Mode Drift Simulator**: Replays historical MongoDB `EvaluationRun` payloads across two snapshots (e.g., `Published v1` vs `Current Draft`) to compute flip counts, flip rate percentage, transition matrix, and the exact first divergence step.
- **Escalation Review Queue**: Outcomes flagged `requiresReview: true` (or `decisionStatus: 'ESCALATED'`) are recorded with `reviewStatus: 'PENDING'` for `admin` adjudication (`APPROVED` / `REJECTED`).
- **Dual Authentication & RBAC**: Supports both stateful server-side sessions (`express-session` + Passport.js `LocalStrategy` + `bcrypt`) and stateless Bearer JWT (`jsonwebtoken`), with role-based authorization (`admin`, `user`).
- **Lightweight Browser Workbench**: A single offline-capable `public/index.html` with dynamic inline SVG graph rendering, execution path highlighting, typed test form generation, Drift Lab trace diffing, audit queue actions, JSON CRUD editor, and live middleware lab checks.

---

## 2. Technology Stack & Runtime Requirements

| Layer | Technology / Package | Version (`package.json`) | Purpose |
| :--- | :--- | :--- | :--- |
| Runtime | Node.js (CommonJS) | v24.18.1 (tested) | Server runtime & built-in `crypto`, `node:test`, `node:assert` |
| Web Framework | `express` | `^4.21.2` | Routing, middleware pipeline, JSON parsing, static serving |
| Database / ODM | MongoDB + `mongoose` | `^9.12.2` | Persistent document storage & schema modeling |
| Rate Limiting | `express-rate-limit` | `^7.5.0` | Request throttling with standard `RateLimit` headers |
| Input Validation | `express-validator` | `^7.2.1` | Declarative body validation middleware chains |
| Password Hashing | `bcrypt` | `^6.0.0` | One-way password hashing (cost factor `10`) |
| Auth Strategy | `passport` + `passport-local` | `^0.7.0` / `^1.0.0` | Username/password verification & session serialization |
| Sessions | `express-session` | `^1.19.0` | Stateful server-side sessions with `connect.sid` cookie |
| Tokens | `jsonwebtoken` | `^9.0.2` | Stateless HS256 JWT signing & Bearer verification |
| Frontend | Vanilla HTML5 + CSS3 + JS + SVG | Built-in | Single-file workbench (`public/index.html`), zero build/CDN |
| Testing | `node --test` | Built-in | Unit tests for compiler, evaluator, hash, and drift engine |

### Environment Variables (All Optional)

| Variable | Default Value | Purpose |
| :--- | :--- | :--- |
| `PORT` | `3000` | HTTP port bound by Express |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/RuleCanvasDB` | MongoDB connection string |
| `SESSION_SECRET` | `rulecanvas-dev-session-secret-change-me` | Signing key for `express-session` cookie |
| `JWT_SECRET` | `rulecanvas-dev-jwt-secret-change-me` | Signing/verification key for HS256 JWTs |

---

## 3. System Architecture

### Request & Middleware Pipeline

```mermaid
flowchart TD
    Client["Browser (public/index.html) or Postman / API Client"]
    Static["express.static('public')"]
    Parse["express.json (1mb) + express.urlencoded + logger"]
    Session["express-session (httpOnly, sameSite: lax, 1h TTL)"]
    Passport["passport.initialize() + passport.session()"]
    ApiLimit["/api -> apiLimiter (120 req/min)"]
    Router["routes/index.js (Hierarchical Modular Router)"]

    Client --> Parse --> Static --> Session --> Passport --> ApiLimit --> Router
    Router --> Auth["/api/auth/* (register, login, me, logout, token, token-check)"]
    Router --> Pol["/api/policies/* (CRUD, compile, publish, versions, test, drift)"]
    Router --> Eval["/api/evaluate/:slug (evaluateLimiter 30/min + verifyJwt)"]
    Router --> Runs["/api/runs/* (GET list + PUT /:id/review admin only)"]
    Router --> Health["/api/health, /rate-test (5/min), /error-test (500)"]

    Auth & Pol & Eval & Runs & Health --> Err["notFoundHandler (404) + errorHandler (400/409/500)"]
    Pol & Eval & Runs & Auth --> DB[("MongoDB: RuleCanvasDB")]
```

### Policy Lifecycle & Decision Flow

```mermaid
flowchart LR
    Draft["Editable Draft Policy (policies)"] --> Compile["4-Point Safety Checker (engine/compiler.js)"]
    Compile -->|FAIL| Reject["422 Blocked from Publish"]
    Compile -->|PASS / WARN| Publish["Publish (admin only) -> SHA-256 Hash"]
    Publish --> Version["Immutable PolicyVersion (policyversions)"]
    Version --> EvalAPI["POST /api/evaluate/:slug (Bearer JWT)"]
    EvalAPI --> Strict["Strict Type Check (engine/evaluator.js)"]
    Strict --> Trace["Ordered Trace + Outcome"]
    Trace --> Receipt["Saved EvaluationRun (evaluationruns)"]
    Receipt -->|requiresReview = true| Queue["PENDING -> Admin Approve / Reject"]
    Receipt --> Drift["Drift Simulator (engine/drift.js)"]
    Draft --> Drift
    Version --> Drift
```

### Dual Authentication Architecture
1. **Stateful Session (Exp 9 & Exp 11)**: `POST /api/auth/login` runs Passport `LocalStrategy` (`bcrypt.compare`), calls `req.session.regenerate()` to mitigate session fixation, saves `user.id` in the session store, sets an `httpOnly` `connect.sid` cookie, and initializes `req.session.visits = 1`. Subsequent calls to `GET /api/auth/me` increment `visits`. `POST /api/auth/logout` destroys the session and clears `connect.sid`.
2. **Stateless JWT (Exp 12)**: Login also returns an HS256 JWT (`{ sub, username, role }`, `expiresIn: '2h'`). Clients can also mint a fresh token via `POST /api/auth/token`. `POST /api/evaluate/:slug` and `GET /api/auth/token-check` strictly require `Authorization: Bearer <token>` and ignore session cookies.
3. **Combined RBAC Guard (`requireAuth` + `authorize`)**: Admin routes (`POST/PUT/DELETE /api/policies`, `POST /publish`, `PUT /api/runs/:id/review`) accept *either* an active session cookie or a valid Bearer JWT, then enforce `req.actor.role === 'admin'` (returning `403` otherwise).

---

## 4. Complete File-by-File Inventory

Total source code (excluding `node_modules/`, `package-lock.json`, `README.md`, and docs): **3,357 lines** (**3,045 non-empty**).

| File Path | Lines | Layer | Contents & Key Symbols |
| :--- | ---: | :--- | :--- |
| `package.json` | 22 | Config | Project metadata, `npm start`, `npm run seed`, `npm test`, and 9 runtime dependencies. |
| `.gitignore` | 11 | Config | Ignores `node_modules/`, `.env*`, `*.log`, `.DS_Store`, `Thumbs.db`. |
| `app.js` | 66 | Entry | Creates Express app, mounts body parsers, `logger`, `public/` static files, `express-session`, Passport, `/api` (`apiLimiter`), 404/error handlers; exports `app`; connects DB + runs `seedIfEmpty()` when executed directly. |
| `seed.js` | 357 | Seed | Idempotent bootstrap script & exported `seedIfEmpty()`. Seeds `admin` & `student` users (bcrypt hashed), `treasury-aml-wire` (`v1` + stricter draft + 12 runs), and `freight-parametric-claim` (`v1` + stricter draft + 6 runs). |
| `config/db.js` | 12 | Config | Exports `connectDB()` and `MONGO_URI` (`mongodb://127.0.0.1:27017/RuleCanvasDB`). Short-circuits if already connected (`readyState === 1`). |
| `config/passport.js` | 40 | Auth | Exports `configurePassport(passport)`. Registers `LocalStrategy` (lowercased/trimmed username lookup + `bcrypt.compare`), `serializeUser` (stores `user.id`), and `deserializeUser` (excludes `password`). |
| `models/User.js` | 36 | Model | Mongoose `User` schema (`username`, `password`, `role: 'admin' \| 'user'`). Instance method `toSafeObject()` strips password hash. |
| `models/Policy.js` | 54 | Model | Mongoose `Policy` schema with nested sub-schemas (`fieldSchema`, `nodeSchema`, `edgeSchema`), `activeVersion`, `activeHash`, `lastCompileReport`, timestamps. |
| `models/PolicyVersion.js` | 24 | Model | Immutable published snapshot schema with unique compound index `{ policyId: 1, versionNumber: 1 }`. Stores `sha256Hash`, `fields`, `nodes`, `edges`, `compilerReport`, `notes`, `publishedBy`, `publishedAt`. |
| `models/EvaluationRun.js` | 43 | Model | Audit receipt schema storing `policyId`, `slug`, `policyVersion`, `policyHash`, `mode`, `inputPayload`, `outcome`, `decisionStatus`, `summary`, `trace[]`, `reviewStatus`, `reviewNote`, `reviewedBy`, `reviewedAt`, `evaluatedBy`. |
| `middleware/logger.js` | 7 | Middleware | Logs `[LOG] <METHOD> <URL>` for every incoming request. |
| `middleware/rateLimiter.js` | 30 | Middleware | Exports `apiLimiter` (120/min), `evaluateLimiter` (30/min), and `demoLimiter` (5/min for Exp 3 `429` tests). Uses `standardHeaders: true, legacyHeaders: false`. |
| `middleware/errorHandler.js` | 34 | Middleware | Exports `notFoundHandler` (`404` JSON) and 4-argument `errorHandler` handling `SyntaxError` invalid JSON (`400`), MongoDB duplicate key `11000` (`409`), custom `err.statusCode` / `err.validationErrors`, and fallback `500`. |
| `middleware/validator.js` | 65 | Middleware | `express-validator` chains + `handleValidation`: `registerValidation`, `loginValidation`, `policyCreateValidation`, `policyUpdateValidation`, `evaluateValidation`, `reviewValidation`. |
| `middleware/jwtAuth.js` | 35 | Middleware | Exports `signToken(user)`, `verifyJwt`, `JWT_SECRET`. Strictly parses `Authorization: Bearer <token>`; returns `401` if missing, `403` if invalid/expired. |
| `middleware/authorize.js` | 51 | Middleware | Exports `requireAuth` (sets `req.actor` from Passport session or Bearer JWT) and `authorize(...allowedRoles)` (returns `401` unauthenticated, `403` wrong role). |
| `engine/compiler.js` | 291 | Engine | Pure JS `compilePolicyGraph(policy)` running the 4-point static safety checker (BFS dead-rule, 3-color DFS loop, missing-path/field guard, numeric threshold gap detector). Returns `{ valid, summary, checks, offendingNodeIds, compiledAt }`. |
| `engine/evaluator.js` | 233 | Engine | Pure JS `canonicalStringify`, `computePolicyHash` (SHA-256 ignoring `x,y`), `validateInputPayload` (strict runtime type check), and `evaluatePolicyGraph(snapshot, inputPayload)` with step-by-step `trace[]`. |
| `engine/drift.js` | 109 | Engine | Pure JS `simulatePolicyDrift(baseline, candidate, historicalRuns)` computing `totalReplayed`, `unchangedCount`, `flippedCount`, `errorCount`, `flipRatePercent`, sorted `transitionMatrix`, and per-case `firstDivergence`. |
| `controllers/authController.js` | 108 | Controller | Implements `register`, `login`, `me`, `logout`, `mintToken`, `tokenCheck`. |
| `controllers/policyController.js` | 306 | Controller | Implements `listPolicies`, `getPolicy`, `createPolicy`, `updatePolicy`, `deletePolicy`, `compilePolicy`, `publishPolicy`, `listVersions`, `testDraft`, `simulateDrift`. |
| `controllers/evaluateController.js` | 101 | Controller | Implements `evaluatePolicy` (strict JWT live run persisted to MongoDB), `listRuns` (filterable by `slug`, `status`, `reviewStatus`, limit 100), `reviewRun` (admin approval/rejection of `PENDING` runs). |
| `routes/index.js` | 35 | Route | Mounts `/auth`, `/policies`, `/evaluate`, `/runs`, plus `/health`, `/health/rate-test`, and `/health/error-test`. |
| `routes/authRoutes.js` | 17 | Route | Maps `/register`, `/login`, `/me`, `/logout`, `/token`, `/token-check`. |
| `routes/policyRoutes.js` | 32 | Route | Route-level `[POLICIES]` logger + policy CRUD + nested `/:slug/compile`, `/publish`, `/versions`, `/test`, `/drift`. |
| `routes/evaluateRoutes.js` | 12 | Route | Maps `POST /:slug` with `[evaluateLimiter, verifyJwt, evaluateValidation, evaluatePolicy]`. |
| `routes/runRoutes.js` | 12 | Route | Maps `GET /` and `PUT /:id/review` with `[requireAuth, authorize('admin'), reviewValidation, reviewRun]`. |
| `public/index.html` | 1,069 | UI | Self-contained 5-tab HTML/CSS/JS workbench with inline SVG flow graph renderer, path highlighting, 4-point check cards, typed test form, threshold editor, Drift Lab & trace diff, Runs & Review queue, CRUD JSON editor, Auth/Lab check panel, and syllabus table. |
| `tests/engine.test.js` | 178 | Test | 7 unit tests using `node:test` and `node:assert/strict` covering all 4 compiler checks, strict types, SHA-256 coordinate independence, evaluator trace, and drift simulation. |
| `README.md` | 139 | Docs | Quick-start guide, demo credentials, BISFS508 table, folder tree, and 2-minute walkthrough. |
| `PROJECT_OVERVIEW.md` | — | Docs | This complete technical specification. |

---

## 5. Database Schema Specification (`RuleCanvasDB`)

### Collection: `users` (`models/User.js`)
| Field | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `username` | `String` | Required, unique, lowercased, trimmed |
| `password` | `String` | Required; stores bcrypt hash (`$2b$10$...`), never plaintext |
| `role` | `String` | Enum: `['admin', 'user']`, default `'user'` |
| `createdAt`, `updatedAt` | `Date` | Managed by Mongoose `timestamps: true` |

### Collection: `policies` (`models/Policy.js`)
| Field | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `name` | `String` | Required, trimmed |
| `slug` | `String` | Required, unique, lowercased, trimmed |
| `description` | `String` | Default `''` |
| `fields` | `[FieldSchema]` | `{ name, type: 'number'\|'boolean'\|'enum'\|'string', required, enumValues[], description }` (`_id: false`) |
| `nodes` | `[NodeSchema]` | `{ id, type: 'start'\|'condition'\|'logic_group'\|'outcome', label, position: { x, y }, config }` (`_id: false`) |
| `edges` | `[EdgeSchema]` | `{ id, source, target, port: 'next'\|'true'\|'false' }` (`_id: false`) |
| `activeVersion` | `Number` | Default `0` (`0` = unpublished draft) |
| `activeHash` | `String \| null` | SHA-256 hex digest of currently published version |
| `lastCompileReport` | `Mixed` | Latest 4-point safety report JSON |
| `createdAt`, `updatedAt` | `Date` | Managed by `timestamps: true` |

### Collection: `policyversions` (`models/PolicyVersion.js`)
- Unique compound index: `{ policyId: 1, versionNumber: 1 }`
- Indexed fields: `policyId`, `slug`
- Fields: `policyId` (ObjectId ref `Policy`), `slug`, `name`, `versionNumber`, `sha256Hash`, `fields[]`, `nodes[]`, `edges[]`, `compilerReport`, `notes`, `publishedBy`, `publishedAt`, `createdAt`, `updatedAt`.
- Snapshots are immutable once created (no `PUT` route exists for `PolicyVersion`).

### Collection: `evaluationruns` (`models/EvaluationRun.js`)
- Indexed fields: `policyId`, `slug`
- Fields: `policyId` (ObjectId ref `Policy`), `slug`, `policyVersion`, `policyHash`, `mode` (`'live' \| 'draft' \| 'seed'`), `inputPayload`, `outcome`, `decisionStatus` (`'APPROVED' \| 'ESCALATED' \| 'BLOCKED'`), `summary`, `trace[]` (`{ step, nodeId, nodeType, label, evaluation, portTaken, details, nextNodeId }`), `reviewStatus` (`'NOT_REQUIRED' \| 'PENDING' \| 'APPROVED' \| 'REJECTED'`), `reviewNote`, `reviewedBy`, `reviewedAt`, `evaluatedBy`, `createdAt`, `updatedAt`.

---

## 6. Rule Engine Algorithms & Exact Behavior

### 6.1 4-Point Static Safety Checker (`engine/compiler.js`)
Runs in `O(V + E)` over the policy's nodes and edges before publication. Any `FAIL` sets `valid: false` and causes `POST /api/policies/:slug/publish` to return HTTP `422`. `WARN` allows publication.

1. **Dead-Rule Detection (`dead_rule_detection`, `FAIL`)**: Requires exactly one `start` node. Executes **Breadth-First Search (BFS)** from `start` following outgoing edges. Any node absent from `visited` is reported in `offendingNodeIds`.
2. **Loop Prevention (`loop_prevention`, `FAIL`)**: Executes **3-Color Depth-First Search (DFS)** (`0` unvisited, `1` currently on active stack, `2` finished). Encountering a node with color `1` extracts every node on the stack slice from `edge.target` onward into `cycleNodeIds`.
3. **Missing-Path Guard (`missing_path_guard`, `FAIL`)**: Verifies:
   - Every edge target exists in `nodeMap`.
   - `start` has exactly one `next` edge.
   - Each `condition` and `logic_group` has exactly one `true` and one `false` edge.
   - Every referenced `field` exists in `fields[]` and every `operator` is in `['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in']`.
   - Every `logic_group` contains at least one condition.
   - Each `outcome` has `0` outgoing edges and a non-empty `outcomeCode`.
   - At least one `outcome` node exists in the graph.
4. **Numeric Threshold Gap Detector (`numeric_threshold_gap`, `WARN`)**: Collects numeric constraints across `condition` and `logic_group` nodes for fields of type `'number'`:
   - Flags exact boundary gaps where `field > X` and `field < X` exist without `>= X`, `<= X`, or `== X`.
   - Flags open middle interval gaps where `lt < gt` with no bridging inclusive constraint (when constraint count `<= 4`).

### 6.2 Canonical SHA-256 Fingerprinting (`engine/evaluator.js`)
- `canonicalStringify(value)` recursively serializes JSON with **sorted object keys** to ensure identical key ordering regardless of insertion order.
- `computePolicyHash({ slug, fields, nodes, edges })` strips visual coordinates (`position.x`, `position.y`), sorts `fields` by `name`, `nodes` by `id`, and `edges` by `source:port:target`, then computes a 64-character lowercase hex **SHA-256** digest via Node's built-in `crypto.createHash('sha256')`.
- Moving a node on the canvas produces the exact same SHA-256 hash; altering any field, operator, threshold, label, or edge produces a different hash.

### 6.3 Strict Input Validation & Traversal (`engine/evaluator.js`)
- `validateInputPayload(fields, inputPayload)` enforces exact JavaScript runtime types:
  - `number`: `typeof val === 'number' && Number.isFinite(val)` (rejects `"50000"`, `NaN`, `Infinity`).
  - `boolean`: `typeof val === 'boolean'` (rejects `"true"`, `1`).
  - `enum`: `typeof val === 'string' && field.enumValues.includes(val)`.
  - `string`: `typeof val === 'string'`.
  - Missing values (`undefined`, `null`, `''`) fail only if `field.required` is true.
- Validation failures throw an error with `statusCode: 400`, `code: 'INPUT_VALIDATION_ERROR'`, and `validationErrors[]`.
- Traversal starts at `start`, tracks `visited` to guard against uncompiled cycles at runtime, supports operators `eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `in`, evaluates `logic_group` via `AND` (`every`) or `OR` (`some`), and stops at `outcome`.
- `requiresReview` defaults to `decisionStatus === 'ESCALATED'` unless explicitly specified in `node.config.requiresReview`.

### 6.4 Shadow-Mode Drift Simulator (`engine/drift.js`)
- Accepts `(baselineSnapshot, candidateSnapshot, historicalRuns)`.
- Re-evaluates every run's `inputPayload` against both snapshots inside isolated `try/catch` blocks so a validation/runtime error in one version is captured as `ERROR` rather than aborting the batch.
- Counts `unchangedCount`, `flippedCount`, `errorCount`, calculates `flipRatePercent` to 1 decimal place, builds a descending-sorted `transitionMatrix` (`{ from, to, count }`), and finds `firstDivergence` — the first step index where `nodeId` or `portTaken` differs between `baselineTrace` and `candidateTrace`.

---

## 7. Complete REST API Specification

Base URL: `http://localhost:3000/api` (global `apiLimiter`: **120 req/min**).

### 7.1 Authentication (`/api/auth`)
| Method | Endpoint | Auth | Validation / Middleware | Responses |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public | `username` 3–30 chars, `password` >= 6 chars | `201` `{ message, user }` (role forced to `'user'`); `400` validation; `409` duplicate username |
| `POST` | `/api/auth/login` | Public | `username`, `password` non-empty; Passport `LocalStrategy` | `200` `{ message, user, session: { visits: 1, loginTime }, token }` + `Set-Cookie: connect.sid`; `401` invalid credentials |
| `GET` | `/api/auth/me` | Session cookie | Checks `req.isAuthenticated()` | `200` `{ user, session: { visits, loginTime } }` (increments `visits`); `401` if no session |
| `POST` | `/api/auth/logout` | Session | `req.logout()` + `session.destroy()` | `200` `{ message }` + clears `connect.sid` |
| `POST` | `/api/auth/token` | Session or JWT | `requireAuth` | `200` `{ message, token, user }`; `401`/`403` |
| `GET` | `/api/auth/token-check` | **Bearer JWT only** | `verifyJwt` | `200` `{ message, user: req.jwtUser }`; `401` missing token; `403` invalid/expired |

### 7.2 Policies (`/api/policies`)
Route-level middleware logs `[POLICIES] <METHOD> <URL>`.

| Method | Endpoint | Auth / Role | Validation / Notes | Responses |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/policies` | Public | Sorted by `createdAt: 1` (`treasury-aml-wire` first) | `200` `{ count, policies }` |
| `GET` | `/api/policies/:slug` | Public | Lowercased slug lookup | `200` `{ policy, versions }` (metadata projection); `404` |
| `POST` | `/api/policies` | `admin` (Session or JWT) | `policyCreateValidation` (`slug` matches `/^[a-z0-9-]+$/`, `fields` >= 1, `nodes` >= 2, `edges` >= 1) | `201` `{ message, policy, report }`; `400`, `401`, `403`, `409` duplicate slug |
| `PUT` | `/api/policies/:slug` | `admin` (Session or JWT) | `policyUpdateValidation`; merges partial updates and recompiles | `200` `{ message, policy, report }`; `400`, `401`, `403`, `404` |
| `DELETE` | `/api/policies/:slug` | `admin` (Session or JWT) | Cascading delete of `PolicyVersion` and `EvaluationRun` docs | `200` `{ message, deletedSlug }`; `401`, `403`, `404` |
| `POST` | `/api/policies/:slug/compile` | Public | Runs 4-point check on body graph or saved draft | `200` `{ report, draftHash }`; `404` |
| `POST` | `/api/policies/:slug/publish` | `admin` (Session or JWT) | Blocks with `422` if `!report.valid` | `201` `{ message, version, activeVersion, activeHash }`; `401`, `403`, `404`, `422` |
| `GET` | `/api/policies/:slug/versions` | Public | Descending by `versionNumber` | `200` `{ versions }`; `404` |
| `POST` | `/api/policies/:slug/test` | Public | `evaluateValidation` (`input` object); dry-run, not saved | `200` `{ mode: 'draft', version, policyHash, outcome, decisionStatus, requiresReview, summary, trace, stepsCount }`; `400`, `404` |
| `POST` | `/api/policies/:slug/drift` | Public | Body `{ baseline, candidate }` (`'draft'` or version number); replays up to 100 recent runs | `200` `{ slug, baseline, candidate, totalReplayed, unchangedCount, flippedCount, errorCount, flipRatePercent, transitionMatrix, cases }`; `404` |

### 7.3 Evaluation & Audit Receipts (`/api/evaluate`, `/api/runs`)
| Method | Endpoint | Auth / Role | Middleware / Notes | Responses |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/evaluate/:slug` | **Bearer JWT only** | `evaluateLimiter` (30/min), `verifyJwt`, `evaluateValidation`. Evaluates active published version and saves `EvaluationRun` | `200` `{ message, runId, slug, version, policyHash, evaluatedBy, reviewStatus, outcome, decisionStatus, requiresReview, summary, trace, stepsCount }`; `400` strict type error, `401`, `403`, `404`, `409` unpublished, `429` |
| `GET` | `/api/runs` | Public | Optional query params: `slug`, `status`, `reviewStatus`; sorted newest first, max 100 | `200` `{ count, runs }` |
| `PUT` | `/api/runs/:id/review` | `admin` (Session or JWT) | `reviewValidation` (`decision: 'APPROVED' \| 'REJECTED'`, optional `note` <= 500 chars) | `200` `{ message, run }`; `400`, `401`, `403`, `404`, `409` if not `PENDING` |

### 7.4 Health & Middleware Lab Endpoints (`/api/health`)
| Method | Endpoint | Limiter | Behavior |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | `apiLimiter` | Returns `200` `{ status: 'ok', service: 'RuleCanvas FSD API' }` |
| `GET` | `/api/health/rate-test` | `demoLimiter` (5/min) | Returns `200` for first 5 calls/min, `429` on 6th+ |
| `GET` | `/api/health/error-test` | `apiLimiter` | Passes `Error` (status `500`) to centralized `errorHandler` |

---

## 8. Security Controls Implemented

- **One-way password hashing**: `bcrypt.hash(password, 10)` on registration and seeding; verified with `bcrypt.compare`. Password hashes excluded by `toSafeObject()` and `.select('-password')`.
- **No role self-escalation**: `POST /api/auth/register` ignores any client-supplied `role` field and hardcodes `role: 'user'`.
- **Session hardening**: `httpOnly: true`, `sameSite: 'lax'`, `maxAge: 1 hour`, `saveUninitialized: false`, `resave: false`, and `req.session.regenerate()` on login to prevent session fixation. `POST /api/auth/logout` destroys the session and clears `connect.sid`.
- **Stateless API boundary**: `POST /api/evaluate/:slug` and `GET /api/auth/token-check` use `verifyJwt` strictly with no cookie fallback.
- **Rate limiting**: Three tiered `express-rate-limit` policies returning standard `RateLimit-*` headers and HTTP `429`.
- **Payload bounds & malformed JSON guard**: `express.json({ limit: '1mb' })`; malformed JSON returns `400` cleanly without stack traces.
- **XSS prevention in UI**: Every dynamic value inserted into DOM/SVG markup in `public/index.html` passes through `esc()` (`&`, `<`, `>`, `"` escaping).
- **Safe credential handling**: No database passwords or external API keys exist in the repo. Default `SESSION_SECRET` / `JWT_SECRET` strings are development placeholders intended to be overridden via env vars.

---

## 9. Pre-Seeded Data (`seed.js`)

`seedIfEmpty()` runs automatically on server startup only when collections are empty (`User.countDocuments() === 0` or `Policy.countDocuments() === 0`).

### Demo Accounts
| Username | Password | Role | Permitted Write Actions |
| :--- | :--- | :--- | :--- |
| `admin` | `admin123` | `admin` | All actions including policy CRUD, publish, and escalation review |
| `student` | `student123` | `user` | Read policies/runs, compile, draft test, drift simulation, mint/verify JWT, live evaluate |

### Policy 1: `treasury-aml-wire` (`Cross-Border Treasury & AML Wire`)
- **Fields**: `amount_usd` (`number`), `kyc_tier` (`enum: TIER_1|TIER_2|TIER_3`), `velocity_24h` (`number`), `sanction_match` (`boolean`), `jurisdiction_risk` (`enum: LOW|MEDIUM|HIGH`).
- **Outcomes**: `BLOCK_REGULATORY` (`BLOCKED`), `HOLD_COMPLIANCE` (`ESCALATED`, `requiresReview: true`), `CLEAR_INSTANT` (`APPROVED`).
- **Published `v1`**: `sanction_match == true` -> `BLOCK_REGULATORY`; else `OR(jurisdiction_risk == 'HIGH', velocity_24h >= 10)` -> `HOLD_COMPLIANCE`; else `amount_usd >= 50000` -> check `kyc_tier == 'TIER_3'` (`CLEAR_INSTANT` vs `HOLD_COMPLIANCE`); else `CLEAR_INSTANT`.
- **Current Draft**: Tightens `velocity_24h >= 6` and `amount_usd >= 25000`.
- **Seeded Runs**: 12 sample wire payloads. Comparing `v1` vs `Current Draft` flips **5 / 12 (41.7%)** from `CLEAR_INSTANT -> HOLD_COMPLIANCE`.

### Policy 2: `freight-parametric-claim` (`Parametric Freight Insurance Claim`)
- **Fields**: `claim_usd` (`number`), `delay_hours` (`number`), `sensor_verified` (`boolean`), `policy_active_days` (`number`), `prior_claims` (`number`).
- **Outcomes**: `DENY_CLAIM` (`BLOCKED`), `AUTO_SETTLE` (`APPROVED`), `AUDIT_ESCALATE` (`ESCALATED`, `requiresReview: true`).
- **Published `v1`**: `policy_active_days < 30` -> `DENY_CLAIM`; else `delay_hours < 12` -> `DENY_CLAIM`; else `AND(sensor_verified == true, claim_usd <= 15000, prior_claims <= 2)` -> `AUTO_SETTLE`; else `AUDIT_ESCALATE`.
- **Current Draft**: Tightens `delay_hours < 18` and `claim_usd <= 10000`.
- **Seeded Runs**: 6 sample claim payloads.

---

## 10. Frontend Workbench (`public/index.html`)

Single self-contained HTML file (no bundler, no framework, no CDN dependencies) communicating with `/api/*` using `fetch(..., { credentials: 'include' })` and storing the JWT in `sessionStorage` (`rc_jwt`).

| Tab | Features & Backend Endpoints Used |
| :--- | :--- |
| **Canvas & Test** | Policy selector (`treasury-aml-wire` default), published version & truncated SHA-256 pill, responsive inline SVG decision flow graph (`viewBox` scaled to container width; active path highlighted in green, non-traversed nodes dimmed to `0.45`, compiler-offending nodes outlined in red, hover `<title>` tooltips), 4-Point Static Safety Checker cards (`PASS`/`WARN`/`FAIL`), dynamic typed test form (`Test Current Draft` -> `POST /test`, `Evaluate Published (JWT)` -> `POST /api/evaluate/:slug`), step-by-step trace table, and inline condition threshold editor (`Save Draft` -> `PUT /api/policies/:slug`). |
| **Drift Lab** | Baseline/Candidate selectors (`vN` or `Current Draft`), `POST /drift`, 4 summary stat cards (`Replayed`, `Unchanged`, `Flipped`, `Flip Rate`), transition matrix table, clickable replayed cases table opening a side-by-side Baseline vs Candidate trace diff panel. |
| **Runs & Review** | Filter dropdown (`All`, `PENDING`, `ESCALATED`, `APPROVED`, `BLOCKED`), `GET /api/runs`, inline side-by-side `Approve` / `Reject` buttons for `PENDING` rows calling `PUT /api/runs/:id/review`. |
| **Policies CRUD** | Raw JSON textarea with `Load Starter JSON` (`loan-eligibility-demo`) and `Load Selected Policy` helpers, wired to `POST`, `PUT`, and `DELETE /api/policies`. |
| **Auth & Lab Check** | Login/Register inputs, quick-fill `admin`/`student` buttons, `Refresh Session (/me)` showing live `visits` count, `Mint Fresh JWT`, `Verify JWT (Stateless)`, `Logout`, lab test triggers (`429`, `404`, `500`), live JSON response viewer, and BISFS508 Exp 1–12 mapping table. |

---

## 11. BISFS508 FSD Lab Syllabus Coverage Matrix

| Exp | Syllabus Requirement | Implementation Location |
| :--- | :--- | :--- |
| **1** | Setup Express.js project & run server | `package.json`, `app.js` |
| **2** | Middleware, controllers, and routers | `middleware/logger.js`, `controllers/*.js`, `routes/*.js` |
| **3** | Error handling, static resources & rate limiting | `public/index.html`, `middleware/errorHandler.js`, `middleware/rateLimiter.js` |
| **4** | Hierarchical modular routing & route-level middleware | `routes/index.js`, `routes/policyRoutes.js` (`[POLICIES]` logger + nested sub-routes) |
| **5** | Request validation using `express-validator` | `middleware/validator.js` |
| **6** | MongoDB + Mongoose `POST` and `GET` | `config/db.js`, `models/*.js`, `POST/GET /api/policies`, `GET /api/runs` |
| **7** | MongoDB + Mongoose `PUT` and `DELETE` | `PUT /api/policies/:slug`, `DELETE /api/policies/:slug`, `PUT /api/runs/:id/review` |
| **8** | Authentication API with one-way `bcrypt` hashes | `controllers/authController.js`, `seed.js` |
| **9** | Passport.js Local Strategy | `config/passport.js` |
| **10** | Role-Based Access Control (`admin` / `user`) | `middleware/authorize.js` |
| **11** | Stateful server-side session management | `app.js`, `POST /api/auth/login`, `GET /api/auth/me` (`visits`), `POST /api/auth/logout` |
| **12** | Stateless authentication using JWT | `middleware/jwtAuth.js`, `POST /api/auth/token`, `GET /api/auth/token-check`, `POST /api/evaluate/:slug` |

---

## 12. Verification Status & Recorded Test Output

### Unit Tests (`npm test` -> `node --test tests/engine.test.js`)
**7 / 7 passed:**
1. Compiler passes a valid acyclic complete policy graph.
2. Compiler detects dead/unreachable rule via BFS.
3. Compiler detects circular loops via 3-color DFS.
4. Compiler catches missing `true`/`false` branch and unknown fields.
5. Compiler warns on strict `>` and `<` numeric equality gap (`50000`).
6. Evaluator enforces strict types (rejects `"50000"` string) and produces position-independent 64-char SHA-256 hash.
7. Drift simulator reports flips, transition matrix, and exact first divergence step (`step: 3`).

### End-to-End API Verification (Live Express + MongoDB)
All verified against local MongoDB `RuleCanvasDB` (temporary smoke-test records removed afterward):
- `GET /` -> `200` static `index.html`; `GET /api/does-not-exist` -> `404`; `GET /api/health/error-test` -> `500`.
- `GET /api/health/rate-test` -> `[200, 200, 200, 200, 200, 429]`.
- `POST /api/auth/register` -> `400` on invalid input; `201` on valid input (role forced to `'user'`, password stored as `$2b$10$...` hash in MongoDB); `409` on duplicate username.
- `POST /api/auth/login` -> `401` on wrong password; `200` on valid credentials with `session.visits: 1` and JWT.
- `GET /api/auth/me` -> `200` incrementing `session.visits` (`1 -> 2`); after `POST /api/auth/logout` -> `401`.
- RBAC (`student`) -> `403` on `POST /api/policies`, `POST /publish`, and `PUT /api/runs/:id/review`.
- Stateless JWT (`POST /api/evaluate/treasury-aml-wire`) -> `401` without token, `403` invalid token, `400` string `"34500"` for numeric field, `200` valid payload returning `HOLD_COMPLIANCE` + `reviewStatus: 'PENDING'`.
- `GET /api/auth/token-check` -> `200` with valid Bearer JWT.
- `POST /api/policies/treasury-aml-wire/test` -> `200` (`HOLD_COMPLIANCE` on `amount_usd: 34500` in draft vs `CLEAR_INSTANT` in `v1`).
- `POST /api/policies/treasury-aml-wire/drift` (`v1` vs `draft`) -> `200` (5 flipped cases on the 12 seeded runs, `41.7%`; 5/13 during smoke run with 1 extra live run).
- Admin CRUD lifecycle -> `201` create, `200` update introducing self-loop (`report.valid === false`), `422` publish blocked on cycle, `200` delete, `200` review adjudication.

### Browser Verification (`http://localhost:3000`)
- Verified all 5 tabs load and function cleanly with **0 uncaught JS console errors**.
- Only expected unauthenticated `GET /api/auth/me -> 401` on initial load and intentional `403` when testing `student` RBAC on `Publish`.
- Verified responsive SVG scaling (`treasury-aml-wire` fits container width without horizontal overflow), clean node subtitles, green path highlighting, side-by-side `Trace Diff`, and aligned `Approve` / `Reject` buttons.

---

## 13. Known Limitations & Prototype Boundaries

- **In-memory session store**: Uses `express-session`'s default MemoryStore (matches BISFS508 Exp 11); sessions reset on server restart and do not share across multiple server instances.
- **Development secret defaults**: `SESSION_SECRET` and `JWT_SECRET` fall back to hardcoded dev strings when unset; production deployments must supply strong environment secrets.
- **Public read endpoints**: `GET /api/policies`, `GET /api/runs`, `POST /compile`, `POST /test`, and `POST /drift` intentionally allow unauthenticated reads/dry-runs for straightforward classroom demos; production setups should guard them with `requireAuth`.
- **Single-page inline editor**: The UI threshold editor edits `condition` node values directly; editing `logic_group` conditions, adding/deleting nodes, or rewiring edges is done via the `Policies CRUD` JSON tab or `PUT /api/policies/:slug`.
- **Fixed SVG node layout coordinates**: Visual node positions (`x`, `y`) are read directly from the stored graph (no drag-and-drop canvas positioning).
- **Drift replay cap**: `POST /api/policies/:slug/drift` replays the 100 most recent `EvaluationRun` records for the policy.
- **Static `4`-point numeric check scope**: Interval gap detection only runs when a numeric field has `<= 4` collected constraints and checks pairwise `gt`/`lt` bounds without full SMT/range solving.
