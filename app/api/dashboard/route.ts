
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { normalizeTransactionName } from "@/lib/transaction-name";

type DatabaseAccount = {
  id: string;
  bank: string;
  account_type: string;
  account_mask: string;
  balance: number | string;
  monthly_spend: number | string;
  spending_limit: number | string;
  tone: "blue" | "violet";
  status: "active" | "disconnected" | "archived";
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

export async function GET() {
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

    // Retrieve all owned accounts, including archived accounts,
    // so historical transactions can still be retrieved.
    const accountsResult = await supabase
      .from("accounts")
      .select(
        "id, bank, account_type, account_mask, balance, monthly_spend, spending_limit, tone, status"
      )
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(100);

    if (accountsResult.error) {
      return NextResponse.json(
        { error: "Unable to retrieve your bank data." },
        { status: 502 }
      );
    }

    const databaseAccounts =
      (accountsResult.data ?? []) as DatabaseAccount[];

    // Exclude archived accounts from normal banking pages.
    const allAccounts = databaseAccounts
      .filter((account) => account.status !== "archived")
      .map((account) => ({
        id: account.id,
        bank: account.bank,
        type: account.account_type,
        mask: account.account_mask,
        balance: safeAmount(account.balance),
        monthlySpend: safeAmount(account.monthly_spend),
        limit: safeAmount(account.spending_limit),
        tone: account.tone,
        status: account.status,
      }));

    // Only active accounts participate in normal balance views.
    const accounts = allAccounts.filter(
      (account) => account.status === "active"
    );

    // Retrieve only the five most recent transactions for the dashboard.
    // Transaction History uses the dedicated /api/transactions endpoint.
    const historicalAccountIds = databaseAccounts.map(
      (account) => account.id
    );

    let databaseTransactions: DatabaseTransaction[] = [];

    if (historicalAccountIds.length > 0) {
      const transactionsResult = await supabase
        .from("transactions")
        .select(
          "id, account_id, merchant, amount, status, category, occurred_at"
        )
        .in("account_id", historicalAccountIds)
        .order("occurred_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(5);

      if (transactionsResult.error) {
        return NextResponse.json(
          { error: "Unable to retrieve your bank data." },
          { status: 502 }
        );
      }

      databaseTransactions =
        (transactionsResult.data ?? []) as DatabaseTransaction[];
    }

    // Use all owned accounts for transaction bank-name resolution,
    // including archived accounts.
    const accountBankMap = new Map(
      databaseAccounts.map((account) => [
        account.id,
        account.bank,
      ])
    );

    const transactions = databaseTransactions.map((transaction) => {
      const occurredAt = new Date(transaction.occurred_at);
      const validDate = Number.isFinite(occurredAt.getTime());

      const merchant = normalizeTransactionName(transaction.merchant);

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

    return NextResponse.json(
      {
        profile: {
          name:
            user.user_metadata?.full_name ??
            user.email?.split("@")[0] ??
            "User",
          email: user.email ?? "",
        },

        accounts,
        allAccounts,
        recentTransactions: transactions,

        totalBalance: accounts.reduce(
          (sum, account) => sum + account.balance,
          0
        ),
      },
      {
        headers: {
          "Cache-Control": "private, no-store, no-cache, must-revalidate",
          Pragma: "no-cache",
          Expires: "0",
        },
      }
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to retrieve your bank data." },
      { status: 500 }
    );
  }
}
