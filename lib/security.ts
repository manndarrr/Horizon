
export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");

  if (!origin) {
    return false;
  }

  try {
    const requestOrigin = new URL(request.url).origin;
    const suppliedOrigin = new URL(origin).origin;

    return suppliedOrigin === requestOrigin;
  } catch {
    return false;
  }
}

type JsonBodyResult =
  | { success: true; data: Record<string, unknown> }
  | {
      success: false;
      status: 400 | 413 | 415;
      error: string;
    };

export async function readJsonBody(
  request: Request,
  maxBytes = 8 * 1024
): Promise<JsonBodyResult> {
  // Validate content type.
  const contentType = request.headers
    .get("content-type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();

  if (contentType !== "application/json") {
    return {
      success: false,
      status: 415,
      error: "Content-Type must be application/json.",
    };
  }

  // Reject requests declaring an oversized body.
  const contentLength = request.headers.get("content-length");

  if (contentLength !== null) {
    const declaredLength = Number(contentLength);

    if (!Number.isSafeInteger(declaredLength) || declaredLength < 0) {
      return {
        success: false,
        status: 400,
        error: "Invalid request body length.",
      };
    }

    if (declaredLength > maxBytes) {
      return {
        success: false,
        status: 413,
        error: "Request body is too large.",
      };
    }
  }

  if (!request.body) {
    return {
      success: false,
      status: 400,
      error: "Request body is required.",
    };
  }

  // Enforce the limit while reading, including chunked requests.
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      totalBytes += value.byteLength;

      if (totalBytes > maxBytes) {
        await reader.cancel();

        return {
          success: false,
          status: 413,
          error: "Request body is too large.",
        };
      }

      chunks.push(value);
    }

    const combined = new Uint8Array(totalBytes);
    let offset = 0;

    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }

    const text = new TextDecoder("utf-8", { fatal: true }).decode(combined);
    const parsed: unknown = JSON.parse(text);

    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return {
        success: false,
        status: 400,
        error: "Request body must be a JSON object.",
      };
    }

    return {
      success: true,
      data: parsed as Record<string, unknown>,
    };
  } catch {
    return {
      success: false,
      status: 400,
      error: "Invalid JSON request body.",
    };
  }
}
