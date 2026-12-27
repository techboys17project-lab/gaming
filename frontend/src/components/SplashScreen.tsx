import { useEffect, useState } from "react";

interface Props {
  onEnter(): void;
}

export default function SplashScreen({ onEnter }: Props) {
  const [leaving, setLeaving] = useState(false);

  const enter = () => {
    if (leaving) return;
    setLeaving(true);
    window.setTimeout(onEnter, 360);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      enter();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [leaving]);

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="Enter Warzone"
      onClick={enter}
      className={`fixed inset-0 z-50 cursor-pointer overflow-hidden bg-black transition-opacity duration-300 ${
        leaving ? "opacity-0" : "opacity-100"
      }`}
    >
      <img
        src="/splash.jpg"
        alt="Warzone — Press any key to enter"
        className="h-full w-full select-none object-cover object-center"
        draggable={false}
      />
      {/* Subtle breathing red glow behind the PLAY / PRESS ANY KEY area */}
      <div
        className="pointer-events-none absolute left-1/2 top-[67%] h-20 w-72 -translate-x-1/2 -translate-y-1/2 animate-pulse rounded-full bg-red-600/20 blur-2xl"
      />
    </div>
  );
}
