
import { NextResponse } from "next/server";
import { createClient as createSupabaseAdminClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";
import { createHash, createHmac, randomInt } from "crypto";
import { isSameOriginRequest, readJsonBody } from "@/lib/security";
import {
  otpResendIpLimiter,
  otpResendEmailLimiter,
} from "@/lib/rate-limit";

const OTP_EXPIRY_MINUTES = 6;
const RESEND_COOLDOWN_SECONDS = 60;

function hashOtp(email: string, otp: string, secret: string) {
  return createHmac("sha256", secret)
    .update(`${email}:${otp}`)
    .digest("hex");
}

function hashEmailIdentifier(email: string) {
  return createHash("sha256")
    .update(email)
    .digest("hex");
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[character];
  });
}

function rateLimitResponse(
  reset: number,
  remaining: number,
  message: string
) {
  const retryAfter = Math.max(
    1,
    Math.ceil((reset - Date.now()) / 1000)
  );

  return NextResponse.json(
    { error: message },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfter),
        "X-RateLimit-Remaining": String(remaining),
      },
    }
  );
}

export async function POST(request: Request) {
  try {
    // 1. Validate request origin.
    if (!isSameOriginRequest(request)) {
      return NextResponse.json(
        { error: "Invalid request origin." },
        { status: 403 }
      );
    }

    // 2. Read and validate request body.
    const body = await readJsonBody(request);

    if (!body.success) {
      return NextResponse.json(
        { error: body.error },
        { status: body.status }
      );
    }

    const email =
      typeof body.data.email === "string"
        ? body.data.email.trim().toLowerCase()
        : "";

    if (
      !email ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      return NextResponse.json(
        { error: "Please provide a valid email address." },
        { status: 400 }
      );
    }

    // 3. Identify the request IP.
    const forwardedFor = request.headers.get("x-forwarded-for");

    const ip =
      forwardedFor?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";

    // 4. Apply IP-based resend rate limiting.
    try {
      const { success, reset, remaining } =
        await otpResendIpLimiter.limit(`ip:${ip}`);

      if (!success) {
        return rateLimitResponse(
          reset,
          remaining,
          "Too many verification requests. Please try again later."
        );
      }
    } catch {
      return NextResponse.json(
        { error: "Authentication service temporarily unavailable." },
        { status: 503 }
      );
    }

    // 5. Apply email-based resend rate limiting.
    try {
      const emailIdentifier = hashEmailIdentifier(email);

      const { success, reset, remaining } =
        await otpResendEmailLimiter.limit(
          `email:${emailIdentifier}`
        );

      if (!success) {
        return rateLimitResponse(
          reset,
          remaining,
          "Too many verification requests for this email. Please try again later."
        );
      }
    } catch {
      return NextResponse.json(
        { error: "Authentication service temporarily unavailable." },
        { status: 503 }
      );
    }

    // 6. Validate server-side configuration.
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const otpSecret = process.env.OTP_SECRET;

    const smtpHost = process.env.SMTP_HOST;
    const smtpPort = Number(process.env.SMTP_PORT || 587);
    const smtpUser = process.env.SMTP_USER;
    const smtpPass = process.env.SMTP_PASS;
    const smtpFrom = process.env.SMTP_FROM;

    if (
      !supabaseUrl ||
      !serviceRoleKey ||
      !otpSecret ||
      !smtpHost ||
      !smtpPort ||
      !smtpUser ||
      !smtpPass ||
      !smtpFrom
    ) {
      return NextResponse.json(
        { error: "Email verification service is not configured." },
        { status: 500 }
      );
    }

    // 7. Initialize server-side services.
    const supabaseAdmin = createSupabaseAdminClient(
      supabaseUrl,
      serviceRoleKey,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );

    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });

    // 8. Find the pending registration.
    const { data: pending, error: fetchError } =
      await supabaseAdmin
        .from("pending_registrations")
        .select(
          "email, full_name, otp_hash, expires_at, attempts, last_sent_at"
        )
        .eq("email", email)
        .maybeSingle();

    const genericSuccess = () =>
      NextResponse.json({
        sent: true,
        message:
          "If a pending registration exists, a new verification code will be sent.",
      });

    if (fetchError) {
      console.error(
        "Pending registration lookup failed:",
        fetchError
      );

      return NextResponse.json(
        { error: "Unable to process your request. Please try again." },
        { status: 500 }
      );
    }

    if (!pending) {
      return genericSuccess();
    }

    // 9. Enforce the 60-second resend cooldown.
    const lastSentAt = new Date(pending.last_sent_at).getTime();

    if (!Number.isFinite(lastSentAt)) {
      return NextResponse.json(
        { error: "Unable to process verification. Please try again." },
        { status: 500 }
      );
    }

    const elapsedSeconds = (Date.now() - lastSentAt) / 1000;

    if (elapsedSeconds < RESEND_COOLDOWN_SECONDS) {
      const retryAfter = Math.max(
        1,
        Math.ceil(RESEND_COOLDOWN_SECONDS - elapsedSeconds)
      );

      return NextResponse.json(
        {
          error: `Please wait ${retryAfter} seconds before requesting another code.`,
          retryAfter,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(retryAfter),
          },
        }
      );
    }

    // 10. Generate a new six-digit OTP.
    const otp = randomInt(100000, 1000000).toString();
    const otpHash = hashOtp(email, otp, otpSecret);

    const now = new Date();

    const expiresAt = new Date(
      now.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000
    ).toISOString();

    // 11. Update the database before sending the email.
    // Compare the previous OTP hash to prevent stale concurrent updates.
    const { data: updatedRows, error: updateError } =
      await supabaseAdmin
        .from("pending_registrations")
        .update({
          otp_hash: otpHash,
          expires_at: expiresAt,
          attempts: 0,
          last_sent_at: now.toISOString(),
        })
        .eq("email", email)
        .eq("otp_hash", pending.otp_hash)
        .select("email");

    if (
      updateError ||
      !updatedRows ||
      updatedRows.length === 0
    ) {
      console.error(
        "Pending registration update failed:",
        updateError
      );

      return NextResponse.json(
        { error: "Unable to update verification. Please try again." },
        { status: 500 }
      );
    }

    // 12. Send the new OTP through SMTP.
    const safeName = escapeHtml(pending.full_name);

    try {
      await transporter.sendMail({
        from: smtpFrom,
        to: email,
        subject: "Your new Horizon verification code",
        text: `Hello ${pending.full_name},

Your new Horizon verification code is: ${otp}

This code expires in ${OTP_EXPIRY_MINUTES} minutes.

If you did not request this code, you can ignore this email.`,
        html: `
          <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#172033">
            <h2>Your new Horizon verification code</h2>
            <p>Hello ${safeName},</p>
            <p>Use this new code to verify your email address:</p>
            <div style="font-size:32px;font-weight:bold;letter-spacing:8px;padding:20px;background:#f1f5f9;text-align:center;border-radius:10px">
              ${otp}
            </div>
            <p>This code expires in ${OTP_EXPIRY_MINUTES} minutes.</p>
            <p>If you did not request this code, you can ignore this email.</p>
          </div>
        `,
      });
    } catch (emailError) {
      console.error("Horizon resend email failed:", emailError);

      // Restore the previous OTP if delivery fails.
      const { error: rollbackError } = await supabaseAdmin
        .from("pending_registrations")
        .update({
          otp_hash: pending.otp_hash,
          expires_at: pending.expires_at,
          attempts: pending.attempts,
          last_sent_at: pending.last_sent_at,
        })
        .eq("email", email)
        .eq("otp_hash", otpHash);

      if (rollbackError) {
        console.error("OTP rollback failed:", rollbackError);
      }

      return NextResponse.json(
        { error: "Unable to send a new code. Please try again later." },
        { status: 502 }
      );
    }

    return genericSuccess();
  } catch (error) {
    console.error("Horizon resend verification error:", error);

    return NextResponse.json(
      { error: "Unable to resend the code. Please try again." },
      { status: 500 }
    );
  }
}
