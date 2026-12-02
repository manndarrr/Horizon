
import { NextResponse } from "next/server";
import { createClient as createSupabaseAdminClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";
import { createHash, createHmac, randomInt } from "crypto";
import {
  isSameOriginRequest,
  readJsonBody,
} from "@/lib/security";
import {
  signupLimiter,
  signupEmailLimiter,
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

    // 2. Read request body.
    const body = await readJsonBody(request);

    if (!body.success) {
      return NextResponse.json(
        { error: body.error },
        { status: body.status }
      );
    }

    const { fullName, email, password } = body.data;

    // 3. Validate signup details.
    if (
      typeof fullName !== "string" ||
      fullName.trim().length < 2 ||
      fullName.trim().length > 100 ||
      typeof email !== "string" ||
      !email.trim() ||
      email.trim().length > 254 ||
      typeof password !== "string" ||
      password.length < 6 ||
      password.length > 128
    ) {
      return NextResponse.json(
        {
          error:
            "Provide a valid name, email, and password between 6 and 128 characters.",
        },
        { status: 400 }
      );
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedName = fullName.trim();

    // 4. Identify the request IP.
    const forwardedFor = request.headers.get("x-forwarded-for");

    const ip =
      forwardedFor?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";

    // 5. Apply signup rate limiting.
    // Local development skips Redis signup limits to make testing easier.
    // Production always enforces both IP and email limits.
    if (process.env.NODE_ENV !== "development") {
      // IP-based signup rate limiting.
      try {
        const { success, reset, remaining } =
          await signupLimiter.limit(`ip:${ip}`);

        if (!success) {
          return rateLimitResponse(
            reset,
            remaining,
            "Too many signup attempts. Please try again later."
          );
        }
      } catch {
        return NextResponse.json(
          {
            error:
              "Authentication service temporarily unavailable.",
          },
          { status: 503 }
        );
      }

      // Email-based signup rate limiting.
      try {
        const emailIdentifier =
          hashEmailIdentifier(normalizedEmail);

        const { success, reset, remaining } =
          await signupEmailLimiter.limit(
            `email:${emailIdentifier}`
          );

        if (!success) {
          return rateLimitResponse(
            reset,
            remaining,
            "Too many signup attempts for this email. Please try again later."
          );
        }
      } catch {
        return NextResponse.json(
          {
            error:
              "Authentication service temporarily unavailable.",
          },
          { status: 503 }
        );
      }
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
        { error: "Registration service is not configured." },
        { status: 500 }
      );
    }

    // 7. Initialize privileged server-side services.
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

    // Check whether this email already belongs to a registered user.
    const { data: isRegistered, error: registeredCheckError } =
    await supabaseAdmin.rpc("is_registered_email", {
      p_email: normalizedEmail,
    });

    if (registeredCheckError) {
    console.error(
      "Registered email lookup failed:",
      registeredCheckError
    );

    return NextResponse.json(
      {
        error:
          "Unable to verify email availability. Please try again.",
      },
      { status: 503 }
    );
    }

    if (isRegistered === true) {
    return NextResponse.json(
      {
        error:
          "An account with this email already exists. Please log in instead.",
        code: "EMAIL_ALREADY_REGISTERED",
      },
      { status: 409 }
    );
    }

    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });

    // 8. Generate a cryptographically secure six-digit OTP.
    const otp = randomInt(100000, 1000000).toString();

    const otpHash = hashOtp(
      normalizedEmail,
      otp,
      otpSecret
    );

    const now = new Date();

    const expiresAt = new Date(
      now.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000
    ).toISOString();

    // 9. Atomically claim the OTP slot and save the hashed OTP.
    // The database function enforces the 60-second cooldown.
    const { data: otpClaimed, error: databaseError } =
      await supabaseAdmin.rpc("claim_signup_otp", {
        p_email: normalizedEmail,
        p_full_name: normalizedName,
        p_otp_hash: otpHash,
        p_expires_at: expiresAt,
      });

    if (databaseError) {
      console.error(
        "Atomic OTP claim failed:",
        databaseError
      );

      return NextResponse.json(
        {
          error:
            "Unable to start email verification. Please try again.",
        },
        { status: 500 }
      );
    }

    if (!otpClaimed) {
      return NextResponse.json(
        {
          error: `Please wait ${RESEND_COOLDOWN_SECONDS} seconds before requesting another verification code.`,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(RESEND_COOLDOWN_SECONDS),
          },
        }
      );
    }

    // 10. Send the OTP email through SMTP.
    const safeName = escapeHtml(normalizedName);

    try {
      await transporter.sendMail({
        from: smtpFrom,
        to: normalizedEmail,
        subject: "Verify your Horizon account",
        text: `Hello ${normalizedName},

Your Horizon verification code is: ${otp}

This code expires in ${OTP_EXPIRY_MINUTES} minutes.

If you did not request this code, you can ignore this email.`,
        html: `
          <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#172033">
            <h2>Verify your Horizon account</h2>
            <p>Hello ${safeName},</p>
            <p>Use the following code to verify your email address:</p>
            <div style="font-size:32px;font-weight:bold;letter-spacing:8px;padding:20px;background:#f1f5f9;text-align:center;border-radius:10px">
              ${otp}
            </div>
            <p>This code expires in ${OTP_EXPIRY_MINUTES} minutes.</p>
            <p>If you did not request this code, you can ignore this email.</p>
          </div>
        `,
      });
    } catch (emailError) {
      // Delete only this request's OTP.
      // This prevents deleting a newer OTP if another request
      // has already replaced it.
      await supabaseAdmin
        .from("pending_registrations")
        .delete()
        .eq("email", normalizedEmail)
        .eq("otp_hash", otpHash);

      console.error(
        "Horizon OTP email delivery failed:",
        emailError
      );

      return NextResponse.json(
        {
          error:
            "We could not send the verification email. Please check the email configuration and try again.",
        },
        { status: 502 }
      );
    }

    // 11. Registration is pending.
    // No Supabase Auth user or profile is created here.
    return NextResponse.json({
      verificationRequired: true,
      email: normalizedEmail,
      message: "Verification code sent successfully.",
    });
  } catch (error) {
    console.error("Horizon signup error:", error);

    return NextResponse.json(
      {
        error:
          "Unable to start registration. Please try again.",
      },
      { status: 500 }
    );
  }
}
