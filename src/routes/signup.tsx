import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { Mail, Lock, User, Eye, EyeOff, ArrowRight, Loader2, CheckCircle2 } from "lucide-react";
import { BRAND } from "@/lib/brand";
import { isInvitationPath, rememberPostLoginPath } from "@/lib/invitations";
import { postLoginPath } from "@/lib/safe-redirect";
import { useAuthSession } from "@/lib/supabase/use-auth-session";
import {
  resendSignupConfirmation,
  signUpWithPassword,
  signInWithGoogle,
} from "@/lib/supabase/auth";

export const Route = createFileRoute("/signup")({
  component: Signup,
});

function Signup() {
  const navigate = useNavigate();
  const { user, loading: sessionLoading } = useAuthSession();
  const [show, setShow] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmationSent, setConfirmationSent] = useState(false);

  const [resendState, setResendState] = useState<"idle" | "sending" | "sent" | "failed">("idle");

  // `window` does not exist while this page is rendered on the server — reading it unguarded
  // threw there and silently forced the whole page to re-render in the browser.
  const [referredByCode] = useState(() =>
    typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("ref"),
  );
  // Where to go once signed up — only ever a safe app page (an invitation, for instance).
  // Read after the first render, as on the sign-in page: the server has no address bar, so
  // reading it while rendering gave the server and the browser different "Sign in" links, and
  // React keeps the server's href after such a mismatch — the link silently lost ?next=.
  const [nextPath, setNextPath] = useState<string | null>(null);
  const [nextPathRead, setNextPathRead] = useState(false);
  useEffect(() => {
    const next = new URLSearchParams(window.location.search).get("next");
    setNextPath(next ? postLoginPath(next) : null);
    setNextPathRead(true);
  }, []);

  const handleResend = async () => {
    setResendState("sending");
    const { error: resendError } = await resendSignupConfirmation(email, nextPath);
    setResendState(resendError ? "failed" : "sent");
  };

  useEffect(() => {
    // Wait for ?next= to be read, so an invitation is not skipped in favour of the dashboard.
    if (!nextPathRead) return;
    if (!sessionLoading && user) {
      if (nextPath) window.location.replace(nextPath);
      else navigate({ to: "/dashboard" });
    }
  }, [sessionLoading, user, navigate, nextPath, nextPathRead]);

  // Real click logging — best-effort, never blocks or affects the signup form. Runs once per
  // mount; the click endpoint itself dedupes repeat visits from the same browser.
  useEffect(() => {
    if (!referredByCode) return;
    fetch("/api/referrals/click", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: referredByCode }),
    }).catch(() => {});
  }, [referredByCode]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Enter your full name.");
    if (!email) return setError("Enter your email.");
    if (password.length < 8) return setError("Password must be at least 8 characters.");
    if (password !== confirmPassword) return setError("Passwords do not match.");

    setSubmitting(true);
    const { data, error: signUpError } = await signUpWithPassword(
      email,
      password,
      name.trim(),
      referredByCode,
      nextPath,
    );
    setSubmitting(false);
    if (signUpError) {
      setError(signUpError.message);
      return;
    }
    // A session on the returned user means email confirmation is disabled for this project —
    // otherwise Supabase requires the confirmation link before a session exists.
    if (data.session) {
      window.location.href = isInvitationPath(nextPath)
        ? (nextPath as string)
        : `/api/youtube/auth?returnTo=${encodeURIComponent(nextPath ?? "/dashboard")}&ifNeeded=1`;
      return;
    }
    setConfirmationSent(true);
  };

  const handleGoogle = async () => {
    setError(null);
    setGoogleSubmitting(true);
    if (nextPath) rememberPostLoginPath(nextPath);
    const { error: oauthError } = await signInWithGoogle();
    if (oauthError) {
      setError(oauthError.message);
      setGoogleSubmitting(false);
    }
  };

  // The sign-in page's layout and styles, so the two pages read as one.
  const inputClass =
    "h-12 w-full rounded-xl border border-border bg-accent/30 text-sm outline-none placeholder:text-muted-foreground focus:border-primary";
  const labelClass = "mb-2 block text-sm font-medium";
  const fieldIcon =
    "absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground";

  return (
    // One calm, centred card, as on sign-in. Follows the app theme (light by default); the grid
    // lines take the text colour, so one layer serves both.
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#f5f5f4] px-5 py-12 text-[#0c0c0c] dark:bg-[#0c0c0c] dark:text-white">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "linear-gradient(color-mix(in srgb, currentColor 5%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, currentColor 5%, transparent) 1px, transparent 1px)",
          backgroundSize: "28px 28px",
          maskImage: "radial-gradient(ellipse at 50% 40%, black 10%, transparent 65%)",
        }}
      />
      <div
        aria-hidden="true"
        className="landing-glow pointer-events-none absolute left-1/2 top-[12%] h-[28rem] w-[28rem] -translate-x-1/2 rounded-full blur-3xl"
        style={{
          background:
            "radial-gradient(circle, color-mix(in srgb, var(--primary) 22%, transparent) 0%, transparent 70%)",
        }}
      />

      <div className="relative w-full max-w-[420px]">
        <Link to="/landing" className="mx-auto mb-8 flex w-fit">
          <img src={BRAND.wordmark} alt="Tubify" width={480} height={248} className="h-10 w-auto" />
        </Link>

        <div className="rounded-[20px] border border-black/[0.08] bg-white p-7 shadow-[0_24px_60px_-28px_rgba(0,0,0,0.25)] sm:p-9 dark:border-white/[0.08] dark:bg-[#141414] dark:shadow-none">
          {confirmationSent ? (
            <div className="flex flex-col items-center gap-3 py-4 text-center">
              <CheckCircle2 className="h-10 w-10 text-success" />
              <h1 className="text-2xl font-semibold tracking-tight">Check your email</h1>
              <p className="text-sm text-black/55 dark:text-white/55">
                We sent a confirmation link to{" "}
                <span className="font-medium text-[#0c0c0c] dark:text-white">{email}</span>. Click
                it to activate your account.
              </p>
              <p className="text-xs text-black/45 dark:text-white/45">
                The link expires after a short while. Didn’t get it, or opened it too late?
              </p>
              <button
                type="button"
                onClick={handleResend}
                disabled={resendState === "sending"}
                className="text-sm font-medium text-primary hover:underline disabled:opacity-60"
              >
                {resendState === "sending" ? "Sending…" : "Resend confirmation email"}
              </button>
              {resendState === "sent" && (
                <p className="text-xs text-success">Sent. Check your inbox and spam folder.</p>
              )}
              {resendState === "failed" && (
                <p className="text-xs text-red-700 dark:text-red-300">
                  We couldn’t send it just now. Wait a minute and try again.
                </p>
              )}
              <Link to="/" className="mt-2 text-sm font-medium text-primary hover:underline">
                Back to sign in
              </Link>
            </div>
          ) : (
            <>
              <div className="text-center">
                <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
                <p className="mt-2 text-sm text-black/55 dark:text-white/55">
                  Start turning your channel into a sales engine
                </p>
              </div>

              <button
                type="button"
                onClick={handleGoogle}
                disabled={googleSubmitting || submitting}
                className="mt-7 flex h-12 w-full items-center justify-center gap-3 rounded-full border border-border bg-accent/40 text-sm font-medium transition-colors hover:bg-accent disabled:opacity-60"
              >
                {googleSubmitting ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <img src="https://www.google.com/favicon.ico" alt="Google" className="h-5 w-5" />
                )}
                Continue with Google
              </button>

              <div className="my-6 flex items-center gap-4">
                <div className="h-px flex-1 bg-black/[0.08] dark:bg-white/[0.08]" />
                <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-black/35 dark:text-white/35">
                  or
                </span>
                <div className="h-px flex-1 bg-black/[0.08] dark:bg-white/[0.08]" />
              </div>

              <form onSubmit={handleSubmit} className="space-y-5">
                {error && (
                  <p className="rounded-[12px] border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300">
                    {error}
                  </p>
                )}

                <div>
                  <label htmlFor="signup-name" className={labelClass}>
                    Full Name
                  </label>
                  <div className="relative">
                    <User className={fieldIcon} />
                    <input
                      id="signup-name"
                      type="text"
                      required
                      autoComplete="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Alex Rivera"
                      className={`${inputClass} pl-11 pr-4`}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="signup-email" className={labelClass}>
                    Email
                  </label>
                  <div className="relative">
                    <Mail className={fieldIcon} />
                    <input
                      id="signup-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@creator.io"
                      className={`${inputClass} pl-11 pr-4`}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="signup-password" className={labelClass}>
                    Password
                  </label>
                  <div className="relative">
                    <Lock className={fieldIcon} />
                    <input
                      id="signup-password"
                      type={show ? "text" : "password"}
                      required
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={`${inputClass} pl-11 pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShow((s) => !s)}
                      aria-label={show ? "Hide passwords" : "Show passwords"}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      {show ? (
                        <EyeOff className="h-[18px] w-[18px]" />
                      ) : (
                        <Eye className="h-[18px] w-[18px]" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="signup-confirm-password" className={labelClass}>
                    Confirm Password
                  </label>
                  <div className="relative">
                    <Lock className={fieldIcon} />
                    <input
                      id="signup-confirm-password"
                      type={show ? "text" : "password"}
                      required
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className={`${inputClass} pl-11 pr-4`}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || googleSubmitting}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      Create Account <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
                <p className="text-center text-xs text-black/45 dark:text-white/45">
                  By creating an account, you agree to our{" "}
                  <Link to="/terms" className="font-medium text-primary hover:underline">
                    Terms of Service
                  </Link>{" "}
                  and{" "}
                  <Link to="/privacy" className="font-medium text-primary hover:underline">
                    Privacy Policy
                  </Link>
                  .
                </p>
              </form>
            </>
          )}
        </div>

        {!confirmationSent && (
          <p className="mt-7 text-center text-sm text-black/50 dark:text-white/50">
            Already have an account?{" "}
            <a
              href={nextPath ? `/?next=${encodeURIComponent(nextPath)}` : "/"}
              className="font-semibold text-primary hover:underline"
            >
              Sign in
            </a>
          </p>
        )}
        <p className="mt-3 text-center text-sm">
          <Link
            to="/landing"
            className="text-black/40 transition-colors hover:text-black dark:text-white/40 dark:hover:text-white"
          >
            New to Tubify? See what it does →
          </Link>
        </p>

        <p className="mt-10 flex items-center justify-center gap-3 font-mono text-[11px] text-black/35 dark:text-white/35">
          <span>© {new Date().getFullYear()} Tubify</span>
          <span aria-hidden="true">·</span>
          <Link to="/privacy" className="hover:text-black dark:hover:text-white">
            Privacy
          </Link>
          <span aria-hidden="true">·</span>
          <Link to="/terms" className="hover:text-black dark:hover:text-white">
            Terms
          </Link>
        </p>
      </div>
    </main>
  );
}
