import {
  siAirtable,
  siClaude,
  siDiscord,
  siGithub,
  siGmail,
  siGoogle,
  siGooglecalendar,
  siGoogledocs,
  siGoogledrive,
  siGooglegemini,
  siGooglesheets,
  siHubspot,
  siJira,
  siMistralai,
  siNotion,
  siOllama,
  siPostgresql,
  siRedis,
  siTelegram,
  siWhatsapp,
  type SimpleIcon,
} from "simple-icons";

/**
 * Brand marks from Simple Icons (CC0). Slack, OpenAI and Microsoft asked
 * Simple Icons to remove theirs, so those steps keep a generic icon.
 */
const BRANDS: Record<string, SimpleIcon> = {
  gmail: siGmail,
  googleSheets: siGooglesheets,
  googleDrive: siGoogledrive,
  googleCalendar: siGooglecalendar,
  googleDocs: siGoogledocs,
  googleSearch: siGoogle,
  lmChatGoogleGemini: siGooglegemini,
  googleGemini: siGooglegemini,
  lmChatAnthropic: siClaude,
  anthropic: siClaude,
  lmChatOllama: siOllama,
  lmChatMistralCloud: siMistralai,
  telegram: siTelegram,
  jira: siJira,
  notion: siNotion,
  airtable: siAirtable,
  hubspot: siHubspot,
  github: siGithub,
  postgres: siPostgresql,
  memoryPostgresChat: siPostgresql,
  memoryRedisChat: siRedis,
  redis: siRedis,
  discord: siDiscord,
  whatsApp: siWhatsapp,
};

/** "gmailTrigger" / "jiraTool" → "gmail" / "jira". */
export function brandFor(service: string): SimpleIcon | null {
  const base = service.replace(/(Trigger|Tool)$/, "");
  return BRANDS[service] ?? BRANDS[base] ?? null;
}

/** Near-black marks (Notion, GitHub, Ollama) would vanish on a dark node. */
export function readableHex(hex: string): string {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance < 0.25 ? "#e8e8e8" : `#${hex}`;
}

export function BrandIcon({
  icon,
  size,
}: {
  icon: SimpleIcon;
  size: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d={icon.path} fill={readableHex(icon.hex)} />
    </svg>
  );
}
