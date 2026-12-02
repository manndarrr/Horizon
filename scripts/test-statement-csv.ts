
import { parseStatementCsv } from "../lib/statement-csv.ts";

type TestCase = {
  name: string;
  csv: string;
  expectedCount?: number;
  expectedFirstAmount?: number;
  expectedFirstDate?: string;
  expectedError?: string;
};

const tests: TestCase[] = [
  {
    name: "Original Horizon CSV",
    csv: `date,description,amount,category,status
2026-11-01,Amazon India,-1499.00,Shopping,Completed
2026-11-02,Salary Credit,45000.00,Income,Completed`,
    expectedCount: 2,
    expectedFirstAmount: -1499,
    expectedFirstDate: "2026-11-01",
  },

  {
    name: "Slice-style CSV with metadata",
    csv: `Account Statement
Bank Name,Slice
Statement Period,April 2026
Account Type,Savings

Date,Description,Amount,Category,Status
01/04/2026,UPI Payment,-250.00,Shopping,Completed
02/04/2026,Salary Credit,25000.00,Income,Completed`,
    expectedCount: 2,
    expectedFirstAmount: -250,
    expectedFirstDate: "2026-04-01",
  },

  {
    name: "Withdrawal and Deposit format",
    csv: `Date,Narration,Withdrawal,Deposit
2026-04-01,ATM Withdrawal,2000,
2026-04-02,Salary Deposit,,30000`,
    expectedCount: 2,
    expectedFirstAmount: -2000,
    expectedFirstDate: "2026-04-01",
  },

  {
    name: "Alternative date format",
    csv: `Date,Description,Amount
03-Nov-2026,Online Shopping,-500
04-Nov-2026,Food Payment,-250`,
    expectedCount: 2,
    expectedFirstAmount: -500,
    expectedFirstDate: "2026-11-03",
  },

  {
    name: "Amount column with DR transaction type",
    csv: `Date,Description,Amount,Transaction Type
2026-04-01,ATM Withdrawal,2000,DR
2026-04-02,Online Shopping,500,DR`,
    expectedCount: 2,
    expectedFirstAmount: -2000,
    expectedFirstDate: "2026-04-01",
  },

  {
    name: "Amount column with CR transaction type",
    csv: `Date,Description,Amount,Transaction Type
2026-04-01,Salary Credit,30000,CR
2026-04-02,Refund,500,CR`,
    expectedCount: 2,
    expectedFirstAmount: 30000,
    expectedFirstDate: "2026-04-01",
  },

  {
    name: "Semicolon-separated CSV",
    csv: `Date;Description;Amount;Category;Status
2026-04-01;Grocery Shopping;-1200;Food;Completed
2026-04-02;Salary Credit;30000;Income;Completed`,
    expectedCount: 2,
    expectedFirstAmount: -1200,
    expectedFirstDate: "2026-04-01",
  },

  {
    name: "Slice date format with abbreviated month and two-digit year",
    csv: `Date,Description,Amount
01 Apr '26,UPI Payment,-250.00
02 Apr '26,Online Shopping,-500.00
03 Apr '26,Salary Credit,25000.00`,
    expectedCount: 3,
    expectedFirstAmount: -250,
    expectedFirstDate: "2026-04-01",
  },

  {
    name: "Invalid date — correctly rejected",
    csv: `Date,Description,Amount
32/13/2026,Invalid Transaction,500`,
    expectedError: "Unrecognized transaction date",
  },

  {
    name: "Invalid amount — correctly rejected",
    csv: `Date,Description,Amount
2026-04-01,Invalid Amount,ABC`,
    expectedError: "valid transaction amount",
  },

  {
    name: "Missing description column — correctly rejected",
    csv: `Date,Amount
2026-04-01,500`,
    expectedError: "Unable to identify the transaction columns",
  },

  {
    name: "Ambiguous amount columns — correctly rejected",
    csv: `Date,Description,Amount,Debit,Credit
2026-04-01,Test Transaction,500,500,`,
    expectedError: "Ambiguous amount columns",
  },

  {
    name: "Invalid transaction status — correctly rejected",
    csv: `Date,Description,Amount,Status
2026-04-01,Test Transaction,500,UnknownStatus`,
    expectedError: "Unsupported transaction status",
  },
];

let passed = 0;
let failed = 0;

console.log("\n========================================");
console.log("       HORIZON CSV IMPORTER TESTS");
console.log("========================================\n");

for (const test of tests) {
  try {
    const result = parseStatementCsv(test.csv);

    if (test.expectedError) {
      throw new Error(
        `Expected an error containing "${test.expectedError}", but parsing succeeded.`
      );
    }

    if (
      test.expectedCount !== undefined &&
      result.length !== test.expectedCount
    ) {
      throw new Error(
        `Expected ${test.expectedCount} transactions, received ${result.length}.`
      );
    }

    if (
      test.expectedFirstAmount !== undefined &&
      result[0]?.amount !== test.expectedFirstAmount
    ) {
      throw new Error(
        `Expected first amount ${test.expectedFirstAmount}, received ${result[0]?.amount}.`
      );
    }

    if (
      test.expectedFirstDate !== undefined &&
      result[0]?.date !== test.expectedFirstDate
    ) {
      throw new Error(
        `Expected first date ${test.expectedFirstDate}, received ${result[0]?.date}.`
      );
    }

    console.log(`✅ PASS: ${test.name}`);
    passed++;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : String(error);

    if (
      test.expectedError &&
      message.includes(test.expectedError)
    ) {
      console.log(`✅ PASS: ${test.name}`);
      passed++;
    } else {
      console.error(`❌ FAIL: ${test.name}`);
      console.error(`   Reason: ${message}`);
      failed++;
    }
  }
}

console.log("\n========================================");
console.log("             TEST SUMMARY");
console.log("========================================");
console.log(`Total tests: ${tests.length}`);
console.log(`Passed:      ${passed}`);
console.log(`Failed:      ${failed}`);
console.log("========================================\n");

if (failed > 0) {
  process.exitCode = 1;
} else {
  console.log("🎉 All CSV importer tests passed!\n");
}
