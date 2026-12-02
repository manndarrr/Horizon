
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createClient as createSupabaseAdminClient } from "@supabase/supabase-js";
import { isSameOriginRequest, readJsonBody } from "@/lib/security";
import { verificationLimiter } from "@/lib/rate-limit";
import { createHmac, timingSafeEqual } from "crypto";

const MAX_OTP_ATTEMPTS = 5;

function hashOtp(email: string, otp: string, secret: string) {
  return createHmac("sha256", secret)
    .update(`${email}:${otp}`)
    .digest("hex");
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

    // 2. Apply verification rate limiting.
    const forwardedFor = request.headers.get("x-forwarded-for");
    const ip =
      forwardedFor?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";

    const { success, reset, remaining } =
      await verificationLimiter.limit(ip);

    if (!success) {
      return NextResponse.json(
        { error: "Too many verification attempts. Please try again later." },
        {
          status: 429,
          headers: {
            "Retry-After": String(
              Math.max(1, Math.ceil((reset - Date.now()) / 1000))
            ),
            "X-RateLimit-Remaining": String(remaining),
          },
        }
      );
    }

    // 3. Read request body.
    const bodyResult = await readJsonBody(request);

    if (!bodyResult.success) {
      return NextResponse.json(
        { error: bodyResult.error },
        { status: bodyResult.status }
      );
    }

    const email =
      typeof bodyResult.data.email === "string"
        ? bodyResult.data.email.trim().toLowerCase()
        : "";

    const token =
      typeof bodyResult.data.token === "string"
        ? bodyResult.data.token.trim()
        : "";

    const password = bodyResult.data.password;

    // 4. Validate input.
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

    if (!/^\d{6}$/.test(token)) {
      return NextResponse.json(
        { error: "Please enter the complete 6-digit verification code." },
        { status: 400 }
      );
    }

    if (
      typeof password !== "string" ||
      password.length < 6 ||
      password.length > 128
    ) {
      return NextResponse.json(
        {
          error:
            "Your registration password is missing or invalid. Please restart signup.",
        },
        { status: 400 }
      );
    }

    // 5. Validate server-side secrets.
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const otpSecret = process.env.OTP_SECRET;

    if (!supabaseUrl || !serviceRoleKey || !otpSecret) {
      return NextResponse.json(
        { error: "Authentication service is not configured." },
        { status: 500 }
      );
    }

    // 6. Initialize privileged Supabase client.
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

    // 7. Retrieve the pending registration.
    const { data: pending, error: fetchError } = await supabaseAdmin
      .from("pending_registrations")
      .select(
        "email, full_name, otp_hash, expires_at, attempts, last_sent_at, created_at"
      )
      .eq("email", email)
      .maybeSingle();

    if (fetchError) {
      console.error("Pending registration lookup failed:", fetchError);

      return NextResponse.json(
        { error: "Unable to verify your registration. Please try again." },
        { status: 500 }
      );
    }

    if (!pending) {
      return NextResponse.json(
        {
          error:
            "No pending registration found. Please start signup again.",
        },
        { status: 404 }
      );
    }

    // 8. Check OTP expiry.
    if (new Date(pending.expires_at).getTime() <= Date.now()) {
      await supabaseAdmin
        .from("pending_registrations")
        .delete()
        .eq("email", email)
        .eq("otp_hash", pending.otp_hash);

      return NextResponse.json(
        {
          error:
            "Your verification code has expired. Please request a new one.",
        },
        { status: 400 }
      );
    }

    // 9. Check the maximum number of attempts.
    if (pending.attempts >= MAX_OTP_ATTEMPTS) {
      await supabaseAdmin
        .from("pending_registrations")
        .delete()
        .eq("email", email)
        .eq("otp_hash", pending.otp_hash);

      return NextResponse.json(
        { error: "Too many incorrect codes. Please restart signup." },
        { status: 429 }
      );
    }

    // 10. Compare submitted OTP with stored hash.
    const submittedHash = hashOtp(email, token, otpSecret);

    const storedBuffer = Buffer.from(pending.otp_hash, "hex");
    const submittedBuffer = Buffer.from(submittedHash, "hex");

    const validHash =
      storedBuffer.length === submittedBuffer.length &&
      timingSafeEqual(storedBuffer, submittedBuffer);

    if (!validHash) {
      // Increment the failed-attempt counter atomically in PostgreSQL.
      const { data: attemptResult, error: attemptError } =
        await supabaseAdmin.rpc("increment_otp_attempt", {
          p_email: email,
          p_otp_hash: pending.otp_hash,
          p_max_attempts: MAX_OTP_ATTEMPTS,
        });

      if (attemptError) {
        console.error("OTP attempt update failed:", attemptError);

        return NextResponse.json(
          { error: "Unable to verify the code. Please try again." },
          { status: 500 }
        );
      }

      const result = attemptResult?.[0];

      if (!result) {
        return NextResponse.json(
          {
            error:
              "This verification code is no longer valid. Please request a new one.",
          },
          { status: 409 }
        );
      }

      // Remove the pending registration after the fifth failed attempt.
      if (result.limit_reached) {
        await supabaseAdmin
          .from("pending_registrations")
          .delete()
          .eq("email", email)
          .eq("otp_hash", pending.otp_hash)
          .gte("attempts", MAX_OTP_ATTEMPTS);

        return NextResponse.json(
          {
            error: "Too many incorrect codes. Please restart signup.",
            attemptsRemaining: 0,
          },
          { status: 429 }
        );
      }

      return NextResponse.json(
        {
          error: "Incorrect verification code. Please try again.",
          attemptsRemaining: result.attempts_remaining,
        },
        { status: 400 }
      );
    }

    
    // 12. Atomically verify and consume the OTP.
    // The database function locks the pending registration,
    // checks its hash, expiry and attempt limit, then deletes it.
    const {
      data: consumedRegistration,
      error: consumeError,
    } = await supabaseAdmin.rpc("consume_signup_otp", {
      p_email: email,
      p_otp_hash: submittedHash,
    });

    if (consumeError) {
      console.error("Atomic OTP consumption failed:", consumeError);

      return NextResponse.json(
        { error: "Unable to verify your registration. Please try again." },
        { status: 500 }
      );
    }

    const verifiedRegistration = consumedRegistration?.[0];

    if (!verifiedRegistration) {
      return NextResponse.json(
        {
          error:
            "This verification code is no longer valid. Please request a new one.",
        },
        { status: 409 }
      );
    }

    // 13. Create the Supabase Auth user only after OTP consumption.
    const { data: createdUser, error: createError } =
      await supabaseAdmin.auth.admin.createUser({
        email: verifiedRegistration.verified_email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: verifiedRegistration.verified_full_name,
        },
      });

    if (createError || !createdUser.user) {
      console.error(
        "Supabase account creation error:",
        createError?.message
      );

      // Recovery: restore the original pending registration only
      // if its OTP is still valid and no newer registration exists.
      // A normal INSERT is intentional: it must never overwrite a
      // newer OTP created by another request.
      if (
        new Date(pending.expires_at).getTime() > Date.now() &&
        pending.attempts < MAX_OTP_ATTEMPTS
      ) {
        const { error: restoreError } = await supabaseAdmin
          .from("pending_registrations")
          .insert({
            email: pending.email,
            full_name: pending.full_name,
            otp_hash: pending.otp_hash,
            expires_at: pending.expires_at,
            attempts: pending.attempts,
            last_sent_at: pending.last_sent_at,
            created_at: pending.created_at,
          });

        if (restoreError) {
          console.error(
            "Pending registration recovery failed:",
            restoreError
          );
        }
      }

      return NextResponse.json(
        {
          error:
            "Your email was verified, but account creation failed. Please try again or sign in if your account already exists.",
        },
        { status: 409 }
      );
    }

    // The existing on_auth_user_created database trigger
    // automatically creates the corresponding profiles row.

    // 13. Establish the authenticated session.
    const supabase = await createClient();

    const { error: signInError } =
      await supabase.auth.signInWithPassword({
        email,
        password,
      });

    if (signInError) {
      console.error(
        "Post-registration sign-in error:",
        signInError.message
      );

      return NextResponse.json({
        verified: true,
        accountCreated: true,
        authenticated: false,
        message:
          "Your account was created successfully. Please sign in using your email and password.",
      });
    }

    return NextResponse.json({
      verified: true,
      accountCreated: true,
      authenticated: true,
      message:
        "Your email is verified and your Horizon account is ready.",
    });
  } catch (error) {
    console.error("Email verification error:", error);

    return NextResponse.json(
      { error: "Unable to verify your email. Please try again." },
      { status: 500 }
    );
  }
}
