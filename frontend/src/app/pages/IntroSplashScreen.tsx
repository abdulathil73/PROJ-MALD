import { useState, useEffect, useMemo } from "react";

// ─── Entry Animations & Login Screens ────────────────────────────────────────

function IntroSplashScreen({ onFinish }: { onFinish: () => void }) {
  const [progress, setProgress] = useState(0);
  const [fadeOut, setFadeOut] = useState(false);

  const finishNow = () => {
    setFadeOut(true);
    setTimeout(onFinish, 350);
  };

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced) {
      setProgress(100);
      const t = setTimeout(onFinish, 250);
      return () => clearTimeout(t);
    }

    const interval = setInterval(() => {
      setProgress(prev => {
        if (prev >= 100) {
          clearInterval(interval);
          setTimeout(() => {
            setFadeOut(true);
            setTimeout(onFinish, 600);
          }, 300);
          return 100;
        }
        return prev + 2;
      });
    }, 50);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === "Escape") {
        clearInterval(interval);
        setFadeOut(true);
        setTimeout(onFinish, 450);
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      clearInterval(interval);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onFinish]);

  // Determine active category text and phase
  const phase = useMemo(() => {
    if (progress < 25) return { text: "SCANNING SPICES INVENTORY...", cat: "spices" };
    if (progress < 50) return { text: "COUNTING NUTS & DRY FRUITS...", cat: "nuts" };
    if (progress < 75) return { text: "VERIFYING FRESH FRUIT CARGO...", cat: "fruits" };
    if (progress < 100) return { text: "CALIBRATING VEGETABLES REVENUE...", cat: "veggies" };
    return { text: "LEDGER SYNCED & SECURE!", cat: "ready" };
  }, [progress]);

  return (
    <div
      className={`fixed inset-0 z-[100] min-h-[100dvh] flex flex-col items-center justify-center px-5 bg-[#FAF8F5] text-gray-800 overflow-hidden select-none transition-opacity duration-500 ${
        fadeOut ? "opacity-0 scale-95 pointer-events-none" : "opacity-100"
      }`}
    >
      <style>{`
        @keyframes float-slow {
          0% { transform: translateY(0px) rotate(0deg); }
          50% { transform: translateY(-12px) rotate(5deg); }
          100% { transform: translateY(0px) rotate(0deg); }
        }
        @keyframes float-medium {
          0% { transform: translateY(0px) rotate(0deg); }
          50% { transform: translateY(-20px) rotate(-8deg); }
          100% { transform: translateY(0px) rotate(0deg); }
        }
        @keyframes float-fast {
          0% { transform: translateY(0px) rotate(0deg); }
          50% { transform: translateY(-16px) rotate(8deg); }
          100% { transform: translateY(0px) rotate(0deg); }
        }
        .animate-float-1 { animation: float-slow 6s ease-in-out infinite; }
        .animate-float-2 { animation: float-medium 7s ease-in-out infinite; }
        .animate-float-3 { animation: float-fast 5s ease-in-out infinite; }
      `}</style>

      {/* Background radial glow */}
      <div className="absolute w-[500px] h-[500px] rounded-full bg-emerald-100/40 blur-[100px] -z-10 animate-pulse duration-[3000ms]" />

      {/* Sequential Floating Produce Categories */}
      
      {/* PHASE 1: Spices (🌶️, 🌿) */}
      <div 
        className={`absolute top-[18%] left-[10%] w-16 h-16 rounded-full flex items-center justify-center text-2xl shadow-sm transition-all duration-500 animate-float-1 ${
          phase.cat === "spices" || phase.cat === "ready" 
            ? "scale-110 opacity-100 ring-2 ring-emerald-400 bg-emerald-500/10 shadow-emerald-200" 
            : "scale-90 opacity-20 bg-gray-100/30"
        }`}
      >
        🌶️
      </div>
      <div 
        className={`absolute bottom-[18%] right-[15%] w-16 h-16 rounded-full flex items-center justify-center text-2xl shadow-sm transition-all duration-500 animate-float-2 ${
          phase.cat === "spices" || phase.cat === "ready" 
            ? "scale-110 opacity-100 ring-2 ring-emerald-400 bg-emerald-500/10 shadow-emerald-200" 
            : "scale-90 opacity-20 bg-gray-100/30"
        }`}
      >
        🌿
      </div>

      {/* PHASE 2: Nuts & Dry Fruits (🥜, 🌰) */}
      <div 
        className={`absolute top-[15%] right-[22%] w-16 h-16 rounded-full flex items-center justify-center text-2xl shadow-sm transition-all duration-500 animate-float-3 ${
          phase.cat === "nuts" || phase.cat === "ready" 
            ? "scale-110 opacity-100 ring-2 ring-amber-400 bg-amber-500/10 shadow-amber-200" 
            : "scale-90 opacity-20 bg-gray-100/30"
        }`}
      >
        🥜
      </div>
      <div 
        className={`absolute bottom-[15%] left-[22%] w-16 h-16 rounded-full flex items-center justify-center text-2xl shadow-sm transition-all duration-500 animate-float-1 ${
          phase.cat === "nuts" || phase.cat === "ready" 
            ? "scale-110 opacity-100 ring-2 ring-amber-400 bg-amber-500/10 shadow-amber-200" 
            : "scale-90 opacity-20 bg-gray-100/30"
        }`}
      >
        🌰
      </div>

      {/* PHASE 3: Fresh Fruits (🍎, 🍇) */}
      <div 
        aria-hidden="true"
        className={`hidden sm:flex absolute top-[45%] right-[8%] w-14 h-14 rounded-full items-center justify-center text-xl shadow-sm transition-all duration-500 animate-float-2 ${
          phase.cat === "fruits" || phase.cat === "ready" 
            ? "scale-110 opacity-100 ring-2 ring-rose-400 bg-rose-500/10 shadow-rose-200" 
            : "scale-90 opacity-20 bg-gray-100/30"
        }`}
      >
        🍎
      </div>
      <div 
        aria-hidden="true"
        className={`hidden sm:flex absolute top-[48%] left-[8%] w-14 h-14 rounded-full items-center justify-center text-xl shadow-sm transition-all duration-500 animate-float-3 ${
          phase.cat === "fruits" || phase.cat === "ready" 
            ? "scale-110 opacity-100 ring-2 ring-rose-400 bg-rose-500/10 shadow-rose-200" 
            : "scale-90 opacity-20 bg-gray-100/30"
        }`}
      >
        🍇
      </div>

      {/* PHASE 4: Vegetables (🥕, 🥑) */}
      <div 
        className={`absolute top-[8%] left-[46%] w-14 h-14 rounded-full flex items-center justify-center text-xl shadow-sm transition-all duration-500 animate-float-1 ${
          phase.cat === "veggies" || phase.cat === "ready" 
            ? "scale-110 opacity-100 ring-2 ring-orange-400 bg-orange-500/10 shadow-orange-200" 
            : "scale-90 opacity-20 bg-gray-100/30"
        }`}
      >
        🥕
      </div>
      <div 
        className={`absolute bottom-[8%] left-[46%] w-14 h-14 rounded-full flex items-center justify-center text-xl shadow-sm transition-all duration-500 animate-float-2 ${
          phase.cat === "veggies" || phase.cat === "ready" 
            ? "scale-110 opacity-100 ring-2 ring-orange-400 bg-orange-500/10 shadow-orange-200" 
            : "scale-90 opacity-20 bg-gray-100/30"
        }`}
      >
        🥑
      </div>

      {/* Center Company Branding */}
      <div className="relative mb-6 flex flex-col items-center">
        <div
          className="relative z-10 w-16 h-16 rounded-2xl bg-[#1F543D] border border-emerald-900/20 flex items-center justify-center shadow-md shadow-emerald-950/20 animate-bounce duration-[1800ms]"
          aria-hidden="true"
        >
          <span className="text-white font-extrabold text-2xl tracking-tight font-sans select-none">
            RJ
          </span>
        </div>
        <div className="absolute -inset-1 rounded-2xl bg-[#1F543D]/35 blur opacity-40 animate-pulse" aria-hidden="true" />
      </div>

      <h1 className="text-xl sm:text-3xl font-extrabold tracking-[0.14em] sm:tracking-[0.2em] text-emerald-800 font-serif mb-2 text-center select-none">
        RJ GROUP OF COMPANIES
      </h1>
      <p className="text-[10px] sm:text-xs text-emerald-700/80 font-mono tracking-[0.2em] sm:tracking-[0.3em] uppercase mb-10 sm:mb-12 text-center select-none">
        Nuts, Spices & Fresh Produce Ledger
      </p>

      {/* Progress loader */}
      <div className="w-full max-w-xs space-y-2 relative z-10">
        <div className="flex justify-between items-center text-[10px] font-mono text-emerald-800/80">
          <span className="truncate pr-2">{phase.text}</span>
          <span className="tabular-nums shrink-0">{progress}%</span>
        </div>
        <div className="h-1.5 bg-emerald-100/70 rounded-full overflow-hidden border border-emerald-200/20" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Loading progress">
          <div
            className="h-full bg-gradient-to-r from-emerald-400 via-teal-400 to-amber-300 rounded-full transition-transform duration-75 origin-left"
            style={{ transform: `scaleX(${progress / 100})` }}
          />
        </div>
      </div>

      <button
        type="button"
        onClick={finishNow}
        className="mt-10 sm:mt-14 min-h-[44px] px-4 py-2 rounded-lg text-xs font-mono text-emerald-800/80 hover:text-emerald-950 hover:bg-emerald-100/60 transition-colors relative z-10 cursor-pointer"
      >
        Skip Intro <span className="hidden sm:inline">(Press Enter or Esc)</span>
      </button>
    </div>
  );
}


export default IntroSplashScreen;
