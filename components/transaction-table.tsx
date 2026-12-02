
import type { Transaction } from "@/lib/banking";
import { money } from "@/lib/banking";

export function TransactionTable({
  transactions,
}: {
  transactions: Transaction[];
}) {
  return (
    <div className="table-wrap">
      <table className="transactions-table">
        <thead>
          <tr>
            <th>Transaction</th>
            <th>Bank</th>
            <th>Category</th>
            <th>Date</th>
            <th>Amount</th>
            <th>Status</th>
          </tr>
        </thead>

        <tbody>
          {transactions.map((tx) => (
            <tr key={tx.id}>
              
              <td className="transaction-name-cell">
                <div className="transaction-merchant">
                  <span className="merchant-icon">
                    {tx.initials}
                  </span>
                  <span className="merchant-name">
                    {tx.merchant}
                  </span>
                </div>
              </td>

              <td data-label="Bank">
                <span className="bank-name">{tx.bank}</span>
              </td>

              <td data-label="Category">
                <span className="tag">{tx.category}</span>
              </td>

              <td data-label="Date">{tx.date}</td>

              <td
                data-label="Amount"
                className={tx.amount > 0 ? "positive" : "negative"}
              >
                {tx.amount > 0 ? "+" : "-"}
                {money(Math.abs(tx.amount))}
              </td>

              <td data-label="Status">
                <span className={`status ${tx.status.toLowerCase()}`}>
                  {tx.status}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
