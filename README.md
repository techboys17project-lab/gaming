# Light Wars AR

Multiplayer AR shooter built with **React + TypeScript + Vite + Tailwind CSS** (frontend) and **FastAPI + WebSockets** (backend). Needs Python 3.10+ and Node 20+.

Features:
- Realistic first-person **Pistol** (`1.5×` ADS) and **Sniper** (`3.0×` mil-dot scope) viewmodels with muzzle flashes, bullet tracers, gunsmoke, ejecting brass shells, and layered Web Audio gunshot/bolt-action sound effects.
- PUBG-style customizable HUD (drag-to-move buttons, dual-fire toggle, aim sensitivity, crosshair styles/colors, saved in `localStorage`).
- 720p rear camera feed, iOS gyro permission flow, Screen Wake Lock, `sessionStorage` `player_id` reconnect, host migration, and 10-minute idle room TTL.

---

## Local Build & Run (Windows PowerShell, from `lightwars-web`)
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1   # if blocked: Set-ExecutionPolicy -Scope Process RemoteSigned
pip install -r backend/requirements.txt
cd frontend
npm install
npm run build
cd ..
uvicorn backend.main:app --host 0.0.0.0 --port 8000
```
Optional match length: `$env:MATCH_SECONDS = "90"` before starting.

### Optional local HTTPS tunnel (for quick LAN/phone dev testing)
Phones require HTTPS for camera and gyro.
```powershell
# Option 1: Cloudflare Tunnel (no account or warning page)
winget install Cloudflare.cloudflared
cloudflared tunnel --url http://localhost:8000

# Option 2: ngrok
winget install ngrok.ngrok
ngrok config add-authtoken YOUR_TOKEN
ngrok http 8000
```

---

## $0 Production Deployment (Cloudflare Pages + Render Free)

Split free architecture:
- **Frontend**: Cloudflare Pages (`frontend/` → `dist/`) — global CDN, free HTTPS, zero cold starts.
- **Backend**: Render Free Python Web Service (`backend/main.py`) — free `wss://` WebSocket room server.

### 1. Push to GitHub (Windows PowerShell)
`.gitignore` already excludes `node_modules/`, `frontend/dist/`, `.venv/`, and `__pycache__/`.
```powershell
git init
git add .
git commit -m "Initial Light Wars AR deploy setup"
git branch -M main
git remote add origin https://github.com/<YOUR_USER>/<YOUR_REPO>.git
git push -u origin main
```

### 2. Deploy Backend on Render (Free Web Service)
1. Go to [Render Dashboard](https://dashboard.render.com/) → **New** → **Blueprint** (auto-reads [`render.yaml`](./render.yaml)), or **New → Web Service** connected to your GitHub repo.
2. Settings (if creating manually):
   - **Runtime**: `Python 3` (`PYTHON_VERSION=3.11.9`)
   - **Plan**: `Free`
   - **Build Command**: `pip install -r backend/requirements.txt`
   - **Start Command**: `uvicorn backend.main:app --host 0.0.0.0 --port $PORT`
   - **Health Check Path**: `/health`
   - **Environment Variables**: `MATCH_SECONDS=180`, `ALLOWED_ORIGINS=http://localhost:5173,http://localhost:8000` (updated in step 4).
3. Verify the live backend returns HTTP 200:
   ```powershell
   curl.exe -sS https://<your-render-service>.onrender.com/health
   # Expected: {"ok":true,"rooms":0}
   ```
> **Cold-start note:** Render Free spins down after **~15 minutes of inactivity**. The first WebSocket connection wakes it up (~30–50 seconds); the client displays `Waking server…` and automatically retries with backoff.

### 3. Deploy Frontend on Cloudflare Pages
1. Go to [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
2. Select your GitHub repo and configure:
   - **Framework preset**: `Vite`
   - **Root directory**: `frontend`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
   - **Environment variable** (Production & Preview):
     - `VITE_WS_URL` = `wss://<your-render-service>.onrender.com` (see [`frontend/.env.example`](./frontend/.env.example))
3. Deploy and note your URL: `https://<your-project>.pages.dev`.

### 4. Lock Down Allowed Origin on Render
1. Open your Render service → **Environment** → update:
   ```text
   ALLOWED_ORIGINS=https://<your-project>.pages.dev
   ```
   (Comma-separate multiple origins if you use a custom domain.)
2. Save changes (Render auto-restarts). Unknown third-party WebSocket origins are rejected with close code `4003`; same-origin local/ngrok testing and CLI `/health` checks continue to work.

### Fallback: Client-Only GitHub Pages
You can host `frontend/dist` on GitHub Pages without Render, though **multiplayer rooms require a live `wss://` backend** (without `VITE_WS_URL` pointing to a backend, room creation/joining will stay disconnected). For zero-cost multiplayer, keep the Render Free + Cloudflare Pages split above.

---

## Play
Open the URL on each phone, create a room, share the 4-letter code, then the host starts.
- **Desktop**: Move mouse to aim, `RMB` / `Shift` to scope (`ADS`), `Space` to fire, `R` to reload, `1` / `2` / `Q` to switch **Pistol / Sniper**.
- **Mobile**: Tap **Settings (`⚙`)** to enable Gyro, toggle camera/left-fire, adjust sensitivity & crosshair, or drag buttons to reposition them.

## 2-Phone Smoke Test Checklist
- [ ] Open `https://<your-project>.pages.dev` on Phone A (Wi-Fi) and Phone B (Cellular).
- [ ] Check browser devtools/console: **zero mixed-content (`ws://` on `https://`) or CORS errors**.
- [ ] Confirm both phones join the same 4-letter room code with **distinct names / `player_id`s**.
- [ ] Start a match: verify 720p rear camera opens, gyro prompt works on iOS Safari, audio unlocks on tap, and both players see live score/HP updates.
- [ ] Lock Phone B's screen for 10s and unlock: confirm it **reconnects to the same player slot** with score intact.
- [ ] Close Phone A (host): confirm **host migrates** to Phone B.
- [ ] After leaving all players disconnected for 10 minutes, confirm room TTL cleans up (`/health` → `rooms: 0`).

## Limits
- PvP detects bright clothing or cards in your team color. It can't tell people from objects, and the server can't verify what the camera saw. Players sharing a color are teammates.
- Gyro aim is relative to each phone's Recenter point, so drones are not anchored to the same real-world spot for everyone.
- iOS Safari has no vibration support.
- Rooms are stored in memory and reset when the server restarts or spins down.



