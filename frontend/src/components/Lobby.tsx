import { useState } from "react";
import { State, Color, Mode, HEX } from "../types";

interface Props { state: State | null; you: string; room: string; name: string; color: Color; setName(n: string): void; setColor(c: Color): void; join(c: string): void; leave(): void; send(m: object): void; onGyro(): void; }

export default function Lobby(p: Props) {
  const [code, setCode] = useState("");
  const [mode, setMode] = useState<Mode>("coop");
  const create = () => p.join(Array.from({ length: 4 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ"[Math.floor(Math.random() * 24)]).join(""));
  const host = p.state?.host === p.you;
  return (
    <div className="safe h-full overflow-y-auto">
      <div className="mx-auto max-w-md space-y-4 py-4">
        <h1 className="text-5xl font-black italic text-cyan-300 [text-shadow:0_0_24px_#22d3ee]">Light Wars AR</h1>
        <div className="flex gap-3">
          {(Object.keys(HEX) as Color[]).map(c => <button key={c} aria-label={c} onClick={() => p.setColor(c)} className="h-12 flex-1 rounded-xl border-4" style={{ background: HEX[c], borderColor: p.color === c ? "#fff" : "transparent" }} />)}
        </div>
        {!p.room ? <>
          <input value={p.name} onChange={e => p.setName(e.target.value)} maxLength={16} placeholder="Your name" className="glass w-full p-4 text-lg" />
          <button onClick={create} className="btn w-full bg-cyan-400 text-slate-950">Create room</button>
          <div className="flex gap-2">
            <input value={code} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} maxLength={4} placeholder="Code" className="glass min-w-0 flex-1 p-3 text-center text-2xl tracking-widest" />
            <button disabled={code.length !== 4} onClick={() => p.join(code)} className="btn bg-fuchsia-500">Join room</button>
          </div>
        </> : <>
          <div className="glass p-4">
            <div className="text-slate-300">Room code</div>
            <div className="text-5xl font-black tracking-[.3em] text-amber-300">{p.room}</div>
            <ul className="mt-3 space-y-1">{p.state?.players.map(x => <li key={x.id} className="font-bold" style={{ color: HEX[x.color], opacity: x.online ? 1 : 0.4 }}>{x.name}{x.id === p.state.host ? " (host)" : ""}{x.id === p.you ? " (you)" : ""}</li>) ?? <li>Connecting…</li>}</ul>
          </div>
          {host && <div className="flex gap-2">
            {(["coop", "pvp"] as Mode[]).map(m => <button key={m} onClick={() => setMode(m)} className={`btn flex-1 ${mode === m ? "bg-fuchsia-500" : "glass"}`}>{m === "coop" ? "Drone waves" : "Color-tag PvP"}</button>)}
          </div>}
          <button onClick={p.onGyro} className="btn glass w-full">Enable Gyro / Motion</button>
          <button disabled={!host} onClick={() => p.send({ type: "start_match", mode })} className="btn w-full bg-cyan-400 text-slate-950">{host ? "Start match" : "Waiting for host"}</button>
          <button onClick={p.leave} className="btn w-full">Leave room</button>
        </>}
      </div>
    </div>
  );
}
