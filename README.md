# Warzone (Light Wars AR)

Full-screen landscape AR tactical shooter built with **React + TypeScript + Vite + Tailwind CSS** (frontend) and **FastAPI + WebSockets** (backend). Requires Python 3.10+ and Node 20+.

- **Live Frontend (Cloudflare Workers)**: `https://lightwars-ar.techboys17project.workers.dev`
- **Repository**: `https://github.com/techboys17project-lab/gaming`

---

## Features & Game Modes

### 1. Lobby Navigation
Left-rail menu in exact order:
1. **SINGLE PLAYER** — Wave-based AR survival with custom transparent enemy sprites (**Zombie** `150 HP`, **Robot** `300 HP`), coin rewards, and between-wave Armory access.
2. **ARENA** — Dedicated 4-team pre-match lobby (**Team 1**, **Team 2**, **Team 3**, **Team 4**, capped at `4` players per team / `16` total) with live `X/4` capacity badges, team switching, and host-managed bots (`+ Add Bot` / remove).
3. **BOMB MODE** — Dedicated **Attackers vs. Rescuers** pre-match lobby with host-managed bots and one-life tactical rounds:
   - Single randomly selected bomb carrier on **Attackers** (`YOU HAVE BOMB` + switchable `BOMB` slot with `/assets/bomb.png`).
   - Top-left **`30m` real-map radar** (free OpenStreetMap tiles with dark tactical filter and offline grid fallback) showing spots **`A`**, **`B`**, and **`C`** snapped to road centerlines via Overpass API inside `12m–30m` (non-blocking instant deterministic fallback).
   - **3.0-second hold-to-plant** inside `A`, `B`, or `C` (equipping `BOMB` hides crosshair, `AIM`, `RELOAD`, ammo readout, and `FIRE`, replacing `FIRE` with a circular `PLANT` progress ring).
   - Global room announcement (**`"The bomb has been planted"`**), **5-minute** detonation timer, **8-second** Rescuer defuse channel.
   - **No respawn** during Bomb Mode rounds — eliminated players automatically spectate living teammates (`SPECTATING: <Name>`, `NEXT` button, radar centered on the watched teammate).
4. **PROFILE** — Player callsign & team color.
5. **SETTINGS** — Gyroscope controls, sensitivity, ADS mode (hold/toggle), crosshair style/color, left-fire toggle, camera toggle, and drag-to-move HUD layout editor (persisted in `localStorage`).

### 2. Armory / Gun Store
Accessible from the top-right bar and between solo waves, persisted in `localStorage`:
| Weapon | Price | Cooldown | Reload | ADS Zoom | Notes |
| --- | --- | --- | --- | --- | --- |
| **Pistol** | Free | `250ms` | `1.2s` | `1.75×` | Iron-sight ADS, custom MP3 shot/reload, server range falloff (`<=5m`: `15`, `<=10m`: `10`, `>10m`: clamped) |
| **Rifle** | `$180` | `160ms` | `2.2s` | `2.2×` | Custom normal & ACOG scope views, custom reload MP3, looping auto-fire MP3 while holding `FIRE` |
| **Sniper** | `$120` | `1.0s` | `5.0s` | `3.0×` | Mil-dot scope, custom MP3 shot/reload |
| **Burst Rifle** | `$250` | `320ms` | `1.8s` | `1.85×` | Expandable weapon slot |
| **Plasma Blaster** | `$400` | `550ms` | `2.2s` | `2.0×` | Expandable weapon slot |

### 3. Combat, Camera & HUD
- **Standardized Camera**: `1280×720` rear camera at `30fps` with real-time **Night Vision** toggle (`N` key).
- **Custom Tactile Buttons**: Transparent `256×256` RGBA assets for `FIRE`, `AIM`, and `RELOAD` (`/assets/btn-fire.png`, `btn-aim.png`, `btn-reload.png`).
- **Strict Hit Verification**: Client requires normalized reticle/body overlap **and** angular bearing tolerance (`<= 22°`) before sending `fire_hit`; server validates exact `target_id`, alive state, cooldown, friendly-fire protection (`shooter.team != target.team`), and GPS/pose distance consistency when recent coordinates exist.
- **Damage-Only Feedback**: Bare crimson floating damage numbers (`-15`, `-10`, etc.) over red hit flashes — no toy/mannequin shapes and no point pop-ups on impact.
- **Resilient Networking**: Event deduplication by `event_id`, exponential backoff reconnect with resync ping, `sessionStorage` `player_id` reconnect, host migration, origin allow-listing (`ALLOWED_ORIGINS`), and 10-minute idle room TTL.

---

## Project Structure

```text
lightwars-web/
├── backend/
│   ├── main.py              # FastAPI WebSocket server, RoomManager, Arena & Bomb Mode, Overpass spots
│   └── requirements.txt
├── frontend/
│   ├── public/
│   │   ├── _headers         # Cache-control headers for fresh mobile builds
│   │   ├── assets/          # bomb.png, btn-fire.png, btn-aim.png, btn-reload.png
│   │   ├── enemies/         # robot.png (300 HP), zombie.png (150 HP)
│   │   ├── sfx/             # pistol/rifle/sniper shot & reload MP3s
│   │   └── weapons/         # pistol.png, sniper.png, rifle-normal.jpg, rifle-scope.jpg
│   └── src/
│       ├── components/      # SplashScreen, Lobby, ArenaLobby, BombLobby, ArmoryModal,
│       │                    # ArenaCanvas, HUD, SettingsModal, Results
│       ├── App.tsx          # App routing, WS handlers, gyro, fullscreen, bomb banner
│       ├── armory.ts        # localStorage coins/owned/equipped persistence
│       ├── audio.ts         # Web Audio engine + rifle auto-fire loop
│       ├── camera.ts        # 720p/30fps rear camera & Wake Lock
│       ├── settings.ts      # HUD layout & sensitivity persistence
│       ├── types.ts         # Shared TypeScript types
│       ├── weapons.ts       # Weapon stats, viewmodels, and scope renderers
│       └── ws.ts            # WebSocket client, normalization, hit dedup, reconnect
└── render.yaml              # Render Free Web Service blueprint
```

---

## Local Build & Run (Windows PowerShell)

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

Quick syntax checks:
```powershell
.\.venv\Scripts\python.exe -m py_compile backend/main.py
cd frontend; npm run build
```

### Optional Local HTTPS Tunnel (Phone Testing)
Phones require HTTPS for camera, geolocation, and gyro permissions:
```powershell
# Option 1: Cloudflare Tunnel
winget install Cloudflare.cloudflared
cloudflared tunnel --url http://localhost:8000

# Option 2: ngrok
winget install ngrok.ngrok
ngrok config add-authtoken YOUR_TOKEN
ngrok http 8000
```

---

## $0 Production Deployment (Cloudflare Workers/Pages + Render Free)

- **Backend (Render Free)**: Uses [`render.yaml`](./render.yaml) (`uvicorn backend.main:app --host 0.0.0.0 --port $PORT`, health check `/health`).
  - Set `ALLOWED_ORIGINS=https://lightwars-ar.techboys17project.workers.dev` (comma-separate any extra origins).
  - Verify live backend:
    ```powershell
    curl.exe -sS https://<your-render-service>.onrender.com/health
    # Expected: {"ok":true,"rooms":0}
    ```
  - **Cold-start note**: Render Free spins down after ~15 minutes idle. The client shows `Waking server…` and reconnects automatically with backoff.
- **Frontend (Cloudflare Workers / Pages)**:
  - Root directory: `frontend`
  - Build command: `npm run build`
  - Output directory: `dist`
  - Environment variable: `VITE_WS_URL=wss://<your-render-service>.onrender.com` (see [`frontend/.env.example`](./frontend/.env.example))

---

## Controls
- **Desktop**: Mouse aim, `RMB` / `Shift` ADS zoom, `Space` fire (hold for Rifle auto-fire), `R` reload, `N` Night Vision, `B` toggle Bomb slot (when carrier), `1`–`5` switch weapons, `Tab` / `T` cycle target.
- **Mobile**: Touch `FIRE` / `AIM` / `RELOAD` / `NVG`, hold `PLANT` (3s inside `A`/`B`/`C` with `BOMB` equipped) or `DEFUSE` (8s), tap `NEXT` to cycle spectated teammates, open **Settings (`⚙`)** to customize button positions.

## Smoke Test Checklist
- [ ] Verify `/health` returns `{"ok":true,"rooms":...}` and zero mixed-content / CORS errors in browser devtools.
- [ ] Confirm **ARENA** lobby enforces `4/4` cap per team (`team1`–`team4`), friendly-fire protection, and host bot add/remove.
- [ ] Confirm **BOMB MODE** picks one random Attacker carrier, keeps spots `A`/`B`/`C` within `30m`, plays the 3s hold-to-plant ring, broadcasts `"The bomb has been planted"`, and spectates living teammates with no respawn.
- [ ] Confirm **Rifle** switches between normal & ACOG scope views, loops auto-fire audio while holding `FIRE`, and plays reload audio.
- [ ] Confirm **Single Player** renders only real `robot.png` / `zombie.png` sprites (zero toy/fallback boxes).
- [ ] Lock/unlock a phone during a match and confirm reconnect restores player state cleanly.

## Known Limits
- Rooms are stored in memory and reset when the backend restarts or spins down.
- iOS Safari does not support `navigator.vibrate`.
- GPS distance verification falls back to client-reported clamped distance (`[1, 100]m`) when device geolocation is denied or stale.
