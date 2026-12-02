
import { readFileSync } from "node:fs";
import { PDFParse } from "pdf-parse";

const filePath = process.argv[2];

if (!filePath) {
  console.error("Usage: node scripts/inspect-pdf.mjs <pdf-path>");
  process.exit(1);
}

const buffer = readFileSync(filePath);
const parser = new PDFParse({
  data: new Uint8Array(buffer),
});

try {
  const result = await parser.getText();

  const lines = result.text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  console.log("Total extracted lines:", lines.length);
  console.log("\n--- FIRST 60 LINES ---\n");

  lines.slice(55, 150).forEach((line, index) => {
    console.log(`${index + 1}: ${line}`);
  });
} finally {
  await parser.destroy();
}
