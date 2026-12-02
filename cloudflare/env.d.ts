declare module "virtual:vinext-worker-entry" {
  const entry: {
    fetch(request: Request, env?: unknown, ctx?: unknown): Promise<Response>;
    [key: string]: unknown;
  };
  export default entry;
}
