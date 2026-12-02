
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSameOriginRequest } from "@/lib/security";

export async function GET(request: Request) {
  try {

    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const { data, error } = await supabase
      .from("accounts")
      .select("id, bank, account_type, account_mask")
      .eq("user_id", user.id)
      .eq("status", "archived")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Deleted account retrieval failed:", error.message);

      return NextResponse.json(
        { error: "Unable to retrieve your deleted accounts." },
        { status: 502 }
      );
    }

    return NextResponse.json(
      { accounts: data ?? [] },
      {
        headers: {
          "Cache-Control": "private, no-store, no-cache, must-revalidate",
          Pragma: "no-cache",
          Expires: "0",
        },
      }
    );
  } catch (error) {
    console.error("Deleted accounts API error:", error);

    return NextResponse.json(
      { error: "Something went wrong." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json(
        { error: "Invalid request origin." },
        { status: 403 }
      );
    }

    if (
      !request.headers
        .get("content-type")
        ?.toLowerCase()
        .includes("application/json")
    ) {
      return NextResponse.json(
        { error: "Content-Type must be application/json." },
        { status: 415 }
      );
    }

    const contentLength = Number(
      request.headers.get("content-length") ?? "0"
    );

    if (contentLength > 2048) {
      return NextResponse.json(
        { error: "Request body is too large." },
        { status: 413 }
      );
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    if (
      typeof body !== "object" ||
      body === null ||
      Array.isArray(body)
    ) {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    const { accountId, confirmation } = body as {
      accountId?: unknown;
      confirmation?: unknown;
    };

    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (
      typeof accountId !== "string" ||
      !uuidPattern.test(accountId) ||
      confirmation !== "DELETE"
    ) {
      return NextResponse.json(
        { error: 'Provide a valid account ID and type "DELETE" to confirm.' },
        { status: 400 }
      );
    }

    // Authenticate the user through their existing session.
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    // Verify ownership and status using the authenticated client.
    const { data: account, error: ownershipError } = await supabase
      .from("accounts")
      .select("id")
      .eq("id", accountId)
      .eq("user_id", user.id)
      .eq("status", "archived")
      .maybeSingle();

    if (ownershipError) {
      console.error(
        "Deleted account ownership check failed:",
        ownershipError.message
      );

      return NextResponse.json(
        { error: "Unable to verify this account." },
        { status: 502 }
      );
    }

    if (!account) {
      return NextResponse.json(
        { error: "This account is not available for permanent deletion." },
        { status: 404 }
      );
    }

    // Use the admin client only after authentication and ownership checks.
    const admin = createAdminClient();

    const { data: deletedAccount, error: deleteError } = await admin
      .from("accounts")
      .delete()
      .eq("id", accountId)
      .eq("user_id", user.id)
      .eq("status", "archived")
      .select("id")
      .maybeSingle();

    if (deleteError) {
      console.error(
        "Permanent account deletion failed:",
        deleteError.message
      );

      return NextResponse.json(
        { error: "Unable to permanently delete this account." },
        { status: 502 }
      );
    }

    if (!deletedAccount) {
      return NextResponse.json(
        { error: "This account is no longer available for deletion." },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Account permanently deleted.",
    });
  } catch (error) {
    console.error("Permanent deletion API error:", error);

    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
