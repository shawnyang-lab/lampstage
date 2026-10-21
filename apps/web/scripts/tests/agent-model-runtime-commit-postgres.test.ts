import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { AgentError, type ActorContext, type LeaseToken, type ModelReply } from "../../lib/agent/contracts";
import { PrismaAgentRepository } from "../../lib/agent/prisma-repository";
import { withIsolatedAgentPostgres } from "./helpers/isolated-agent-postgres";

const reply: ModelReply = { assistantText: "private completed reply", toolCalls: [], finish: "completed" };

// 只包住目标事务；原 delegate 方法先完成真实 SQL，随后才发停止信号。
function abortAfterWrite(client: PrismaClient, controller: AbortController,
  target: { delegate: "agentRun" | "agentModelTurn"; method: "update" | "upsert" }) {
  let actualWriteCounter = 0;
  let armed = true;
  const proxied = new Proxy(client, {
    get(original, key) {
      const value = Reflect.get(original, key, original);
      if (key !== "$transaction") return typeof value === "function" ? value.bind(original) : value;
      return (callback: (tx: object) => unknown, options?: object) => {
        const wrapped = (tx: object) => {
          const txProxy = new Proxy(tx, {
            get(transaction, delegateKey) {
              const delegate = Reflect.get(transaction, delegateKey, transaction);
              if (delegateKey !== target.delegate) {
                return typeof delegate === "function" ? delegate.bind(transaction) : delegate;
              }
              return new Proxy(delegate as object, {
                get(model, methodKey) {
                  const method = Reflect.get(model, methodKey, model);
                  if (methodKey !== target.method) return typeof method === "function" ? method.bind(model) : method;
                  return async (...args: unknown[]) => {
                    const row: unknown = await Reflect.apply(method as Function, model, args);
                    if (armed) {
                      armed = false;
                      actualWriteCounter++;
                      controller.abort();
                    }
                    return row;
                  };
                },
              });
            },
          });
          return callback(txProxy);
        };
        return Reflect.apply(value as Function, original, [wrapped, options]);
      };
    },
  }) as PrismaClient;
  return { proxied, writes: () => actualWriteCounter };
}

async function persisted(client: PrismaClient, repo: PrismaAgentRepository, actor: ActorContext, runId: string) {
  const [snapshot, events, run, turns, eventRows] = await Promise.all([
    repo.load(actor, runId), repo.publicEvents(actor, runId),
    client.agentRun.findUniqueOrThrow({ where: { id: runId } }),
    client.agentModelTurn.findMany({ where: { run_id: runId }, orderBy: { turn_index: "asc" } }),
    client.agentEvent.findMany({ where: { run_id: runId }, orderBy: { event_seq: "asc" } }),
  ]);
  return { snapshot, events, run, turns, eventRows };
}

test("W5D 隔离 PG：真实写入后停止必须在提交前整体回滚", { timeout: 240000 }, async t => {
  await withIsolatedAgentPostgres(async url => {
    const clients: PrismaClient[] = [];
    const createClient = () => {
      const client = new PrismaClient({ datasourceUrl: url, log: [] });
      clients.push(client);
      return client;
    };
    const writer = createClient(), reader = createClient();
    const normal = new PrismaAgentRepository(reader);
    async function fixture() {
      const actor: ActorContext = { userId: randomUUID(), source: "session", permissions: ["catalog.read"] };
      const worker: ActorContext = { ...actor, source: "worker" };
      await writer.user.create({ data: { id: actor.userId } });
      const thread = await normal.createThread(actor);
      const run = await normal.createRun(actor, { threadId: thread.id, clientRequestId: randomUUID(),
        plan: { revision: 1, pricingVersion: "free", actions: [] },
        limits: { maxModelCalls: 2, maxToolCalls: 0, budget: {} } });
      return { actor, worker, run };
    }
    async function aborted<T>(actor: ActorContext, runId: string,
      target: { delegate: "agentRun" | "agentModelTurn"; method: "update" | "upsert" },
      operation: (repo: PrismaAgentRepository, signal: AbortSignal) => Promise<T>) {
      const before = await persisted(reader, normal, actor, runId);
      const controller = new AbortController();
      const trigger = abortAfterWrite(writer, controller, target);
      const repo = new PrismaAgentRepository(trigger.proxied);
      await assert.rejects(operation(repo, controller.signal), error => {
        assert.equal(error instanceof AgentError, true);
        assert.equal((error as AgentError).code, "request_aborted");
        return true;
      });
      assert.ok(trigger.writes() >= 1, "target_sql_write_not_observed");
      assert.equal(controller.signal.aborted, true);
      assert.deepEqual(await persisted(reader, normal, actor, runId), before);
      // 回滚事务必须已结束：另一连接立即读写同一 run。
      assert.deepEqual(await persisted(writer, new PrismaAgentRepository(writer), actor, runId), before);
    }
    try {
      const migrations = path.resolve("prisma/migrations");
      for (const name of (await readdir(migrations)).filter(item => /^\d/.test(item)).sort()) {
        const sql = (await readFile(path.join(migrations, name, "migration.sql"), "utf8"))
          .replace(/^\s*--.*$/gm, "");
        for (const statement of sql.split(";").map(item => item.trim()).filter(Boolean)) {
          try { await writer.$executeRawUnsafe(statement); }
          catch { throw new Error("isolated_full_migration_chain_failed"); }
        }
      }

      await t.test("claim 写入 lease、fence、revision 后停止", async () => {
        const f = await fixture();
        await aborted(f.actor, f.run.id, { delegate: "agentRun", method: "update" },
          (repo, signal) => repo.claimLease(f.worker, f.run.id, "aborted-claim", 60000, signal));
        const token = await normal.claimLease(f.worker, f.run.id, "valid-claim", 60000);
        assert.ok(token);
        assert.equal((await normal.load(f.actor, f.run.id)).run.lease?.workerId, "valid-claim");
      });

      await t.test("getOrBegin 写入 turn、modelCalls、revision 后停止", async () => {
        const f = await fixture();
        const token = (await normal.claimLease(f.worker, f.run.id, "turn-worker", 60000))!;
        await aborted(f.actor, f.run.id, { delegate: "agentModelTurn", method: "upsert" },
          (repo, signal) => repo.getOrBeginModelTurn(token, signal));
        const turn = await normal.getOrBeginModelTurn(token);
        assert.equal(turn.index, 0);
        assert.equal((await normal.load(f.actor, f.run.id)).run.modelCalls, 1);
      });

      await t.test("saveModelTurn 写入 reply、状态、事件后停止", async () => {
        const f = await fixture();
        const token: LeaseToken = (await normal.claimLease(f.worker, f.run.id, "save-worker", 60000))!;
        const turn = await normal.getOrBeginModelTurn(token);
        await aborted(f.actor, f.run.id, { delegate: "agentModelTurn", method: "upsert" },
          (repo, signal) => repo.saveModelTurn(token, turn.id, reply, signal));
        await normal.saveModelTurn(token, turn.id, reply);
        const after = await normal.load(f.actor, f.run.id);
        assert.equal(after.turns.at(-1)?.status, "saved");
        assert.equal(after.run.status, "completed");
      });
    } finally {
      for (const client of clients) await client.$disconnect();
    }
  });
  console.log("agent_model_runtime_commit_postgres_stopped_and_cleaned");
});
