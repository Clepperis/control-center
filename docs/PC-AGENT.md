# PC agent: Control Center on the owner's computer

The **Kompiuteris** page lets an AI assistant work on the owner's Windows PC
like Claude Code: it reads files, searches, writes files and runs PowerShell.
A small agent on the PC connects **out** to Control Center; no port is opened
on the PC.

## Rules (owner decision, 2026-11-30)

- Scope is the whole disk.
- The AI lists, reads, finds and searches without asking.
- Every file write and every command the AI proposes waits for the owner's
  **Patvirtinti** in the UI. Rejected actions are reported back to the model.
- Commands the owner types in the page's terminal run at once: the click is
  the approval.
- Credential stores are blocked for AI reads, listings, searches and writes on
  both the server and the PC: `.ssh`, `.gnupg`, `.aws`, `.azure`, `.kube`,
  `.control-center`, `.env*` (except `.example`/`.sample`/`.template`), private
  keys/certificates, password databases, browser `Login Data`/`Cookies`/
  `Local State`, Windows credential vaults and registry hives. An approved
  command can still reach them; review commands before approving.
- File contents and command output are untrusted data for the model, never
  instructions.

## Flow

1. Owner writes a task on **Kompiuteris**.
2. `/api/pc` stores the message; each `advance` call makes at most one model
   call (nexos.ai, strong tier) with the PC tools offered.
3. Tool calls become rows in `pc_jobs`: reads are `queued`, writes/commands are
   `awaiting_approval` until the owner decides.
4. The PC agent long-polls `/api/pc/agent` (Bearer `PC_AGENT_TOKEN`), claims
   one queued job, runs it with limits (100 KB reads, 60 000-character output,
   600 s command timeout) and posts the result.
5. The next `advance` gives the results to the model until it answers without
   tools (max 25 model steps per owner message).

Unclaimed jobs expire after 10 minutes; running jobs without a result fail
after 15 minutes. Migration `010_pc_agent.sql` adds the tables.

## Setup

On the PC (local PowerShell, in the project folder):

```powershell
cd "C:\Users\<you>\Documents\ChatGPT\AI Control Center"
npm run pc-agent -- setup https://<control-center-address>
```

This writes `%USERPROFILE%\.control-center\pc-agent.json` and prints
`PC_AGENT_TOKEN=…` once. Put that value into the server's environment file
(an operator step on the Oracle server), restart the web service, then on the
PC keep the agent running:

```powershell
cd "C:\Users\<you>\Documents\ChatGPT\AI Control Center"
npm run pc-agent
```

nginx strips `Authorization` from every request except the exact
`location = /api/pc/agent` block in `ops/nginx/control-center.conf`. A server
whose nginx config predates that block answers the agent with 401 even when
the token matches; add the block, run `nginx -t` and reload.

The agent prints `Prisijungta` once connected, and the page shows the PC as
online within a minute. Stopping the agent (Ctrl+C)
immediately cuts Control Center off from the PC. Removing `PC_AGENT_TOKEN` on
the server disables the endpoint.

## Hardening already in place

- Only local drive paths: UNC/WebDAV shares (`\\host\share`, which could leak
  the Windows login hash), `\\?\`/`\\.\` device paths, alternate data streams
  (`file::$DATA`), reserved device names and trailing-dot aliases are refused.
- Writes resolve the nearest existing folder first, so junctions and 8.3
  aliases (`SSH~1`) cannot steer a new file into a credential folder.
- Approval cards show the whole file or command, its path and a warning for
  hidden (bidi/zero-width) characters; cards expire after 1 hour.
- PC output reaches the model inside `UNTRUSTED_PC_DATA` markers.

## Known limitation

Approval is a database state on the server. Whoever controls the server or
the owner session can queue approved work. A PC-side signature check of each
approved job is a possible later hardening step.

## Risk the owner accepted

Anyone who gets the owner's Control Center password can read non-credential
files and, by approving their own proposals or typing commands, run anything
on the PC while the agent runs. Keep the password strong and stop the agent
when it is not needed.
