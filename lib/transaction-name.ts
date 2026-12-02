
export function normalizeTransactionName(description: string): string {
  const value = description.trim();

  if (!value) return value;

  // UPI: Remove the transaction type and reference number,
  // preserving the recipient/sender name.
  const upiMatch = value.match(
    /^UPI-(?:Credit|Debit|Reversal)-\d+-(.+)$/i
  );

  if (upiMatch?.[1]) {
    const name = upiMatch[1].split("-")[0].trim();
    if (name) return name;
  }

  // Account transfers: Remove the reference number.
  const accountTransferMatch = value.match(
    /^Account Transfer-(?:Credit|Debit)-REF[\s-]*\d+-(.+)$/i
  );

  if (accountTransferMatch?.[1]) {
    return accountTransferMatch[1].trim();
  }

  // Other transfers with a leading numeric reference.
  const transferMatch = value.match(
    /^\d{10,14}-(.+)$/i
  );

  if (transferMatch?.[1]) {
    return transferMatch[1].trim();
  }

  return value;
}