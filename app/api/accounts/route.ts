
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { normalizeTransactionName } from "@/lib/transaction-name";
import { createClient } from "@/lib/supabase/server";
import { isSameOriginRequest } from "@/lib/security";
import { statementImportLimiter } from "@/lib/rate-limit";
import { parseStatementFile } from "@/lib/statement-file";

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_TRANSACTIONS = 5000;

const ALLOWED_EXTENSIONS = [
  ".csv",
  ".xlsx",
  ".xls",
  ".pdf",
  ".docx",
];

function getClientIp(request: Request): string {
  const forwardedFor = request.headers.get("x-forwarded-for");

  return (
    forwardedFor?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}

function getCurrentIndianMonth(): string {
  const parts = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());

  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;

  return `${year}-${month}`;
}

function getErrorDetails(error: unknown) {
  if (typeof error === "object" && error !== null) {
    const value = error as Record<string, unknown>;

    return {
      code: value.code,
      message: value.message,
      details: value.details,
      hint: value.hint,
      status: value.status,
    };
  }

  return {
    message: error instanceof Error ? error.message : String(error),
  };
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

    // 2. Reject oversized requests when Content-Length is available.
    const contentLength = Number(
      request.headers.get("content-length") || 0
    );

    if (contentLength > MAX_FILE_SIZE + 50_000) {
      return NextResponse.json(
        { error: "Request is too large. Maximum file size is 10 MB." },
        { status: 413 }
      );
    }

    // 3. Apply import rate limiting.
    const ip = getClientIp(request);

    try {
      const { success, reset, remaining } =
        await statementImportLimiter.limit(`ip:${ip}`);

      if (!success) {
        const retryAfter = Math.max(
          1,
          Math.ceil((reset - Date.now()) / 1000)
        );

        return NextResponse.json(
          {
            error:
              "Too many statement import attempts. Please try again later.",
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
      console.error("Statement import rate limiter failed:", {
        ...getErrorDetails(error),
      });

      return NextResponse.json(
        { error: "Import service temporarily unavailable." },
        { status: 503 }
      );
    }

    // 4. Authenticate the user.
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    console.log("STATEMENT IMPORT AUTH DIAGNOSTIC:", {
      authenticatedUserId: user?.id ?? null,
      authenticatedEmailPresent: Boolean(user?.email),
      authenticationError: authError?.message ?? null,
    });

    if (authError || !user) {
      return NextResponse.json(
        { error: "Authentication required. Please log in again." },
        { status: 401 }
      );
    }

    // 5. Validate multipart form data.
    if (
      !request.headers
        .get("content-type")
        ?.toLowerCase()
        .includes("multipart/form-data")
    ) {
      return NextResponse.json(
        { error: "Please submit a valid statement upload form." },
        { status: 415 }
      );
    }

    const formData = await request.formData();

    const bankValue = formData.get("bank");
    const accountTypeValue = formData.get("accountType");
    const accountMaskValue = formData.get("accountMask");
    const balanceValue = formData.get("balance");
    const fileValue = formData.get("file");

    if (
      typeof bankValue !== "string" ||
      typeof accountTypeValue !== "string" ||
      typeof accountMaskValue !== "string" ||
      typeof balanceValue !== "string" ||
      !(fileValue instanceof File)
    ) {
      return NextResponse.json(
        { error: "All account details and a statement file are required." },
        { status: 400 }
      );
    }

    // 6. Validate account information.
    const bank = bankValue.trim();
    const accountType = accountTypeValue;
    const accountMask = accountMaskValue.trim();
    const balanceText = balanceValue.trim();

    if (bank.length < 2 || bank.length > 80) {
      return NextResponse.json(
        { error: "Bank name must contain 2–80 characters." },
        { status: 400 }
      );
    }

    if (!["Savings", "Current"].includes(accountType)) {
      return NextResponse.json(
        { error: "Select a valid account type." },
        { status: 400 }
      );
    }

    if (!/^[0-9]{4}$/.test(accountMask)) {
      return NextResponse.json(
        { error: "Enter exactly four account digits." },
        { status: 400 }
      );
    }

    if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(balanceText)) {
      return NextResponse.json(
        { error: "Enter a valid account balance." },
        { status: 400 }
      );
    }

    const balance = Number(balanceText);

    if (
      !Number.isFinite(balance) ||
      balance < 0 ||
      balance > 999999999999.99
    ) {
      return NextResponse.json(
        { error: "Account balance is outside the allowed range." },
        { status: 400 }
      );
    }

    // 7. Validate uploaded statement file.
    const fileName = fileValue.name.toLowerCase();

    const isSupportedFormat = ALLOWED_EXTENSIONS.some((extension) =>
      fileName.endsWith(extension)
    );

    if (!isSupportedFormat) {
      return NextResponse.json(
        {
          error:
            "Unsupported file format. Upload CSV, XLSX, XLS, PDF or DOCX.",
        },
        { status: 400 }
      );
    }

    if (fileValue.size === 0 || fileValue.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        {
          error:
            "Statement file must be greater than 0 bytes and no larger than 10 MB.",
        },
        { status: 400 }
      );
    }

    // 8. Parse the uploaded statement into a common transaction format.
    // Each supported file parser returns ParsedStatementTransaction[].
    let transactions;

    try {
      transactions = await parseStatementFile(fileValue);
    } catch (error) {
      console.error("Statement file parsing failed:", {
        fileName: fileValue.name,
        ...getErrorDetails(error),
      });

      return NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Unable to read the statement file. Please check its format.",
        },
        { status: 400 }
      );
    }

    if (
      transactions.length === 0 ||
      transactions.length > MAX_TRANSACTIONS
    ) {
      return NextResponse.json(
        {
          error:
            "The statement must contain between 1 and 5,000 transactions.",
        },
        { status: 400 }
      );
    }

    // 9. Calculate duplicate-protection hash using the original file bytes.
    const fileBuffer = Buffer.from(await fileValue.arrayBuffer());

    const fileHash = createHash("sha256")
      .update(
        JSON.stringify({
          bank: bank.toLowerCase(),
          accountType,
          accountMask,
        })
      )
      .update(fileBuffer)
      .digest("hex");

    // 10. Calculate completed expenses for the current
    // Indian calendar month.
    const currentMonth = getCurrentIndianMonth();

    const monthlySpend = transactions.reduce((total, transaction) => {
      if (
        transaction.status === "Completed" &&
        transaction.amount < 0 &&
        transaction.date.startsWith(currentMonth)
      ) {
        return total + Math.abs(transaction.amount);
      }

      return total;
    }, 0);

    const spendingLimit = 0;
    const tone = "blue";

    // 11. Convert parsed transactions to database RPC format.
    const rpcTransactions = transactions.map((transaction) => ({
      transaction_date: transaction.date,
      description: normalizeTransactionName(transaction.description),
      original_description: transaction.description,
      amount: transaction.amount,
      category: transaction.category,
      status: transaction.status,
    }));

    // 12. Atomically create account and import transactions.
    const { data: accountId, error: importError } = await supabase.rpc(
      "import_bank_statement",
      {
        p_bank: bank,
        p_account_type: accountType,
        p_account_mask: accountMask,
        p_balance: balance,
        p_monthly_spend: monthlySpend,
        p_spending_limit: spendingLimit,
        p_tone: tone,
        p_file_hash: fileHash,
        p_transactions: rpcTransactions,
      }
    );

    if (importError) {
      // Handle known database validation errors.
      if (importError.message.includes("STATEMENT_ALREADY_IMPORTED")) {
        return NextResponse.json(
          {
            error:
              "This statement has already been imported for this account.",
          },
          { status: 409 }
        );
      }

      if (importError.message.includes("PROFILE_NOT_FOUND")) {
        return NextResponse.json(
          {
            error:
              "Your banking profile is not ready. Please contact support.",
          },
          { status: 400 }
        );
      }

      if (importError.message.includes("AUTHENTICATION_REQUIRED")) {
        return NextResponse.json(
          { error: "Please log in again." },
          { status: 401 }
        );
      }

      // Log complete Supabase/PostgreSQL error information.
      console.error("Statement import RPC failed:", {
        code: importError.code,
        message: importError.message,
        details: importError.details,
        hint: importError.hint,
        status: 502,
      });

      return NextResponse.json(
        {
          error:
            "Unable to import this statement. Please check your details and try again.",
        },
        { status: 400 }
      );
    }

    // 13. Return successful import response.
    return NextResponse.json(
      {
        success: true,
        message: "Bank statement imported successfully.",
        accountId,
        transactionCount: transactions.length,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    // 14. Handle unexpected server errors.
    console.error("Statement import unexpected server error:", {
      ...getErrorDetails(error),
    });

    return NextResponse.json(
      {
        error: "Unable to process the statement. Please try again.",
      },
      { status: 500 }
    );
  }
}
