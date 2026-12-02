import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSameOriginRequest } from "@/lib/security";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { error: "Invalid request origin." },
      { status: 403 }
    );
  }

  let body: { accountId?: string; accountMask?: string };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request body." },
      { status: 400 }
    );
  }

  const accountId = body.accountId?.trim();
  const accountMask = body.accountMask?.trim();

  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  if (!accountId || !uuidPattern.test(accountId)) {
    return NextResponse.json(
      { error: "Invalid account selection." },
      { status: 400 }
    );
  }

  if (!accountMask || !/^\d{4}$/.test(accountMask)) {
    return NextResponse.json(
      { error: "Enter the last four digits of the account number." },
      { status: 400 }
    );
  }

  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: "You must be signed in to restore an account." },
      { status: 401 }
    );
  }

  const { data: restoredAccountId, error } = await supabase.rpc(
    "restore_bank_account_by_id",
    {
      p_account_id: accountId,
      p_account_mask: accountMask,
    }
  );

  if (error || !restoredAccountId) {
    return NextResponse.json(
      {
        error:
          error?.message ||
          "Unable to restore this account. Check the account details.",
      },
      { status: 400 }
    );
  }

  return NextResponse.json({
    success: true,
    accountId: restoredAccountId,
    message: "Bank account restored successfully.",
  });
}