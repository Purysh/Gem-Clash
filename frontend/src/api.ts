// REST + WebSocket client. The server is the source of truth: the client only
// sends intents and renders what the server returns.
import { inTelegram, tg } from "./telegram";
import { apiUrl, isNative, platform, wsUrl } from "./platform";

export type PieceJ = [number, string] | [number, string, number]; // [color, special, gilded?]
export type BoardJ = (PieceJ | null)[][];

export type Step = {
  kind: string;
  cleared: [number, number, PieceJ][];
  triggered: [number, number, string][];
  created: [number, number, PieceJ][];
  falls: [number, number, number][]; // fromRow, col, toRow
  spawns: [number, number, PieceJ][];
  clusters: number[];
  converted: [number, number, PieceJ][];
  board: BoardJ;
};

export type MatchEvent = {
  type: "swap" | "tap" | "ability" | "shuffle" | "hammer" | "timeout" | "forfeit";
  player: number;
  a?: [number, number];
  b?: [number, number];
  steps?: Step[];
  points?: number;
  extra_move?: boolean;
  extra_moves?: number;
  ability?: string;
};

export type PlayerView = {
  hero: string;
  score: number;
  energy: number;
  /** Free perks still unused ("shuffle", "hammer"); absent under rules without perks. */
  perks?: string[];
  name: string;
  is_bot: boolean;
  hero_color: number;
  online: boolean;
  avatar?: string | null;
  avatar_custom?: boolean;
  user_id?: number | null;
};

export type MatchView = {
  match_id: string;
  mode: string;
  you: number;
  players: PlayerView[];
  state: {
    board: BoardJ;
    round: number;
    rounds: number;
    extra_round: boolean;
    turn_player: number;
    turn_number: number;
    moves_left: number;
    moves_per_turn: number;
    turn_seconds: number;
    ability_cost: number;
    ability_costs?: number[];
    ability_used: boolean;
    finished: boolean;
    winner: number | null;
    end_reason: string;
    hash: string;
    multiplier?: number;
    gilded_multiplier?: number;
  };
  deadline_ms: number;
  server_time_ms: number;
  last_seq: number;
  rewards: {
    outcome: "win" | "loss" | "draw";
    granted: Record<string, number>;
    rating_delta: number | null;
    flags: string[];
    bonus?: {
      streak: number;
      daily_wins: number;
      streak_percent?: number;
      streak_coins?: number;
      daily_coins?: number;
      daily_crystals?: number;
    };
    progress?: MatchProgress;
  } | null;
  rematch: { requested: number[]; match_id: string | null; available: boolean };
};

export type MatchProgress = {
  mastery: { hero: string; gain: number; level: number; level_up: boolean; xp: number; need: number } | null;
  quests_completed: string[];
  level_ups: number[];
  unlocked: string[];
  level_rewards: Record<string, number>;
  mastery_rewards: Record<string, number | string>;
};

export type Reward = { coins?: number; crystals?: number; xp?: number; title?: string };

export type RoadReward = Reward & { hero?: string };
export type TrophyRoad = {
  best: number;
  trophies: number;
  claimable: number;
  items: { trophies: number; reward: RoadReward; reached: boolean; claimed: boolean }[];
};

export type Progress = {
  level: number;
  next_level_reward: Reward | null;
  heroes: {
    id: string;
    owned: boolean;
    source: string | null;
    mastery: { level: number; xp: number; need: number; total: number };
    unlock: { level: number; crystals: number } | null;
    next_mastery_reward: Reward | null;
  }[];
  quests: {
    period: string;
    id: string;
    kind: "daily" | "weekly";
    text: string;
    progress: number;
    target: number;
    claimed: boolean;
    reward: Reward;
    pvp_only: boolean;
  }[];
  achievements: { id: string; text: string; progress: number; target: number; claimed: boolean; reward: Reward }[];
  chest?: { progress: number; target: number; reward: Reward; claimed: boolean };
  inventory: { id: string; kind: string; name: string }[];
  selected_title: string | null;
  stats: Record<string, number | string>;
  period_ends: { daily: number; weekly: number };
};

export type Me = {
  id: number;
  first_name: string;
  coins: number;
  crystals: number;
  xp: number;
  trophies: number;
  level: number;
  level_xp: number;
  level_xp_needed: number;
  league: string;
  league_progress?: { floor: number; next: number | null; next_name: string | null };
  win_streak?: number;
  best_streak?: number;
  daily_wins?: number;
  daily_win_bonus?: { count: number; last_crystals: number };
  trophy_road_claimable?: number;
  avatar?: string | null;
  avatar_kind?: "auto" | "tg" | "hero" | "upload";
  has_tg_photo?: boolean;
  tg_photo?: string | null;
  upload_url?: string | null;
  ranked_played: number;
  ranked_won: number;
  heroes: string[];
  selected_hero: string;
  selected_title: string | null;
  title_name: string | null;
  tutorial_done: boolean;
  active_match_id: string | null;
};

export type HeroInfo = {
  id: string;
  name: string;
  color: number;
  ability: string;
  ability_name: string;
  description: string;
};

export type AppsConfig = { mobile_auth: boolean; iap: boolean; app_store_url: string | null; play_store_url: string | null };
let appsConfig: AppsConfig | null = null;
/** What the server allows for the store apps (known after the first api.config()). */
export const getApps = () => appsConfig;
export type PublicConfig = {
  apps?: AppsConfig;
  rules: Record<string, number | string | boolean>;
  heroes: HeroInfo[];
  rewards: Record<string, Record<string, number>>;
};

const DEV_AUTH = import.meta.env.VITE_DEV_AUTH === "true";
let token = "";
let tokenExp = 0;

export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

export type Session = { token: string; expires_at: number };
export interface IapProduct { product_id: string; item_id: string; name: string; owned: boolean }
export interface IapResult { ok: boolean; duplicate: boolean; item_id: string; title: string; granted: boolean }
export { isNative, platform };

export interface ShopItem { id: string; name: string; price: number; currency: "coins" | "stars"; owned: boolean }
export interface Shop { stars_enabled: boolean; coins: number; items: ShopItem[] }

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(apiUrl(path), { ...init, headers: { ...headers, ...(init.headers as object) } });
  if (!r.ok) {
    let code = String(r.status);
    try {
      code = (await r.json()).detail ?? code;
    } catch {
      /* not json */
    }
    throw new ApiError(r.status, code);
  }
  return r.json() as Promise<T>;
}

function devId(): number {
  const params = new URLSearchParams(location.search);
  const fromUrl = Number(params.get("dev_user"));
  if (fromUrl > 0) return fromUrl;
  let id = Number(localStorage.getItem("ma.devId"));
  if (!id) {
    id = 1_000_000 + Math.floor(Math.random() * 1_000_000);
    localStorage.setItem("ma.devId", String(id));
  }
  return id;
}

/** Use a session the server just issued (Apple / Google / Telegram-code login in the apps). */
export function adoptSession(res: { token: string; expires_at: number }) {
  token = res.token;
  tokenExp = res.expires_at;
  scheduleRefresh();
}

export async function login(): Promise<void> {
  let res: { token: string; expires_at: number };
  if (inTelegram && tg) {
    res = await req("/api/auth/telegram", { method: "POST", body: JSON.stringify({ init_data: tg.initData }) });
  } else if (isNative) {
    // store apps: the device's guest account (or the account it was moved to by Apple / Google / Telegram code)
    const { deviceSecret } = await import("./native/device");
    res = await req("/api/auth/guest", { method: "POST", body: JSON.stringify({ device_secret: await deviceSecret() }) });
  } else if (DEV_AUTH) {
    res = await req("/api/auth/dev", {
      method: "POST",
      body: JSON.stringify({ telegram_id: devId(), first_name: "Гравець" }),
    });
  } else {
    throw new ApiError(401, "open_in_telegram");
  }
  token = res.token;
  tokenExp = res.expires_at;
  scheduleRefresh();
}

let refreshTimer: number | undefined;
function scheduleRefresh() {
  window.clearTimeout(refreshTimer);
  const ms = Math.max(10_000, (tokenExp - Date.now() / 1000 - 120) * 1000);
  refreshTimer = window.setTimeout(async () => {
    try {
      const r = await req<{ token: string; expires_at: number }>("/api/auth/refresh", { method: "POST" });
      token = r.token;
      tokenExp = r.expires_at;
    } catch {
      await login().catch(() => undefined);
    }
    scheduleRefresh();
  }, ms);
}

export const api = {
  me: () => req<Me>("/api/me"),
  config: () => req<PublicConfig>("/api/config").then((c) => ((appsConfig = c.apps ?? null), c)),
  prefs: (p: { selected_hero?: string; tutorial_done?: boolean; selected_title?: string }) =>
    req("/api/me/prefs", { method: "POST", body: JSON.stringify(p) }),
  progress: () => req<Progress>("/api/progress"),
  unlockHero: (id: string) => req<{ ok: boolean }>(`/api/heroes/${id}/unlock`, { method: "POST" }),
  claimQuest: (period: string, quest_id: string) =>
    req<{ granted: Reward }>("/api/quests/claim", { method: "POST", body: JSON.stringify({ period, quest_id }) }),
  uploadAvatar: (data: string) => req<{ avatar: string | null }>("/api/me/avatar", { method: "POST", body: JSON.stringify({ data }) }),
  setAvatarKind: (kind: string) => req<{ avatar: string | null }>("/api/me/avatar/kind", { method: "POST", body: JSON.stringify({ kind }) }),
  reportAvatar: (userId: number) => req<{ ok: boolean; removed: boolean }>(`/api/avatars/${userId}/report`, { method: "POST" }),
  trophyRoad: () => req<TrophyRoad>("/api/trophy-road"),
  claimRoad: (n: number) => req<{ granted: RoadReward }>(`/api/trophy-road/${n}/claim`, { method: "POST" }),
  shop: () => req<Shop>("/api/shop"),
  shopBuyCoins: (id: string) => req<{ ok: boolean; coins: number; title: string }>(`/api/shop/coins/${id}`, { method: "POST" }),
  account: () => req<{ logins: { telegram: boolean; apple: boolean; google: boolean } }>("/api/account"),
  deleteAccount: () => req<{ ok: boolean }>("/api/account/delete", { method: "POST", body: JSON.stringify({ confirm: "DELETE" }) }),
  linkCode: () => req<{ code: string; expires_in: number }>("/api/link/code", { method: "POST" }),
  authProvider: (provider: "apple" | "google", body: { id_token: string; authorization_code?: string; device_secret: string }) =>
    req<Session & { switched: boolean }>(`/api/auth/${provider}`, { method: "POST", body: JSON.stringify(body) }),
  authLinkCode: (code: string, device_secret: string) =>
    req<Session>("/api/auth/link-code", { method: "POST", body: JSON.stringify({ code, device_secret }) }),
  iapProducts: () => req<{ products: IapProduct[] }>("/api/iap/products"),
  iapApple: (jws: string) => req<IapResult>("/api/iap/apple", { method: "POST", body: JSON.stringify({ jws }) }),
  iapGoogle: (product_id: string, purchase_token: string) =>
    req<IapResult>("/api/iap/google", { method: "POST", body: JSON.stringify({ product_id, purchase_token }) }),
  shopInvoice: (id: string) => req<{ link: string }>(`/api/shop/stars/${id}/invoice`, { method: "POST" }),
  journey: () => req<Journey>("/api/journey"),
  claimChest: () => req<{ granted: Reward }>("/api/chest/claim", { method: "POST" }),
  claimAchievement: (id: string) => req<{ granted: Reward }>(`/api/achievements/${id}/claim`, { method: "POST" }),
};

// ------------------------------------------------------------------ socket
type Listener = (msg: any) => void;

export class GameSocket {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private retry = 0;
  private closed = false;
  private pingTimer: number | undefined;
  public status: "connecting" | "online" | "offline" = "connecting";
  public onStatus: (s: GameSocket["status"]) => void = () => undefined;
  private seq = 0;

  connect() {
    this.closed = false;
    const ws = new WebSocket(wsUrl("/ws"));
    this.ws = ws;
    this.setStatus("connecting");
    ws.onopen = () => ws.send(JSON.stringify({ t: "auth", token }));
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.t === "rtt.probe") {
        ws.send(JSON.stringify({ t: "rtt.echo", ts: msg.ts }));
        return;
      }
      if (msg.t === "hello") {
        this.retry = 0;
        this.setStatus("online");
        window.clearInterval(this.pingTimer);
        this.pingTimer = window.setInterval(() => this.send({ t: "ping" }), 15_000);
      }
      this.listeners.forEach((l) => l(msg));
    };
    ws.onclose = () => {
      window.clearInterval(this.pingTimer);
      if (this.closed) return;
      this.setStatus("offline");
      const delay = Math.min(8000, 500 * 2 ** this.retry++);
      window.setTimeout(async () => {
        if (this.closed) return;
        // the session token may have expired while offline
        if (tokenExp - Date.now() / 1000 < 60) await login().catch(() => undefined);
        this.connect();
      }, delay);
    };
  }

  private setStatus(s: GameSocket["status"]) {
    this.status = s;
    this.onStatus(s);
  }

  close() {
    this.closed = true;
    window.clearInterval(this.pingTimer);
    this.ws?.close();
  }

  on(l: Listener) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  send(msg: object): boolean {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }

  /** Commands carry a strictly increasing seq so retries are never applied twice. */
  command(msg: object): boolean {
    this.seq += 1;
    return this.send({ ...msg, seq: this.seq });
  }

  syncSeq(serverLast: number) {
    this.seq = Math.max(this.seq, serverLast);
  }
}

export type JourneyBoss = {
  id: string; name: string; region: string; hero: string; difficulty: string;
  reward: { coins: number; crystals: number; xp: number };
  state: "done" | "open" | "locked";
};
export type Journey = { bosses: JourneyBoss[]; current: string | null; done: number; total: number };
