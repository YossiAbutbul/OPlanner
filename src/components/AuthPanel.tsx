import React, { useEffect, useId, useRef, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Eye, EyeOff, Fingerprint, Mail } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import FieldLabel, { fieldProps } from "./FieldLabel";
import { useFieldErrors } from "../hooks/useFieldErrors";
import { passkeysSupported } from "../services/passkeys";
import "../css/AuthModal.css";

type Mode = "signin" | "signup" | "reset";

const SUBMIT: Record<Mode, string> = {
  signin: "Sign in",
  signup: "Create account",
  reset: "Send reset email",
};

// Sign-in failures that are about one field, said beside that field.
const FIELD_OF: Record<string, ["email" | "password", string]> = {
  "auth/invalid-email": ["email", "Check the address"],
  "auth/email-already-in-use": ["email", "Already registered. Sign in"],
  "auth/user-not-found": ["password", "Wrong email or password"],
  "auth/invalid-credential": ["password", "Wrong email or password"],
  "auth/wrong-password": ["password", "Wrong email or password"],
  "auth/weak-password": ["password", "Too easy to guess"],
};

const GoogleMark = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3c-1.6 4.6-6 8-11.3 8-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
    <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 16 19 13 24 13c3.1 0 5.9 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.4 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2c-2 1.5-4.5 2.4-7.2 2.4-5.3 0-9.7-3.4-11.3-8l-6.5 5C9.6 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.1-4.1 5.6l6.2 5.2C41.4 35.6 44 30.2 44 24c0-1.3-.1-2.4-.4-3.5z" />
  </svg>
);

// Sign in right on the landing page: Google first, email one tap away and
// expanding in place, so there's no popup between the visitor and the app.
const AuthPanel: React.FC = () => {
  const { signIn, signInEmail, signUpEmail, resetPassword, signInPasskey } = useAuth();
  const reduceMotion = useReducedMotion();
  const [emailOpen, setEmailOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  // The last answer about a field; typing in it clears it.
  const [refused, setRefused] = useState<["email" | "password", string] | null>(null);
  // The landing page has two of these panels, so each names its own fields.
  const uid = useId();
  const emailId = `${uid}email`;
  const passwordId = `${uid}password`;
  const [busy, setBusy] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);

  const refusedOf = (field: "email" | "password") => refused?.[0] === field && refused[1];
  const { errorOf, show, check } = useFieldErrors(
    {
      [emailId]: !email.trim()
        ? "Enter your email"
        : !/^\S+@\S+\.\S+$/.test(email.trim())
          ? "Check the address"
          : refusedOf("email"),
      [passwordId]:
        mode !== "reset" &&
        (!password ? "Enter your password" : mode === "signup" && password.length < 6 ? "At least 6 characters" : refusedOf("password")),
    },
    `${mode}${emailOpen}`
  );

  useEffect(() => {
    if (emailOpen) setTimeout(() => emailRef.current?.focus(), 60);
  }, [emailOpen]);

  const switchMode = (m: Mode) => {
    setMode(m);
    setError(null);
    setInfo(null);
    setRefused(null);
    setShowPassword(false);
  };

  const signInWith = async (method: () => Promise<void>) => {
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      await method();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setInfo(null);
    // A refused password can be sent again: it may be the email that changed.
    if (!refused && !check()) return;
    setRefused(null);
    setBusy(true);
    try {
      if (mode === "signin") await signInEmail(email, password);
      else if (mode === "signup") await signUpEmail(email, password, displayName);
      else {
        await resetPassword(email);
        setInfo("Password reset email sent. Check your inbox, and your spam folder just in case.");
      }
    } catch (err) {
      const about = FIELD_OF[((err as Error)?.cause as { code?: string })?.code ?? ""];
      if (about && (about[0] === "email" || mode !== "reset")) {
        setRefused(about);
        show(about[0] === "email" ? emailId : passwordId);
      } else setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const reveal = reduceMotion
    ? { initial: false as const }
    : {
        initial: { opacity: 0, height: 0 },
        animate: { opacity: 1, height: "auto" },
        exit: { opacity: 0, height: 0 },
        transition: { type: "spring" as const, stiffness: 380, damping: 38 },
      };

  return (
    <div className="lp-auth">
      <button type="button" className="auth-google lp-google" onClick={() => void signInWith(signIn)} disabled={busy}>
        <GoogleMark />
        Continue with Google
      </button>

      {passkeysSupported() && (
        <button
          type="button"
          className="lp-email-btn"
          onClick={() => void signInWith(signInPasskey)}
          disabled={busy}
        >
          <Fingerprint size={17} aria-hidden />
          Sign in with a passkey
        </button>
      )}

      <AnimatePresence initial={false} mode="popLayout">
        {!emailOpen ? (
          <motion.button
            key="email-btn"
            type="button"
            className="lp-email-btn"
            onClick={() => setEmailOpen(true)}
            disabled={busy}
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <Mail size={17} aria-hidden />
            Continue with email
          </motion.button>
        ) : (
          <motion.div key="email-form" className="lp-email" style={{ overflow: "hidden" }} {...reveal}>
            {mode !== "reset" && (
              <div className="auth-tabs" role="tablist">
                {(["signin", "signup"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={mode === m}
                    className={`auth-tab ${mode === m ? "active" : ""}`}
                    onClick={() => switchMode(m)}
                  >
                    {mode === m && (
                      <motion.span
                        className="auth-tab-pill"
                        layoutId="lp-auth-tab-pill"
                        transition={{ type: "spring", stiffness: 420, damping: 41 }}
                      />
                    )}
                    <span className="auth-tab-label">{m === "signin" ? "Sign in" : "Create account"}</span>
                  </button>
                ))}
              </div>
            )}
            {mode === "reset" && <p className="lp-reset-note">We'll email you a link to reset your password.</p>}

            <form className="auth-form" onSubmit={handleSubmit} noValidate>
              {mode === "signup" && (
                <label className="auth-field">
                  <span>Name</span>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Your name"
                    autoComplete="name"
                  />
                </label>
              )}

              <div className="auth-field">
                <FieldLabel htmlFor={emailId} error={errorOf(emailId)}>Email</FieldLabel>
                <input
                  {...fieldProps(emailId, errorOf(emailId))}
                  ref={emailRef}
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setRefused(null);
                  }}
                  onBlur={() => email.trim() && show(emailId)}
                  placeholder="you@university.edu"
                  autoComplete="email"
                />
              </div>

              {mode !== "reset" && (
                <div className="auth-field">
                  <FieldLabel htmlFor={passwordId} error={errorOf(passwordId)}>Password</FieldLabel>
                  <span className="auth-password-wrap" data-nudge>
                    <input
                      {...fieldProps(passwordId, errorOf(passwordId))}
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setRefused(null);
                      }}
                      placeholder={mode === "signup" ? "At least 6 characters" : ""}
                      autoComplete={mode === "signin" ? "current-password" : "new-password"}
                    />
                    <button
                      type="button"
                      className="auth-password-toggle"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      onClick={() => setShowPassword((s) => !s)}
                      tabIndex={-1}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </span>
                </div>
              )}

              {mode === "signin" && (
                <button type="button" className="auth-forgot" onClick={() => switchMode("reset")}>
                  Forgot password?
                </button>
              )}

              <AnimatePresence>
                {error && (
                  <motion.div key="error" style={{ overflow: "hidden" }} {...reveal}>
                    <p className="auth-error" role="alert">{error}</p>
                  </motion.div>
                )}
                {info && (
                  <motion.div key="info" style={{ overflow: "hidden" }} {...reveal}>
                    <p className="auth-info" role="status">{info}</p>
                  </motion.div>
                )}
              </AnimatePresence>

              <button type="submit" className="auth-submit" disabled={busy}>
                {busy && <span className="auth-spinner" aria-hidden />}
                {busy ? "Please wait…" : SUBMIT[mode]}
              </button>

              <button
                type="button"
                className="auth-back"
                onClick={() => (mode === "reset" ? switchMode("signin") : setEmailOpen(false))}
              >
                {mode === "reset" ? "← Back to sign in" : "← Other ways to sign in"}
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {!emailOpen && error && <p className="auth-error lp-google-error">{error}</p>}
    </div>
  );
};

export default AuthPanel;
