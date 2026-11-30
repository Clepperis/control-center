import { createHash, timingSafeEqual } from "node:crypto";
import type { Env } from "../auth/policy";

const MIN_TOKEN = 32;
export type PcAgentAccess = "ok" | "denied" | "disabled";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** The PC agent endpoint is off unless a strong PC_AGENT_TOKEN is set. */
export function checkPcAgentAccess(
  env: Env,
  authorization: string | null,
): PcAgentAccess {
  const token = env.PC_AGENT_TOKEN;
  if (!token || token.length < MIN_TOKEN) return "disabled";
  const match = /^Bearer (.+)$/.exec(authorization ?? "");
  if (!match) return "denied";
  return timingSafeEqual(digest(match[1]), digest(token)) ? "ok" : "denied";
}
