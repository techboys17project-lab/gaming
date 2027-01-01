import { useEffect, useRef, useState } from "react";
import { Net, HitEvent } from "./ws";
import { sfx, unlock } from "./audio";
import { ArmoryState, loadArmory, saveArmory } from "./armory";
import { enterFullscreenLandscape, isFullscreen, toggleFullscreenLandscape } from "./screen";
import { State, Color, Weapon } from "./types";
import { WEAPON_STATS } from "./weapons";
import Lobby from "./components/Lobby";
import BombLobby from "./components/BombLobby";
import ArenaLobby from "./components/ArenaLobby";
import SplashScreen from "./components/SplashScreen";
import ArmoryModal from "./components/ArmoryModal";
import ArenaCanvas, { Aim } from "./components/ArenaCanvas";
import Results from "./components/Results";

const store = sessionStorage;
const pid = store.getItem("pid") || Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
store.setItem("pid", pid);

export default function App() {
  const [room, setRoom] = useState(store.getItem("room") || "");
  const [name, setName] = useState(store.getItem("name") || "");
  const [color, setColor] = useState((store.getItem("color") as Color) || "cyan");
  const [state, setState] = useState<State | null>(null);
  const [you, setYou] = useState("");
  const [status, setStatus] = useState("");
  const [fullscreen, setFullscreen] = useState(isFullscreen());
  const [entered, setEntered] = useState(false);
  const [gyroOn, setGyroOn] = useState(false);
  const [armory, setArmory] = useState<ArmoryState>(() => loadArmory());
  const [armoryOpen, setArmoryOpen] = useState(false);
  const [lastHit, setLastHit] = useState<HitEvent | null>(null);
  const [bombBanner, setBombBanner] = useState<string | null>(null);
  const youRef = useRef("");
  youRef.current = you;
  const net = useRef<Net | null>(null);
  const autoStartMode = useRef<"coop" | "arena" | "bomb" | null>(null);
  const events = useRef({ hit: 0, damage: 0 });
  const offset = useRef(0);
  const aim = useRef<Aim>({ yaw: 0, pitch: 0, rawYaw: 0, rawPitch: 0, yaw0: 0, pitch0: 0, gyro: false });
  const gyroAttempted = useRef(false);
  const gyroListening = useRef(false);
  const profile = useRef({ name, color });
  profile.current = { name, color };

  useEffect(() => { store.setItem("name", name); store.setItem("color", color); }, [name, color]);
  useEffect(() => { saveArmory(armory); }, [armory]);
  useEffect(() => {
    const sync = () => setFullscreen(isFullscreen());
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
    };
  }, []);
  useEffect(() => {
    if (!room) return;
    store.setItem("room", room);
    const n = new Net(room, () => new URLSearchParams({ player_id: pid, name: profile.current.name || "Player", color: profile.current.color }).toString(), m => {
      if (m.type === "state") {
        offset.current = m.now - Date.now() / 1000;
        setState(m);
        if (autoStartMode.current && m.state === "LOBBY" && m.host && m.host === youRef.current) {
          const mode = autoStartMode.current;
          autoStartMode.current = null;
          n.send({ type: "start_match", mode });
        }
      }
      else if (m.type === "welcome") {
        youRef.current = m.you;
        setYou(m.you);
      }
      else if (m.type === "hit") {
        if (typeof m.damage === "number") {
          setLastHit(m as HitEvent);
          // Immediately sync opponent HP & alive state before the next state tick (no point pop-ups on hit).
          setState(prev => {
            if (!prev) return prev;
            return {
              ...prev,
              players: prev.players.map(pl =>
                pl.id === m.target_id
                  ? {
                      ...pl,
                      hp: m.target_hp,
                      alive: typeof m.target_alive === "boolean" ? m.target_alive : m.target_hp > 0,
                    }
                  : pl
              ),
            };
          });
          if (m.shooter_id === youRef.current) {
            events.current.hit = performance.now();
            sfx.hit();
          }
        } else {
          events.current.hit = performance.now();
          sfx.hit();
        }
      }
      else if (m.type === "damaged") { events.current.damage = performance.now(); sfx.damage(); navigator.vibrate?.(120); }
      else if (m.type === "bomb_state" && m.bomb_state) {
        if (typeof m.now === "number") offset.current = m.now - Date.now() / 1000;
        setState(prev => (prev ? { ...prev, bomb_state: m.bomb_state } : prev));
      }
      else if (m.type === "bomb_planted") {
        if (typeof m.now === "number") offset.current = m.now - Date.now() / 1000;
        if (m.bomb_state) {
          setState(prev => (prev ? { ...prev, bomb_state: m.bomb_state } : prev));
        }
        const text = typeof m.message === "string" && m.message ? m.message : "The bomb has been planted";
        setBombBanner(text);
        sfx.count();
        window.setTimeout(() => setBombBanner(prev => (prev === text ? null : prev)), 3200);
      }
      else if (m.type === "round_reward" && typeof m.coins === "number") {
        setArmory(prev => ({ ...prev, coins: prev.coins + m.coins }));
      }
      else if (m.type === "friendly_fire") {
        sfx.friendly();
      }
      else if (m.type === "bomb_error" && typeof m.message === "string") {
        setStatus(m.message);
        window.setTimeout(() => setStatus(prev => (prev === m.message ? "" : prev)), 1800);
      }
      else if (m.type === "room_error" && typeof m.message === "string") {
        setStatus(m.message);
        window.setTimeout(() => setStatus(prev => (prev === m.message ? "" : prev)), 1800);
      }
      else if (m.type === "spawn_error" && typeof m.message === "string") {
        setStatus(m.message);
        window.setTimeout(() => setStatus(prev => (prev === m.message ? "" : prev)), 3200);
      }
      else if (
        (m.type === "trial_status" ||
          m.type === "trial_gate_result" ||
          m.type === "plant_result" ||
          m.type === "defuse_result") &&
        typeof m.message === "string"
      ) {
        setStatus(m.message);
        window.setTimeout(() => setStatus(prev => (prev === m.message ? "" : prev)), m.type === "trial_status" ? 2000 : 2600);
        if (m.type === "plant_result" && m.ok && m.code === "PLANTED") {
          setBombBanner(m.message);
          window.setTimeout(() => setBombBanner(prev => (prev === m.message ? null : prev)), 3200);
        }
      }
    }, setStatus);
    net.current = n;
    return () => { n.close(); setState(null); setLastHit(null); setStatus(""); };
  }, [room]);

  const count = state?.state === "COUNTDOWN" ? Math.ceil(state.left) : 0;
  useEffect(() => { if (count) sfx.count(); }, [count]);

  const gyro = async (manual = false) => {
    unlock();
    const D = window.DeviceOrientationEvent as any;
    if (!D) {
      if (manual) setStatus("No motion sensor. Drag to aim.");
      return;
    }
    try {
      if (D.requestPermission) {
        const res = await D.requestPermission();
        if (res !== "granted") {
          if (manual) setStatus("Motion denied. Drag to aim.");
          return;
        }
      }
    } catch {
      if (manual) setStatus("Motion unavailable. Drag to aim.");
      return;
    }
    if (!gyroListening.current) {
      gyroListening.current = true;
      window.addEventListener("deviceorientation", onTilt, true);
      window.addEventListener("deviceorientationabsolute" as any, onTilt, true);
    }
    aim.current.gyro = true;
    setGyroOn(true);
    setStatus("");
  };

  // Auto-attach gyro on browsers that don't require a permission prompt (Android Chrome/Edge).
  useEffect(() => {
    const D = window.DeviceOrientationEvent as any;
    if (D && !D.requestPermission) {
      gyroListening.current = true;
      window.addEventListener("deviceorientation", onTilt, true);
      window.addEventListener("deviceorientationabsolute" as any, onTilt, true);
    }
    return () => {
      gyroListening.current = false;
      window.removeEventListener("deviceorientation", onTilt, true);
      window.removeEventListener("deviceorientationabsolute" as any, onTilt, true);
    };
  }, []);

  // Attempt fullscreen landscape immediately on launch (succeeds in PWA / permissive browsers).
  useEffect(() => {
    void enterFullscreenLandscape();
  }, []);

  const onFirstInteract = () => {
    unlock();
    // On iOS Safari, request motion permission FIRST before fullscreen so the gesture isn't consumed.
    if (!gyroAttempted.current && !aim.current.gyro) {
      gyroAttempted.current = true;
      void gyro(false);
    }
  };
  const goFullscreen = async () => {
    unlock();
    const ok = await toggleFullscreenLandscape();
    setFullscreen(ok);
  };
  const joinRoom = (c: string, autoMode?: "coop" | "arena" | "bomb") => {
    unlock();
    void enterFullscreenLandscape();
    autoStartMode.current = autoMode ?? null;
    setRoom(c);
  };
  const leave = () => { autoStartMode.current = null; store.removeItem("room"); setRoom(""); };
  const send = (m: object) => net.current?.send(m);
  const me = state?.players.find(p => p.id === you);
  const playing = state && me && (state.state === "COUNTDOWN" || state.state === "PLAYING");
  const inBombLobby = Boolean(state && me && state.state === "LOBBY" && state.mode === "bomb" && !state.bomb_state?.started);
  const inArenaLobby = Boolean(state && me && state.state === "LOBBY" && (state.mode === "arena" || state.mode === "pvp") && !state.arena_started);

  const buyWeapon = (w: Weapon) => {
    const spec = WEAPON_STATS[w];
    setArmory(prev => {
      if (prev.owned.includes(w) || prev.coins < spec.price) return prev;
      return {
        coins: prev.coins - spec.price,
        owned: [...prev.owned, w],
        equipped: w,
      };
    });
    sfx.switchWeapon();
  };
  const equipWeapon = (w: Weapon) => {
    setArmory(prev => (prev.owned.includes(w) ? { ...prev, equipped: w } : prev));
    sfx.switchWeapon();
  };
  const earnCoins = (amount: number) => {
    setArmory(prev => ({ ...prev, coins: prev.coins + amount }));
  };

  const enterGame = () => {
    unlock();
    void gyro(false).finally(() => {
      void enterFullscreenLandscape();
    });
    setEntered(true);
  };

  return (
    <main className="h-full" onPointerDownCapture={onFirstInteract}>
      {!entered && <SplashScreen onEnter={enterGame} />}
      {playing ? <ArenaCanvas state={state} me={me} armory={armory} send={send} aim={aim} events={events} offset={offset} lastHit={lastHit} onBuyWeapon={buyWeapon} onEquipWeapon={equipWeapon} onEarnCoins={earnCoins} onGyro={() => void gyro(true)} gyroOn={gyroOn} onLeave={leave} />
        : inBombLobby && state ? <BombLobby state={state} you={you} fullscreen={fullscreen} send={send} onLeave={leave} onFullscreen={goFullscreen} />
        : inArenaLobby && state ? <ArenaLobby state={state} you={you} fullscreen={fullscreen} send={send} onLeave={leave} onFullscreen={goFullscreen} />
        : state?.state === "RESULTS" ? <Results state={state} you={you} send={send} onLeave={leave} />
        : <Lobby state={state} you={you} room={room} name={name} setName={setName} color={color} coins={armory.coins} fullscreen={fullscreen}
            setColor={c => { setColor(c); send({ type: "join", color: c }); }} join={joinRoom} leave={leave} send={send} onOpenArmory={() => setArmoryOpen(true)} onFullscreen={goFullscreen} />}
      {armoryOpen && !playing && (
        <ArmoryModal
          armory={armory}
          onBuy={buyWeapon}
          onEquip={equipWeapon}
          onClose={() => setArmoryOpen(false)}
        />
      )}
      {bombBanner && (
        <div className="pointer-events-none fixed left-1/2 top-16 z-40 -translate-x-1/2 rounded-full border border-red-400/80 bg-red-950/90 px-5 py-2 text-center text-sm font-black uppercase tracking-[0.18em] text-red-100 shadow-[0_0_28px_rgba(239,68,68,0.65)] backdrop-blur-md">
          {bombBanner}
        </div>
      )}
      {status && <div className="glass fixed left-1/2 top-24 -translate-x-1/2 px-4 py-2 text-sm z-20">{status}</div>}
    </main>
  );

  // Heading and elevation of the rear camera, valid in portrait and landscape.
  function onTilt(e: DeviceOrientationEvent) {
    if (e.alpha == null || e.beta == null || e.gamma == null) return;
    const r = Math.PI / 180, a = e.alpha * r, b = e.beta * r, g = e.gamma * r;
    const x = -Math.sin(g) * Math.cos(a) - Math.cos(g) * Math.sin(b) * Math.sin(a);
    const y = -Math.sin(g) * Math.sin(a) + Math.cos(g) * Math.sin(b) * Math.cos(a);
    const s = aim.current;
    if (!s.gyro) {
      s.gyro = true;
      setGyroOn(true);
    }
    const first = !s.rawYaw && !s.rawPitch;
    s.rawYaw = Math.atan2(x, y) / r;
    s.rawPitch = Math.asin(Math.max(-1, Math.min(1, -Math.cos(b) * Math.cos(g)))) / r;
    if (first) s.yaw0 = s.rawYaw;
    s.yaw = s.rawYaw - s.yaw0; s.pitch = s.rawPitch - s.pitch0;
  }
}
