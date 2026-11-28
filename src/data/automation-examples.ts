import { buildFlow, type FlowGraph } from "@/domain/automation-flow";

/** Demo-only example workflows, shaped like real n8n definitions. */
const main = (node: string) => ({ node, type: "main", index: 0 });
const ai = (node: string, type: string) => ({ node, type });

export const exampleFlows: {
  id: string;
  name: string;
  purpose: string;
  flow: FlowGraph;
}[] = [
  {
    id: "example-partners",
    name: "Partnerių paieška",
    purpose:
      "Kiekvieną pirmadienį randa naujus galimus partnerius, patikrina CRM ir paruošia laiškų juodraščius jūsų peržiūrai.",
    flow: buildFlow(
      [
        { name: "Kas pirmadienį", type: "n8n-nodes-base.scheduleTrigger" },
        {
          name: "Skaityti CRM",
          type: "n8n-nodes-base.googleSheets",
          parameters: { operation: "read" },
        },
        {
          name: "Įvertinti partnerius",
          type: "@n8n/n8n-nodes-langchain.agent",
        },
        { name: "Claude", type: "@n8n/n8n-nodes-langchain.lmChatAnthropic" },
        { name: "Paieška", type: "n8n-nodes-base.httpRequestTool" },
        { name: "Tinka?", type: "n8n-nodes-base.if" },
        {
          name: "Laiško juodraštis",
          type: "n8n-nodes-base.gmail",
          parameters: { operation: "createDraft" },
        },
        {
          name: "Įrašyti į CRM",
          type: "n8n-nodes-base.googleSheets",
          parameters: { operation: "append" },
        },
        { name: "Praleisti", type: "n8n-nodes-base.noOp" },
      ],
      {
        "Kas pirmadienį": { main: [[main("Skaityti CRM")]] },
        "Skaityti CRM": { main: [[main("Įvertinti partnerius")]] },
        Claude: {
          ai_languageModel: [[ai("Įvertinti partnerius", "ai_languageModel")]],
        },
        Paieška: { ai_tool: [[ai("Įvertinti partnerius", "ai_tool")]] },
        "Įvertinti partnerius": { main: [[main("Tinka?")]] },
        "Tinka?": {
          main: [[main("Laiško juodraštis")], [main("Praleisti")]],
        },
        "Laiško juodraštis": { main: [[main("Įrašyti į CRM")]] },
      },
    ),
  },
  {
    id: "example-research-agent",
    name: "Tyrimų agentas",
    purpose:
      "Paleidžiamas iš kitos eigos arba pokalbio žinute. AI agentas ieško internete, skaito puslapius ir atsako.",
    flow: buildFlow(
      [
        {
          name: "When Executed by Another Workflow",
          type: "n8n-nodes-base.executeWorkflowTrigger",
        },
        {
          name: "When chat message received",
          type: "@n8n/n8n-nodes-langchain.chatTrigger",
        },
        { name: "Edit Fields", type: "n8n-nodes-base.set" },
        { name: "AI Agent", type: "@n8n/n8n-nodes-langchain.agent" },
        {
          name: "Simple Memory",
          type: "@n8n/n8n-nodes-langchain.memoryBufferWindow",
        },
        {
          name: "Google Search PSE",
          type: "n8n-nodes-base.httpRequestTool",
        },
        { name: "Scrape Tool", type: "n8n-nodes-base.httpRequestTool" },
        {
          name: "Google Gemini Chat Model",
          type: "@n8n/n8n-nodes-langchain.lmChatGoogleGemini",
        },
        { name: "Think", type: "@n8n/n8n-nodes-langchain.toolThink" },
        { name: "Brave Search", type: "n8n-nodes-base.httpRequestTool" },
        {
          name: "Vercel HTTP Request",
          type: "n8n-nodes-base.httpRequest",
          disabled: true,
        },
      ],
      {
        "When Executed by Another Workflow": { main: [[main("Edit Fields")]] },
        "When chat message received": { main: [[main("Edit Fields")]] },
        "Edit Fields": { main: [[main("AI Agent")]] },
        "Simple Memory": { ai_memory: [[ai("AI Agent", "ai_memory")]] },
        "Google Search PSE": { ai_tool: [[ai("AI Agent", "ai_tool")]] },
        "Scrape Tool": { ai_tool: [[ai("AI Agent", "ai_tool")]] },
        "Google Gemini Chat Model": {
          ai_languageModel: [[ai("AI Agent", "ai_languageModel")]],
        },
        Think: { ai_tool: [[ai("AI Agent", "ai_tool")]] },
        "Brave Search": { ai_tool: [[ai("AI Agent", "ai_tool")]] },
      },
    ),
  },
  {
    id: "example-new-user",
    name: "Naujas naudotojas",
    purpose:
      "Užpildžius formą AI agentas suranda žmogų, sukuria paskyrą Jira ir prideda jį Slack.",
    flow: buildFlow(
      [
        {
          name: "On 'Create User' form submission",
          type: "n8n-nodes-base.formTrigger",
        },
        { name: "AI Agent", type: "@n8n/n8n-nodes-langchain.agent" },
        {
          name: "Anthropic Chat Model",
          type: "@n8n/n8n-nodes-langchain.lmChatAnthropic",
        },
        {
          name: "Postgres Chat Memory",
          type: "@n8n/n8n-nodes-langchain.memoryPostgresChat",
        },
        {
          name: "Microsoft Entra ID",
          type: "n8n-nodes-base.microsoftEntraTool",
          parameters: { operation: "getAll" },
        },
        {
          name: "Jira Software",
          type: "n8n-nodes-base.jiraTool",
          parameters: { operation: "create" },
        },
        { name: "Is manager?", type: "n8n-nodes-base.if" },
        {
          name: "Add to channel",
          type: "n8n-nodes-base.slack",
          parameters: { operation: "invite" },
        },
        {
          name: "Update profile",
          type: "n8n-nodes-base.slack",
          parameters: { operation: "updateProfile" },
        },
      ],
      {
        "On 'Create User' form submission": { main: [[main("AI Agent")]] },
        "Anthropic Chat Model": {
          ai_languageModel: [[ai("AI Agent", "ai_languageModel")]],
        },
        "Postgres Chat Memory": {
          ai_memory: [[ai("AI Agent", "ai_memory")]],
        },
        "Microsoft Entra ID": { ai_tool: [[ai("AI Agent", "ai_tool")]] },
        "Jira Software": { ai_tool: [[ai("AI Agent", "ai_tool")]] },
        "AI Agent": { main: [[main("Is manager?")]] },
        "Is manager?": {
          main: [[main("Add to channel")], [main("Update profile")]],
        },
      },
    ),
  },
];
