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

const worker = {
  ...handler,
  fetch(request: Request, env: CronEnv, ctx: ExecutionContextLike) {
    return handler.fetch(request, env, ctx);
  },
  async scheduled(
    _controller: { cron: string; scheduledTime: number },
    env: CronEnv,
    ctx: ExecutionContextLike,
  ) {
    if (env.AGENT_EXECUTOR_ENABLED !== "true" || !env.CRON_SECRET) return;
    const baseUrl = String(env.NEXT_PUBLIC_SITE_URL || "https://smkon.smkonlj.workers.dev").replace(/\/+$/, "");
    const request = new Request(`${baseUrl}/api/agents/worker`, {
      method: "GET",
      headers: { authorization: `Bearer ${env.CRON_SECRET}` },
    });
    const run = handler.fetch(request, env, ctx).then(async (res: Response) => {
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`agents/worker cron failed (${res.status}): ${text.slice(0, 200)}`);
      }
    });
    ctx.waitUntil(run);
  },
};

export default worker;
