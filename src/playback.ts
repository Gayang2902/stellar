import { authHeaders, deviceId, request, type Item, type Session } from "./api";

export const ticksPerSecond = 10_000_000;
export interface MediaStream {
  Index: number;
  Type: "Audio" | "Video" | "Subtitle";
  Codec?: string;
  DisplayTitle?: string;
  Language?: string;
  DeliveryMethod?: string;
  DeliveryUrl?: string;
  IsTextSubtitleStream?: boolean;
}
export interface MediaSource {
  Id: string;
  Container?: string;
  SupportsDirectPlay?: boolean;
  SupportsTranscoding?: boolean;
  TranscodingUrl?: string;
  TranscodingSubProtocol?: string;
  MediaStreams: MediaStream[];
  DefaultAudioStreamIndex?: number;
  DefaultSubtitleStreamIndex?: number;
}
export interface PlaybackInfo {
  MediaSources: MediaSource[];
  PlaySessionId: string;
  ErrorCode?: string;
}
export interface Playback {
  source: MediaSource;
  playSessionId: string;
  method: "DirectPlay" | "Transcode";
  url: string;
  audioIndex?: number;
  subtitleIndex: number;
}

// Media URLs may only address this application's Jellyfin proxy.
// Never forward the user's credentials to a URL supplied by another origin.
export function mediaUrl(value: string, session?: Session) {
  const url = new URL(value, `${location.origin}/jellyfin/`);
  if (url.origin !== location.origin)
    throw new Error("허용되지 않은 재생 서버 주소입니다.");
  const path = url.pathname.replace(/^\/jellyfin(?=\/)/, "");
  if (!/^\/Videos\//i.test(path))
    throw new Error("올바르지 않은 미디어 주소입니다.");
  url.pathname = `/jellyfin${path}`;
  for (const key of [...url.searchParams.keys()]) {
    if (
      ["api_key", "apikey", "access_token", "token"].includes(key.toLowerCase())
    )
      url.searchParams.delete(key);
  }
  // Native HTML video cannot attach an Authorization header. Only its media
  // request uses a token query; page routes and HLS.js requests never need it.
  if (session) url.searchParams.set("api_key", session.token);
  return `${url.pathname}${url.search}`;
}
export async function negotiatePlayback(
  item: Item,
  session: Session,
  options: {
    audioIndex?: number;
    subtitleIndex?: number;
    forceTranscode: boolean;
  },
  signal: AbortSignal,
): Promise<Playback> {
  const video = document.createElement("video");
  const directProfiles = [];
  if (video.canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"'))
    directProfiles.push({
      Type: "Video",
      Container: "mp4,m4v",
      VideoCodec: "h264",
      AudioCodec: "aac,mp3",
    });
  if (video.canPlayType('video/webm; codecs="vp9, opus"'))
    directProfiles.push({
      Type: "Video",
      Container: "webm",
      VideoCodec: "vp8,vp9",
      AudioCodec: "opus,vorbis",
    });
  const info = await request<PlaybackInfo>(
    `/Items/${item.Id}/PlaybackInfo`,
    session,
    {},
    {
      method: "POST",
      signal,
      body: JSON.stringify({
        UserId: session.userId,
        StartTimeTicks: 0,
        MaxStreamingBitrate: 50_000_000,
        AudioStreamIndex: options.audioIndex,
        SubtitleStreamIndex: options.subtitleIndex,
        EnableDirectPlay: !options.forceTranscode,
        EnableDirectStream: false,
        EnableTranscoding: true,
        AllowVideoStreamCopy: !options.forceTranscode,
        AllowAudioStreamCopy: !options.forceTranscode,
        DeviceProfile: {
          Name: "Stellar Browser",
          MaxStreamingBitrate: 50_000_000,
          MaxStaticBitrate: 120_000_000,
          DirectPlayProfiles: directProfiles,
          TranscodingProfiles: [
            {
              Type: "Video",
              Container: "ts",
              Protocol: "hls",
              VideoCodec: "h264",
              AudioCodec: "aac",
              MaxAudioChannels: "2",
              Context: "Streaming",
              MinSegments: 1,
              SegmentLength: 3,
            },
          ],
          CodecProfiles: [
            {
              Type: "Video",
              Codec: "h264",
              Conditions: [
                {
                  Property: "VideoBitDepth",
                  Condition: "LessThanEqual",
                  Value: "8",
                  IsRequired: false,
                },
                {
                  Property: "VideoProfile",
                  Condition: "EqualsAny",
                  Value: "high|main|baseline|constrained baseline",
                  IsRequired: false,
                },
                {
                  Property: "VideoRangeType",
                  Condition: "Equals",
                  Value: "SDR",
                  IsRequired: false,
                },
              ],
            },
          ],
          SubtitleProfiles: [
            { Format: "vtt", Method: "External" },
            ...["ass", "ssa", "pgssub", "dvdsub"].map((Format) => ({
              Format,
              Method: "Encode",
            })),
          ],
        },
      }),
    },
  );
  if (info.ErrorCode || !info.MediaSources?.length)
    throw new Error(
      info.ErrorCode === "NotAllowed"
        ? "이 계정에는 재생 권한이 없습니다."
        : "재생할 수 있는 영상 소스를 찾지 못했습니다.",
    );
  const source = {
    ...info.MediaSources[0],
    MediaStreams: info.MediaSources[0].MediaStreams || [],
  };
  const audioIndex = options.audioIndex ?? source.DefaultAudioStreamIndex;
  const subtitleIndex =
    options.subtitleIndex ?? source.DefaultSubtitleStreamIndex ?? -1;
  const subtitle = source.MediaStreams.find(
    (stream) => stream.Type === "Subtitle" && stream.Index === subtitleIndex,
  );
  const audio = source.MediaStreams.find((stream) => stream.Type === "Audio");
  const needsTranscode =
    options.forceTranscode ||
    subtitle?.DeliveryMethod === "Encode" ||
    (audioIndex !== undefined && audio && audioIndex !== audio.Index);
  if (source.SupportsDirectPlay && !needsTranscode) {
    const query = new URLSearchParams({
      static: "true",
      mediaSourceId: source.Id,
      deviceId: deviceId!,
      playSessionId: info.PlaySessionId,
    });
    return {
      source,
      playSessionId: info.PlaySessionId,
      audioIndex,
      subtitleIndex,
      method: "DirectPlay",
      url: mediaUrl(`/Videos/${item.Id}/stream?${query}`, session),
    };
  }
  if (!source.TranscodingUrl || !source.SupportsTranscoding)
    throw new Error(
      "이 영상을 재생하려면 젤리핀의 영상 변환 기능이 필요합니다.",
    );
  return {
    source,
    playSessionId: info.PlaySessionId,
    audioIndex,
    subtitleIndex,
    method: "Transcode",
    url: mediaUrl(source.TranscodingUrl),
  };
}
export async function subtitleBlob(
  item: Item,
  playback: Playback,
  session: Session,
  signal: AbortSignal,
) {
  const subtitle = playback.source.MediaStreams.find(
    (stream) =>
      stream.Type === "Subtitle" && stream.Index === playback.subtitleIndex,
  );
  if (!subtitle || subtitle.DeliveryMethod === "Encode") return null;
  if (!subtitle.IsTextSubtitleStream && subtitle.DeliveryMethod !== "External")
    return null;
  const path = `/Videos/${item.Id}/${playback.source.Id}/Subtitles/${subtitle.Index}/Stream.vtt`;
  const response = await fetch(mediaUrl(path), {
    headers: authHeaders(session.token),
    signal,
  });
  if (!response.ok)
    throw new Error(
      "자막을 불러오지 못했습니다. 자막을 끄거나 다른 자막을 선택해 주세요.",
    );
  return URL.createObjectURL(
    new Blob([await response.text()], { type: "text/vtt" }),
  );
}
