import { notFound } from "next/navigation";
import { resolve } from "node:path";
import { usageSnapshotState } from "@/server/observability/usage-snapshot";
import { requireOwner } from "@/server/auth/session";
import { getDashboard, getLiveWorkspace } from "@/data/provider";
import {
  LiveChat,
  LiveOverview,
  LiveAgents,
} from "@/components/live-workspace";
import { TaskBoard } from "@/components/task-board";
import { fromRun } from "@/domain/task-view";
import { setupStatus, getStore } from "@/server/runtime";
import { usageStatistics } from "@/server/observability/stats";
import { nexosBudget, nexosBudgetConfig } from "@/server/observability/budget";
import { logEvent } from "@/server/observability/log";
import { UsageStatisticsView } from "@/components/statistics";
import { LessonsWorkspace } from "@/components/lessons";
import { ComputerWorkspace } from "@/components/computer";
import { AutomationWorkspace } from "@/components/automations";
import { ImprovementWorkspace } from "@/components/improvements";
import {
  KnowledgeWorkspace,
  ProjectKnowledgeLinks,
} from "@/components/knowledge";
import { PageHeading } from "@/components/dashboard";
import { Overview } from "@/components/dashboard";
import {
  DemoChat,
  Projects,
  Agents,
  Knowledge,
  Settings,
} from "@/components/secondary-pages";
async function liveBudget() {
  try {
    return await nexosBudget(getStore().db, nexosBudgetConfig(process.env));
  } catch (error) {
    // Invalid config or missing migration is shown as unavailable, never as 0 €.
    logEvent("budget.unavailable", {
      reason: error instanceof Error ? error.name : "unexpected",
    });
    return null;
  }
}
async function liveStatistics() {
  try {
    return await usageStatistics(getStore().db, 30);
  } catch (error) {
    // Missing migration/database is shown as unavailable, never as zero usage.
    logEvent("stats.unavailable", {
      reason: error instanceof Error ? error.name : "unexpected",
    });
    return null;
  }
}
export default async function Page({
  params,
}: {
  params: Promise<{ section?: string[] }>;
}) {
  // Guard data access too: layouts alone do not protect nested server rendering.
  let session;
  try {
    session = await requireOwner();
  } catch {
    return null;
  }
  const { section = [] } = await params;
  if (section.length > 1) notFound();
  if (section[0] === "statistics") {
    const usage = await usageSnapshotState(
      process.env.USAGE_SNAPSHOT_FILE || resolve(".local/usage/snapshot.json"),
    );
    const live = process.env.DATA_MODE === "live";
    return (
      <UsageStatisticsView
        now={usage.now}
        stats={live ? await liveStatistics() : null}
        budget={live ? await liveBudget() : null}
        snapshot={usage.snapshot}
      />
    );
  }
  const live =
    process.env.DATA_MODE !== "demo" ? await getLiveWorkspace() : null;
  const data = live?.data ?? (await getDashboard());
  if (live) {
    if (!section[0]) return <LiveOverview {...live} />;
    if (section[0] === "chat") return <LiveChat setup={setupStatus()} />;
    if (section[0] === "agents") return <LiveAgents />;
    if (section[0] === "knowledge") return <KnowledgeWorkspace />;
    if (section[0] === "lessons") return <LessonsWorkspace live />;
    if (section[0] === "projects")
      return (
        <>
          <PageHeading
            eyebrow="Darbai"
            title="Užduotys"
            description="Ką AI ir agentai daro jūsų prašymu. Atidarykite užduotį – matysite eigą ir galėsite apie ją kalbėtis."
          />
          {live.error && <p className="notice mb-5">{live.error}</p>}
          <TaskBoard tasks={live.runs.map(fromRun)} live />
          <ProjectKnowledgeLinks />
        </>
      );
  }
  switch (section[0] ?? "") {
    case "":
      return <Overview data={data} />;
    case "chat":
      return <DemoChat />;
    case "projects":
      return <Projects data={data} />;
    case "agents":
      return <Agents data={data} />;
    case "automations":
      return <AutomationWorkspace live={data.mode === "live"} />;
    case "knowledge":
      return <Knowledge demo={data.mode === "demo"} />;
    case "improve":
      return <ImprovementWorkspace live={data.mode === "live"} />;
    case "settings":
      return <Settings data={data} authMode={session.mode} />;
    case "lessons":
      return <LessonsWorkspace live={data.mode === "live"} />;
    case "computer":
      return <ComputerWorkspace live={data.mode === "live"} />;
    default:
      notFound();
  }
}
