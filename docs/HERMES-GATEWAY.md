# Hermes phone channel: Slack + Telegram (Phase 5)

Owner decision (2026-11-28): Slack is the main phone channel, with Telegram as the
backup. WhatsApp (unofficial Baileys bridge, ban risk) and Signal are not used.
This page is a public runbook. Real tokens, user IDs, hostnames and logs belong
only in protected operator storage, never in Git or chat.

## Shape

```text
Slack (Socket Mode) ─┐
                     ├─► Hermes gateway (Oracle, existing install)
Telegram (polling) ──┘        │  MCP over loopback, bearer token
                              ▼
               Control Center Tool Hub  http://127.0.0.1:3210/api/mcp
```

- Both channels are outbound-only: Slack Socket Mode and Telegram long polling.
  No new public port, DNS record, webhook or firewall rule is needed.
- Hermes already runs on the Oracle host (Phase 6 inventory). This change
  configures it; it does not install a second copy or touch Control Center units.
- Hermes reaches Control Center only through the Tool Hub on loopback. It gets
  no database credentials, no Control Center env files and no deploy access.

## What the Tool Hub lets Hermes do

| Tool                     | Effect                                                      |
| ------------------------ | ----------------------------------------------------------- |
| `knowledge_search`       | Read owner knowledge                                        |
| `list_documents`         | List owner documents (after #26)                            |
| `get_document`           | One whole document, sent to the owner as a file (after #26) |
| `usage_stats`            | Read model usage and cost                                   |
| `list_automations`       | Read approved automations                                   |
| `request_automation_run` | Create a run **request**; the owner still approves it       |
| `list_lessons`           | Read owner-approved lessons                                 |
| `propose_lesson`         | Propose a lesson; it stays pending until the owner approves |

Nothing in the Tool Hub executes n8n, Paperclip or code directly.

To send a document, Hermes saves the second `get_document` block unchanged
under the returned `filename` in one dedicated outbox folder and replies with
`MEDIA:<path>`. Telegram bots can send files up to 50 MB. Package E checks
that Hermes can write only to that folder.

## Owner steps (accounts and secrets)

The owner creates the accounts and handles every token. Claude and Codex never
see token values.

1. **Slack app.** On the host, `hermes slack manifest --agent-view --write`
   writes `~/.hermes/slack-manifest.json`. Create the app from that manifest in
   the owner's workspace, enable Socket Mode, create an app-level token with
   `connections:write`, enable the App Home Messages tab and install the app.
   Record `SLACK_BOT_TOKEN` (`xoxb-…`), `SLACK_APP_TOKEN` (`xapp-…`) and the
   owner's Slack Member ID.
2. **Telegram bot.** In @BotFather, `/newbot`. Record `TELEGRAM_BOT_TOKEN` and
   the owner's numeric user ID (from @userinfobot).
3. **Tool Hub token.** Generate 32 or more random characters in the operator
   terminal (for example `openssl rand -base64 48`). Use the same value for
   `TOOL_HUB_TOKEN` in Control Center's protected `web.env` and in Hermes's
   protected env. Changing `web.env` changes its reviewed hash. Add the token
   **before** hashing the Phase 6 activation package, so no second config
   review is needed.

## Hermes configuration (template)

Protected env file of the existing Hermes install (mode 0600, Hermes's own user):

```sh
SLACK_BOT_TOKEN=<owner-provided>
SLACK_APP_TOKEN=<owner-provided>
SLACK_ALLOWED_USERS=<owner Slack Member ID>
TELEGRAM_BOT_TOKEN=<owner-provided>
TELEGRAM_ALLOWED_USERS=<owner numeric Telegram ID>
CONTROL_CENTER_TOOL_HUB_TOKEN=<same value as TOOL_HUB_TOKEN>
```

`~/.hermes/config.yaml`, MCP section:

```yaml
mcp_servers:
  control_center:
    url: "http://127.0.0.1:3210/api/mcp"
    headers:
      Authorization: "Bearer ${CONTROL_CENTER_TOOL_HUB_TOKEN}"
    timeout: 30
```

Hermes documents `${VAR}` expansion for catalog headers. Confirm it also works
for this hand-written entry with `/reload-mcp` and a `usage_stats` call. If it
does not, put the literal token in `config.yaml` only with mode 0600.

Rules:

- Never set `GATEWAY_ALLOW_ALL_USERS`, `SLACK_ALLOW_BOTS=all` or a `*` allowlist.
- Messaging users get Hermes's full toolset, including its terminal tool, on the
  Oracle host. Before enabling the channels, disable terminal/shell and file-write
  tools for gateway sessions using the installed Hermes version's own tool
  configuration (check with `hermes tools` or its docs on the host). If that
  cannot be confirmed, stop: the Tool Hub is the only intended capability.
- Do not install another systemd unit if Hermes already has one. Use
  `hermes gateway restart` (it drains in-flight turns) and `hermes gateway status`.

## Approval package E: enable the phone channels

A server configuration change. It needs the owner's explicit approval after
Phase 6 activation (A+B) is verified, and it is not part of that window.

1. Record the Hermes version, its unit/scope, and the current config/env file hashes.
2. Apply the env and `config.yaml` changes above, plus the tool restriction.
3. `hermes gateway restart`, then check `hermes gateway status` and the journal.
   Logs must show no token values.
4. Validation:
   - The owner messages the Slack bot (DM): a reply arrives, and
     "kiek išleidau Nexos šį mėnesį" returns `usage_stats`.
   - Same for Telegram.
   - A message from a non-allowlisted account gets no reply and does no tool work.
   - Hermes refuses a shell command request from chat.
   - Control Center logs show Tool Hub calls with the bearer token accepted, and
     a call without the token is rejected.
5. **Undo:** restore the recorded config/env files and run `hermes gateway restart`.
   To cut off access immediately, revoke the Slack app tokens and the Telegram
   token (`/revoke` in @BotFather), and rotate `TOOL_HUB_TOKEN`.

## Later

Approval buttons and the morning summary need new Tool Hub tools (for example
an `approve_run` tool, always confirmed in the Control Center UI or with
a Slack button that opens it). They are separate, reviewed changes.
