import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { isInvitationPath, rememberPostLoginPath } from "@/lib/invitations";
import { useEffect, useState, type FormEvent } from "react";
import { Mail, Lock, Eye, EyeOff, ArrowRight, Loader2 } from "lucide-react";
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
    "h-12 w-full rounded-xl border border-border bg-accent/30 text-sm outline-none placeholder:text-muted-foreground focus:border-primary";
  const labelClass = "text-sm font-medium";
  const primaryButton =
    "flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60";
  const errorNote =
    "rounded-[12px] border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300";

  return (
    // One calm, centred card: the logo, the form, and a way to the product tour. Follows the app
    // theme (light by default). The grid lines take the text colour, so one layer serves both.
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
          <div className="text-center">
            <h1 className="text-2xl font-semibold tracking-tight">
              {mfaFactorId ? "Two-factor authentication" : "Welcome back"}
            </h1>
            <p className="mt-2 text-sm text-black/55 dark:text-white/55">
              {mfaFactorId
                ? "Enter the 6-digit code from your authenticator app."
                : "Sign in to your creator dashboard"}
            </p>
          </div>

          <div className="mt-7">
            <button
              type="button"
              onClick={handleGoogle}
              disabled={googleSubmitting || submitting}
              className="flex h-12 w-full items-center justify-center gap-3 rounded-full border border-border bg-accent/40 text-sm font-medium transition-colors hover:bg-accent disabled:opacity-60"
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
                    <Mail className="absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />
                    <input
                      id="signin-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@creator.io"
                      className={`${inputClass} pl-11 pr-4`}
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
                    <Lock className="absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />
                    <input
                      id="signin-password"
                      type={show ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={`${inputClass} pl-11 pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShow((s) => !s)}
                      aria-label={show ? "Hide password" : "Show password"}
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
        </div>

        <p className="mt-7 text-center text-sm text-black/50 dark:text-white/50">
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
