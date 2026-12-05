/** Thin Instagram Graph API client for carousel + Reels publishing. */

export class InstagramClient {
  userId: string;
  token: string;
  base: string;

  constructor(userId: string, token: string, version: string, host: string) {
    this.userId = userId;
    this.token = token;
    this.base = `https://${host.replace(/^https?:\/\//, "").replace(/\/+$/, "")}/${version}`;
  }

  async call(path: string, method: string, params: Record<string, string> = {}) {
    const qs = new URLSearchParams({ ...params, access_token: this.token });
    const res = await fetch(`${this.base}/${path}?${qs}`, { method });
    const body = await res.json().catch(() => ({} as Record<string, unknown>));
    const err = (body as { error?: { message?: string } }).error;
    if (!res.ok || err) {
      throw new Error(err?.message ?? `Instagram API ${res.status}`);
    }
    return body as Record<string, unknown>;
  }

  async create(params: Record<string, string>): Promise<string> {
    const out = await this.call(`${this.userId}/media`, "POST", params);
    return String(out.id);
  }

  async waitUntilReady(containerId: string, timeoutMs = 60_000) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      const { status_code } = await this.call(containerId, "GET", { fields: "status_code" });
      if (status_code === "FINISHED") return;
      if (status_code === "ERROR" || status_code === "EXPIRED") {
        throw new Error(`Container ${containerId} ${status_code}`);
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
    throw new Error(`Container ${containerId} not ready after ${timeoutMs / 1000}s`);
  }

  async publish(containerId: string): Promise<string> {
    const out = await this.call(`${this.userId}/media_publish`, "POST", {
      creation_id: containerId,
    });
    return String(out.id);
  }

  async permalink(mediaId: string): Promise<string | null> {
    const out = await this.call(mediaId, "GET", { fields: "permalink" });
    return (out.permalink as string | undefined) ?? null;
  }
}

export function igClientFromEnv(): InstagramClient {
  const userId = Deno.env.get("IG_USER_ID");
  const token = Deno.env.get("IG_ACCESS_TOKEN");
  if (!userId) throw new Error("Missing env var IG_USER_ID");
  if (!token) throw new Error("Missing env var IG_ACCESS_TOKEN");
  // Unified Login (recommended): graph.facebook.com. Legacy Instagram Login: graph.instagram.com.
  const version = Deno.env.get("IG_API_VERSION") ?? "v24.0";
  const host = Deno.env.get("IG_API_HOST") ?? "graph.facebook.com";
  return new InstagramClient(userId, token, version, host);
}
