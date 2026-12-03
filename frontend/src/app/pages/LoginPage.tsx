import React, { useState, useEffect, useRef } from "react";
import {
  Sparkles, RefreshCw, Lock, User
} from "lucide-react";
import { toast } from "sonner";

function LoginPage({ onLogin }: { onLogin: () => void }) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("admin");
  const [loading, setLoading] = useState(false);
  
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    usernameRef.current?.focus();
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password.trim()) {
      toast.error("Credentials cannot be left empty.");
      return;
    }
    
    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      if (username.toLowerCase() === "admin" && password === "admin") {
        toast.success("Merchant identity authorized. Loading manifest terminal...");
        onLogin();
      } else {
        toast.error("Access Denied: Invalid credentials.");
      }
    }, 1200);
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

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-[#FAF8F5] overflow-hidden select-none"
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

      {/* Floating background produce circles */}
      <div className="absolute top-[10%] left-[8%] w-14 h-14 rounded-full bg-rose-100/40 flex items-center justify-center text-xl animate-float-1">🍎</div>
      <div className="absolute top-[15%] right-[10%] w-14 h-14 rounded-full bg-orange-100/40 flex items-center justify-center text-xl animate-float-2">🥕</div>
      <div className="absolute bottom-[15%] left-[10%] w-14 h-14 rounded-full bg-emerald-100/40 flex items-center justify-center text-xl animate-float-2">🥑</div>
      <div className="absolute bottom-[12%] right-[8%] w-14 h-14 rounded-full bg-amber-100/40 flex items-center justify-center text-xl animate-float-1">🌰</div>

      <div className="absolute top-1/4 left-1/4 w-[350px] h-[350px] rounded-full bg-emerald-200/10 blur-[100px] animate-pulse duration-[5000ms]" />
      <div className="bottom-1/4 right-1/4 w-[300px] h-[300px] rounded-full bg-teal-200/10 blur-[100px] animate-pulse duration-[4000ms]" />

      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-sm px-4 z-10">
        {/* Centered Frosted Login Card */}
        <div className="bg-white/80 border border-emerald-100 rounded-3xl shadow-xl shadow-emerald-700/5 overflow-hidden backdrop-blur-md w-full p-8 space-y-6 flex flex-col items-center">
          
          <div className="flex flex-col items-center text-center w-full">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-emerald-400 to-teal-500 flex items-center justify-center mb-3 shadow-md shadow-emerald-200/50">
              <Sparkles size={24} className="text-white" />
            </div>
            <h2 className="text-xl font-bold font-serif text-emerald-900 tracking-wider">Merchant Portal Login</h2>
            <p className="text-[9px] font-mono text-emerald-600/80 mt-1 uppercase tracking-widest">Nuts, Spices & Produce Ledger</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 w-full">
            <div className="space-y-1">
              <label className="block text-[9px] font-mono text-emerald-800/80 uppercase font-semibold">Merchant ID</label>
              <div className="relative">
                <input
                  ref={usernameRef}
                  type="text"
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  onKeyDown={e => handleKeyDown(e, passwordRef)}
                  placeholder="admin..."
                  className="w-full pl-9 pr-3 py-2 bg-white/60 border border-emerald-200/60 focus:border-emerald-500/80 focus:ring-1 focus:ring-emerald-500/30 rounded-xl text-gray-800 text-xs placeholder-emerald-900/30 focus:outline-none font-mono"
                />
                <span className="absolute left-3 top-2.5 text-emerald-600/70">
                  <User size={13} />
                </span>
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-[9px] font-mono text-emerald-800/80 uppercase font-semibold">Clerk Passkey</label>
              <div className="relative">
                <input
                  ref={passwordRef}
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  onKeyDown={e => handleKeyDown(e)}
                  placeholder="admin..."
                  className="w-full pl-9 pr-3 py-2 bg-white/60 border border-emerald-200/60 focus:border-emerald-500/80 focus:ring-1 focus:ring-emerald-500/30 rounded-xl text-gray-800 text-xs placeholder-emerald-900/30 focus:outline-none font-mono"
                />
                <span className="absolute left-3 top-2.5 text-emerald-600/70">
                  <Lock size={13} />
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white font-bold rounded-xl text-xs shadow-md shadow-emerald-500/25 uppercase tracking-widest flex items-center justify-center gap-2 font-serif transition-all duration-200"
            >
              {loading ? (
                <>
                  <RefreshCw size={14} className="animate-spin" />
                  Connecting Ledger...
                </>
              ) : (
                "CONNECT TERMINAL (Enter)"
              )}
            </button>
          </form>

          <div className="text-[9px] font-mono text-center text-emerald-700/60 leading-normal border-t border-emerald-100/60 pt-4 w-full">
            Authorized manifest handlers only.<br />
            Prepopulated sandbox credentials: (<span className="text-emerald-600 font-bold">admin</span> / <span className="text-emerald-600 font-bold">admin</span>).
          </div>
        </div>
      </div>
    </div>
  );
}


export default LoginPage;
