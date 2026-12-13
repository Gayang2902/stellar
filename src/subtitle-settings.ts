import { authHeaders, type Session } from "./api";

export async function subtitleOffsetSetting(
  session: Session,
  itemId: string,
  offset?: number,
  signal?: AbortSignal,
): Promise<{ offset: number | null }> {
  const response = await fetch(
    `/api/subtitle-offsets/${encodeURIComponent(itemId)}`,
    {
      method: offset === undefined ? "GET" : "PUT",
      headers: {
        ...authHeaders(session.token),
        "Content-Type": "application/json",
      },
      body: offset === undefined ? undefined : JSON.stringify({ offset }),
      signal,
      cache: "no-store",
    },
  );
  if (response.status === 401)
    window.dispatchEvent(new Event("cinema:unauthorized"));
  if (!response.ok)
    throw new Error(
      offset === undefined
        ? "공통 자막 싱크를 불러오지 못했습니다."
        : "공통 자막 싱크를 저장하지 못했습니다. 다시 시도해 주세요.",
    );
  return response.json();
}
