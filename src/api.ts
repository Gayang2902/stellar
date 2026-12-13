export interface Person {
  Id: string;
  Name: string;
  Type?: string;
  Role?: string;
  PrimaryImageTag?: string;
}
export interface Item {
  Id: string;
  Name: string;
  Type: string;
  Overview?: string;
  OriginalTitle?: string;
  OriginalLanguage?: string;
  Status?: string;
  EndDate?: string;
  Taglines?: string[];
  PremiereDate?: string;
  ProductionLocations?: string[];
  People?: Person[];
  Studios?: { Id: string; Name: string }[];
  ProductionYear?: number;
  CommunityRating?: number;
  OfficialRating?: string;
  RunTimeTicks?: number;
  Genres?: string[];
  ImageTags?: Record<string, string>;
  BackdropImageTags?: string[];
  ParentBackdropItemId?: string;
  ParentBackdropImageTags?: string[];
  SeriesId?: string;
  SeriesName?: string;
  SeriesPrimaryImageTag?: string;
  ParentIndexNumber?: number;
  IndexNumber?: number;
  UserData?: {
    PlaybackPositionTicks?: number;
    PlayedPercentage?: number;
    IsFavorite?: boolean;
    Played?: boolean;
  };
}
export interface Session {
  token: string;
  userId: string;
  name: string;
  serverId: string;
}
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const SESSION_KEY = "millet-cinema.session";
const DEVICE_KEY = "millet-cinema.device";
let device = localStorage.getItem(DEVICE_KEY);
if (!device) {
  device = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
  localStorage.setItem(DEVICE_KEY, device);
}
export function readSession(): Session | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
    return value?.token && value?.userId && value?.serverId ? value : null;
  } catch {
    return null;
  }
}
export function saveSession(session: Session | null) {
  if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else sessionStorage.removeItem(SESSION_KEY);
}
export function authHeaders(token?: string) {
  return {
    Authorization: `MediaBrowser Client="Stellar", Device="Browser", DeviceId="${device}", Version="0.1.0"${token ? `, Token="${token}"` : ""}`,
  };
}
export async function request<T>(
  path: string,
  session?: Session | null,
  query: Record<string, string | number | boolean | undefined> = {},
  init: RequestInit = {},
): Promise<T> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value !== undefined) params.set(key, String(value));
  const response = await fetch(
    `/jellyfin${path}${params.size ? `?${params}` : ""}`,
    {
      ...init,
      headers: {
        ...authHeaders(session?.token),
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
    },
  );
  if (response.status === 401 && session)
    window.dispatchEvent(new Event("cinema:unauthorized"));
  if (!response.ok)
    throw new ApiError(
      response.status,
      response.status === 401
        ? "로그인 정보가 만료되었습니다. 다시 로그인해 주세요."
        : `젤리핀 요청에 실패했습니다 (${response.status}).`,
    );
  return response.status === 204 ? (undefined as T) : response.json();
}
export async function login(
  username: string,
  password: string,
): Promise<Session> {
  const auth = await request<{
    AccessToken: string;
    ServerId: string;
    User: { Id: string; Name: string };
  }>(
    "/Users/AuthenticateByName",
    null,
    {},
    {
      method: "POST",
      body: JSON.stringify({ Username: username, Pw: password }),
    },
  );
  return {
    token: auth.AccessToken,
    userId: auth.User.Id,
    name: auth.User.Name,
    serverId: auth.ServerId,
  };
}
export const fields = "Overview,Genres,PrimaryImageAspectRatio";
export async function items(
  session: Session,
  query: Record<string, string | number | boolean | undefined> = {},
  signal?: AbortSignal,
) {
  const data = await request<{ Items: Item[]; TotalRecordCount: number }>(
    "/Items",
    session,
    {
      userId: session.userId,
      recursive: true,
      groupItemsIntoCollections: false,
      includeItemTypes: "Movie,Series",
      fields,
      enableUserData: true,
      ...query,
    },
    { signal },
  );
  return data;
}
export function imagePath(item: Item, kind: "Primary" | "Backdrop" | "Logo") {
  let id = item.Id;
  let tag = item.ImageTags?.[kind];
  if (kind === "Backdrop") {
    tag = item.BackdropImageTags?.[0];
    if (!tag && item.ParentBackdropItemId) {
      id = item.ParentBackdropItemId;
      tag = item.ParentBackdropImageTags?.[0];
    }
  }
  if (
    kind === "Primary" &&
    !tag &&
    item.SeriesId &&
    item.SeriesPrimaryImageTag
  ) {
    id = item.SeriesId;
    tag = item.SeriesPrimaryImageTag;
  }
  if (!tag) return null;
  const params = new URLSearchParams({
    tag,
    maxWidth: kind === "Backdrop" ? "1920" : "600",
    quality: "90",
  });
  return `/jellyfin/Items/${encodeURIComponent(id)}/Images/${kind}${kind === "Backdrop" ? "/0" : ""}?${params}`;
}
export async function loadImage(
  path: string,
  session: Session,
  signal: AbortSignal,
) {
  const response = await fetch(path, {
    headers: authHeaders(session.token),
    signal,
  });
  if (!response.ok)
    throw new ApiError(response.status, "이미지를 불러오지 못했습니다.");
  return URL.createObjectURL(await response.blob());
}
export function episodeLabel(item: Item) {
  return item.Type === "Episode"
    ? `${item.ParentIndexNumber === 0 ? "스페셜" : `시즌 ${item.ParentIndexNumber ?? "?"}`} · ${item.IndexNumber ?? "?"}화`
    : item.ProductionYear?.toString();
}

export const deviceId = device;
