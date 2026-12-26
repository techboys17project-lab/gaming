import { useEffect, useRef, useState } from "react";
import { Net } from "./ws";
import { sfx, unlock } from "./audio";
import { State, Color } from "./types";
import Lobby from "./components/Lobby";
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
  const net = useRef<Net | null>(null);
  const events = useRef({ hit: 0, damage: 0 });
  const offset = useRef(0);
  const aim = useRef<Aim>({ yaw: 0, pitch: 0, rawYaw: 0, rawPitch: 0, yaw0: 0, pitch0: 0, gyro: false });
  const profile = useRef({ name, color });
  profile.current = { name, color };

  useEffect(() => { store.setItem("name", name); store.setItem("color", color); }, [name, color]);
  useEffect(() => {
    if (!room) return;
    store.setItem("room", room);
    const n = new Net(room, () => new URLSearchParams({ player_id: pid, name: profile.current.name || "Player", color: profile.current.color }).toString(), m => {
      if (m.type === "state") { offset.current = m.now - Date.now() / 1000; setState(m); }
      else if (m.type === "welcome") setYou(m.you);
      else if (m.type === "hit") { events.current.hit = performance.now(); sfx.hit(); }
      else if (m.type === "damaged") { events.current.damage = performance.now(); sfx.damage(); navigator.vibrate?.(120); }
    }, setStatus);
    net.current = n;
    return () => { n.close(); setState(null); setStatus(""); };
  }, [room]);

  const count = state?.state === "COUNTDOWN" ? Math.ceil(state.left) : 0;
  useEffect(() => { if (count) sfx.count(); }, [count]);

  const gyro = async () => {
    unlock();
    const D = window.DeviceOrientationEvent as any;
    if (!D) return setStatus("No motion sensor. Drag to aim.");
    try { if (D.requestPermission && (await D.requestPermission()) !== "granted") return setStatus("Motion denied. Drag to aim."); }
    catch { return setStatus("Motion unavailable. Drag to aim."); }
    aim.current.gyro = true; setStatus("");
    window.addEventListener("deviceorientation", onTilt);
  };
  const leave = () => { store.removeItem("room"); setRoom(""); };
  const send = (m: object) => net.current?.send(m);
  const me = state?.players.find(p => p.id === you);
  const playing = state && me && (state.state === "COUNTDOWN" || state.state === "PLAYING");

  return (
    <main className="h-full" onPointerDownCapture={unlock}>
      {playing ? <ArenaCanvas state={state} me={me} send={send} aim={aim} events={events} offset={offset} onGyro={gyro} onLeave={leave} />
        : state?.state === "RESULTS" ? <Results state={state} you={you} send={send} onLeave={leave} />
        : <Lobby state={state} you={you} room={room} name={name} setName={setName} color={color}
            setColor={c => { setColor(c); send({ type: "join", color: c }); }} join={c => { unlock(); setRoom(c); }} leave={leave} send={send} onGyro={gyro} />}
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
    const first = !s.rawYaw && !s.rawPitch;
    s.rawYaw = Math.atan2(x, y) / r;
    s.rawPitch = Math.asin(Math.max(-1, Math.min(1, -Math.cos(b) * Math.cos(g)))) / r;
    if (first) s.yaw0 = s.rawYaw;
    s.yaw = s.rawYaw - s.yaw0; s.pitch = s.rawPitch - s.pitch0;
  }
}
