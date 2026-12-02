import { parse } from "csv-parse/sync";

export type ParsedStatementTransaction = {
  date: string;
  description: string;
  amount: number;
  category: string;
  status: "Completed" | "Pending" | "Declined";
};

type ColumnKind =
  | "date"
  | "description"
  | "amount"
  | "debit"
  | "credit"
  | "category"
  | "status"
  | "transactionType"
  | "balance";

type ColumnMap = Partial<Record<ColumnKind, number>>;

const MAX_ROWS = 5000;
const MAX_DESCRIPTION_LENGTH = 120;
const MAX_CATEGORY_LENGTH = 60;

const HEADER_ALIASES: Record<ColumnKind, string[]> = {
  date: [
    "date",
    "transaction date",
    "txn date",
    "trans date",
    "value date",
    "posting date",
    "transaction datetime",
    "txn datetime",
  ],
  description: [
    "description",
    "details",
    "detail",
    "narration",
    "particulars",
    "remarks",
    "transaction details",
    "transaction description",
    "merchant",
    "payee",
    "name",
  ],
  amount: [
    "amount",
    "transaction amount",
    "txn amount",
    "net amount",
    "value",
  ],
  debit: [
    "debit",
    "debit amount",
    "withdrawal",
    "withdrawals",
    "withdrawal amount",
    "dr",
    "dr amount",
  ],
  credit: [
    "credit",
    "credit amount",
    "deposit",
    "deposits",
    "deposit amount",
    "cr",
    "cr amount",
  ],
  category: [
    "category",
    "transaction category",
    "expense category",
    "type of expense",
  ],
  status: [
    "status",
    "transaction status",
    "txn status",
    "transaction state",
  ],
  transactionType: [
    "transaction type",
    "txn type",
    "type",
    "dr cr",
    "debit credit",
  ],
  balance: [
    "balance",
    "available balance",
    "closing balance",
    "running balance",
    "account balance",
  ],
};

const HEADER_SYNONYMS = new Map<string, ColumnKind>();

for (const [kind, aliases] of Object.entries(HEADER_ALIASES)) {
  for (const alias of aliases) {
    HEADER_SYNONYMS.set(normalizeHeader(alias), kind as ColumnKind);
  }
}

function normalizeHeader(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isValidDateParts(
  year: number,
  month: number,
  day: number
): boolean {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day)
  ) {
    return false;
  }

  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function normalizeDate(value: string): string | null {
  const text = value.trim();

  // YYYY-MM-DD or YYYY/MM/DD
  let match = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);

  if (match) {
    const [, year, month, day] = match;
    const y = Number(year);
    const m = Number(month);
    const d = Number(day);

    return isValidDateParts(y, m, d)
      ? `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`
      : null;
  }

  // DD-MM-YYYY, DD/MM/YYYY, DD-MM-YY or DD/MM/YY.
  // Numeric dates use the Indian day/month/year convention.
  match = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2}|\d{4})$/);

  if (match) {
    const [, day, month, yearText] = match;
    const d = Number(day);
    const m = Number(month);

    const y =
      yearText.length === 2
        ? Number(yearText) <= 69
          ? 2000 + Number(yearText)
          : 1900 + Number(yearText)
        : Number(yearText);

    return isValidDateParts(y, m, d)
      ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
      : null;
  }

  // DD-MMM-YYYY, DD-MMM-YY, or DD MMM 'YY.
  // Examples: 03-Nov-2026, 15-Jan-26, 01 Apr '26.
  match = text.match(
    /^(\d{1,2})[-\s]+([A-Za-z]{3})[-,\s']+(\d{2}|\d{4})$/
  );

  if (match) {
    const [, day, monthText, yearText] = match;

    const monthNames: Record<string, number> = {
      jan: 1,
      feb: 2,
      mar: 3,
      apr: 4,
      may: 5,
      jun: 6,
      jul: 7,
      aug: 8,
      sep: 9,
      oct: 10,
      nov: 11,
      dec: 12,
    };

    const month = monthNames[monthText.toLowerCase()];
    const d = Number(day);

    const y =
      yearText.length === 2
        ? Number(yearText) <= 69
          ? 2000 + Number(yearText)
          : 1900 + Number(yearText)
        : Number(yearText);

    if (month && isValidDateParts(y, month, d)) {
      return `${y}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }

  return null;
}

function parseMoney(value: string): number | null {
  let text = value
    .replace(/₹|INR|Rs\.?/gi, "")
    .replace(/\s/g, "")
    .trim();

  if (!text || text === "-") {
    return null;
  }

  let negative = false;

  if (text.startsWith("(") && text.endsWith(")")) {
    negative = true;
    text = text.slice(1, -1);
  }

  if (text.endsWith("-")) {
    negative = true;
    text = text.slice(0, -1);
  }

  if (text.startsWith("-")) {
    negative = true;
    text = text.slice(1);
  } else if (text.startsWith("+")) {
    text = text.slice(1);
  }

  // Accept Indian grouping and standard grouping.
  if (!/^(?:\d+|\d{1,3}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/.test(text)) {
    return null;
  }

  const amount = Number(text.replace(/,/g, ""));

  if (!Number.isFinite(amount) || amount <= 0 || amount > 999999999999.99) {
    return null;
  }

  return negative ? -amount : amount;
}


export function inferCategory(description: string): string {
  const text = description
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  // Income
  if (/salary|payroll|interest credit|dividend/.test(text)) {
    return "Income";
  }

  // Food and dining
  if (
    /grocery|supermarket|vegetable|food|restaurant|swiggy|zomato|blinkit|zepto|bigbasket|dominos|pizza hut/.test(text)
  ) {
    return "Food";
  }

  // Healthcare
  if (/hospital|pharmacy|medical|clinic|apollo pharmacy|1mg/.test(text)) {
    return "Healthcare";
  }

  // Transport and travel
  if (
    /fuel|petrol|diesel|uber|ola|rapido|\bmetro\b|transport|redbus|maharashtra state road transport corporation|msrtc|irctc|makemytrip/.test(text)
  ) {
    return "Transport";
  }

  // Utilities
  if (
    /electricity|water bill|gas bill|recharge|broadband|internet|mobile bill/.test(text)
  ) {
    return "Utilities";
  }

  // Shopping
  if (
    /amazon|flipkart|shopping|myntra|retail|meesho|ajio/.test(text)
  ) {
    return "Shopping";
  }

  // Housing
  if (/rent|housing|maintenance/.test(text)) {
    return "Housing";
  }

  return "Other";
}

function normalizeStatus(
  value: string | undefined
): ParsedStatementTransaction["status"] {
  const status = (value || "").trim().toLowerCase();

  if (!status) {
    return "Completed";
  }

  if (/^(completed|complete|success|successful|posted|settled)$/.test(status)) {
    return "Completed";
  }

  if (/^(declined|failed|rejected|reversed|cancelled|canceled)$/.test(status)) {
    return "Declined";
  }

  if (/^(pending|processing|initiated|in progress)$/.test(status)) {
    return "Pending";
  }

  throw new Error(
    `Unsupported transaction status: "${value}". Please check the status column.`
  );
}

function detectHeader(records: string[][]): {
  headerIndex: number;
  columns: ColumnMap;
} {
  let best:
    | { headerIndex: number; columns: ColumnMap; score: number }
    | undefined;

  const scanLimit = Math.min(records.length, 40);

  for (let rowIndex = 0; rowIndex < scanLimit; rowIndex++) {
    const row = records[rowIndex];

    const columns: ColumnMap = {};

    row.forEach((cell, columnIndex) => {
      const kind = HEADER_SYNONYMS.get(normalizeHeader(cell));

      if (kind && columns[kind] === undefined) {
        columns[kind] = columnIndex;
      }
    });

    const hasDate = columns.date !== undefined;
    const hasDescription = columns.description !== undefined;
    const hasAmount = columns.amount !== undefined;
    const hasDebitCredit =
      columns.debit !== undefined || columns.credit !== undefined;

    const score =
      Number(hasDate) +
      Number(hasDescription) +
      Number(hasAmount || hasDebitCredit) +
      Number(columns.category !== undefined) +
      Number(columns.status !== undefined);

    if (
      hasDate &&
      hasDescription &&
      (hasAmount || hasDebitCredit) &&
      (!best || score > best.score)
    ) {
      best = { headerIndex: rowIndex, columns, score };
    }
  }

  if (!best) {
    throw new Error(
      "Unable to identify the transaction columns. Expected date, description and amount, or debit/credit columns."
    );
  }

  if (
    best.columns.amount !== undefined &&
    (best.columns.debit !== undefined || best.columns.credit !== undefined)
  ) {
    throw new Error(
      "Ambiguous amount columns. The file contains both Amount and Debit/Credit columns. Please provide an unambiguous statement."
    );
  }

  if (
    best.columns.debit !== undefined &&
    best.columns.credit !== undefined &&
    best.columns.debit === best.columns.credit
  ) {
    throw new Error("Debit and credit columns cannot be the same.");
  }

  return {
    headerIndex: best.headerIndex,
    columns: best.columns,
  };
}

function getCell(
  row: string[],
  index: number | undefined
): string {
  return index === undefined ? "" : String(row[index] ?? "").trim();
}

function getTransactionAmount(
  row: string[],
  columns: ColumnMap
): number | null {
  if (columns.amount !== undefined) {
    const rawAmount = getCell(row, columns.amount);
    const amount = parseMoney(rawAmount);

    if (amount === null) return null;

    // Preserve an explicitly negative or positive amount.
    if (amount < 0) return amount;

    // If the amount is unsigned, use DR/CR to determine direction.
    const transactionType =
      getCell(row, columns.transactionType).trim().toLowerCase();

    if (/^(debit|dr|withdrawal)$/.test(transactionType)) {
      return -amount;
    }

    if (/^(credit|cr|deposit)$/.test(transactionType)) {
      return amount;
    }

    return amount;
  }

  const debitText = getCell(row, columns.debit);
  const creditText = getCell(row, columns.credit);

  const debit = debitText ? parseMoney(debitText) : null;
  const credit = creditText ? parseMoney(creditText) : null;

  if (debitText && debit === null) return null;
  if (creditText && credit === null) return null;

  if (debit !== null && credit !== null) {
    throw new Error(
      "A transaction row contains both debit and credit values. Please review the statement."
    );
  }

  if (debit !== null) return -debit;
  if (credit !== null) return credit;

  return null;
}

function detectDelimiter(csvText: string): string {
  const candidates = [",", ";", "\t"];

  const firstLines = csvText
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .slice(0, 15);

  let bestDelimiter = ",";
  let bestScore = -1;

  for (const delimiter of candidates) {
    const counts = firstLines.map((line) =>
      line.split(delimiter).length
    );

    const usefulCounts = counts.filter((count) => count > 1);

    if (!usefulCounts.length) continue;

    const average =
      usefulCounts.reduce((sum, count) => sum + count, 0) /
      usefulCounts.length;

    const consistency =
      usefulCounts.filter((count) => count === usefulCounts[0]).length /
      usefulCounts.length;

    const score = average * consistency;

    if (score > bestScore) {
      bestScore = score;
      bestDelimiter = delimiter;
    }
  }

  return bestDelimiter;
}

export function parseStatementCsv(
  csvText: string
): ParsedStatementTransaction[] {
  if (!csvText.trim()) {
    throw new Error("The CSV file is empty.");
  }

  let records: string[][];

  try {
    const delimiter = detectDelimiter(csvText);

    records = parse(csvText, {
      bom: true,
      delimiter,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
      max_record_size: 10_000,
      skip_records_with_empty_values: false,
    }) as string[][];
  } catch {
    throw new Error(
      "Unable to read the CSV file. Check its formatting and try again."
    );
  }

  if (records.length < 2) {
    throw new Error(
      "The CSV must contain a transaction header and at least one transaction."
    );
  }

  const { headerIndex, columns } = detectHeader(records);
  const dataRows = records.slice(headerIndex + 1);

  if (dataRows.length > MAX_ROWS) {
    throw new Error(
      `A maximum of ${MAX_ROWS} transactions is allowed per file.`
    );
  }

  const transactions: ParsedStatementTransaction[] = [];

  for (let index = 0; index < dataRows.length; index++) {
    const row = dataRows[index];
    const rowNumber = headerIndex + index + 2;

    // Ignore trailing summary/footer rows without a date.
    const rawDate = getCell(row, columns.date);

    if (!rawDate) continue;

    const date = normalizeDate(rawDate);

    if (!date) {
      throw new Error(
        `Row ${rowNumber}: Unrecognized transaction date. Supported formats include YYYY-MM-DD, DD/MM/YYYY, DD/MM/YY, DD-MMM-YYYY and DD MMM 'YY.`
      );
    }

    const description = getCell(row, columns.description);

    if (
      !description ||
      description.length > MAX_DESCRIPTION_LENGTH
    ) {
      throw new Error(
        `Row ${rowNumber}: Transaction description must contain 1–120 characters.`
      );
    }

    const amount = getTransactionAmount(row, columns);

    if (amount === null || amount === 0 || !Number.isFinite(amount)) {
      throw new Error(
        `Row ${rowNumber}: Unable to determine a valid transaction amount. Check the Amount, Debit and Credit columns.`
      );
    }

    const rawCategory = getCell(row, columns.category);
    const category = rawCategory || inferCategory(description);

    if (!category || category.length > MAX_CATEGORY_LENGTH) {
      throw new Error(
        `Row ${rowNumber}: Transaction category must contain 1–60 characters.`
      );
    }

    const status = normalizeStatus(
      getCell(row, columns.status)
    );

    transactions.push({
      date,
      description,
      amount,
      category,
      status,
    });
  }

  if (transactions.length === 0) {
    throw new Error(
      "No valid transactions were found after the statement header."
    );
  }

  if (transactions.length > MAX_ROWS) {
    throw new Error(
      `A maximum of ${MAX_ROWS} transactions is allowed per file.`
    );
  }

  return transactions;
}
