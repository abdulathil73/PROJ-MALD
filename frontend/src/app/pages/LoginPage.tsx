import React, { useState, useEffect, useRef } from "react";
import {
  RefreshCw, Lock, User
} from "lucide-react";
import { toast } from "sonner";

const DEFAULT_ADMIN_USER = {
  id: "usr-admin",
  employeeId: "EMP-001",
  employeeName: "System Administrator / Owner",
  role: "Admin",
  username: "admin",
  allowedFeatures: ["*"],
};

function LoginPage({ onLogin, embedded = false }: { onLogin: (user: any) => void; embedded?: boolean }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  // Explain why the user was signed out (e.g. their access period ended).
  const [signoutReason, setSignoutReason] = useState<string>("");
  useEffect(() => {
    try {
      const reason = sessionStorage.getItem("signout_reason");
      if (reason) {
        sessionStorage.removeItem("signout_reason");
        setSignoutReason(reason);
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches) {
      usernameRef.current?.focus();
    }
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password.trim()) {
      toast.error("Credentials cannot be left empty.");
      return;
    }
    
    if (username.trim().toLowerCase() === "admin" && password === "admin") {
      setLoading(true);
      setTimeout(() => {
        setLoading(false);
        toast.success("Merchant identity authorized. Loading manifest terminal…");
        onLogin(DEFAULT_ADMIN_USER);
      }, 450);
      return;
    }

    // Staff accounts are checked on the server, including their access period.
    setLoading(true);
    fetch("/api/users/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: username.trim(), password }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (res.ok && data?.user) {
          if (data.companyId) localStorage.setItem("active_company_id", data.companyId);
          toast.success(`Welcome, ${data.user.employeeName || data.user.username}.`);
          onLogin(data.user);
        } else {
          toast.error(data?.error || "Access Denied: Invalid credentials.", { duration: 8000 });
        }
      })
      .catch(() => toast.error("Cannot reach the server. Please try again."))
      .finally(() => setLoading(false));
  };

  const handleKeyDown = (e: React.KeyboardEvent, nextRef?: React.RefObject<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (nextRef) {
        nextRef.current?.focus();
      } else {
        handleSubmit(e);
      }
    }
  };

  const loginCard = (
    <div className="bg-white/90 border border-emerald-100 rounded-3xl shadow-xl shadow-emerald-700/5 overflow-hidden backdrop-blur-md w-full p-6 sm:p-8 space-y-6 flex flex-col items-center">
      <div className="flex flex-col items-center text-center w-full">
        <div
          className="w-12 h-12 rounded-xl bg-[#1F543D] border border-emerald-900/20 flex items-center justify-center mb-3 shadow-md shadow-emerald-950/15"
          aria-hidden="true"
        >
          <span className="text-white font-extrabold text-lg tracking-tight font-sans select-none">
            RJ
          </span>
        </div>
        <h2 className="text-xl font-bold font-serif text-emerald-900 tracking-wider">Merchant Portal Login</h2>
        <p className="text-[10px] font-mono text-emerald-700/80 mt-1 uppercase tracking-widest">Nuts, Spices & Produce Ledger</p>
      </div>

      {signoutReason && (
        <div role="alert" className="w-full rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-semibold text-red-700">
          {signoutReason}
        </div>
      )}

      <form onSubmit={handleSubmit} autoComplete="off" className="space-y-4 w-full">
        <div className="space-y-1.5">
          <label htmlFor="login-username" className="block text-[11px] font-mono text-emerald-900 uppercase font-semibold">Merchant ID</label>
          <div className="relative">
            <input
              ref={usernameRef}
              id="login-username"
              name="username"
              type="text"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              onChange={e => setUsername(e.target.value)}
              onKeyDown={e => handleKeyDown(e, passwordRef)}
              placeholder="Enter Merchant ID"
              className="w-full min-h-[44px] pl-10 pr-3 py-2 bg-white/80 border border-emerald-200 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/30 rounded-xl text-gray-800 text-base sm:text-sm placeholder-emerald-900/40 font-mono"
            />
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-700/70 pointer-events-none" aria-hidden="true">
              <User size={15} />
            </span>
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="login-password" className="block text-[11px] font-mono text-emerald-900 uppercase font-semibold">Clerk Passkey</label>
          <div className="relative">
            <input
              ref={passwordRef}
              id="login-password"
              name="password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              onKeyDown={e => handleKeyDown(e)}
              placeholder="Enter Passkey"
              className="w-full min-h-[44px] pl-10 pr-3 py-2 bg-white/80 border border-emerald-200 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/30 rounded-xl text-gray-800 text-base sm:text-sm placeholder-emerald-900/40 font-mono"
            />
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-700/70 pointer-events-none" aria-hidden="true">
              <Lock size={15} />
            </span>
          </div>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full min-h-[46px] py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold rounded-xl text-xs shadow-md shadow-emerald-500/25 uppercase tracking-widest flex items-center justify-center gap-2 font-serif transition-colors duration-200 cursor-pointer disabled:opacity-60"
        >
          {loading ? (
            <>
              <RefreshCw size={14} className="animate-spin" aria-hidden="true" />
              Connecting Ledger…
            </>
          ) : (
            "Connect Terminal"
          )}
        </button>
      </form>
    </div>
  );

  if (embedded) {
    return loginCard;
  }

  return (
    <div
      className="fixed inset-0 z-[90] min-h-[100dvh] flex items-center justify-center px-4 py-6 bg-[#FAF8F5] overflow-y-auto select-none"
      style={{
        backgroundImage: `radial-gradient(circle at center, rgba(16, 185, 129, 0.05) 0%, transparent 80%),
                          linear-gradient(rgba(16, 185, 129, 0.015) 1px, transparent 1px),
                          linear-gradient(90deg, rgba(16, 185, 129, 0.015) 1px, transparent 1px)`,
        backgroundSize: "100% 100%, 40px 40px, 40px 40px"
      }}
    >
      <style>{`
        @keyframes float-slow {
          0% { transform: translateY(0px) rotate(0deg); }
          50% { transform: translateY(-15px) rotate(5deg); }
          100% { transform: translateY(0px) rotate(0deg); }
        }
        @keyframes float-medium {
          0% { transform: translateY(0px) rotate(0deg); }
          50% { transform: translateY(-25px) rotate(-8deg); }
          100% { transform: translateY(0px) rotate(0deg); }
        }
        .animate-float-1 { animation: float-slow 6s ease-in-out infinite; }
        .animate-float-2 { animation: float-medium 7s ease-in-out infinite; }
      `}</style>

      {/* Floating background produce circles (hidden on small mobile screens to prevent crowding) */}
      <div aria-hidden="true" className="hidden sm:flex absolute top-[10%] left-[8%] w-14 h-14 rounded-full bg-rose-100/40 items-center justify-center text-xl animate-float-1">🍎</div>
      <div aria-hidden="true" className="hidden sm:flex absolute top-[15%] right-[10%] w-14 h-14 rounded-full bg-orange-100/40 items-center justify-center text-xl animate-float-2">🥕</div>
      <div aria-hidden="true" className="hidden sm:flex absolute bottom-[15%] left-[10%] w-14 h-14 rounded-full bg-emerald-100/40 items-center justify-center text-xl animate-float-2">🥑</div>
      <div aria-hidden="true" className="hidden sm:flex absolute bottom-[12%] right-[8%] w-14 h-14 rounded-full bg-amber-100/40 items-center justify-center text-xl animate-float-1">🌰</div>

      <div aria-hidden="true" className="absolute top-1/4 left-1/4 w-[350px] h-[350px] rounded-full bg-emerald-200/10 blur-[100px] animate-pulse duration-[5000ms]" />
      <div aria-hidden="true" className="absolute bottom-1/4 right-1/4 w-[300px] h-[300px] rounded-full bg-teal-200/10 blur-[100px] animate-pulse duration-[4000ms]" />

      <div className="relative w-full max-w-sm z-10">
        {loginCard}
      </div>
    </div>
  );
}


export default LoginPage;
