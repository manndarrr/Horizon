
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSameOriginRequest, readJsonBody } from "@/lib/security";
import { loginLimiter, loginEmailLimiter } from "@/lib/rate-limit";
import { createHash } from "crypto";

export async function POST(request: Request) {
  try {
    // 1. Validate request origin.
    if (!isSameOriginRequest(request)) {
      return NextResponse.json(
        { error: "Invalid request origin." },
        { status: 403 }
      );
    }

    // 2. Identify the client IP.
    const forwardedFor = request.headers.get("x-forwarded-for");

    const ip =
      forwardedFor?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";

    // 3. Apply login rate limiting.
    try {
      const { success, reset, remaining } = await loginLimiter.limit(
        `ip:${ip}`
      );

      if (!success) {
        const retryAfter = Math.max(
          1,
          Math.ceil((reset - Date.now()) / 1000)
        );

        return NextResponse.json(
          { error: "Too many login attempts. Please try again later." },
          {
            status: 429,
            headers: {
              "Retry-After": String(retryAfter),
              "X-RateLimit-Remaining": String(remaining),
            },
          }
        );
      }
    } catch (error) {
      console.error("Login IP rate limiter failed:", error);
    
      return NextResponse.json(
        { error: "Authentication service temporarily unavailable." },
        { status: 503 }
      );
    }

    // 4. Validate and read the JSON request body.
    const body = await readJsonBody(request);

    if (!body.success) {
      return NextResponse.json(
        { error: body.error },
        { status: body.status }
      );
    }

    const { email, password } = body.data;

    // 5. Validate login credentials.
    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password ||
      email.trim().length > 254 ||
      password.length > 128
    ) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 400 }
      );
    }

    // 6. Apply email-based rate limiting.
    const normalizedEmail = email.trim().toLowerCase();

    const emailIdentifier = createHash("sha256")
      .update(normalizedEmail)
      .digest("hex");

    try {
      const { success, reset, remaining } =
        await loginEmailLimiter.limit(`email:${emailIdentifier}`);

      if (!success) {
        const retryAfter = Math.max(
          1,
          Math.ceil((reset - Date.now()) / 1000)
        );

        return NextResponse.json(
          {
            error:
              "Too many login attempts for this account. Please try again later.",
          },
          {
            status: 429,
            headers: {
              "Retry-After": String(retryAfter),
              "X-RateLimit-Remaining": String(remaining),
            },
          }
        );
      }
    } catch (error) {
      console.error("Login email rate limiter failed:", error);
    
      return NextResponse.json(
        { error: "Authentication service temporarily unavailable." },
        { status: 503 }
      );
    }

    // 6. Authenticate with Supabase.
    const supabase = await createClient();

    const { error } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    });

    if (error) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    return NextResponse.json({ authenticated: true });
  } catch {
    return NextResponse.json(
      { error: "Unable to sign in. Please try again." },
      { status: 500 }
    );
  }
}
