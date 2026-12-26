import { State, HEX } from "../types";
export default function Results({ state, you, send, onLeave }: { state: State; you: string; send(m: object): void; onLeave(): void }) {
  return (
    <div className="safe h-full overflow-y-auto">
      <div className="mx-auto max-w-md space-y-3 py-4">
        <h1 className="text-4xl font-black text-amber-300">Leaderboard</h1>
        {[...state.players].sort((a, b) => b.score - a.score).map((p, i) =>
          <div key={p.id} className="glass flex justify-between p-4 text-xl font-bold" style={{ color: HEX[p.color] }}>
            <span>{i + 1}. {p.name}{p.id === you && " (you)"}</span><span>{p.score}</span>
          </div>)}
        <button onClick={() => send({ type: "start_match", mode: state.mode })} className="btn w-full bg-cyan-400 text-slate-950">Rematch</button>
        <button onClick={onLeave} className="btn w-full">Leave room</button>
      </div>
    </div>
  );
}
