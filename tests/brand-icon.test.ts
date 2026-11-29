import { describe, it, expect } from "vitest";
import { brandFor, readableHex } from "../src/components/brand-icon";

describe("brand icons", () => {
  it("finds a logo for services, triggers and AI tools", () => {
    expect(brandFor("gmail")?.title).toBe("Gmail");
    expect(brandFor("gmailTrigger")?.title).toBe("Gmail");
    expect(brandFor("jiraTool")?.title).toBe("Jira");
    expect(brandFor("lmChatAnthropic")?.title).toBe("Claude");
    expect(brandFor("lmChatGoogleGemini")?.title).toBe("Google Gemini");
    expect(brandFor("memoryPostgresChat")?.title).toBe("PostgreSQL");
  });

  it("returns null when there is no brand mark (generic icon is used)", () => {
    expect(brandFor("slack")).toBeNull();
    expect(brandFor("if")).toBeNull();
    expect(brandFor("unknown")).toBeNull();
  });

  it("lightens near-black marks so they stay visible on dark nodes", () => {
    expect(readableHex("000000")).toBe("#e8e8e8");
    expect(readableHex("181717")).toBe("#e8e8e8");
    expect(readableHex("EA4335")).toBe("#EA4335");
  });
});
