
"use client";

import {
  useState,
  useRef,
  useEffect,
} from "react";
import type {
  FormEvent,
  KeyboardEvent,
  ClipboardEvent,
} from "react";

import { useRouter } from "next/navigation";
import { Logo } from "@/components/logo";

type PageMode = "login" | "signup" | "verify";

export default function LoginPage() {
  const router = useRouter();
  const otpRefs = useRef<(HTMLInputElement | null)[]>([]);

  const [mode, setMode] = useState<PageMode>("login");

  // Keep Login, Signup and OTP screens in browser history.
  function changeAuthMode(
    nextMode: "login" | "signup" | "verify",
    action: "push" | "replace" = "push"
  ) {
    const nextState = {
      ...window.history.state,
      horizonAuthMode: nextMode,
    };

    if (action === "replace") {
      window.history.replaceState(nextState, "", window.location.href);
    } else {
      window.history.pushState(nextState, "", window.location.href);
    }

    setMode(nextMode);
  }

  // Restore the correct authentication screen when browser Back/Forward is used.
  useEffect(() => {
    window.history.replaceState(
      {
        ...window.history.state,
        horizonAuthMode: "login",
      },
      "",
      window.location.href
    );

    function handleAuthPopState(event: PopStateEvent) {
      const previousMode = event.state?.horizonAuthMode;

      if (
        previousMode === "login" ||
        previousMode === "signup" ||
        previousMode === "verify"
      ) {
        setMode(previousMode);
      } else {
        setMode("login");
      }

      setError("");
      setMessage("");
      setVerificationCode("");
      setIsSubmitting(false);
      setIsResending(false);
    }

    window.addEventListener("popstate", handleAuthPopState);

    return () => {
      window.removeEventListener("popstate", handleAuthPopState);
    };
  }, []);

  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [pendingEmail, setPendingEmail] = useState("");
  const [pendingPassword, setPendingPassword] = useState("");
  const [verificationCode, setVerificationCode] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Reset authentication UI when Safari restores this page
  // from its back-forward cache.
  useEffect(() => {
    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) {
        setMode("login");
        setError("");
        setMessage("");
        setPendingEmail("");
        setPendingPassword("");
        setVerificationCode("");
        setIsSubmitting(false);
        setIsResending(false);
        setResendCooldown(0);
        otpRefs.current = [];
      }
    }

    window.addEventListener("pageshow", handlePageShow);

    return () => {
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, []);

  // Countdown for resend cooldown.
  useEffect(() => {
    if (resendCooldown <= 0) return;

    const timer = setTimeout(() => {
      setResendCooldown((previous) => Math.max(0, previous - 1));
    }, 1000);

    return () => clearTimeout(timer);
  }, [resendCooldown]);

  // Login and signup submission.
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError("");
    setMessage("");
    setIsSubmitting(true);

    const form = new FormData(event.currentTarget);

    const email = String(form.get("email") ?? "")
      .trim()
      .toLowerCase();

    const password = String(form.get("password") ?? "");
    const fullName = String(form.get("fullName") ?? "").trim();

    try {
      const response = await fetch(
        mode === "signup"
          ? "/api/auth/signup"
          : "/api/auth/login",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(
            mode === "signup"
              ? { email, password, fullName }
              : { email, password }
          ),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        setError(data.error ?? "Something went wrong. Please try again.");
        return;
      }

      if (mode === "signup" && data.verificationRequired) {
        setPendingEmail(email);
        setPendingPassword(password);
        setVerificationCode("");
        setResendCooldown(60);
        changeAuthMode("verify");

        setMessage(
          "We've sent a verification code to your email address. The code expires in 6 minutes."
        );

        return;
      }

      router.replace("/dashboard");
      router.refresh();
    } catch {
      setError(
        "Unable to connect. Please check your internet connection."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  // Verify email OTP and create account after successful verification.
  async function verifyEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError("");
    setMessage("");

    if (!/^\d{6}$/.test(verificationCode)) {
      setError("Please enter all 6 digits of the verification code.");
      return;
    }

    if (!pendingPassword) {
      setError("Your registration session has expired. Please restart signup.");
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch("/api/auth/verify-email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: pendingEmail,
          token: verificationCode,
          password: pendingPassword,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error ?? "Verification failed. Please try again.");
        return;
      }

      // Account created, but automatic login did not succeed.
      if (!data.authenticated) {
        setPendingPassword("");
        setVerificationCode("");
        setPendingEmail("");
        changeAuthMode("login");

        setMessage(
          "Your account has been created successfully. Please log in using your email and password."
        );

        return;
      }

      setPendingPassword("");
      setPendingEmail("");
      setVerificationCode("");

      setMessage(
        "Email verified successfully! Redirecting to your dashboard..."
      );

      router.replace("/dashboard");
      router.refresh();
    } catch {
      setError("Unable to verify your email. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  // Resend verification OTP through our backend.
  async function resendCode() {
    if (resendCooldown > 0 || isResending || isSubmitting) return;

    setError("");
    setMessage("");
    setIsResending(true);

    try {
      const response = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: pendingEmail,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        if (data.retryAfter) {
          setResendCooldown(data.retryAfter);
        }

        setError(
          data.error ?? "Unable to resend the verification code."
        );
        return;
      }

      setVerificationCode("");
      setResendCooldown(60);
      otpRefs.current[0]?.focus();

      setMessage(
        data.message ??
          "If a pending registration exists, a new verification code will be sent."
      );
    } catch {
      setError("Unable to resend the code. Please try again.");
    } finally {
      setIsResending(false);
    }
  }

  // Handle individual OTP digit changes.
  function handleOtpChange(index: number, value: string) {
    const numericValue = value.replace(/\D/g, "");

    if (!numericValue) {
      const digits = verificationCode.split("");
      digits[index] = "";

      setVerificationCode(digits.join("").slice(0, 6));
      setError("");
      return;
    }

    if (numericValue.length > 1) {
      const pastedDigits = numericValue.slice(0, 6);

      setVerificationCode(pastedDigits);
      setError("");

      const focusIndex = Math.min(pastedDigits.length, 5);
      otpRefs.current[focusIndex]?.focus();
      return;
    }

    const digits = verificationCode.split("");
    digits[index] = numericValue.slice(-1);

    const updatedCode = Array.from(
      { length: 6 },
      (_, i) => digits[i] ?? ""
    ).join("");

    setVerificationCode(updatedCode);
    setError("");

    if (index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  }

  // Keyboard navigation.
  function handleOtpKeyDown(
    index: number,
    event: KeyboardEvent<HTMLInputElement>
  ) {
    if (
      event.key === "Backspace" &&
      !verificationCode[index] &&
      index > 0
    ) {
      otpRefs.current[index - 1]?.focus();
    }

    if (event.key === "ArrowLeft" && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }

    if (event.key === "ArrowRight" && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  }

  // Paste complete OTP.
  function handleOtpPaste(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();

    const pasted = event.clipboardData
      .getData("text")
      .replace(/\D/g, "")
      .slice(0, 6);

    if (!pasted) return;

    setVerificationCode(pasted);
    setError("");

    const nextIndex = Math.min(pasted.length, 5);
    otpRefs.current[nextIndex]?.focus();
  }

  // Switch between login and signup.
  function switchMode() {
    setMode(mode === "login" ? "signup" : "login");

    setError("");
    setMessage("");

    setPendingPassword("");
    setPendingEmail("");
    setVerificationCode("");
    setResendCooldown(0);
  }

  // Return to signup form.
  function changeEmail() {
    changeAuthMode("signup");

    setPendingPassword("");
    setPendingEmail("");
    setVerificationCode("");
    setResendCooldown(0);

    setError("");
    setMessage("");
  }

  return (
    <main className="login-page">
      <section className="login-panel">
        <div className="login-form">
          <Logo />

          <h1>
            {mode === "verify"
              ? "Verify your email"
              : mode === "signup"
                ? "Create your account"
                : "Welcome back"}
          </h1>

          <p>
            {mode === "verify"
              ? "Enter the 6-digit code sent to your email."
              : mode === "signup"
                ? "Start managing your money with Horizon."
                : "Log in to access your Horizon account."}
          </p>

          {mode === "verify" ? (
            <>
              <div className="verification-email">
                <strong>{pendingEmail}</strong>
              </div>

              <form onSubmit={verifyEmail}>
                <label>Verification code</label>

                <div className="otp-input-group">
                  {Array.from({ length: 6 }).map((_, index) => (
                    <input
                      key={index}
                      ref={(element) => {
                        otpRefs.current[index] = element;
                      }}
                      type="text"
                      inputMode="numeric"
                      autoComplete={
                        index === 0 ? "one-time-code" : "off"
                      }
                      maxLength={6}
                      value={verificationCode[index] ?? ""}
                      onChange={(event) =>
                        handleOtpChange(index, event.target.value)
                      }
                      onKeyDown={(event) =>
                        handleOtpKeyDown(index, event)
                      }
                      onPaste={handleOtpPaste}
                      aria-label={`Verification digit ${index + 1}`}
                      required
                    />
                  ))}
                </div>

                <button
                  className="button primary"
                  type="submit"
                  disabled={
                    isSubmitting || verificationCode.length !== 6
                  }
                >
                  {isSubmitting ? "Verifying..." : "Verify email"}
                </button>

                {error && (
                  <small className="error" role="alert">
                    {error}
                  </small>
                )}

                {message && (
                  <small className="success-message" role="status">
                    {message}
                  </small>
                )}
              </form>

              <div className="verification-actions">
                <button
                  type="button"
                  onClick={resendCode}
                  disabled={
                    isResending ||
                    isSubmitting ||
                    resendCooldown > 0
                  }
                >
                  {isResending
                    ? "Sending..."
                    : resendCooldown > 0
                      ? `Resend code in ${resendCooldown}s`
                      : "Resend verification code"}
                </button>

                <button
                  type="button"
                  onClick={changeEmail}
                  disabled={isSubmitting || isResending}
                >
                  Change email / Go back
                </button>
              </div>
            </>
          ) : (
            <>
              <form onSubmit={submit}>
                {mode === "signup" && (
                  <label>
                    Full name
                    <input
                      name="fullName"
                      placeholder="Your name"
                      required
                      minLength={2}
                      maxLength={100}
                    />
                  </label>
                )}

                <label>
                  Email
                  <input
                    name="email"
                    type="email"
                    placeholder="name@example.com"
                    required
                  />
                </label>

                <label>
                  Password
                  <input
                    name="password"
                    type="password"
                    placeholder="Enter your password"
                    autoComplete={
                      mode === "signup"
                        ? "new-password"
                        : "current-password"
                    }
                    required
                    minLength={6}
                    maxLength={128}
                  />
                </label>

                <button
                  className="button primary"
                  type="submit"
                  disabled={isSubmitting}
                >
                  {isSubmitting
                    ? "Please wait..."
                    : mode === "signup"
                      ? "Create account"
                      : "Log in"}
                </button>

                {error && (
                  <small className="error" role="alert">
                    {error}
                  </small>
                )}

                {message && (
                  <small className="success-message" role="status">
                    {message}
                  </small>
                )}
              </form>

              <p className="signup-copy">
                {mode === "signup"
                  ? "Already have an account?"
                  : "New to Horizon?"}{" "}
                <button type="button" onClick={switchMode}>
                  {mode === "signup"
                    ? "Log in"
                    : "Create an account"}
                </button>
              </p>
            </>
          )}
        </div>
      </section>

      <section className="login-art">
        <div className="art-card">
          <span>YOUR FINANCES, SIMPLIFIED</span>

          <h2>
            Everything you need to make confident money moves.
          </h2>

          <div className="mini-chart">
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
        </div>
      </section>
    </main>
  );
}
