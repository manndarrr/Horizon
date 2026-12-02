
import { connection, NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const editableFields = [
  "full_name",
  "phone_number",
  "username",
  "occupation",
  "city",
  "state",
  "country",
  "preferred_currency",
] as const;

type EditableField = (typeof editableFields)[number];

type ProfileUpdates = Partial<Record<EditableField, string | null>>;

const allowedCurrencies = ["INR", "USD", "EUR", "GBP", "AED", "CAD", "AUD"];

function validateProfile(
  body: unknown
): { updates?: ProfileUpdates; error?: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Invalid request body." };
  }

  const input = body as Record<string, unknown>;
  const updates: ProfileUpdates = {};

  const unknownFields = Object.keys(input).filter(
    (key) => !editableFields.includes(key as EditableField)
  );

  if (unknownFields.length > 0) {
    return { error: `Unsupported profile field: ${unknownFields[0]}` };
  }

  if (Object.keys(input).length === 0) {
    return { error: "No profile details were provided." };
  }

  for (const field of editableFields) {
    if (!(field in input)) continue;

    const value = input[field];

    if (value !== null && typeof value !== "string") {
      return { error: `${field} must be text.` };
    }

    const cleaned = typeof value === "string" ? value.trim() : null;

    if (field === "full_name") {
      if (!cleaned) {
        return { error: "Full name cannot be empty." };
      }

      if (cleaned.length > 100) {
        return { error: "Full name cannot exceed 100 characters." };
      }
    }

    if (field === "phone_number" && cleaned) {
      if (
        cleaned.length > 20 ||
        !/^\+?[0-9\s().-]{7,20}$/.test(cleaned)
      ) {
        return { error: "Please enter a valid phone number." };
      }
    }

    if (field === "username" && cleaned) {
      if (!/^[a-zA-Z0-9_]{3,30}$/.test(cleaned)) {
        return {
          error:
            "Username must be 3–30 characters and contain only letters, numbers, and underscores.",
        };
      }
    }

    if (field === "preferred_currency" && cleaned) {
      if (!allowedCurrencies.includes(cleaned.toUpperCase())) {
        return { error: "Please select a supported currency." };
      }
    }

    if (
      field !== "full_name" &&
      cleaned &&
      cleaned.length > 100
    ) {
      return { error: `${field} cannot exceed 100 characters.` };
    }

    updates[field] =
      field === "preferred_currency" && cleaned
        ? cleaned.toUpperCase()
        : cleaned;
  }

  return { updates };
}

async function getAuthenticatedUser() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return { supabase, user: null };
  }

  return { supabase, user };
}

// GET: Fetch the signed-in user's profile
export async function GET() {
  try {
    const { supabase, user } = await getAuthenticatedUser();

    if (!user) {
      return NextResponse.json(
        { error: "You must be logged in." },
        { status: 401 }
      );
    }

    const { data, error } = await supabase
      .from("profiles")
      .select(
        "id, full_name, email, phone_number, username, occupation, city, state, country, preferred_currency, created_at, updated_at"
      )
      .eq("id", user.id)
      .single();

    if (error) {
      console.error("Profile fetch error:", error);

      return NextResponse.json(
        { error: "Unable to load your profile." },
        { status: 500 }
      );
    }

    return NextResponse.json({ profile: data });
  } catch (error) {
    console.error("Profile GET error:", error);

    return NextResponse.json(
      { error: "Something went wrong while loading your profile." },
      { status: 500 }
    );
  }
}

// PATCH: Update the signed-in user's profile
export async function PATCH(request: NextRequest) {
  try {
    const origin = request.headers.get("origin");
    const host = request.headers.get("host");

    if (origin && host) {
      const originHost = new URL(origin).host;

      if (originHost !== host) {
        return NextResponse.json(
          { error: "Invalid request origin." },
          { status: 403 }
        );
      }
    }

    const { supabase, user } = await getAuthenticatedUser();

    if (!user) {
      return NextResponse.json(
        { error: "You must be logged in." },
        { status: 401 }
      );
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request." },
        { status: 400 }
      );
    }

    const validation = validateProfile(body);

    if (!validation.updates) {
      return NextResponse.json(
        { error: validation.error },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from("profiles")
      .update({
        ...validation.updates,
        updated_at: new Date().toISOString(),
      })
      .eq("id", user.id)
      .select(
        "id, full_name, email, phone_number, username, occupation, city, state, country, preferred_currency, created_at, updated_at"
      )
      .single();

    if (error) {
      console.error("Profile update error:", {
        message: error.message,
        code: error.code,
        details: error.details,
        hint: error.hint,
      });

      if (error.code === "23505") {
        return NextResponse.json(
          { error: "That username is already taken." },
          { status: 409 }
        );
      }

      return NextResponse.json(
        { error: "Unable to update your profile." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      message: "Profile updated successfully.",
      profile: data,
    });
  } catch (error) {
    console.error("Profile PATCH error:", error);

    return NextResponse.json(
      { error: "Something went wrong while updating your profile." },
      { status: 500 }
    );
  }
}
