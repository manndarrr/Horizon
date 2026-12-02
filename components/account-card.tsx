
import { Archive, Copy, Unplug } from "lucide-react";
import type { Account } from "@/lib/banking";
import { money } from "@/lib/banking";

type AccountCardProps = {
  account: Account;
  showBalance?: boolean;
};

export function AccountCard({
  account,
  showBalance = false,
}: AccountCardProps) {
  const isActive = account.status === "active";
  const isDisconnected = account.status === "disconnected";
  const isArchived = account.status === "archived";

  const pct =
    isActive && account.limit > 0
      ? Math.min(
          100,
          Math.round((account.monthlySpend / account.limit) * 100)
        )
      : 0;

  const statusLabel = isArchived
    ? "ARCHIVED"
    : isDisconnected
      ? "DISCONNECTED"
      : "ACTIVE";

  const StatusIcon = isArchived
    ? Archive
    : isDisconnected
      ? Unplug
      : Copy;

  return (
    <article className="account-wrap">
      <div
        className={`bank-card ${account.tone}`}
        style={{
          position: "relative",
          opacity: isArchived ? 0.55 : isDisconnected ? 0.72 : 1,
        }}
      >
        <div className="card-top">
          <b>{account.bank}</b>
          <StatusIcon size={17} />
        </div>

        {isActive && showBalance && (
          <div className="account-card-balance">
            <small>Available balance</small>
            <h2>{money(account.balance)}</h2>
          </div>
        )}

        <div className="card-bottom">
          <span>
            HORIZON
            <br />
            <b>•••• •••• •••• {account.mask}</b>
          </span>
          <span>{account.type}</span>
        </div>

        {!isActive && (
          <div
            style={{
              position: "absolute",
              top: "50%",
              left: "50%",
              transform: "translate(-50%, -50%)",
              padding: "7px 12px",
              borderRadius: "8px",
              background: "rgba(15, 23, 42, 0.82)",
              color: "#ffffff",
              fontSize: "12px",
              fontWeight: 700,
              letterSpacing: "0.4px",
              whiteSpace: "nowrap",
            }}
          >
            {statusLabel}
          </div>
        )}
      </div>

      {isActive ? (
        <>
          <div className="card-meta">
            <span>Spending this month</span>
            <span>{money(account.monthlySpend)}</span>
          </div>

          <div className="progress">
            <i style={{ width: `${pct}%` }} />
          </div>
        </>
      ) : (
        <div
          style={{
            marginTop: "12px",
            color: "#778197",
            fontSize: "13px",
            display: "flex",
            alignItems: "center",
            gap: "7px",
          }}
        >
          {isArchived ? (
            <>
              <Archive size={15} />
              Account archived · Financial history preserved
            </>
          ) : (
            <>
              <Unplug size={15} />
              Banking access disconnected
            </>
          )}
        </div>
      )}
    </article>
  );
}
