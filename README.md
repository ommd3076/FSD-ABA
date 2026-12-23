# RuleCanvas — Minimal FSD Decision Framework

A minimal, viva-ready **JavaScript** (Node.js + Express + MongoDB/Mongoose, CommonJS) prototype of **RuleCanvas**, inspired by [`ommd3076/rulecanvas`](https://github.com/ommd3076/rulecanvas) and built directly around all **12 BISFS508 Full Stack Development Laboratory** experiments.

No React, no TypeScript, no build step — just clean Express routes, a pure-JS deterministic rule engine, and one lightweight `public/index.html` workbench.

---

## Quick Start

1. Ensure **MongoDB** is running locally at `mongodb://127.0.0.1:27017`.
2. Install packages and start the server (auto-seeds users, 2 policies, and 18 sample runs on first launch):
   ```powershell
   cd RuleCanvas
   npm install
   npm start
   ```
3. Open **`http://localhost:3000`** in your browser.
4. Run the pure-JS engine unit tests (uses Node's built-in test runner):
   ```powershell
   npm test
   ```

### Demo Accounts (Seeded Automatically)

| Username | Password | Role | What It Demonstrates |
| :--- | :--- | :--- | :--- |
| `admin` | `admin123` | `admin` | Full access: create/update/delete policies, publish versions, adjudicate escalated cases |
| `student` | `student123` | `user` | Read policies, run 4-point checks, test drafts, run drift, evaluate via JWT; blocked (`403`) on admin routes |

*(You can also register new `user` accounts via `POST /api/auth/register` — passwords are always hashed with `bcrypt` and roles cannot be escalated via signup.)*

---

## BISFS508 Syllabus Map (Exp 1–12)

| Exp | Lab Topic | Exact File(s) |
| :--- | :--- | :--- |
| **1** | Express.js setup & start server | `app.js`, `package.json` |
| **2** | Middleware, controllers & routers | `middleware/logger.js`, `controllers/*.js`, `routes/*.js` |
| **3** | Static HTML, rate limiting & error handling | `public/index.html`, `middleware/rateLimiter.js`, `middleware/errorHandler.js` |
| **4** | Hierarchical modular routing | `routes/index.js`, `routes/policyRoutes.js` (`/:slug/compile`, `/publish`, `/versions`, `/test`, `/drift`) |
| **5** | Request validation (`express-validator`) | `middleware/validator.js` |
| **6** | MongoDB + Mongoose `POST` & `GET` | `config/db.js`, `models/*.js`, `POST/GET /api/policies`, `GET /api/runs` |
| **7** | MongoDB + Mongoose `PUT` & `DELETE` | `PUT /api/policies/:slug`, `DELETE /api/policies/:slug`, `PUT /api/runs/:id/review` |
| **8** | One-way password hashing (`bcrypt`) | `controllers/authController.js`, `seed.js` |
| **9** | Passport.js Local Strategy | `config/passport.js` |
| **10** | Role-Based Access Control (RBAC) | `middleware/authorize.js` (`requireAuth`, `authorize('admin')`) |
| **11** | Server-side sessions (`express-session`) | `app.js`, `POST /api/auth/login`, `GET /api/auth/me` (`visits` counter), `POST /api/auth/logout` |
| **12** | Stateless JWT (`jsonwebtoken`) | `middleware/jwtAuth.js`, `POST /api/auth/token`, `GET /api/auth/token-check`, `POST /api/evaluate/:slug` |

---

## Core RuleCanvas Engine (`engine/`)

1. **`engine/compiler.js` — 4-Point Static Safety Checker** (`O(V + E)`):
   - **Dead-Rule Detection**: BFS from the single `start` node to catch unreachable rules.
   - **Loop Prevention**: 3-color DFS (`0` unvisited, `1` visiting, `2` done) to catch infinite cycles.
   - **Missing-Path Guard**: verifies `next` / `true` / `false` edges, target existence, valid field names, and terminal `outcome` nodes.
   - **Numeric Threshold Gap Detector**: warns when strict `>` and `<` rules leave an exact `==` boundary or interval unguarded.
2. **`engine/evaluator.js` — Deterministic Evaluator & SHA-256 Fingerprinter**:
   - Rejects wrong runtime types (no silent `"50000"` → `50000` coercion).
   - Evaluates `start`, `condition`, `logic_group` (`AND`/`OR`), and `outcome` nodes, producing an ordered `trace[]`.
   - Computes a canonical SHA-256 fingerprint that ignores node `(x, y)` coordinates so visual layout never changes the logic hash.
3. **`engine/drift.js` — Shadow-Mode Drift Simulator**:
   - Replays historical MongoDB `EvaluationRun` payloads against two versions (e.g., `Published v1` vs `Current Draft`), reporting flipped count, transition matrix, and the exact first trace step where paths diverged.

---

## Two Pre-Seeded Policies (from `ommd3076/rulecanvas`)

1. **`treasury-aml-wire`** — Cross-Border Treasury & AML Wire Clearinghouse
   - `v1` published (`amount_usd >= 50000`, `velocity_24h >= 10`) with 12 sample runs.
   - Current draft tightened (`amount_usd >= 25000`, `velocity_24h >= 6`) so **Drift Lab** shows flipped decisions immediately out of the box.
2. **`freight-parametric-claim`** — Parametric Freight Insurance Claim
   - `v1` published (`delay_hours < 12`, `claim_usd <= 15000`) with 6 sample runs.
   - Current draft tightened (`delay_hours < 18`, `claim_usd <= 10000`).

---

## Project Structure

```text
RuleCanvas/
├── app.js                 # Express setup, static files, session, passport, routes, error handler
├── seed.js                # Idempotent seeding for users, policies, versions, and sample runs
├── package.json
├── config/
│   ├── db.js              # Mongoose connection (RuleCanvasDB)
│   └── passport.js        # LocalStrategy + serialize/deserialize
├── models/
│   ├── User.js            # username, bcrypt password hash, role ('admin' | 'user')
│   ├── Policy.js          # Editable draft graph (fields, nodes, edges)
│   ├── PolicyVersion.js   # Immutable published snapshot with SHA-256 hash
│   └── EvaluationRun.js   # Stored decision receipt + ordered trace + review status
├── middleware/
│   ├── logger.js          # Exp 2 request logger
│   ├── rateLimiter.js     # Exp 3 rate limits (API 120/min, evaluate 30/min, lab test 5/min)
│   ├── errorHandler.js    # Exp 3 404 & centralized 4-arg error handler
│   ├── validator.js       # Exp 5 express-validator chains
│   ├── jwtAuth.js         # Exp 12 Bearer JWT signing & verification
│   └── authorize.js       # Exp 10 session-or-JWT auth + RBAC role guard
├── engine/
│   ├── compiler.js        # 4-point static safety checker
│   ├── evaluator.js       # Strict evaluator + canonical SHA-256 fingerprinter
│   └── drift.js           # Shadow-mode drift comparator
├── controllers/
│   ├── authController.js
│   ├── policyController.js
│   └── evaluateController.js
├── routes/
│   ├── index.js           # Mounts /auth, /policies, /evaluate, /runs, /health/*
│   ├── authRoutes.js
│   ├── policyRoutes.js
│   ├── evaluateRoutes.js
│   └── runRoutes.js
├── public/
│   └── index.html         # Single-file, zero-build HTML/SVG workbench
└── tests/
    └── engine.test.js     # Unit tests (node --test)
```

---

## Short Viva Walkthrough (2 Minutes)

1. Open `http://localhost:3000` → **Canvas & Test** tab shows the seeded `treasury-aml-wire` SVG graph and **4-Point Static Safety Checker** (`PASS`).
2. Click **Test Current Draft** (`amount_usd = 34500`) → watch the green path highlight step-by-step and return `HOLD_COMPLIANCE` (whereas `v1` returned `CLEAR_INSTANT`).
3. Go to **Drift Lab** → click **Compare Historical Runs** (`Published v1` vs `Current Draft`) → inspect the flipped cases and click a row to compare baseline vs candidate traces side by side.
4. Go to **Auth & Lab Check** → sign in as `student` (`student123`), then try **Publish New Version** or **Approve** on **Runs & Review** → `403 Forbidden` (proves Exp 10 RBAC).
5. Sign in as `admin` (`admin123`) → refresh session to show the `visits` counter incrementing (Exp 11), copy/verify the JWT (Exp 12), run **Evaluate Published (JWT)**, approve a `PENDING` escalation, and publish `v2`!
6. Hit **Rate Limiter (5/min → 429)** six times to show HTTP `429`, **404 Handler**, and **Error Handler (500)** (Exp 3).

### Environment Variables (Optional)

- `PORT` (default `3000`)
- `MONGO_URI` (default `mongodb://127.0.0.1:27017/RuleCanvasDB`)
- `SESSION_SECRET` (default dev secret; override in production)
- `JWT_SECRET` (default dev secret; override in production)
