// Request-scoped "approved replay" context. SECURITY: runAs() may be used ONLY by the approval endpoint
// (POST /api/account/agent-proposals/[id]) after it verified the real signed-in session of the same user.
// Inside the callback requireUser() returns that user as via:"approved" and does no agent interception.
import { AsyncLocalStorage } from "node:async_hooks";

export type RunAsContext = { user: { name: string; image: string; email: string }; tokenName: string };

// One instance per process, even if the module is evaluated in more than one bundle.
const KEY = Symbol.for("khagna.agent.runAs");
type G = typeof globalThis & { [KEY]?: AsyncLocalStorage<RunAsContext> };
const g = globalThis as G;
const als: AsyncLocalStorage<RunAsContext> = (g[KEY] ??= new AsyncLocalStorage<RunAsContext>());

export function runAs<T>(ctx: RunAsContext, fn: () => Promise<T>): Promise<T> {
  return als.run({ user: { ...ctx.user, email: ctx.user.email.toLowerCase() }, tokenName: ctx.tokenName }, fn);
}

export function currentRunAs(): RunAsContext | undefined {
  return als.getStore();
}
