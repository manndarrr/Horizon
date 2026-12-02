
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  isSameOriginRequest,
  readJsonBody,
} from "@/lib/security";

type RouteContext = {
  params: Promise<{ accountId: string }>;
};

function isValidUUID(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

async function getAuthenticatedUser() {
  const supabase = await createClient();

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return {
      supabase,
      user: null,
    };
  }

  return {
    supabase,
    user,
  };
}

// Disconnect or reconnect an existing account.
export async function PATCH(
  request: Request,
  context: RouteContext
) {
  try {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json(
        { error: "Invalid request origin." },
        { status: 403 }
      );
    }

    const body = await readJsonBody(request);

    if (!body.success) {
      return NextResponse.json(
        { error: body.error },
        { status: body.status }
      );
    }

    const action = body.data.action;

    if (action !== "disconnect" && action !== "reconnect") {
      return NextResponse.json(
        { error: "Invalid account action." },
        { status: 400 }
      );
    }

    const { accountId } = await context.params;

    if (!isValidUUID(accountId)) {
      return NextResponse.json(
        { error: "Invalid account ID." },
        { status: 400 }
      );
    }

    const { supabase, user } = await getAuthenticatedUser();

    if (!user) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const newStatus =
      action === "disconnect" ? "disconnected" : "active";

    const { data, error } = await supabase
      .from("accounts")
      .update({ status: newStatus })
      .eq("id", accountId)
      .eq("user_id", user.id)
      .select("id, status")
      .maybeSingle();

    if (error) {
      console.error("Account status update failed:", {
        message: error.message,
        code: error.code,
        details: error.details,
        hint: error.hint,
      });

      return NextResponse.json(
        { error: "Unable to update this bank account." },
        { status: 502 }
      );
    }

    if (!data) {
      return NextResponse.json(
        { error: "Account not found or access denied." },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message:
        action === "disconnect"
          ? "Bank account disconnected successfully."
          : "Bank account reconnected successfully.",
      account: data,
    });
  } catch (error) {
    console.error("Account PATCH request failed:", error);

    return NextResponse.json(
      { error: "Unable to process this account request." },
      { status: 500 }
    );
  }
}

// Delete an account from the user's banking interface
// while preserving its associated financial history.
export async function DELETE(
  request: Request,
  context: RouteContext
) {
  try {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json(
        { error: "Invalid request origin." },
        { status: 403 }
      );
    }

    const body = await readJsonBody(request);

    if (!body.success) {
      return NextResponse.json(
        { error: body.error },
        { status: body.status }
      );
    }

    // Require explicit confirmation.
    if (body.data.confirmation !== "DELETE") {
      return NextResponse.json(
        { error: 'Type "DELETE" to confirm deletion.' },
        { status: 400 }
      );
    }

    const { accountId } = await context.params;

    if (!isValidUUID(accountId)) {
      return NextResponse.json(
        { error: "Invalid account ID." },
        { status: 400 }
      );
    }

    const { supabase, user } = await getAuthenticatedUser();

    if (!user) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    // Archive instead of physically deleting the account.
    // Existing transactions and statement imports remain intact.
    const { data, error } = await supabase
      .from("accounts")
      .update({ status: "archived" })
      .eq("id", accountId)
      .eq("user_id", user.id)
      .select("id")
      .maybeSingle();

    if (error) {
      console.error("Account deletion failed:", {
        message: error.message,
        code: error.code,
        details: error.details,
        hint: error.hint,
      });

      return NextResponse.json(
        { error: "Unable to delete this bank account." },
        { status: 502 }
      );
    }

    if (!data) {
      return NextResponse.json(
        { error: "Account not found or access denied." },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Bank account deleted successfully.",
    });
  } catch (error) {
    console.error("Account DELETE request failed:", error);

    return NextResponse.json(
      { error: "Unable to process this deletion request." },
      { status: 500 }
    );
  }
}
