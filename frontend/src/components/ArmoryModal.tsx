import { ArmoryState } from "../armory";
import { Weapon } from "../types";
import { WEAPON_ORDER, WEAPON_STATS } from "../weapons";

interface Props {
  armory: ArmoryState;
  onBuy(weapon: Weapon): void;
  onEquip(weapon: Weapon): void;
  onClose(): void;
}

const WeaponFallbackIcon = ({ weapon }: { weapon: Weapon }) => {
  if (weapon === "plasma") {
    return (
      <svg viewBox="0 0 64 32" fill="none" className="h-12 w-24 text-cyan-300" aria-hidden="true">
        <rect x="6" y="10" width="38" height="12" rx="4" fill="currentColor" opacity="0.22" stroke="currentColor" strokeWidth="2" />
        <rect x="44" y="13" width="14" height="6" rx="2" fill="currentColor" />
        <circle cx="24" cy="16" r="3" fill="#fff" />
        <path d="M12 22l-3 7h8l2-7" fill="currentColor" opacity="0.65" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 32" fill="none" className="h-12 w-24 text-amber-300" aria-hidden="true">
      <rect x="4" y="11" width="44" height="9" rx="2" fill="currentColor" opacity="0.22" stroke="currentColor" strokeWidth="2" />
      <rect x="48" y="13" width="12" height="5" rx="1" fill="currentColor" />
      <rect x="18" y="7" width="16" height="4" rx="1" fill="currentColor" />
      <path d="M18 20l-2 9h6l2-9" fill="currentColor" opacity="0.7" />
      <path d="M32 20l2 7h5l-1-7" fill="currentColor" opacity="0.5" />
    </svg>
  );
};

export default function ArmoryModal({ armory, onBuy, onEquip, onClose }: Props) {
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-slate-950/75 p-3 backdrop-blur-sm"
      onPointerDown={e => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass max-h-[90vh] w-full max-w-2xl overflow-y-auto border border-white/15 bg-slate-950/90 p-4 shadow-2xl">
        {/* Header */}
        <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2.5">
          <div>
            <h2 className="text-lg font-black italic tracking-wider text-white">
              ARMORY <span className="text-red-500">STORE</span>
            </h2>
            <p className="text-[11px] text-slate-400">Unlock &amp; equip weapons with coins earned in combat</p>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-400/15 px-3 py-1">
              <span className="grid h-4 w-4 place-items-center rounded-full bg-amber-400 text-[10px] font-black text-slate-950">
                $
              </span>
              <span className="font-mono text-sm font-black text-amber-200">{armory.coins}</span>
            </div>
            <button
              onClick={onClose}
              aria-label="Close armory"
              className="grid h-8 w-8 place-items-center rounded-full border border-white/15 bg-white/5 text-sm font-bold text-slate-200 hover:bg-white/15"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Weapon cards grid */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {WEAPON_ORDER.map(id => {
            const spec = WEAPON_STATS[id];
            const owned = armory.owned.includes(id);
            const equipped = armory.equipped === id;
            const canAfford = armory.coins >= spec.price;

            return (
              <div
                key={id}
                className={`flex flex-col justify-between gap-2.5 rounded-xl border p-3 transition ${
                  equipped
                    ? "border-red-500/80 bg-gradient-to-br from-red-600/20 to-slate-900/90"
                    : owned
                      ? "border-white/20 bg-slate-900/75"
                      : "border-white/10 bg-slate-950/75"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-black tracking-wider text-white">{spec.label}</div>
                    <div className="text-[11px] text-slate-400">{spec.description}</div>
                  </div>
                  {equipped ? (
                    <span className="rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-black uppercase text-white">
                      Equipped
                    </span>
                  ) : owned ? (
                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-black uppercase text-emerald-300">
                      Owned
                    </span>
                  ) : (
                    <span className="rounded bg-amber-400/20 px-1.5 py-0.5 font-mono text-[10px] font-black text-amber-300">
                      ${spec.price}
                    </span>
                  )}
                </div>

                {/* Weapon sprite or clean SVG fallback */}
                <div className="grid h-16 place-items-center overflow-hidden rounded-lg bg-slate-950/65">
                  {spec.imageUrl ? (
                    <img
                      src={spec.imageUrl}
                      alt={spec.label}
                      className={
                        spec.imageUrl.endsWith(".jpg")
                          ? "h-full w-full object-cover object-center"
                          : "h-14 w-full object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.7)]"
                      }
                    />
                  ) : (
                    <WeaponFallbackIcon weapon={id} />
                  )}
                </div>

                {/* Compact stats */}
                <div className="flex items-center justify-between text-[10px] font-bold text-slate-300">
                  <span>
                    Body <span className="font-mono text-emerald-300">+{spec.bodyScore}</span> · Head{" "}
                    <span className="font-mono text-rose-400">{spec.headScore}</span>
                  </span>
                  <span className="font-mono text-slate-400">{(spec.cooldown / 1000).toFixed(2)}s</span>
                </div>

                {/* Action button */}
                {equipped ? (
                  <button
                    disabled
                    className="w-full rounded-lg bg-white/10 py-1.5 text-[11px] font-black uppercase tracking-wider text-slate-300"
                  >
                    Active
                  </button>
                ) : owned ? (
                  <button
                    onClick={() => onEquip(id)}
                    className="w-full rounded-lg bg-white py-1.5 text-[11px] font-black uppercase tracking-wider text-slate-950 hover:bg-slate-200"
                  >
                    Equip
                  </button>
                ) : (
                  <button
                    disabled={!canAfford}
                    onClick={() => onBuy(id)}
                    className="w-full rounded-lg bg-amber-400 py-1.5 text-[11px] font-black uppercase tracking-wider text-slate-950 hover:bg-amber-300 disabled:opacity-40"
                  >
                    {canAfford ? `Unlock ($${spec.price})` : `Need $${spec.price - armory.coins} more`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
