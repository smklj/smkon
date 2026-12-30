import handler from "vinext/server/fetch-handler";
export * from "vinext/server/fetch-handler";

type CronEnv = {
  AGENT_EXECUTOR_ENABLED?: string;
  CRON_SECRET?: string;
  NEXT_PUBLIC_SITE_URL?: string;
  [key: string]: unknown;
};

type ExecutionContextLike = {
  waitUntil(promise: Promise<unknown>): void;
};

async function callCronEndpoint(
  baseUrl: string,
  path: string,
  secret: string,
  env: CronEnv,
  ctx: ExecutionContextLike,
): Promise<void> {
  const request = new Request(`${baseUrl}${path}`, {
    method: "GET",
    headers: { authorization: `Bearer ${secret}` },
  });
  const res = await handler.fetch(request, env, ctx);
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${path} cron failed (${res.status}): ${text.slice(0, 200)}`);
  }
}

const worker = {
  ...handler,
  fetch(request: Request, env: CronEnv, ctx: ExecutionContextLike) {
    return handler.fetch(request, env, ctx);
  },
  async scheduled(
    controller: { cron: string; scheduledTime: number },
    env: CronEnv,
    ctx: ExecutionContextLike,
  ) {
    if (!env.CRON_SECRET) return;
    const baseUrl = String(env.NEXT_PUBLIC_SITE_URL || "https://smkon.smkonlj.workers.dev").replace(/\/+$/, "");
    const tasks: Promise<void>[] = [
      callCronEndpoint(baseUrl, "/api/cron/expire-pix-orders", env.CRON_SECRET, env, ctx),
      callCronEndpoint(baseUrl, "/api/cron/store-lifecycle", env.CRON_SECRET, env, ctx),
    ];

    if (controller.cron === "17 11 * * *" && env.AGENT_EXECUTOR_ENABLED === "true") {
      tasks.push(callCronEndpoint(baseUrl, "/api/agents/worker", env.CRON_SECRET, env, ctx));
    }

    ctx.waitUntil(Promise.allSettled(tasks));
  },
};

export default worker;
