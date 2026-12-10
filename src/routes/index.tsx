import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { isInvitationPath, rememberPostLoginPath } from "@/lib/invitations";
import { useEffect, useState, type FormEvent } from "react";
import { Mail, Lock, Eye, EyeOff, ArrowRight, Loader2 } from "lucide-react";
import { HeroShowcase } from "@/components/landing/HeroShowcase";
import { BRAND } from "@/lib/brand";
import { useAuthSession } from "@/lib/supabase/use-auth-session";
import { postLoginPath } from "@/lib/safe-redirect";
import {
  challengeMfaFactor,
  getMfaAssuranceLevel,
  listMfaFactors,
  resendSignupConfirmation,
  signInWithPassword,
  signInWithGoogle,
  verifyMfaFactor,
} from "@/lib/supabase/auth";

export const Route = createFileRoute("/")({
  component: Login,
});

function Login() {
  const navigate = useNavigate();
  const { user, loading: sessionLoading } = useAuthSession();
  const [show, setShow] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [mfaChallengeId, setMfaChallengeId] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");

  const [resendState, setResendState] = useState<
    "idle" | "needsEmail" | "sending" | "sent" | "failed"
  >("idle");
  const [linkExpired, setLinkExpired] = useState(false);
  // Sent here because a session was missing or had expired (e.g. clicking "Connect channel"):
  // where to return after signing in — always a safe app page (postLoginPath) — and why.
  // Read after the first render (the server has no address bar), so both render the same.
  // undefined until the address has been read; then a safe page, or null for "none".
  const [nextPath, setNextPath] = useState<string | null | undefined>(undefined);
  const [sessionExpired, setSessionExpired] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const next = params.get("next");
    setNextPath(next ? postLoginPath(next) : null);
    setSessionExpired(params.get("reason") === "session_expired");
  }, []);
  // After signing in: the remembered page, through the same "connect YouTube if needed" step.
  // An invitation opens straight away (the person is joining another workspace, not connecting
  // a channel of their own).
  const afterSignIn = isInvitationPath(nextPath)
    ? (nextPath as string)
    : `/api/youtube/auth?returnTo=${encodeURIComponent(nextPath ?? "/dashboard")}&ifNeeded=1`;

  useEffect(() => {
    if (sessionLoading || !user || mfaRequired || nextPath === undefined) return;
    if (nextPath) window.location.replace(nextPath);
    else navigate({ to: "/dashboard" });
  }, [sessionLoading, user, mfaRequired, navigate, nextPath]);

  // /auth/callback sends people back here with ?auth_error=... when an emailed link or Google
  // sign-in could not be completed (most often a confirmation link opened after it expired).
  // Without this they simply landed on the sign-in page with no explanation.
  useEffect(() => {
    const authError = new URLSearchParams(window.location.search).get("auth_error");
    if (!authError) return;
    setError(
      authError === "missing_code"
        ? "That link is invalid or has expired. If you were confirming your email, enter it below and choose “Resend confirmation email” — otherwise just sign in."
        : "We couldn't complete that sign-in. Please try again.",
    );
    // Offer the resend straight away for an expired link — no need to attempt a sign-in first.
    setLinkExpired(authError === "missing_code");
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const needsConfirmation = linkExpired || Boolean(error && /not confirmed/i.test(error));
  const handleResend = async () => {
    if (!email.trim()) {
      setResendState("needsEmail");
      return;
    }
    setResendState("sending");
    const { error: resendError } = await resendSignupConfirmation(email);
    setResendState(resendError ? "failed" : "sent");
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email || !password) {
      setError("Enter your email and password.");
      return;
    }
    setMfaRequired(true);
    setSubmitting(true);
    const { error: signInError } = await signInWithPassword(email, password);
    if (signInError) {
      setSubmitting(false);
      setMfaRequired(false);
      setError(signInError.message);
      return;
    }
    const { data: assurance, error: assuranceError } = await getMfaAssuranceLevel();
    if (assuranceError) {
      setSubmitting(false);
      setMfaRequired(false);
      setError("We couldn't verify your sign-in security level. Try again.");
      return;
    }
    if (assurance.nextLevel === "aal2" && assurance.currentLevel !== "aal2") {
      const { data: factors, error: factorError } = await listMfaFactors();
      const factor = factors?.totp.find(
        (item: { id: string; status: string }) => item.status === "verified",
      );
      if (factorError || !factor) {
        setSubmitting(false);
        setMfaRequired(false);
        setError("Two-factor authentication is required, but no authenticator is available.");
        return;
      }
      const { data: challenge, error: challengeError } = await challengeMfaFactor(factor.id);
      if (challengeError || !challenge) {
        setSubmitting(false);
        setMfaRequired(false);
        setError("Couldn't start two-factor verification. Try again.");
        return;
      }
      setMfaFactorId(factor.id);
      setMfaChallengeId(challenge.id);
      setSubmitting(false);
      return;
    }
    setSubmitting(false);
    setMfaRequired(false);
    window.location.href = afterSignIn;
  };

  const handleMfaVerify = async (event: FormEvent) => {
    event.preventDefault();
    if (!mfaFactorId || !mfaChallengeId || !/^\d{6}$/.test(mfaCode)) {
      setError("Enter the 6-digit code from your authenticator app.");
      return;
    }
    setSubmitting(true);
    const { error: verifyError } = await verifyMfaFactor(mfaFactorId, mfaChallengeId, mfaCode);
    setSubmitting(false);
    if (verifyError) {
      setError("The verification code is incorrect. Check your authenticator app and try again.");
      return;
    }
    window.location.href = afterSignIn;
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
    // On success the browser navigates away to Google, so no further state update is needed here.
  };

  // The landing page's look: near-black, #141414 tiles with thin white borders, mono labels.
  const inputClass =
    "h-12 w-full rounded-[12px] border border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-white/[0.03] text-sm text-[#0c0c0c] dark:text-white outline-none transition-colors placeholder:text-black/30 dark:placeholder:text-white/30 focus:border-primary focus:ring-4 focus:ring-primary/15";
  const labelClass =
    "font-mono text-[11px] uppercase tracking-wider text-black/45 dark:text-white/45";
  const primaryButton =
    "flex h-12 w-full items-center justify-center gap-2 rounded-[12px] bg-primary text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/20 transition-colors hover:bg-primary/90 disabled:opacity-60";
  const errorNote =
    "rounded-[12px] border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300";

  return (
    <div className="grid min-h-screen bg-[#f5f5f4] text-[#0c0c0c] lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] dark:bg-[#0c0c0c] dark:text-white">
      {/* Brand panel (desktop): the pitch, and the product itself. */}
      <aside
        className="relative hidden flex-col justify-between overflow-hidden border-r border-white/[0.06] p-12 text-white lg:flex"
        style={{
          background: "radial-gradient(circle at 22% 20%, #111111 0%, #0e0e0e 45%, #0c0c0c 100%)",
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.035) 1px, transparent 1px)",
            backgroundSize: "24px 24px",
            maskImage: "radial-gradient(ellipse at 30% 30%, black 10%, transparent 70%)",
          }}
        />
        <div
          aria-hidden="true"
          className="landing-glow pointer-events-none absolute -left-24 -top-24 h-96 w-96 rounded-full blur-3xl"
          style={{
            background:
              "radial-gradient(circle, color-mix(in srgb, var(--primary) 35%, transparent) 0%, transparent 70%)",
          }}
        />

        <Link to="/landing" className="relative inline-flex w-fit items-center">
          <img src={BRAND.wordmark} alt="Tubify" width={480} height={248} className="h-9 w-auto" />
        </Link>

        <div className="relative">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-white/40">
            For creators who run a business
          </p>
          <h2 className="mt-3 max-w-lg text-4xl font-semibold leading-[1.1] tracking-tight">
            Turn your YouTube channel into a revenue engine.
          </h2>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-white/55">
            Revenue, deals, links and comments for every video, in one dashboard.
          </p>
          <div className="mt-10 max-w-[34rem]">
            <HeroShowcase />
          </div>
        </div>

        <p className="relative font-mono text-[11px] text-white/35">
          © {new Date().getFullYear()} Tubify
        </p>
      </aside>

      {/* The form */}
      <main className="relative flex flex-col items-center justify-center overflow-hidden px-5 py-12 sm:px-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-32 top-1/3 h-80 w-80 rounded-full bg-primary/10 blur-3xl"
        />
        <div className="relative w-full max-w-[420px]">
          <Link to="/landing" className="mb-10 flex justify-center lg:hidden">
            <img
              src={BRAND.wordmark}
              alt="Tubify"
              width={480}
              height={248}
              className="h-9 w-auto"
            />
          </Link>

          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-black/40 dark:text-white/40">
            {mfaFactorId ? "Security check" : "Sign in"}
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">
            {mfaFactorId ? "Two-factor authentication" : "Welcome back"}
          </h1>
          <p className="mt-2 text-[15px] text-black/55 dark:text-white/55">
            {mfaFactorId
              ? "Enter the 6-digit code from your authenticator app."
              : "Sign in to your creator dashboard"}
          </p>

          <div className="mt-8 rounded-[16px] border border-black/[0.08] dark:border-white/[0.08] bg-white shadow-sm dark:bg-[#141414] dark:shadow-none p-6 sm:p-7">
            <button
              type="button"
              onClick={handleGoogle}
              disabled={googleSubmitting || submitting}
              className="flex h-12 w-full items-center justify-center gap-3 rounded-[12px] border border-black/10 dark:border-white/10 bg-black/[0.04] dark:bg-white/[0.04] text-sm font-semibold text-[#0c0c0c] dark:text-white transition-colors hover:border-black/20 dark:hover:border-white/20 hover:bg-black/[0.08] dark:hover:bg-white/[0.08] disabled:opacity-60"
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

            {mfaFactorId ? (
              <form onSubmit={handleMfaVerify} className="space-y-5">
                {error && <p className={errorNote}>{error}</p>}
                <input
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={mfaCode}
                  onChange={(event) => setMfaCode(event.target.value.replace(/\D/g, ""))}
                  className={`${inputClass} px-4 text-center font-mono text-lg tracking-[0.5em]`}
                  placeholder="000000"
                />
                <button type="submit" disabled={submitting} className={primaryButton}>
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Verify"}
                </button>
                <p className="text-center text-sm text-black/50 dark:text-white/50">
                  Lost your device? Contact support to regain access.
                </p>
              </form>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5">
                {sessionExpired && !error && (
                  <p
                    role="status"
                    className="rounded-[12px] border border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-white/[0.03] px-3.5 py-2.5 text-sm text-black/60 dark:text-white/60"
                  >
                    Your session has expired. Sign in again to continue — you’ll go straight back to
                    where you were.
                  </p>
                )}
                {error && <p className={errorNote}>{error}</p>}

                <div>
                  <label htmlFor="signin-email" className={`mb-2 block ${labelClass}`}>
                    Email
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-black/35 dark:text-white/35" />
                    <input
                      id="signin-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@creator.io"
                      className={`${inputClass} pl-12 pr-5`}
                    />
                  </div>
                  {/* Directly under the email field it depends on. */}
                  {needsConfirmation && (
                    <p className="mt-2 text-sm text-black/55 dark:text-white/55">
                      {resendState === "sent" ? (
                        "If that email still needs confirming, a new link is on its way. Check your inbox and spam folder."
                      ) : (
                        <button
                          type="button"
                          onClick={handleResend}
                          disabled={resendState === "sending"}
                          className="font-medium text-primary hover:underline disabled:opacity-60"
                        >
                          {resendState === "sending" ? "Sending…" : "Resend confirmation email"}
                        </button>
                      )}
                      {resendState === "needsEmail" && " Enter your email address above first."}
                      {resendState === "failed" &&
                        " We couldn't send it just now. Wait a minute and try again."}
                    </p>
                  )}
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label htmlFor="signin-password" className={`block ${labelClass}`}>
                      Password
                    </label>
                    <Link
                      to="/forgot-password"
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      Forgot password?
                    </Link>
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-black/35 dark:text-white/35" />
                    <input
                      id="signin-password"
                      type={show ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={`${inputClass} pl-12 pr-12`}
                    />
                    <button
                      type="button"
                      onClick={() => setShow((s) => !s)}
                      aria-label={show ? "Hide password" : "Show password"}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-black/40 dark:text-white/40 transition-colors hover:text-black dark:hover:text-white"
                    >
                      {show ? (
                        <EyeOff className="h-[18px] w-[18px]" />
                      ) : (
                        <Eye className="h-[18px] w-[18px]" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || googleSubmitting}
                  className={primaryButton}
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      Sign in <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </form>
            )}
          </div>

          <p className="mt-8 text-center text-sm text-black/50 dark:text-white/50">
            Don't have an account?{" "}
            <a
              href={nextPath ? `/signup?next=${encodeURIComponent(nextPath)}` : "/signup"}
              className="font-semibold text-primary hover:underline"
            >
              Create one
            </a>
          </p>
          <p className="mt-3 text-center text-sm">
            <Link
              to="/landing"
              className="text-black/40 dark:text-white/40 transition-colors hover:text-black dark:hover:text-white"
            >
              New to Tubify? See what it does →
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
