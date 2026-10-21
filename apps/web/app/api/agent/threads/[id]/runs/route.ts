import { productionAgentHandlers } from "@/lib/agent-session/production";
import { productionAgentReadHandlers } from "@/lib/agent-session/read/production";
export const dynamic = "force-dynamic";
export const POST = productionAgentHandlers.createRun;
export const GET = productionAgentReadHandlers.listRuns;
