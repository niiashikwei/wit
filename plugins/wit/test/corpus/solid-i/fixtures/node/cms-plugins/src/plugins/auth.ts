import jwt from "jsonwebtoken";
import type { AuthProvider, Webhooks } from "../api/plugin-api";

export class JwtAuthProvider implements AuthProvider {
  constructor(private readonly secret: string, private readonly users: Map<string, { hash: string; roles: string[] }>) {}

  async login(user: string, password: string): Promise<string> {
    const u = this.users.get(user);
    if (!u || u.hash !== password) throw new Error("bad credentials");
    return jwt.sign({ sub: user, roles: u.roles }, this.secret, { expiresIn: "1h" });
  }

  async logout(): Promise<void> {}

  async refresh(token: string): Promise<string> {
    throw new TypeError("refresh is unsupported for stateless tokens");
  }

  async currentUser(token: string): Promise<{ id: string; roles: string[] } | null> {
    try {
      const claims = jwt.verify(token, this.secret) as { sub: string; roles: string[] };
      return { id: claims.sub, roles: claims.roles };
    } catch {
      return null;
    }
  }
}

export class SessionAuthProvider implements AuthProvider {
  private readonly sessions = new Map<string, string>();
  async login(user: string): Promise<string> {
    const token = crypto.randomUUID();
    this.sessions.set(token, user);
    return token;
  }
  async logout(token: string): Promise<void> {
    this.sessions.delete(token);
  }
  async refresh(token: string): Promise<string> {
    const user = this.sessions.get(token);
    if (!user) throw new Error("expired session");
    this.sessions.delete(token);
    return this.login(user);
  }
  async currentUser(token: string): Promise<{ id: string; roles: string[] } | null> {
    const id = this.sessions.get(token);
    return id ? { id, roles: ["editor"] } : null;
  }
}

export class InProcessWebhooks implements Webhooks {
  private readonly subs = new Map<string, { url: string; events: string[] }>();

  subscribe(url: string, events: string[]): string {
    const id = String(this.subs.size + 1);
    this.subs.set(id, { url, events });
    return id;
  }

  unsubscribe(id: string): void {
    throw new Error("Method not implemented.");
  }

  async deliver(event: string, payload: unknown): Promise<number> {
    let n = 0;
    for (const s of this.subs.values()) {
      if (!s.events.includes(event)) continue;
      await fetch(s.url, { method: "POST", body: JSON.stringify(payload) });
      n++;
    }
    return n;
  }
}
