
import { connection, NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { normalizeTransactionName } from "@/lib/transaction-name";

type DatabaseAccount = {
  id: string;
  bank: string;
};

type DatabaseTransaction = {
  id: string;
  account_id: string;
  merchant: string;
  amount: number | string;
  status: "Completed" | "Pending" | "Declined";
  category: string;
  occurred_at: string;
};

function safeAmount(value: number | string): number {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

// Accept DD/MM/YYYY and YYYY-MM-DD.
// Return ISO YYYY-MM-DD, an empty string, or null if invalid.
function normalizeDate(value: string): string | null {
  const input = value.trim();

  if (!input) return "";

  let year: number;
  let month: number;
  let day: number;

  const isoMatch = input.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const indianMatch = input.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);

  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else if (indianMatch) {
    day = Number(indianMatch[1]);
    month = Number(indianMatch[2]);
    year = Number(indianMatch[3]);
  } else {
    return null;
  }

  if (year < 1000 || year > 9999) {
    return null;
  }

  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return [
    String(year).padStart(4, "0"),
    String(month).padStart(2, "0"),
    String(day).padStart(2, "0"),
  ].join("-");
}

export async function GET(request: NextRequest) {
  await connection();

  try {
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Authentication required. Please log in again." },
        { status: 401 }
      );
    }

    const searchParams = request.nextUrl.searchParams;

    const requestedPage = Number(searchParams.get("page") ?? "1");

    const accountId = searchParams.get("accountId")?.trim() ?? "";
    const status = searchParams.get("status")?.trim() ?? "";
    const category = searchParams.get("category")?.trim() ?? "";
    const merchantSearch = searchParams.get("search")?.trim() ?? "";

    const rawStartDate = searchParams.get("startDate")?.trim() ?? "";
    const rawEndDate = searchParams.get("endDate")?.trim() ?? "";

    const startDate = normalizeDate(rawStartDate);
    const endDate = normalizeDate(rawEndDate);

    const allowedStatuses = [
      "Completed",
      "Pending",
      "Declined",
    ];

    // Validate filters.
    if (
      (status && !allowedStatuses.includes(status)) ||
      category.length > 100 ||
      merchantSearch.length > 100 ||
      startDate === null ||
      endDate === null
    ) {
      return NextResponse.json(
        { error: "Invalid transaction filter parameters." },
        { status: 400 }
      );
    }

    // Validate date range.
    if (startDate && endDate && startDate > endDate) {
      return NextResponse.json(
        { error: "From date cannot be later than To date." },
        { status: 400 }
      );
    }

    const requestedPageSize = Number(
      searchParams.get("pageSize") ?? "25"
    );

    if (
      !Number.isSafeInteger(requestedPage) ||
      requestedPage < 1 ||
      !Number.isSafeInteger(requestedPageSize) ||
      requestedPageSize < 1
    ) {
      return NextResponse.json(
        { error: "Invalid pagination parameters." },
        { status: 400 }
      );
    }

    const pageSize = Math.min(requestedPageSize, 100);
    const page = requestedPage;
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    if (!Number.isSafeInteger(from)) {
      return NextResponse.json(
        { error: "Requested page is too large." },
        { status: 400 }
      );
    }

    // Retrieve all accounts owned by this user.
    const accountsResult = await supabase
      .from("accounts")
      .select("id, bank")
      .eq("user_id", user.id);

    if (accountsResult.error) {
      return NextResponse.json(
        { error: "Unable to retrieve your bank accounts." },
        { status: 502 }
      );
    }

    const databaseAccounts =
      (accountsResult.data ?? []) as DatabaseAccount[];

    const accountIds = databaseAccounts.map(
      (account) => account.id
    );

    // Verify requested account ownership.
    if (accountId && !accountIds.includes(accountId)) {
      return NextResponse.json(
        { error: "Invalid bank account filter." },
        { status: 403 }
      );
    }

    if (accountIds.length === 0) {
      return NextResponse.json(
        {
          transactions: [],
          totalCount: 0,
          page,
          pageSize,
          totalPages: 0,
          filterOptions: {
            accounts: [],
            categories: [],
          },
        },
        {
          headers: {
            "Cache-Control": "private, no-store, no-cache, must-revalidate",
            Pragma: "no-cache",
            Expires: "0",
          },
        }
      );
    }

    let transactionsQuery = supabase
      .from("transactions")
      .select(
        "id, account_id, merchant, amount, status, category, occurred_at",
        { count: "exact" }
      );

    // Account filter.
    if (accountId) {
      transactionsQuery = transactionsQuery.eq(
        "account_id",
        accountId
      );
    } else {
      transactionsQuery = transactionsQuery.in(
        "account_id",
        accountIds
      );
    }

    // Status filter.
    if (status) {
      transactionsQuery = transactionsQuery.eq("status", status);
    }

    // Category filter.
    if (category) {
      transactionsQuery = transactionsQuery.eq("category", category);
    }

    // Merchant search.
    if (merchantSearch) {
      const escapedSearch = merchantSearch.replace(
        /[%_\\]/g,
        "\\$&"
      );

      transactionsQuery = transactionsQuery.ilike(
        "merchant",
        `%${escapedSearch}%`
      );
    }

    // Date range filter using India Standard Time.
    // From date is inclusive, starting at 12:00 AM IST.
    if (startDate) {
      const startDateTime = new Date(
        `${startDate}T00:00:00+05:30`
      ).toISOString();

      transactionsQuery = transactionsQuery.gte(
        "occurred_at",
        startDateTime
      );
    }

    // To date is inclusive, ending just before the next day.
    if (endDate) {
      const endExclusive = new Date(
        new Date(`${endDate}T00:00:00+05:30`).getTime() +
          24 * 60 * 60 * 1000
      ).toISOString();

      transactionsQuery = transactionsQuery.lt(
        "occurred_at",
        endExclusive
      );
    }

    // Sort and paginate after applying all filters.
    const { data, error, count } = await transactionsQuery
      .order("occurred_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to);

    if (error) {
      throw error;
    }

    const accountBankMap = new Map(
      databaseAccounts.map((account) => [
        account.id,
        account.bank,
      ])
    );

    // Retrieve category filter options.
    const {
      data: categoryRows,
      error: categoryError,
    } = await supabase
      .from("transactions")
      .select("category")
      .in("account_id", accountIds);

    if (categoryError) {
      throw categoryError;
    }

    const categories = [
      ...new Set(
        (categoryRows ?? [])
          .map((row) => row.category)
          .filter(
            (category): category is string =>
              Boolean(category?.trim())
          )
      ),
    ].sort((a, b) => a.localeCompare(b));

    // Format transactions for the frontend.
    const transactions = (
      (data ?? []) as DatabaseTransaction[]
    ).map((transaction) => {
      const occurredAt = new Date(transaction.occurred_at);
      const validDate = Number.isFinite(occurredAt.getTime());

      const merchant = normalizeTransactionName(
        transaction.merchant
      );

      return {
        id: transaction.id,
        accountId: transaction.account_id,
        bank:
          accountBankMap.get(transaction.account_id) ??
          "Unknown bank",
        merchant,
        amount: safeAmount(transaction.amount),
        status: transaction.status,
        category: transaction.category,
        date: validDate
          ? new Intl.DateTimeFormat("en-IN", {
              day: "numeric",
              month: "short",
              hour: "numeric",
              minute: "2-digit",
              timeZone: "Asia/Kolkata",
            }).format(occurredAt)
          : "Date unavailable",
        initials: merchant
          .trim()
          .split(/\s+/)
          .map((word) => word[0])
          .join("")
          .slice(0, 2)
          .toUpperCase(),
      };
    });

    const totalCount = count ?? 0;

    return NextResponse.json(
      {
        transactions,
        totalCount,
        page,
        pageSize,
        totalPages: Math.ceil(totalCount / pageSize),
        filterOptions: {
          accounts: databaseAccounts.map((account) => ({
            id: account.id,
            bank: account.bank,
          })),
          categories,
        },
      },
      {
        headers: {
          "Cache-Control": "private, no-store, no-cache, must-revalidate",
          Pragma: "no-cache",
          Expires: "0",
        },
      }
    );
  } catch (error) {
    console.error("Transactions API error:", error);

    return NextResponse.json(
      { error: "Unable to retrieve your transactions." },
      { status: 500 }
    );
  }
}
