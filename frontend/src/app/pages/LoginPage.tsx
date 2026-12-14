import React, { useState, useEffect, useRef } from "react";
import { Lock, User, Eye, EyeOff, RefreshCw, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { RJBrandMark } from "../components/auth/RJBrandMark";
import {
  gsap,
  useGSAP,
  RJ_EASE,
  prefersReducedMotion,
  shakeElement,
} from "../utils/motion";

const DEFAULT_ADMIN_USER = {
  id: "usr-admin",
  employeeId: "EMP-001",
  employeeName: "System Administrator / Owner",
  role: "Admin",
  username: "admin",
  allowedFeatures: ["*"],
};

const OPERATING_BRANCHES = [
  { code: "CITY", name: "City Sales", godowns: 5, dotColor: "#F59E0B" },
  { code: "FBES", name: "F&B Evening Store", godowns: 4, dotColor: "#FB923C" },
  { code: "FBEF", name: "F&B Store Fihara", godowns: 3, dotColor: "#34D399" },
  { code: "ANNL", name: "Annlee Pvt Ltd", godowns: 4, dotColor: "#60A5FA" },
] as const;

type SubmitPhase = "idle" | "loading" | "success";

interface LoginPageProps {
  onLogin: (user: any) => void;
  embedded?: boolean;
  onReplayIntro?: () => void;
}

function LoginPage({ onLogin, embedded = false, onReplayIntro }: LoginPageProps) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("admin");
  const [showPassword, setShowPassword] = useState(false);
  const [submitPhase, setSubmitPhase] = useState<SubmitPhase>("idle");
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [invalidField, setInvalidField] = useState<"username" | "password" | "both" | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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

  // Focus Merchant ID on desktop viewports once entry settles
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches) {
      const focusTimer = window.setTimeout(() => {
        usernameRef.current?.focus();
      }, embedded ? 80 : 320);
      return () => window.clearTimeout(focusTimer);
    }
  }, [embedded]);

  // Choreographed GSAP entrance (compositor-only transforms + opacity, scoped via useGSAP)
  useGSAP(
    () => {
      const root = stageRef.current;
      if (!root) return;

      const reveals = root.querySelectorAll("[data-login-reveal]");
      const branches = root.querySelectorAll("[data-login-branch]");
      const brandRule = root.querySelector("[data-login-rule]");

      if (prefersReducedMotion()) {
        gsap.set([...reveals, ...branches], { autoAlpha: 1, y: 0 });
        if (brandRule) gsap.set(brandRule, { scaleX: 1 });
        return;
      }

      const tl = gsap.timeline({
        delay: embedded ? 0.02 : 0.14,
        defaults: { overwrite: "auto" },
      });

      if (brandRule) {
        tl.fromTo(
          brandRule,
          { scaleX: 0, transformOrigin: "0% 50%" },
          { scaleX: 1, duration: 0.56, ease: RJ_EASE.enter },
          0
        );
      }

      if (reveals.length) {
        tl.fromTo(
          reveals,
          { autoAlpha: 0, y: 12 },
          {
            autoAlpha: 1,
            y: 0,
            duration: 0.48,
            stagger: 0.055,
            ease: RJ_EASE.enter,
            clearProps: "transform",
          },
          0.04
        );
      }

      if (branches.length) {
        tl.fromTo(
          branches,
          { autoAlpha: 0, y: 10 },
          {
            autoAlpha: 1,
            y: 0,
            duration: 0.42,
            stagger: 0.045,
            ease: RJ_EASE.enter,
            clearProps: "transform",
          },
          0.18
        );
      }
    },
    { scope: stageRef, dependencies: [embedded] }
  );

  const triggerError = (
    message: string,
    field: "username" | "password" | "both" = "both",
    showToast = false
  ) => {
    setErrorMessage(message);
    setInvalidField(field);
    if (showToast) {
      toast.error(message, { duration: 6000 });
    }
    shakeElement(formRef.current);
  };

  const completeSignIn = (user: any, welcomeMessage: string) => {
    setErrorMessage("");
    setInvalidField(null);
    setSubmitPhase("success");
    toast.success(welcomeMessage);
    window.setTimeout(() => {
      if (!mountedRef.current) return;
      onLogin(user);
    }, prefersReducedMotion() ? 60 : 280);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitPhase !== "idle") return;

    const trimmedUser = username.trim();
    if (!trimmedUser || !password.trim()) {
      const missingField = !trimmedUser && !password.trim()
        ? "both"
        : !trimmedUser
          ? "username"
          : "password";
      const validationMsg =
        missingField === "username"
          ? "Enter your Merchant ID to continue."
          : missingField === "password"
            ? "Enter your Clerk Passkey to continue."
            : "Enter both Merchant ID and Clerk Passkey to continue.";
      triggerError(validationMsg, missingField, false);
      if (missingField === "password") {
        passwordRef.current?.focus();
      } else {
        usernameRef.current?.focus();
      }
      return;
    }

    setErrorMessage("");
    setInvalidField(null);

    if (trimmedUser.toLowerCase() === "admin" && password === "admin") {
      setSubmitPhase("loading");
      window.setTimeout(() => {
        if (!mountedRef.current) return;
        completeSignIn(
          DEFAULT_ADMIN_USER,
          "Merchant identity authorized. Loading manifest terminal…"
        );
      }, prefersReducedMotion() ? 80 : 320);
      return;
    }

    // Staff accounts are checked on the server, including their access period.
    setSubmitPhase("loading");
    fetch("/api/users/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: trimmedUser, password }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!mountedRef.current) return;
        if (res.ok && data?.user) {
          if (data.companyId) localStorage.setItem("active_company_id", data.companyId);
          completeSignIn(
            data.user,
            `Welcome, ${data.user.employeeName || data.user.username}.`
          );
        } else {
          setSubmitPhase("idle");
          triggerError(
            data?.error || "Access Denied: Invalid credentials.",
            "both",
            true
          );
        }
      })
      .catch(() => {
        if (!mountedRef.current) return;
        setSubmitPhase("idle");
        triggerError("Cannot reach the server. Check connection and try again.", "both", true);
      });
  };

  const handleKeyDown = (
    e: React.KeyboardEvent,
    nextRef?: React.RefObject<HTMLInputElement>
  ) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (nextRef) {
        nextRef.current?.focus();
      } else {
        handleSubmit(e);
      }
    }
  };

  const isBusy = submitPhase !== "idle";

  const authFormContent = (
    <div className="w-full">
      <div data-login-reveal className={embedded ? "flex items-center gap-3.5 pb-5 border-b border-[#E5EEE9]" : ""}>
        {embedded && <RJBrandMark variant="badge" size={42} />}
        <div>
          <h2
            className={
              embedded
                ? "text-lg font-bold tracking-[-0.015em] text-[#064E3B] leading-tight"
                : "text-[22px] sm:text-[24px] font-bold tracking-[-0.015em] text-[#064E3B] leading-tight"
            }
          >
            {embedded ? "Switch Operator Account" : "Merchant Portal"}
          </h2>
          <p className="text-[13px] text-[#466358] mt-1">
            {embedded
              ? "Authorize another employee session for the active terminal."
              : "Sign in to access your company ledger and godown terminal."}
          </p>
        </div>
      </div>

      {signoutReason && (
        <div
          role="alert"
          data-login-reveal
          className="mt-5 w-full rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
        >
          {signoutReason}
        </div>
      )}

      {errorMessage && (
        <div
          id="login-error-banner"
          role="alert"
          className="mt-4 w-full rounded-lg border border-red-200 bg-red-50/90 px-3.5 py-2.5 text-xs font-medium text-red-800"
        >
          {errorMessage}
        </div>
      )}

      <form
        ref={formRef}
        onSubmit={handleSubmit}
        noValidate
        className="mt-6 space-y-4.5 w-full"
      >
        {/* Merchant ID */}
        <div data-login-reveal className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="login-username"
              className="block text-[12.5px] font-semibold text-[#141D18]"
            >
              Merchant ID
            </label>
            <span className="text-[11px] font-mono text-[#526058]/80">
              Operator handle
            </span>
          </div>
          <div className="relative group">
            <span
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#466358] group-focus-within:text-[#065F46] transition-colors pointer-events-none"
              aria-hidden="true"
            >
              <User size={16} strokeWidth={1.85} />
            </span>
            <input
              ref={usernameRef}
              id="login-username"
              name="username"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              disabled={isBusy}
              aria-invalid={invalidField === "username" || invalidField === "both"}
              aria-describedby={errorMessage ? "login-error-banner" : undefined}
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (errorMessage) {
                  setErrorMessage("");
                  setInvalidField(null);
                }
              }}
              onKeyDown={(e) => handleKeyDown(e, passwordRef)}
              placeholder="Enter Merchant ID"
              className={`w-full min-h-[46px] pl-10 pr-3.5 py-2.5 bg-[#FBFDFB] border rounded-lg text-[#141D18] text-base sm:text-[14px] placeholder-[#526058]/50 font-mono transition-colors duration-150 focus:bg-white focus:outline-none focus:ring-2 ${
                invalidField === "username" || invalidField === "both"
                  ? "border-red-400 focus:border-red-500 focus:ring-red-500/20"
                  : "border-[#CBD8D1] hover:border-[#8DB0A0] focus:border-[#065F46] focus:ring-[#059669]/20"
              }`}
            />
          </div>
        </div>

        {/* Clerk Passkey */}
        <div data-login-reveal className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="login-password"
              className="block text-[12.5px] font-semibold text-[#141D18]"
            >
              Clerk Passkey
            </label>
          </div>
          <div className="relative group">
            <span
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#466358] group-focus-within:text-[#065F46] transition-colors pointer-events-none"
              aria-hidden="true"
            >
              <Lock size={16} strokeWidth={1.85} />
            </span>
            <input
              ref={passwordRef}
              id="login-password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              disabled={isBusy}
              aria-invalid={invalidField === "password" || invalidField === "both"}
              aria-describedby={errorMessage ? "login-error-banner" : undefined}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errorMessage) {
                  setErrorMessage("");
                  setInvalidField(null);
                }
              }}
              onKeyDown={(e) => handleKeyDown(e)}
              placeholder="••••••••"
              className={`w-full min-h-[46px] pl-10 pr-11 py-2.5 bg-[#FBFDFB] border rounded-lg text-[#141D18] text-base sm:text-[14px] placeholder-[#526058]/50 font-mono transition-colors duration-150 focus:bg-white focus:outline-none focus:ring-2 ${
                invalidField === "password" || invalidField === "both"
                  ? "border-red-400 focus:border-red-500 focus:ring-red-500/20"
                  : "border-[#CBD8D1] hover:border-[#8DB0A0] focus:border-[#065F46] focus:ring-[#059669]/20"
              }`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide clerk passkey" : "Show clerk passkey"}
              aria-pressed={showPassword}
              disabled={isBusy}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-9 h-9 rounded-md text-[#526058] hover:text-[#064E3B] hover:bg-[#065F46]/[0.06] transition-colors cursor-pointer"
            >
              {showPassword ? (
                <EyeOff size={16} strokeWidth={1.85} aria-hidden="true" />
              ) : (
                <Eye size={16} strokeWidth={1.85} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Submit CTA with tactile press feedback & smooth loading -> success state */}
        <div data-login-reveal className="pt-1">
          <button
            type="submit"
            disabled={isBusy}
            aria-busy={submitPhase === "loading"}
            className={`rj-btn-sheen w-full min-h-[48px] px-4 py-2.5 rounded-lg text-[13.5px] font-semibold tracking-[0.03em] text-white flex items-center justify-center gap-2 transition-all duration-200 cursor-pointer active:scale-[0.985] disabled:cursor-default ${
              submitPhase === "success"
                ? "bg-[#065F46]"
                : "bg-gradient-to-r from-[#065F46] via-[#059669] to-[#0D9488] hover:from-[#064E3B] hover:via-[#047857] hover:to-[#0F766E] shadow-[0_10px_24px_-10px_rgba(6,95,70,0.5)]"
            }`}
          >
            {submitPhase === "loading" && (
              <>
                <RefreshCw size={15} className="animate-spin" aria-hidden="true" />
                <span>Verifying credentials…</span>
              </>
            )}
            {submitPhase === "success" && (
              <>
                <svg
                  viewBox="0 0 20 20"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="square"
                  strokeLinejoin="miter"
                  aria-hidden="true"
                >
                  <polyline points="4 10.5 8.2 14.5 16 6.5" />
                </svg>
                <span>Terminal authorized</span>
              </>
            )}
            {submitPhase === "idle" && <span>Connect Terminal</span>}
          </button>
          <span className="sr-only" role="status" aria-live="polite">
            {submitPhase === "loading"
              ? "Verifying credentials"
              : submitPhase === "success"
                ? "Terminal authorized"
                : ""}
          </span>
        </div>
      </form>

      {/* Bottom Keyboard Guidance & Optional Replay Intro */}
      {!embedded && (
        <div
          data-login-reveal
          className="mt-7 pt-5 border-t border-[#E6EFEA] flex items-center justify-between gap-3 text-[11.5px] text-[#526058]"
        >
          <div className="hidden sm:flex items-center gap-1.5">
            <span>Press</span>
            <kbd className="px-1.5 py-0.5 rounded bg-[#F5F8F6] border border-[#D3E0D9] font-mono text-[10.5px] text-[#065F46]">
              Enter
            </kbd>
            <span>to advance and connect</span>
          </div>
          <span className="sm:hidden text-[11px] font-mono text-[#526058]/80">
            4 BRANCHES / 16 GODOWNS
          </span>

          {onReplayIntro && (
            <button
              type="button"
              onClick={onReplayIntro}
              className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#065F46] hover:text-[#064E3B] transition-colors cursor-pointer py-1"
            >
              <RotateCcw size={12} strokeWidth={2} aria-hidden="true" />
              <span>Replay intro</span>
            </button>
          )}
        </div>
      )}
    </div>
  );

  // Embedded mode for the in-workspace "Switch Employee Account" modal
  if (embedded) {
    return (
      <div
        ref={stageRef}
        className="w-full bg-white border border-[#D3E0D9] rounded-xl shadow-[0_22px_54px_-22px_rgba(6,78,59,0.3)] p-6 sm:p-7"
      >
        {authFormContent}
      </div>
    );
  }

  return (
    <div
      ref={stageRef}
      className="relative z-10 min-h-[100dvh] w-full flex flex-col items-center justify-center px-4 py-6 sm:px-6 sm:py-10 select-none"
    >
      {/* Architectural Split-Panel Login Frame */}
      <div
        style={{ viewTransitionName: "rj-login-shell" }}
        className="w-full max-w-[920px] grid grid-cols-1 lg:grid-cols-12 rounded-xl overflow-hidden bg-white border border-[#D3E0D9] shadow-[0_26px_64px_-28px_rgba(6,78,59,0.24)]"
      >
        {/* Left Brand Showcase Panel (Deep RJ Forest Emerald with white DAZ-style geometric architecture) */}
        <aside className="lg:col-span-5 relative overflow-hidden bg-gradient-to-br from-[#053B2D] via-[#064E3B] to-[#0B5A47] text-white p-6 sm:p-8 lg:p-9 flex flex-col justify-between">
          {/* Diagonal cargo-deck white architectural hairlines */}
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.14]"
            viewBox="0 0 420 560"
            preserveAspectRatio="xMidYMid slice"
            fill="none"
          >
            <g transform="rotate(-26 210 280)">
              <line x1="-80" y1="90" x2="540" y2="90" stroke="#FFFFFF" strokeWidth="1" />
              <line x1="-80" y1="190" x2="540" y2="190" stroke="#FFFFFF" strokeWidth="1" />
              <line x1="-80" y1="310" x2="540" y2="310" stroke="#FFFFFF" strokeWidth="1" />
              <line x1="-80" y1="430" x2="540" y2="430" stroke="#FFFFFF" strokeWidth="1" />
              <line x1="90" y1="-80" x2="90" y2="660" stroke="#FFFFFF" strokeWidth="1" />
              <line x1="250" y1="-80" x2="250" y2="660" stroke="#FFFFFF" strokeWidth="1" />
              <rect x="102" y="102" width="136" height="76" rx="2" fill="#FFFFFF" fillOpacity="0.1" />
              <rect x="262" y="322" width="124" height="96" rx="2" fill="#F59E0B" fillOpacity="0.16" />
              <rect x="262" y="202" width="84" height="96" rx="2" fill="#34D399" fillOpacity="0.14" />
            </g>
          </svg>

          {/* Top Brand Lockup (receives shared-element morph from Opening screen) */}
          <div className="relative z-10">
            <div className="flex items-center gap-3.5">
              <RJBrandMark
                variant="badge"
                size={52}
                viewTransitionName="rj-brand-mark"
                className="ring-white/25 shadow-none"
              />
              <div>
                <h1 className="text-[21px] sm:text-[23px] font-extrabold tracking-[0.09em] leading-none text-white">
                  RJ GROUP
                </h1>
                <p className="text-[13px] font-normal tracking-[0.04em] text-emerald-100/85 mt-1">
                  Of Companies
                </p>
              </div>
            </div>

            {/* Precision accent hairline */}
            <div
              data-login-rule
              className="h-[2px] w-full mt-6 mb-5 bg-gradient-to-r from-emerald-300/70 via-teal-300/55 to-amber-400/75"
            />

            <p
              data-login-reveal
              className="text-[17px] sm:text-[19px] font-semibold tracking-[-0.01em] leading-snug text-white"
            >
              Nuts, Spices &amp; Fresh Produce Ledger
            </p>
            <p
              data-login-reveal
              className="hidden sm:block text-[12.5px] leading-relaxed text-emerald-100/75 mt-2"
            >
              Multi-company wholesale trading, godown stock dispatch, shipment
              costing, and financial accounts.
            </p>
          </div>

          {/* Operating Companies Manifest (visible on desktop; compact on mobile) */}
          <div className="relative z-10 hidden lg:block mt-8 pt-6 border-t border-white/14">
            <p
              data-login-reveal
              className="text-[11px] font-medium text-emerald-100/70 mb-3"
            >
              Connected Operating Companies
            </p>
            <div className="grid grid-cols-2 gap-2">
              {OPERATING_BRANCHES.map((branch) => (
                <div
                  key={branch.code}
                  data-login-branch
                  className="rounded-md bg-white/[0.06] border border-white/10 px-2.5 py-2"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-semibold text-white/95">
                      <span
                        aria-hidden="true"
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: branch.dotColor }}
                      />
                      {branch.code}
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-emerald-200/75">
                      {branch.godowns} GD
                    </span>
                  </div>
                  <div className="text-[11px] text-emerald-100/80 truncate mt-1">
                    {branch.name}
                  </div>
                </div>
              ))}
            </div>

            <div
              data-login-reveal
              className="mt-5 flex items-center justify-between text-[11px] text-emerald-100/65"
            >
              <span>Malé &amp; Hulhumalé</span>
              <span className="font-mono tabular-nums text-emerald-200/85">
                16 GODOWNS
              </span>
            </div>
          </div>
        </aside>

        {/* Right Authentication Form Panel */}
        <section
          aria-label="Merchant login form"
          className="lg:col-span-7 bg-white p-6 sm:p-9 lg:p-11 flex flex-col justify-center"
        >
          {authFormContent}
        </section>
      </div>
    </div>
  );
}

export default LoginPage;
