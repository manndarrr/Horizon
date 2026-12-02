
import { Redis } from "@upstash/redis";
import { Ratelimit } from "@upstash/ratelimit";

const redis = Redis.fromEnv();

// Login: maximum 5 attempts per 15 minutes per identifier.
export const loginLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(5, "15 m"),
  prefix: "horizon:auth:login",
});

export const loginEmailLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(10, "15 m"),
  prefix: "horizon:auth:login:email",
});

// Signup: maximum 3 attempts per hour per IP.
export const signupLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(3, "1 h"),
  prefix: "horizon:auth:signup:ip",
});

// Signup: maximum 3 attempts per hour per email.
export const signupEmailLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(3, "1 h"),
  prefix: "horizon:auth:signup:email",
});

// OTP verification: maximum 10 attempts per 15 minutes per IP.
export const verificationLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(10, "15 m"),
  prefix: "horizon:auth:verify:ip",
});

// OTP resend: maximum 10 attempts per hour per IP.
export const otpResendIpLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(10, "1 h"),
  prefix: "horizon:auth:otp-resend:ip",
});

// OTP resend: maximum 3 attempts per hour per email.
export const otpResendEmailLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(3, "1 h"),
  prefix: "horizon:auth:otp-resend:email",
});

// Bank statement imports: 5 attempts per IP every 15 minutes.
export const statementImportLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(5, "15 m"),
  prefix: "horizon:banking:statement-import",
});
