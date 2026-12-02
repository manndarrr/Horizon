export type Account = {
  id: string;
  bank: string;
  type: string;
  mask: string;
  balance: number;
  monthlySpend: number;
  limit: number;
  tone: "blue" | "violet";
  status: "active" | "disconnected" | "archived";
};

export type Transaction = {
  id: string;
  accountId: string;
  bank: string;
  merchant: string;
  amount: number;
  status: "Completed" | "Pending" | "Declined";
  date: string;
  category: string;
  initials: string;
};

// Centralized Indian Rupee currency formatter.
export const money = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(value);
