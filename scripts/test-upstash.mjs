import { createRequire } from "node:module";
import { config } from "dotenv";

config({ path: ".env.local" });

const require = createRequire(import.meta.url);
const { Redis } = require("@upstash/redis");
const { Ratelimit } = require("@upstash/ratelimit");

const redis = Redis.fromEnv();

const testLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(5, "15 m"),
  prefix: "horizon:banking:statement-import",
});

try {
  const result = await testLimiter.limit(
    `diagnostic:${Date.now()}`
  );

  console.log("Rate limiter operation successful.");
  console.log("Allowed:", result.success);
  console.log("Remaining:", result.remaining);
} catch (error) {
  console.error("Rate limiter operation failed.");
  console.error("Error type:", error?.name || "Unknown");
  console.error("Error code:", error?.code || "Not provided");
  console.error("Error message:", error?.message || "No message");
  process.exitCode = 1;
}