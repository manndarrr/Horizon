
import * as XLSX from "xlsx";
import {
  parseStatementCsv,
  inferCategory,
  type ParsedStatementTransaction,
} from "./statement-csv";
import { PDFParse } from "pdf-parse";

function parseExcel(buffer: Buffer): ParsedStatementTransaction[] {
  try {
    const workbook = XLSX.read(buffer, {
      type: "buffer",
      cellDates: true,
    });

    if (!workbook.SheetNames.length) {
      throw new Error("The Excel file contains no worksheets.");
    }

    // Try each worksheet until a transaction table is identified.
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) continue;

      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        raw: false,
        defval: "",
        blankrows: false,
        dateNF: "yyyy-mm-dd",
      });

      if (!rows.length) continue;

      const csv = XLSX.utils.sheet_to_csv(sheet, {
        blankrows: false,
        dateNF: "yyyy-mm-dd",
      });

      try {
        return parseStatementCsv(csv);
      } catch {
        // This worksheet may not contain transactions. Try the next one.
      }
    }

    throw new Error(
      "No worksheet contains a recognizable transaction table."
    );
  } catch (error) {
    if (error instanceof Error && (
      error.message.includes("transaction") ||
      error.message.includes("maximum") ||
      error.message.includes("Row ")
    )) {
      throw error;
    }

    throw new Error(
      "Unable to read the Excel file. Check that it is a valid .xlsx or .xls statement."
    );
  }
}


function escapeCsvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}


async function parsePdf(
  buffer: Buffer
): Promise<ParsedStatementTransaction[]> {
  const parser = new PDFParse({
    data: new Uint8Array(buffer),
  });

  try {
    const result = await parser.getText();

    const lines = result.text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    const transactions: ParsedStatementTransaction[] = [];

    const datePattern =
      /^(\d{1,2}\s+[A-Za-z]{3,9},?\s+\d{4})$/;

    const timePattern =
      /^\d{1,2}:\d{2}\s*(?:AM|PM)$/i;

    const amountPattern =
      /^(?:₹|INR\s*|Rs\.?\s*)?([\d,]+(?:\.\d{1,2})?)$/i;

    for (let i = 0; i < lines.length; i++) {
      const dateMatch = lines[i].match(datePattern);

      if (!dateMatch) continue;

      const date = new Date(dateMatch[1]);

      if (Number.isNaN(date.getTime())) continue;

      // Find the transaction time.
      const time = lines[i + 1];

      if (!time || !timePattern.test(time)) continue;

      // Identify transaction direction and description.
      const details = lines[i + 2];

      if (!details) continue;

      let description = "";
      let amountSign = 0;

      if (/^Received from\s+/i.test(details)) {
        description = details.replace(
          /^Received from\s+/i,
          ""
        ).trim();

        amountSign = 1;
      } else if (/^Paid to\s+/i.test(details)) {
        description = details.replace(
          /^Paid to\s+/i,
          ""
        ).trim();

        amountSign = -1;
      } else {
        continue;
      }

      // Locate the amount following the transaction details.
      let amountIndex = -1;
      let amount = 0;

      for (
        let j = i + 3;
        j < Math.min(i + 8, lines.length);
        j++
      ) {
        const match = lines[j].match(amountPattern);

        if (match) {
          amount = Number(match[1].replace(/,/g, ""));
          amountIndex = j;
          break;
        }

        // Stop if another transaction starts.
        if (datePattern.test(lines[j])) break;
      }

      if (
        amountIndex === -1 ||
        !Number.isFinite(amount) ||
        amount <= 0 ||
        amount > 999999999999.99
      ) {
        continue;
      }

      const normalizedDate = [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0"),
      ].join("-");

      transactions.push({
        date: normalizedDate,
        description,
        amount: amount * amountSign,
        category: inferCategory(description),
        status: "Completed",
      });

      // Continue after the extracted transaction.
      i = amountIndex;
    }

    if (!transactions.length) {
      throw new Error(
        "No recognizable Google Pay transactions were found in the PDF."
      );
    }

    if (transactions.length > 5000) {
      throw new Error(
        "A maximum of 5,000 transactions is allowed per file."
      );
    }

    // Reuse existing category inference and transaction validation.
    const csv = [
      ["date", "description", "amount"],
      ...transactions.map((transaction) => [
        transaction.date,
        transaction.description,
        String(transaction.amount),
      ]),
    ]
      .map((row) =>
        row.map((cell) => escapeCsvCell(cell)).join(",")
      )
      .join("\n");

    return parseStatementCsv(csv);
  } finally {
    await parser.destroy();
  }
}

import mammoth from "mammoth";

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) =>
      String.fromCodePoint(Number(code))
    )
    .replace(/&#x([0-9a-f]+);/gi, (_, code) =>
      String.fromCodePoint(parseInt(code, 16))
    );
}

function htmlCellToText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<\/(?:p|div)>/gi, " ")
      .replace(/<[^>]*>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
}

async function parseDocx(
  buffer: Buffer
): Promise<ParsedStatementTransaction[]> {
  try {
    const result = await mammoth.convertToHtml({
      buffer,
    });

    const rows: string[][] = [];
    const tables = result.value.match(/<table\b[\s\S]*?<\/table>/gi) || [];

    for (const table of tables) {
      const htmlRows = table.match(/<tr\b[\s\S]*?<\/tr>/gi) || [];

      for (const htmlRow of htmlRows) {
        const cells =
          htmlRow.match(/<(?:td|th)\b[\s\S]*?<\/(?:td|th)>/gi) || [];

        const values = cells.map((cell) =>
          htmlCellToText(
            cell.replace(/^<(?:td|th)[^>]*>/i, "").replace(
              /<\/(?:td|th)>$/i,
              ""
            )
          )
        );

        if (values.some(Boolean)) rows.push(values);
      }
    }

    if (!rows.length) {
      throw new Error(
        "No transaction table was found in the Word document."
      );
    }

    const csv = rows
      .map((row) =>
        row.map((cell) => escapeCsvCell(cell)).join(",")
      )
      .join("\n");

    return parseStatementCsv(csv);
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes("transaction") ||
        error.message.includes("Row "))
    ) {
      throw error;
    }

    throw new Error(
      "Unable to extract a transaction table from the Word document."
    );
  }
}


const SUPPORTED_EXTENSIONS = [".csv", ".xlsx", ".xls", ".pdf", ".docx"];

export async function parseStatementFile(
  file: File
): Promise<ParsedStatementTransaction[]> {
  const fileName = file.name.toLowerCase();
  const extension = SUPPORTED_EXTENSIONS.find((ext) =>
    fileName.endsWith(ext)
  );

  if (!extension) {
    throw new Error(
      "Unsupported file format. Upload CSV, XLSX, XLS, PDF or DOCX."
    );
  }

  if (!file.size) {
    throw new Error("The uploaded statement is empty.");
  }

  const buffer = Buffer.from(await file.arrayBuffer());

  switch (extension) {
    case ".csv": {
      const text = new TextDecoder("utf-8").decode(buffer);
      return parseStatementCsv(text);
    }

    case ".xlsx":
    case ".xls":
      return parseExcel(buffer);

    case ".pdf":
      return parsePdf(buffer);

    case ".docx":
      return parseDocx(buffer);

    default:
      throw new Error("Unsupported statement format.");
  }
}
