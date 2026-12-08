# KitchenPro — one terminal, frontend + backend together

## Run (only 2 commands, only 1 terminal)
Open a terminal in the project root (the folder that contains the root `package.json` and `.env`):

```bash
npm install
npm run dev
```

Then open **http://localhost:5173**

That single command starts, with labelled output (`API` / `WEB`):
- Express + TypeScript API on port 4000
- React + Vite frontend on port 5173 (it forwards `/api/...` to the API, so no CORS / "HTTP" connection problems)
- A built-in local MongoDB (replica set) — **no MongoDB installation needed**

The first run downloads the MongoDB binary once (needs internet, takes a minute). After that it starts fast.
Your data is saved in the `.data/` folder.

## The `.env` file
One `.env` in the project root is used by both frontend and backend. It is already included and works as-is.
Important values:
- `MONGODB_URI=embedded` → built-in database. Replace with a MongoDB Atlas / local URI if you prefer.
- `CLIENT_ORIGIN` → browser addresses allowed to call the API (localhost and 127.0.0.1 are both allowed).
- `SESSION_SECRET` → 32+ random characters. Change before deploying.
- Leave SMTP empty in development: the email verification link is printed in the same terminal (`[KitchenPro development email]`).

## Registration flow in development
1. Create account → 2. copy the verification link from the terminal → open it in the browser → 3. sign in.

## Useful URLs
- App: http://localhost:5173
- Health check: http://localhost:5173/api/health (or http://localhost:4000/api/health)

## Commands
- `npm run dev` — frontend + backend in one terminal (restart with Ctrl+C then run again after backend code changes)
- `npm run dev:watch -w @kitchenpro/api` — optional: auto-restart API when you use your own MongoDB URI
- `npm run build` / `npm run typecheck` / `npm test`
- `npm start` — production-style run (build + API + preview on the same ports)

## Troubleshooting
| Message | Fix |
|---|---|
| `HTTP 500/502` or "API server is not ready" | Look at the `[API]` lines in the terminal. Wait for `KitchenPro API listening`. |
| `Port 4000/5173 is already in use` | Close the old terminal/process, or change `PORT` in `.env`. |
| `Embedded MongoDB could not start` | Port 27018 busy → close old node processes. First run needs internet. |
| `Invalid request origin` | Open the app at `http://localhost:5173` (not another port/IP). |

Everything from the old localStorage prototype is now merged into this app (and the prototype folder was removed): sign-up/login, onboarding, menu, tables + QR, orders, kitchen screen, analytics, waiters, plans, plus customer ordering with **online payment after the meal**.

### Customer flow
1. Dashboard -> **Tables & QR**: every table has a QR code (it opens `/t/<restaurantId>/<table>`).
2. The customer scans, browses the menu, places an order and sees live status (New -> Accepted -> Preparing -> Ready -> Served).
3. When the order is **Served**, a **Pay online** button appears (UPI / card / netbanking via Razorpay). Staff can also record Cash / UPI / Card at the counter. Paying frees the table.

### Online payment setup (Razorpay)
Add your keys to `.env` (and to Render -> Environment):
```
RAZORPAY_KEY_ID=rzp_test_xxxxxxxx
RAZORPAY_KEY_SECRET=xxxxxxxxxxxxxxxx
```
- With keys: real Razorpay checkout. Start with Razorpay *test* keys, then switch to live keys.
- No keys in development: a built-in **test mode** simulates a successful payment (no money moves).
- No keys in production: the Pay button is hidden and customers pay at the counter.


---

## Add your MongoDB URL (easy way)
```bash
npm run setup
```
Paste your MongoDB URL when asked (or run `npm run setup -- "mongodb+srv://user:pass@cluster.mongodb.net/kitchenpro"`).
The script fixes special characters in the password, adds the database name if missing, tests the connection, generates a `SESSION_SECRET`, and saves everything in `.env`.
Press Enter without a URL to use the built-in local database (testing only).

For Render, `.env` is NOT uploaded: add the same URL in Render -> Environment as `MONGODB_URI`.

---

## Deploy to Render (free) — one service for frontend + backend

The API serves the built React app, so only **one** Render service is needed and cookies/CSRF work without extra setup.

### 1. Create a free MongoDB Atlas database
1. https://www.mongodb.com/atlas -> create a free **M0** cluster.
2. **Database Access** -> add a user with a password (avoid special characters in the password, or URL-encode them).
3. **Network Access** -> add IP `0.0.0.0/0` (Render's IPs change on the free plan).
4. **Connect -> Drivers** -> copy the connection string and add the database name:
   `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/kitchenpro?retryWrites=true&w=majority`

Registration uses MongoDB transactions, which Atlas supports (it is a replica set).

### 2. Push to GitHub
```bash
git init && git add . && git commit -m "KitchenPro"
git branch -M main
git remote add origin https://github.com/<you>/kitchenpro.git
git push -u origin main
```
`.env` is git-ignored, so your secrets are not pushed.

### 3. Deploy on Render
1. Render dashboard -> **New -> Blueprint** -> pick the repo (it reads `render.yaml`).
2. When asked, paste `MONGODB_URI` (the Atlas string above). `SESSION_SECRET` is generated automatically.
3. Deploy. When the logs show `KitchenPro listening on port ...`, open the `.onrender.com` URL.

Not using the Blueprint? Create a **Web Service** manually:
- Build Command: `npm install --include=dev && npm run build:render`
- Start Command: `npm run start:prod`
- Health Check Path: `/api/health`
- Environment: `NODE_ENV=production`, `MONGODB_URI`, `SESSION_SECRET` (32+ chars), `COOKIE_SECURE=true`, `TRUST_PROXY=1`, `AUTO_VERIFY_EMAIL=true`

### Environment variables (production)
| Variable | Required | Notes |
|---|---|---|
| `NODE_ENV` | yes | `production` |
| `MONGODB_URI` | yes | Atlas connection string (`embedded` is refused in production) |
| `SESSION_SECRET` | yes | 32+ random characters |
| `CLIENT_ORIGIN` | no | Defaults to the Render URL. Set it only for a custom domain (e.g. `https://app.example.com`) |
| `COOKIE_SECURE` | yes | `true` on HTTPS |
| `TRUST_PROXY` | yes | `1` on Render |
| `AUTO_VERIFY_EMAIL` | no | `true` until SMTP is set up; then `false` and fill `SMTP_*` |

### Troubleshooting a failed deploy
| Log message | Fix |
|---|---|
| `[CONFIG] Invalid configuration ...` | The listed variables are missing/invalid in Render -> Environment |
| `tsc: not found` / `vite: not found` | Build Command must contain `--include=dev` |
| `Could not connect to MongoDB` | Wrong URI/password, or Atlas Network Access lacks `0.0.0.0/0` |
| `Invalid request origin` | Open the app via the exact Render/custom-domain URL; add a custom domain to `CLIENT_ORIGIN` |
| First request is slow | Free Render services sleep after inactivity (~50 s cold start) |
