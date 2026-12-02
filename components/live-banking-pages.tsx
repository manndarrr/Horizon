
"use client";

import {
  ArrowRight,
  Plus,
  SlidersHorizontal,
  UserRound,
  Mail,
  Landmark,
  Unplug,
  RefreshCw,
  Trash2,
  AlertTriangle,
  X,
  Phone,
  Briefcase,
  MapPin,
  AtSign,
  Pencil,
  Save,
  LogOut,
  Loader2,
  CalendarDays,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AccountCard } from "@/components/account-card";
import { TransactionTable } from "@/components/transaction-table";
import type { Account, Transaction } from "@/lib/banking";
import { money } from "@/lib/banking";

type TransactionsResponse = {
  transactions: Transaction[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filterOptions: {
    accounts: {
      id: string;
      bank: string;
    }[];
    categories: string[];
  };
};

type BankingData = {
  profile: { name: string; email: string };
  accounts: Account[];
  allAccounts: Account[];
  recentTransactions: Transaction[];
  totalBalance: number;
};

type UserProfile = {
  id: string;
  full_name: string;
  email: string;
  phone_number: string | null;
  username: string | null;
  occupation: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  preferred_currency: string;
  created_at: string;
  updated_at: string;
};

type ProfileForm = {
  full_name: string;
  phone_number: string;
  username: string;
  occupation: string;
  city: string;
  state: string;
  country: string;
  preferred_currency: string;
};

function useBankingData() {
  const [data, setData] = useState<BankingData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/dashboard")
      .then(async (response) =>
        response.ok
          ? setData(await response.json())
          : setError("Log in to view your live banking data.")
      )
      .catch(() => setError("Could not load your banking data."));
  }, []);

  return { data, error };
}

function Empty({
  text,
  showConnectLink = true,
}: {
  text: string;
  showConnectLink?: boolean;
}) {
  return (
    <div className="empty-state">
      {text}
      {showConnectLink && (
        <>
          {" "}
          <Link href="/connect-bank">Connect a bank</Link>
        </>
      )}
    </div>
  );
}

/* Dynamic account balance donut chart */

const DONUT_COLORS = [
  "#2582e9",
  "#b7d4fa",
  "#8b6ce8",
  "#39a98a",
  "#f0a44b",
  "#e46d91",
  "#667eea",
  "#22a6b3",
];

function AccountBalanceDonut({ accounts }: { accounts: Account[] }) {
  const [hoveredAccount, setHoveredAccount] = useState<Account | null>(null);

  const total = accounts.reduce(
    (sum, account) => sum + Math.max(0, account.balance),
    0
  );

  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let accumulatedLength = 0;

  return (
    <div className="donut-chart">
      <svg
        className="donut-svg"
        viewBox="0 0 132 132"
        role="img"
        aria-label="Combined balance distribution across bank accounts"
      >
        {accounts.map((account, index) => {
          const value = Math.max(0, account.balance);

          const segmentLength =
            total > 0
              ? (value / total) * circumference
              : accounts.length > 0
                ? circumference / accounts.length
                : 0;

          const segmentOffset = accumulatedLength;
          accumulatedLength += segmentLength;

          return (
            <circle
              key={account.id}
              className={`donut-segment${
                hoveredAccount?.id === account.id ? " is-hovered" : ""
              }`}
              cx="66"
              cy="66"
              r={radius}
              fill="none"
              stroke={DONUT_COLORS[index % DONUT_COLORS.length]}
              strokeWidth="26"
              strokeDasharray={`${segmentLength} ${circumference - segmentLength}`}
              strokeDashoffset={-segmentOffset}
              transform="rotate(-90 66 66)"
              tabIndex={0}
              role="button"
              aria-label={`${account.bank}: ${money(account.balance)}`}
              onMouseEnter={() => setHoveredAccount(account)}
              onMouseLeave={() => setHoveredAccount(null)}
              onFocus={() => setHoveredAccount(account)}
              onBlur={() => setHoveredAccount(null)}
            />
          );
        })}
      </svg>

      {hoveredAccount && (
        <div className="donut-tooltip" role="status">
          <span
            className="donut-tooltip-dot"
            style={{
              backgroundColor:
                DONUT_COLORS[
                  accounts.findIndex(
                    (account) => account.id === hoveredAccount.id
                  ) % DONUT_COLORS.length
                ],
            }}
          />

          <div>
            <strong>{hoveredAccount.bank}</strong>
            <span>{money(hoveredAccount.balance)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

/* Home dashboard */

export function LiveDashboard() {
  const { data, error } = useBankingData();

  if (!data) {
    return error ? (
      <Empty text={error} />
    ) : (
      <div className="page-loading">
        <p>Loading your dashboard…</p>
      </div>
    );
  }

  return (
    <>
      <header className="page-heading">
        <p>
          Welcome, <em>{data.profile.name.split(" ")[0]}</em>
        </p>

        <span>
          Access and manage your accounts and transactions efficiently.
        </span>
      </header>

      <section className="dashboard-home-content">
        <section className="balance-card">
          <AccountBalanceDonut accounts={data.accounts} />

          <div>
            <b>{data.accounts.length} Bank Accounts</b>
            <small>Total current balance</small>
            <h2>{money(data.totalBalance)}</h2>
          </div>

          <Link href="/connect-bank">
            <Plus size={18} /> Add bank
          </Link>
        </section>

        <section className="section-title">
          <div>
            <h2>Recent transactions</h2>
            <span>All activity across your accounts</span>
          </div>

          <Link className="button secondary" href="/transactions">
            View all <ArrowRight size={16} />
          </Link>
        </section>

        {data.recentTransactions.length ? (
          <TransactionTable
            transactions={data.recentTransactions}
          />
        ) : (
          <Empty text="No transactions yet." />
        )}
      </section>
    </>
  );
}

/* My Banks page */

export function LiveBanks() {
  const { data, error } = useBankingData();

  const [selectedAccount, setSelectedAccount] = useState<Account | null>(null);

  const [action, setAction] = useState<
    "disconnect" | "reconnect" | "delete" | null
  >(null);

  const [confirmation, setConfirmation] = useState("");
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState("");

  if (!data) {
    return error ? (
      <Empty text={error} />
    ) : (
      <div className="page-loading">
        <p>Loading accounts…</p>
      </div>
    );
  }

  const openAction = (
    account: Account,
    selectedAction: "disconnect" | "reconnect" | "delete"
  ) => {
    setSelectedAccount(account);
    setAction(selectedAction);
    setConfirmation("");
    setActionError("");
  };

  const closeAction = () => {
    if (loading) return;

    setSelectedAccount(null);
    setAction(null);
    setConfirmation("");
    setActionError("");
  };

  const handleAccountAction = async () => {
    if (!selectedAccount || !action) return;

    if (action === "delete" && confirmation !== "DELETE") {
      setActionError('Please type "DELETE" to continue.');
      return;
    }

    setLoading(true);
    setActionError("");

    try {
      const isDelete = action === "delete";

      const response = await fetch(
        `/api/accounts/${selectedAccount.id}`,
        {
          method: isDelete ? "DELETE" : "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(
            isDelete ? { confirmation } : { action }
          ),
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || "Unable to complete this action."
        );
      }

      window.location.reload();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again."
      );

      setLoading(false);
    }
  };

  const disconnectedCount = data.allAccounts.filter(
    (account) => account.status === "disconnected"
  ).length;

  return (
    <>
      <header className="page-heading">
        <p>My bank accounts</p>

        <span>
          Manage the accounts you have securely linked to Horizon.
        </span>
      </header>

      <section
        style={{
          display: "grid",
          gridTemplateColumns:
            "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
          gap: "20px",
          marginBottom: "40px",
        }}
      >
        {data.allAccounts
          .filter((account) => account.status !== "archived")
          .map((account) => {
          const isActive = account.status === "active";

          return (
            <article
              key={account.id}
              style={{
                padding: "22px",
                border: "1px solid var(--border, #e5e7eb)",
                borderRadius: "16px",
                background: "var(--card, #ffffff)",
                minWidth: 0,
                boxShadow: "0 4px 16px rgba(15, 23, 42, 0.04)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "12px",
                  marginBottom: "20px",
                }}
              >
                <div>
                  <b style={{ fontSize: "17px" }}>{account.bank}</b>

                  <p
                    style={{
                      marginTop: "5px",
                      color: "#778197",
                      fontSize: "13px",
                    }}
                  >
                    {account.type} account
                  </p>
                </div>

                <span
                  style={{
                    padding: "6px 10px",
                    borderRadius: "8px",
                    background: isActive ? "#e8f7ef" : "#fff2e5",
                    color: isActive ? "#16834a" : "#b76519",
                    fontSize: "12px",
                    fontWeight: 700,
                    whiteSpace: "nowrap",
                  }}
                >
                  {isActive ? "Active" : "Disconnected"}
                </span>
              </div>

              {isActive ? (
                <>
                  <small style={{ color: "#778197" }}>
                    Available balance
                  </small>

                  <h2
                    style={{
                      fontSize: "clamp(24px, 3vw, 32px)",
                      fontWeight: 700,
                      margin: "8px 0 20px",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {money(account.balance)}
                  </h2>
                </>
              ) : (
                <div
                  style={{
                    minHeight: "76px",
                    display: "flex",
                    alignItems: "center",
                    gap: "9px",
                    color: "#778197",
                    fontSize: "13px",
                  }}
                >
                  <Unplug size={18} />
                  Balance and transaction history hidden
                </div>
              )}

              <div
                style={{
                  borderTop: "1px solid #edf0f5",
                  paddingTop: "14px",
                  color: "#778197",
                  fontSize: "13px",
                }}
              >
                Account ending in •••• {account.mask}
              </div>

              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "9px",
                  marginTop: "18px",
                }}
              >
                {isActive ? (
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => openAction(account, "disconnect")}
                    style={{ flex: 1, justifyContent: "center" }}
                  >
                    <Unplug size={15} />
                    Disconnect
                  </button>
                ) : (
                  <button
                    type="button"
                    className="button primary"
                    onClick={() => openAction(account, "reconnect")}
                    style={{ flex: 1, justifyContent: "center" }}
                  >
                    <RefreshCw size={15} />
                    Reconnect
                  </button>
                )}

                <button
                  type="button"
                  className="button secondary"
                  onClick={() => openAction(account, "delete")}
                  style={{
                    color: "#dc4545",
                    borderColor: "#f2cccc",
                    justifyContent: "center",
                  }}
                  aria-label={`Delete ${account.bank} account`}
                >
                  <Trash2 size={15} />
                  Delete
                </button>
              </div>
            </article>
          );
        })}
      </section>

      <section className="section-title">
        <div>
          <h2>Connected accounts</h2>

          <span>
            {data.accounts.length} active{" "}
            {data.accounts.length === 1 ? "account" : "accounts"}

            {disconnectedCount > 0
              ? ` · ${disconnectedCount} disconnected`
              : ""}
          </span>
        </div>

        <Link className="button primary" href="/connect-bank">
          Connect bank
        </Link>
      </section>

      {data.accounts.length > 0 ? (
        <section className="cards-grid">
          {data.accounts.map((account) => (
            <AccountCard
              key={account.id}
              account={account}
            />
          ))}
        </section>
      ) : (
        <Empty text="You have no active bank accounts." />
      )}

      {/* Account action confirmation modal */}

      {selectedAccount && action && (
        <div
          role="presentation"
          onClick={closeAction}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            background: "rgba(15, 23, 42, 0.58)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px",
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="account-action-title"
            onClick={(event) => event.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: "460px",
              padding: "26px",
              borderRadius: "18px",
              background: "var(--card, #ffffff)",
              boxShadow: "0 20px 60px rgba(0,0,0,0.2)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px",
                marginBottom: "20px",
              }}
            >
              <div
                style={{
                  width: "42px",
                  height: "42px",
                  borderRadius: "12px",
                  display: "grid",
                  placeItems: "center",
                  background:
                    action === "delete" ? "#fff0f0" : "#edf3ff",
                  color:
                    action === "delete" ? "#dc4545" : "#276acb",
                }}
              >
                {action === "delete" ? (
                  <Trash2 size={21} />
                ) : action === "disconnect" ? (
                  <Unplug size={21} />
                ) : (
                  <RefreshCw size={21} />
                )}
              </div>

              <button
                type="button"
                onClick={closeAction}
                disabled={loading}
                aria-label="Close confirmation"
                style={{
                  border: 0,
                  background: "transparent",
                  cursor: "pointer",
                  color: "#778197",
                }}
              >
                <X size={21} />
              </button>
            </div>

            <h2
              id="account-action-title"
              style={{ fontSize: "21px", marginBottom: "10px" }}
            >
              {action === "disconnect"
                ? "Disconnect bank account?"
                : action === "reconnect"
                  ? "Reconnect bank account?"
                  : "Delete Bank account?"}
            </h2>

            <p
              style={{
                color: "#778197",
                fontSize: "14px",
                lineHeight: 1.65,
                marginBottom: "18px",
              }}
            >
              <b style={{ color: "inherit" }}>
                {selectedAccount.bank}
              </b>{" "}
              · Account ending in {selectedAccount.mask}
            </p>

            {action === "disconnect" && (
              <div
                style={{
                  padding: "14px",
                  borderRadius: "10px",
                  background: "#fff7e9",
                  color: "#8b5a18",
                  fontSize: "13px",
                  lineHeight: 1.65,
                  marginBottom: "20px",
                }}
              >
                <b>What happens when you disconnect?</b>

                <ul
                  style={{
                    listStyleType: "disc",
                    paddingLeft: "22px",
                    marginTop: "8px",
                    display: "block",
                  }}
                >
                  <li>The account remains visible in My Banks.</li>
                  <li>
                    Its balance and transaction history will be hidden
                    from active banking pages.
                  </li>
                  <li>Your existing database records will be preserved.</li>
                  <li>
                    You can reconnect it later to restore its original
                    balance and transaction history.
                  </li>
                </ul>
              </div>
            )}

            
            {action === "delete" && (
              <div
                style={{
                  padding: "14px",
                  borderRadius: "10px",
                  background: "#fff0f0",
                  color: "#a52d2d",
                  fontSize: "13px",
                  lineHeight: 1.65,
                  marginBottom: "18px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    fontWeight: 700,
                    marginBottom: "7px",
                  }}
                >
                  <AlertTriangle size={17} />
                  This action will remove the account from your bank accounts.
                </div>

                <ul
                  style={{
                    listStyleType: "disc",
                    paddingLeft: "22px",
                    display: "block",
                  }}
                >
                  <li>
                    The account will no longer appear in your connected bank accounts.
                  </li>
                  <li>
                    Your existing transaction records and imported statements will be preserved.
                  </li>
                </ul>
              </div>
            )}


            {action === "delete" && (
              <div style={{ marginBottom: "18px" }}>
                <label
                  htmlFor="delete-confirmation"
                  style={{
                    display: "block",
                    fontSize: "13px",
                    fontWeight: 600,
                    marginBottom: "8px",
                  }}
                >
                  Type DELETE to confirm account deletion
                </label>

                <input
                  id="delete-confirmation"
                  type="text"
                  autoComplete="off"
                  value={confirmation}
                  onChange={(event) =>
                    setConfirmation(event.target.value)
                  }
                  placeholder="Type DELETE"
                  disabled={loading}
                  style={{
                    width: "100%",
                    padding: "12px",
                    border: "1px solid var(--border, #d5dbe5)",
                    borderRadius: "9px",
                    background: "var(--card, #ffffff)",
                    color: "inherit",
                    outlineOffset: "2px",
                  }}
                />
              </div>
            )}

            {actionError && (
              <p
                role="alert"
                style={{
                  color: "#dc4545",
                  fontSize: "13px",
                  marginBottom: "14px",
                }}
              >
                {actionError}
              </p>
            )}

            {/* Side-by-side confirmation buttons */}

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                gap: "10px",
                width: "100%",
              }}
            >
              <button
                type="button"
                className="button secondary"
                onClick={closeAction}
                disabled={loading}
                style={{
                  width: "100%",
                  minWidth: 0,
                  justifyContent: "center",
                  whiteSpace: "normal",
                }}
              >
                Cancel
              </button>

              <button
                type="button"
                className="button primary"
                onClick={handleAccountAction}
                disabled={
                  loading ||
                  (action === "delete" && confirmation !== "DELETE")
                }
                style={{
                  background:
                    action === "delete" ? "#dc4545" : undefined,
                  borderColor:
                    action === "delete" ? "#dc4545" : undefined,
                  opacity:
                    loading ||
                    (action === "delete" && confirmation !== "DELETE")
                      ? 0.55
                      : 1,
                  cursor: loading ? "wait" : "pointer",
                  width: "100%",
                  minWidth: 0,
                  justifyContent: "center",
                  whiteSpace: "normal",
                }}
              >
                {loading
                  ? "Please wait…"
                  : action === "disconnect"
                    ? "Disconnect account"
                    : action === "reconnect"
                      ? "Reconnect account"
                      : "Delete account"}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

/* Transaction History page */


export function LiveTransactions() {
  const { data, error } = useBankingData();

  const [page, setPage] = useState(1);
  const [accountFilter, setAccountFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [merchantSearch, setMerchantSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  console.log("Transaction date state:", {
    startDate,
    endDate,
  });
  const [debouncedMerchantSearch, setDebouncedMerchantSearch] =
    useState("");

  useEffect(() => {
    const timeout = setTimeout(() => {
      setDebouncedMerchantSearch(merchantSearch);
    }, 400);

    return () => clearTimeout(timeout);
  }, [merchantSearch]);
  const [showFilters, setShowFilters] = useState(false);
  const [transactionsData, setTransactionsData] =
    useState<TransactionsResponse | null>(null);
  const [transactionsLoading, setTransactionsLoading] =
    useState(true);
  const [transactionsError, setTransactionsError] = useState("");

  // Fetch transaction history independently from dashboard data.
  useEffect(() => {
    const controller = new AbortController();

    async function loadTransactions() {
      setTransactionsLoading(true);
      setTransactionsError("");

      try {
        const response = await fetch(
          `/api/transactions?${new URLSearchParams({
            page: String(page),
            pageSize: "25",
            ...(accountFilter && { accountId: accountFilter }),
            ...(statusFilter && { status: statusFilter }),
            ...(categoryFilter && { category: categoryFilter }),
            ...(debouncedMerchantSearch.trim() && {
              search: debouncedMerchantSearch.trim(),
            }),
            ...(startDate && { startDate }),
            ...(endDate && { endDate }),
          })}`,
          { signal: controller.signal }
        );

        const result = await response.json();

        if (!response.ok) {
          throw new Error(
            result.error || "Unable to load transactions."
          );
        }

        setTransactionsData(result as TransactionsResponse);
      } catch (err) {
        if (controller.signal.aborted) return;

        setTransactionsError(
          err instanceof Error
            ? err.message
            : "Unable to load transactions."
        );
      } finally {
        if (!controller.signal.aborted) {
          setTransactionsLoading(false);
        }
      }
    }

    loadTransactions();

    return () => controller.abort();
  }, [
    page,
    accountFilter,
    statusFilter,
    categoryFilter,
    debouncedMerchantSearch,
    startDate,
    endDate,
  ]);

  const updateFilter = (setter: (value: string) => void) => {
    return (value: string) => {
      setter(value);
      setPage(1);
    };
  };

  if (!data) {
    return error ? (
      <Empty text={error} />
    ) : (
      <div className="page-loading">
        <p>Loading transactions…</p>
      </div>
    );
  }

  const transactions = transactionsData?.transactions ?? [];
  const totalCount = transactionsData?.totalCount ?? 0;
  const totalPages = transactionsData?.totalPages ?? 0;

  const startRecord =
    totalCount === 0 ? 0 : (page - 1) * 25 + 1;

  const endRecord = Math.min(page * 25, totalCount);

  return (
    <div className="transaction-history-page">
      <header className="page-heading">
        <p>Transaction history</p>
        <span>
          Gain insight and track transactions over time.
        </span>
      </header>

      <div className="section-title">
        <div>
          <h2>All transactions</h2>
          <span>
            {totalCount.toLocaleString("en-IN")} transactions
          </span>
        </div>

        <button
          className="button secondary"
          onClick={() => setShowFilters((current) => !current)}
        >
          <SlidersHorizontal size={16} />
          {showFilters ? "Hide filters" : "Filters"}
        </button>
      </div>

      {showFilters && (
        <div className="transaction-filters">
          <div className="transaction-filter-field">
            <label htmlFor="account-filter">Bank account</label>
            <select
              id="account-filter"
              value={accountFilter}
              onChange={(event) =>
                updateFilter(setAccountFilter)(event.target.value)
              }
            >
              <option value="">All accounts</option>
              {(transactionsData?.filterOptions.accounts ?? []).map(
                (account) => (
                  <option key={account.id} value={account.id}>
                    {account.bank}
                  </option>
                )
              )}
            </select>
          </div>

          <div className="transaction-filter-field">
            <label htmlFor="status-filter">Status</label>
            <select
              id="status-filter"
              value={statusFilter}
              onChange={(event) =>
                updateFilter(setStatusFilter)(event.target.value)
              }
            >
              <option value="">All statuses</option>
              <option value="Completed">Completed</option>
              <option value="Pending">Pending</option>
              <option value="Declined">Declined</option>
            </select>
          </div>

          <div className="transaction-filter-field">
            <label htmlFor="category-filter">Category</label>
            <select
              id="category-filter"
              value={categoryFilter}
              onChange={(event) =>
                updateFilter(setCategoryFilter)(event.target.value)
              }
            >
              <option value="">All categories</option>
              {(transactionsData?.filterOptions.categories ?? []).map(
                (category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                )
              )}
            </select>
          </div>

          <div className="transaction-filter-field">
            <label htmlFor="merchant-search">Merchant</label>
            <input
              id="merchant-search"
              type="text"
              placeholder="Search merchant..."
              value={merchantSearch}
              onChange={(event) =>
                updateFilter(setMerchantSearch)(event.target.value)
              }
            />
          </div>

          <div className="transaction-filter-field">
            <label htmlFor="start-date-filter">From Date</label>
            <input
            id="start-date-filter"
            type="text"
            placeholder="DD/MM/YYYY"
            value={startDate}
            onChange={(event) =>
              updateFilter(setStartDate)(event.target.value)
            }
          />
          </div>

          <div className="transaction-filter-field">
            <label htmlFor="end-date-filter">To Date</label>
            <input
              id="end-date-filter"
              type="text"
              placeholder="DD/MM/YYYY"
              value={endDate}
              onChange={(event) =>
                updateFilter(setEndDate)(event.target.value)
              }
            />
          </div>

          <button
            className="button secondary"
            onClick={() => {
              setAccountFilter("");
              setStatusFilter("");
              setCategoryFilter("");
              setMerchantSearch("");
              setPage(1);
              setStartDate("");
              setEndDate("");
            }}
          >
            Clear filters
          </button>
        </div>
      )}

      {transactionsLoading ? (
        <div className="page-loading">
          <p>Loading transactions…</p>
        </div>
      ) : transactionsError ? (
        <Empty
          text={transactionsError}
          showConnectLink={false}
        />
      ) : transactions.length > 0 ? (
        <>
          <TransactionTable transactions={transactions} />

          <div className="transaction-pagination">
            <span>
              Showing {startRecord}–{endRecord} of{" "}
              {totalCount.toLocaleString("en-IN")} transactions
            </span>

            <div className="transaction-pagination-controls">
              <button
                className="button secondary"
                disabled={page <= 1 || transactionsLoading}
                onClick={() => setPage((current) => current - 1)}
              >
                Previous
              </button>

              <span>
                Page {page} of {totalPages}
              </span>

              <button
                className="button secondary"
                disabled={
                  page >= totalPages || transactionsLoading
                }
                onClick={() => setPage((current) => current + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </>
      ) : (
        <Empty
          text={
            transactionsData?.filterOptions.accounts.length
              ? "No transactions."
              : "No transactions yet."
          }
          showConnectLink={
            !transactionsData?.filterOptions.accounts.length
          }
        />
      )}
    </div>
  );
}

/* Dedicated Profile page */


export function LiveProfile() {
  const { data, error: bankingError } = useBankingData();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [form, setForm] = useState<ProfileForm>({
    full_name: "",
    phone_number: "",
    username: "",
    occupation: "",
    city: "",
    state: "",
    country: "India",
    preferred_currency: "INR",
  });

  const [profileLoading, setProfileLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [success, setSuccess] = useState("");
  const [logoutError, setLogoutError] = useState("");

  useEffect(() => {
    async function loadProfile() {
      try {
        const response = await fetch("/api/profile", {
          cache: "no-store",
        });

        const result = await response.json();

        if (!response.ok) {
          throw new Error(result.error || "Unable to load your profile.");
        }

        const loadedProfile = result.profile as UserProfile;

        setProfile(loadedProfile);
        setForm({
          full_name: loadedProfile.full_name || "",
          phone_number: loadedProfile.phone_number || "",
          username: loadedProfile.username || "",
          occupation: loadedProfile.occupation || "",
          city: loadedProfile.city || "",
          state: loadedProfile.state || "",
          country: loadedProfile.country || "India",
          preferred_currency: loadedProfile.preferred_currency || "INR",
        });
      } catch (err) {
        setProfileError(
          err instanceof Error ? err.message : "Unable to load your profile."
        );
      } finally {
        setProfileLoading(false);
      }
    }

    loadProfile();
  }, []);

  function handleInputChange(
    field: keyof ProfileForm,
    value: string
  ) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function handleCancel() {
    if (profile) {
      setForm({
        full_name: profile.full_name || "",
        phone_number: profile.phone_number || "",
        username: profile.username || "",
        occupation: profile.occupation || "",
        city: profile.city || "",
        state: profile.state || "",
        country: profile.country || "India",
        preferred_currency: profile.preferred_currency || "INR",
      });
    }

    setEditing(false);
    setProfileError("");
    setSuccess("");
  }

  async function handleSave() {
    setSaving(true);
    setProfileError("");
    setSuccess("");

    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(form),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to update your profile.");
      }

      const updatedProfile = result.profile as UserProfile;

      setProfile(updatedProfile);
      setForm({
        full_name: updatedProfile.full_name || "",
        phone_number: updatedProfile.phone_number || "",
        username: updatedProfile.username || "",
        occupation: updatedProfile.occupation || "",
        city: updatedProfile.city || "",
        state: updatedProfile.state || "",
        country: updatedProfile.country || "India",
        preferred_currency: updatedProfile.preferred_currency || "INR",
      });

      setEditing(false);
      setSuccess("Your profile has been updated successfully.");
    } catch (err) {
      setProfileError(
        err instanceof Error ? err.message : "Unable to update your profile."
      );
    } finally {
      setSaving(false);
    }
  }

  
async function handleLogout() {
  setLoggingOut(true);
  setLogoutError("");

  try {
    const response = await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error("Logout failed.");
    }

    // Force a fresh page load so previous OTP verification
    // state cannot remain visible after logout.
    window.location.replace("/login");
  } catch {
    setLogoutError("Unable to log out. Please try again.");
    setLoggingOut(false);
  }
}

  if (!data) {
    return bankingError ? (
      <Empty text={bankingError} />
    ) : (
      <div className="page-loading">
        <p>Loading your profile…</p>
      </div>
    );
  }

  if (profileLoading) {
    return (
      <div className="page-loading">
        <p>Loading your profile details…</p>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="profile-page">
        <Empty text={profileError || "Unable to load your profile."} />
        <button
          type="button"
          className="button primary"
          onClick={() => window.location.reload()}
        >
          Retry
        </button>
      </div>
    );
  }

  const initials = profile.full_name
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

    const inputStyle: React.CSSProperties = {
      width: "100%",
      minWidth: 0,
      padding: "12px 14px",
      border: "1px solid #dfe3eb",
      borderRadius: "10px",
      background: "#ffffff",
      color: "#172033",
      font: "inherit",
      outline: "none",
      boxSizing: "border-box",
    };

  const labelStyle: React.CSSProperties = {
    display: "block",
    marginBottom: "8px",
    fontSize: "13px",
    fontWeight: 600,
  };

  function renderField(
    label: string,
    field: keyof ProfileForm,
    placeholder: string,
    Icon: React.ElementType,
    type = "text"
  ) {
    return (
      <label
        key={field}
        style={{ display: "block", minWidth: 0 }}
      >
        <span style={labelStyle}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "7px",
            }}
          >
            <Icon size={15} />
            {label}
          </span>
        </span>

        {editing ? (
          <input
            type={type}
            value={form[field]}
            onChange={(event) =>
              handleInputChange(field, event.target.value)
            }
            placeholder={placeholder}
            maxLength={field === "phone_number" ? 20 : 100}
            style={inputStyle}
          />
        ) : (
          <strong>
            {form[field].trim() || "Not provided"}
          </strong>
        )}
      </label>
    );
  }

  return (
    <div className="profile-page">
      <header className="page-heading">
        <p>My profile</p>
        <span>
          Manage your personal information, preferences and connected banks.
        </span>
      </header>

      {success && (
        <div
          role="status"
          style={{
            padding: "12px 16px",
            marginBottom: "18px",
            borderRadius: "10px",
            background: "rgba(34, 197, 94, 0.10)",
            color: "#22c55e",
          }}
        >
          {success}
        </div>
      )}

      {profileError && (
        <div
          role="alert"
          style={{
            padding: "12px 16px",
            marginBottom: "18px",
            borderRadius: "10px",
            background: "rgba(239, 68, 68, 0.10)",
            color: "#ef4444",
          }}
        >
          {profileError}
        </div>
      )}

      <section className="profile-overview">
        <div className="profile-avatar">
          {initials || <UserRound size={36} />}
        </div>

        <div className="profile-overview-info">
          <h2>{profile.full_name}</h2>
          <p>{profile.email}</p>
          {profile.username && <p>@{profile.username}</p>}
          <span className="profile-active-status">
            Active account
          </span>
        </div>

        {!editing && (
          <button
          type="button"
          className="button primary"
          style={{
            width: "auto",
            minWidth: "unset",
            flex: "0 0 auto",
            padding: "12px 22px",
            whiteSpace: "nowrap",
            marginLeft: "auto"
          }}
          onClick={() => {
            setSuccess("");
            setProfileError("");
            setEditing(true);
          }}
        >
            <Pencil size={16} />
            Edit profile
          </button>
        )}
      </section>

      <section className="profile-details-section">
        <div className="section-title">
          <div>
            <h2>Personal information</h2>
            <span>
              {editing
                ? "Update your personal details below."
                : "Your personal and contact details."}
            </span>
          </div>
        </div>

        <div className="profile-details-grid">
          <article className="profile-detail-card">
            {renderField(
              "Full name",
              "full_name",
              "Enter your full name",
              UserRound
            )}
          </article>

          <article className="profile-detail-card">
            <span>
              <Mail size={18} /> Email address
            </span>
            <strong>{profile.email}</strong>

            {editing && (
              <small style={{ display: "block", marginTop: "6px" }}>
                Email cannot be changed here.
              </small>
            )}
          </article>

          <article className="profile-detail-card">
            {renderField(
              "Phone number",
              "phone_number",
              "Enter your phone number",
              Phone,
              "tel"
            )}
          </article>

          <article className="profile-detail-card">
            {renderField(
              "Username",
              "username",
              "Choose a username",
              AtSign
            )}
          </article>

          <article className="profile-detail-card">
            {renderField(
              "Occupation",
              "occupation",
              "Enter your occupation",
              Briefcase
            )}
          </article>

          <article className="profile-detail-card">
            {renderField(
              "City",
              "city",
              "Enter your city",
              MapPin
            )}
          </article>

          <article className="profile-detail-card">
            {renderField(
              "State",
              "state",
              "Enter your state",
              MapPin
            )}
          </article>

          <article className="profile-detail-card">
            {renderField(
              "Country",
              "country",
              "Enter your country",
              MapPin
            )}
          </article>

          <article className="profile-detail-card">
            <label style={{ display: "block" }}>
              <span style={labelStyle}>Preferred currency</span>
              {editing ? (
                <select
                  value={form.preferred_currency}
                  onChange={(event) =>
                    handleInputChange(
                      "preferred_currency",
                      event.target.value
                    )
                  }
                  style={inputStyle}
                >
                  <option value="INR">INR - Indian Rupee</option>
                  <option value="USD">USD - US Dollar</option>
                  <option value="EUR">EUR - Euro</option>
                  <option value="GBP">GBP - British Pound</option>
                  <option value="AED">AED - UAE Dirham</option>
                  <option value="CAD">CAD - Canadian Dollar</option>
                  <option value="AUD">AUD - Australian Dollar</option>
                </select>
              ) : (
                <strong>{profile.preferred_currency || "INR"}</strong>
              )}
            </label>
          </article>

          <article className="profile-detail-card">
            <span>
              <CalendarDays size={18} /> Member since
            </span>
            <strong>
              {new Date(profile.created_at).toLocaleDateString("en-IN", {
                day: "numeric",
                month: "long",
                year: "numeric",
              })}
            </strong>
          </article>
        </div>

        {editing && (
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              flexWrap: "wrap",
              gap: "12px",
              marginTop: "22px",
              width: "100%",
            }}
          >
            <button
              type="button"
              className="button primary"
              onClick={handleSave}
              disabled={saving}
              style={{
                flex: "1 1 0",
                minWidth: "140px",
                justifyContent: "center",
              }}
            >
              {saving ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Save size={16} />
              )}
              {saving ? "Saving..." : "Save changes"}
            </button>

            <button
              type="button"
              className="button secondary"
              onClick={handleCancel}
              disabled={saving}
              style={{
                flex: "1 1 0",
                minWidth: "140px",
                justifyContent: "center",
              }}
            >
              <X size={16} />
              Cancel
            </button>
          </div>
        )}
      </section>

      <section className="profile-banks-section">
        <div className="section-title">
          <div>
            <h2>My connected banks</h2>
            <span>
              {data.accounts.length} connected{" "}
              {data.accounts.length === 1 ? "account" : "accounts"}
            </span>
          </div>

          <Link className="button primary" href="/connect-bank">
            <Plus size={16} /> Connect bank
          </Link>
        </div>

        {data.accounts.length > 0 ? (
          <section className="cards-grid">
            {data.accounts.map((account) => (
              <AccountCard key={account.id} account={account} />
            ))}
          </section>
        ) : (
          <div className="empty-state">
            <Landmark size={22} />
            <p>You haven't connected any bank accounts yet.</p>
            <Link href="/connect-bank">Connect your first bank</Link>
          </div>
        )}
      </section>

      <section className="profile-details-section">
        <div className="section-title">
          <div>
            <h2>Account security</h2>
            <span>Manage your Horizon session.</span>
          </div>
        </div>

        <div
          className="profile-detail-card"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "16px",
          }}
        >
          <div>
            <strong>Sign out of Horizon</strong>
            <p style={{ marginTop: "6px" }}>
              Securely log out of your current session.
            </p>
          </div>

          <button
            type="button"
            className="button secondary"
            onClick={handleLogout}
            disabled={loggingOut}
          >
            {loggingOut ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <LogOut size={16} />
            )}
            {loggingOut ? "Logging out..." : "Log out"}
          </button>
        </div>

        {logoutError && (
          <p role="alert" style={{ color: "#ef4444", marginTop: "12px" }}>
            {logoutError}
          </p>
        )}
      </section>
    </div>
  );
}

