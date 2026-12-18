import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import {
  ArrowLeft,
  Maximize,
  Minimize,
  PictureInPicture2,
  RotateCcw,
  RotateCw,
} from "lucide-react";
import {
  authHeaders,
  episodeLabel,
  request,
  type Item,
  type Session,
} from "./api";
import {
  mediaUrl,
  negotiatePlayback,
  subtitleBlob,
  ticksPerSecond,
  type Playback,
} from "./playback";
import { subtitleOffsetSetting } from "./subtitle-settings";

type SafariDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void | Promise<void>;
};
type SafariPlayer = HTMLElement & {
  webkitRequestFullscreen?: () => void | Promise<void>;
};
type SafariVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
};

export default function Player({
  item,
  session,
  onClose,
  startFromBeginning = false,
}: {
  item: Item;
  session: Session;
  onClose: () => void;
  startFromBeginning?: boolean;
}) {
  const playerRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState("");
  const [pictureInPicture, setPictureInPicture] = useState(false);
  const [pipError, setPipError] = useState("");
  const pipSupported = !!document.pictureInPictureEnabled;
  const [controlsVisible, setControlsVisible] = useState(true);
  const controlsTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const positionRef = useRef(
    startFromBeginning
      ? 0
      : (item.UserData?.PlaybackPositionTicks || 0) / ticksPerSecond,
  );
  const reportQueueRef = useRef(Promise.resolve());
  const [active, setActive] = useState<Playback>();
  const [audioIndex, setAudioIndex] = useState<number>();
  const [subtitleIndex, setSubtitleIndex] = useState<number>();
  const [forceTranscode, setForceTranscode] = useState(false);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const [trackError, setTrackError] = useState("");
  const [syncError, setSyncError] = useState("");
  const [buffering, setBuffering] = useState(true);
  const subtitleOffsetKey = `stellar.subtitle-offset.${session.serverId}.${session.userId}.${item.Id}`;
  const [subtitleOffset, setSubtitleOffset] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(subtitleOffsetKey));
      return Number.isFinite(saved) ? Math.max(-600, Math.min(600, saved)) : 0;
    } catch {
      return 0;
    }
  });
  const subtitleOffsetRef = useRef(subtitleOffset);
  const [savedSubtitleOffset, setSavedSubtitleOffset] = useState<number | null>(
    null,
  );
  const [subtitleSettingsLoaded, setSubtitleSettingsLoaded] = useState(false);
  const [subtitleSettingsVersion, setSubtitleSettingsVersion] = useState(0);
  const [subtitleSettingsError, setSubtitleSettingsError] = useState("");
  const [savingSubtitleOffset, setSavingSubtitleOffset] = useState(false);
  const subtitleCuesRef = useRef<
    { cue: TextTrackCue; start: number; end: number }[]
  >([]);

  function shiftSubtitles() {
    for (const { cue, start, end } of subtitleCuesRef.current) {
      cue.startTime = Math.max(0, start + subtitleOffsetRef.current);
      cue.endTime = Math.max(0, end + subtitleOffsetRef.current);
    }
  }

  useEffect(() => {
    subtitleOffsetRef.current = subtitleOffset;
    shiftSubtitles();
    try {
      localStorage.setItem(subtitleOffsetKey, String(subtitleOffset));
    } catch {
      // Timing adjustment still works when browser storage is unavailable.
    }
  }, [subtitleOffset, subtitleOffsetKey]);

  useEffect(() => {
    const controller = new AbortController();
    setSubtitleSettingsLoaded(false);
    setSubtitleSettingsError("");
    void subtitleOffsetSetting(session, item.Id, undefined, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setSavedSubtitleOffset(result.offset);
        if (result.offset !== null) setSubtitleOffset(result.offset);
        setSubtitleSettingsLoaded(true);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setSubtitleSettingsError("공통 자막 싱크를 불러오지 못했습니다.");
      });
    return () => controller.abort();
  }, [session, item.Id, subtitleSettingsVersion]);

  async function saveSubtitleOffset() {
    setSavingSubtitleOffset(true);
    setSubtitleSettingsError("");
    try {
      const result = await subtitleOffsetSetting(
        session,
        item.Id,
        subtitleOffset,
      );
      setSavedSubtitleOffset(result.offset);
    } catch (error) {
      setSubtitleSettingsError(
        error instanceof Error
          ? error.message
          : "공통 자막 싱크를 저장하지 못했습니다.",
      );
    } finally {
      setSavingSubtitleOffset(false);
    }
  }

  useEffect(() => {
    const player = playerRef.current;
    const doc = document as SafariDocument;
    const video = videoRef.current as SafariVideo;
    const changed = () =>
      setFullscreen(
        (doc.fullscreenElement || doc.webkitFullscreenElement) === player ||
          !!video.webkitDisplayingFullscreen,
      );
    const began = () => setFullscreen(true);
    const ended = () => setFullscreen(false);
    document.addEventListener("fullscreenchange", changed);
    document.addEventListener("webkitfullscreenchange", changed);
    video.addEventListener("webkitbeginfullscreen", began);
    video.addEventListener("webkitendfullscreen", ended);
    return () => {
      document.removeEventListener("fullscreenchange", changed);
      document.removeEventListener("webkitfullscreenchange", changed);
      video.removeEventListener("webkitbeginfullscreen", began);
      video.removeEventListener("webkitendfullscreen", ended);
      if (doc.fullscreenElement === player)
        void doc.exitFullscreen().catch(() => {});
      else if (doc.webkitFullscreenElement === player)
        void doc.webkitExitFullscreen?.();
      else if (video.webkitDisplayingFullscreen) video.webkitExitFullscreen?.();
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current!;
    const changed = () =>
      setPictureInPicture(document.pictureInPictureElement === video);
    video.addEventListener("enterpictureinpicture", changed);
    video.addEventListener("leavepictureinpicture", changed);
    return () => {
      video.removeEventListener("enterpictureinpicture", changed);
      video.removeEventListener("leavepictureinpicture", changed);
      if (document.pictureInPictureElement === video)
        void document.exitPictureInPicture().catch(() => {});
    };
  }, []);

  async function togglePictureInPicture() {
    setPipError("");
    try {
      if (document.pictureInPictureElement === videoRef.current)
        await document.exitPictureInPicture();
      else {
        if (document.fullscreenElement) await document.exitFullscreen();
        await videoRef.current!.requestPictureInPicture();
      }
    } catch {
      setPipError(
        "PiP 모드를 전환하지 못했습니다. 영상이 재생된 뒤 다시 시도해 주세요.",
      );
    }
  }

  function showControls() {
    clearTimeout(controlsTimer.current);
    setControlsVisible(true);
    if (!videoRef.current?.paused) {
      controlsTimer.current = setTimeout(() => {
        const focusedControl = playerRef.current?.querySelector(
          ".player-toolbar :focus-visible, .player-header :focus-visible, .player-toolbar select:focus",
        );
        const hoveredControls = playerRef.current?.querySelector(
          ".player-toolbar:hover",
        );
        if (!hoveredControls && !focusedControl)
          setControlsVisible(false);
      }, 2500);
    }
  }

  useEffect(() => {
    const video = videoRef.current!;
    showControls();
    video.addEventListener("playing", showControls);
    video.addEventListener("pause", showControls);
    return () => {
      clearTimeout(controlsTimer.current);
      video.removeEventListener("playing", showControls);
      video.removeEventListener("pause", showControls);
    };
  }, [fullscreen]);

  async function toggleFullscreen() {
    const doc = document as SafariDocument;
    const player = playerRef.current as SafariPlayer;
    const video = videoRef.current as SafariVideo;
    setFullscreenError("");
    try {
      if (doc.fullscreenElement) await doc.exitFullscreen();
      else if (doc.webkitFullscreenElement) await doc.webkitExitFullscreen?.();
      else if (video.webkitDisplayingFullscreen) video.webkitExitFullscreen?.();
      else if (player.requestFullscreen && doc.fullscreenEnabled !== false) {
        await player.requestFullscreen({ navigationUI: "hide" });
        video.focus({ preventScroll: true });
      } else if (player.webkitRequestFullscreen) {
        await player.webkitRequestFullscreen();
        video.focus({ preventScroll: true });
      } else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
      else throw new Error("Fullscreen unavailable");
    } catch {
      setFullscreenError(
        "전체화면을 시작하지 못했습니다. 브라우저의 전체화면 허용 설정을 확인해 주세요.",
      );
    }
  }

  useEffect(() => {
    const video = videoRef.current!;
    const controller = new AbortController();
    let hls: Hls | undefined;
    let track: HTMLTrackElement | undefined;
    let trackUrl: string | undefined;
    let playback: Playback | undefined;
    let started = false;
    let stopped = false;
    let ready = false;
    const resume = Math.max(0, positionRef.current);
    setActive(undefined);
    setError("");
    setTrackError("");
    setSyncError("");
    setBuffering(true);

    function payload() {
      return {
        ItemId: item.Id,
        MediaSourceId: playback!.source.Id,
        PlaySessionId: playback!.playSessionId,
        PositionTicks: Math.round(positionRef.current * ticksPerSecond),
        CanSeek: true,
        IsPaused: video.paused,
        IsMuted: video.muted,
        VolumeLevel: Math.round(video.volume * 100),
        AudioStreamIndex: playback!.audioIndex,
        SubtitleStreamIndex: playback!.subtitleIndex,
        PlayMethod: playback!.method,
      };
    }
    function report(path: string, failed = false) {
      if (!playback) return;
      const body = JSON.stringify({
        ...payload(),
        ...(failed ? { Failed: true } : {}),
      });
      reportQueueRef.current = reportQueueRef.current
        .then(() =>
          request<void>(
            path,
            session,
            {},
            { method: "POST", body, keepalive: true },
          ),
        )
        .then(() => {
          if (!controller.signal.aborted) setSyncError("");
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setSyncError(
              "시청 위치를 저장하지 못했습니다. NAS 연결을 확인해 주세요.",
            );
        });
    }
    function finish(failed = false) {
      if (stopped) return;
      stopped = true;
      if (started) report("/Sessions/Playing/Stopped", failed);
    }
    function progress() {
      if (started && !stopped) report("/Sessions/Playing/Progress");
    }
    function updatePosition() {
      if (ready && Number.isFinite(video.currentTime))
        positionRef.current = video.currentTime;
    }
    function playing() {
      setBuffering(false);
      if (!playback) return;
      if (stopped) {
        positionRef.current = video.currentTime;
        setVersion((value) => value + 1);
        return;
      }
      if (!started) {
        started = true;
        report("/Sessions/Playing");
      } else progress();
    }
    function metadata() {
      if (
        resume > 0 &&
        Number.isFinite(video.duration) &&
        video.duration > resume
      )
        video.currentTime = resume;
      positionRef.current = video.currentTime;
      ready = true;
      // Autoplay may be blocked; native controls remain available to the user.
      void video.play().catch(() => {
        if (!controller.signal.aborted) setBuffering(false);
      });
    }
    function waiting() {
      if (!video.paused) setBuffering(true);
    }
    function canPlay() {
      setBuffering(false);
    }
    function paused() {
      setBuffering(false);
      updatePosition();
      progress();
    }
    function seeked() {
      updatePosition();
      progress();
    }
    function ended() {
      updatePosition();
      finish();
      setBuffering(false);
    }
    function fail() {
      if (controller.signal.aborted) return;
      if (playback?.method === "DirectPlay" && !forceTranscode) {
        setForceTranscode(true);
        return;
      }
      finish(true);
      hls?.stopLoad();
      video.pause();
      setBuffering(false);
      setError(
        "영상을 재생하지 못했습니다. NAS 연결과 젤리핀의 영상 변환 설정을 확인해 주세요.",
      );
    }
    function pageHide() {
      updatePosition();
      finish();
    }

    video.addEventListener("loadedmetadata", metadata);
    video.addEventListener("timeupdate", updatePosition);
    video.addEventListener("playing", playing);
    video.addEventListener("waiting", waiting);
    video.addEventListener("canplay", canPlay);
    video.addEventListener("pause", paused);
    video.addEventListener("seeked", seeked);
    video.addEventListener("volumechange", progress);
    video.addEventListener("ended", ended);
    video.addEventListener("error", fail);
    window.addEventListener("pagehide", pageHide);
    const timer = window.setInterval(progress, 10_000);

    async function start() {
      try {
        const result = await negotiatePlayback(
          item,
          session,
          { audioIndex, subtitleIndex, forceTranscode },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        playback = result;
        setActive(result);
        if (result.method === "DirectPlay") {
          video.src = result.url;
          video.load();
        } else if (Hls.isSupported()) {
          hls = new Hls({
            startPosition: resume,
            backBufferLength: 30,
            preferManagedMediaSource: true,
            xhrSetup(xhr, url) {
              xhr.open("GET", mediaUrl(url), true);
              xhr.setRequestHeader(
                "Authorization",
                authHeaders(session.token).Authorization,
              );
            },
          });
          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal) fail();
          });
          hls.attachMedia(video);
          hls.loadSource(result.url);
        } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
          video.src = mediaUrl(result.url, session);
          video.load();
        } else
          throw new Error(
            "이 브라우저는 스트리밍 재생을 지원하지 않습니다. 최신 Chrome, Edge 또는 Safari를 사용해 주세요.",
          );
        try {
          const url = await subtitleBlob(
            item,
            result,
            session,
            controller.signal,
          );
          if (url) {
            trackUrl = url;
            if (controller.signal.aborted) {
              URL.revokeObjectURL(url);
              return;
            }
            track = document.createElement("track");
            track.kind = "subtitles";
            track.label = "선택한 자막";
            track.src = url;
            track.default = true;
            track.addEventListener(
              "load",
              () => {
                if (controller.signal.aborted) return;
                subtitleCuesRef.current = Array.from(
                  track!.track.cues || [],
                ).map((cue) => ({
                  cue,
                  start: cue.startTime,
                  end: cue.endTime,
                }));
                shiftSubtitles();
              },
              { once: true },
            );
            track.addEventListener(
              "error",
              () => {
                if (!controller.signal.aborted)
                  setTrackError(
                    "자막을 표시하지 못했습니다. 다른 자막을 선택해 주세요.",
                  );
              },
              { once: true },
            );
            video.appendChild(track);
            track.track.mode = "showing";
          }
        } catch (error) {
          if (!controller.signal.aborted)
            setTrackError(
              error instanceof Error
                ? error.message
                : "자막을 불러오지 못했습니다.",
            );
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setError(
            error instanceof Error
              ? error.message
              : "재생 정보를 불러오지 못했습니다.",
          );
          setBuffering(false);
        }
      }
    }
    void start();
    return () => {
      updatePosition();
      finish();
      controller.abort();
      clearInterval(timer);
      video.removeEventListener("loadedmetadata", metadata);
      video.removeEventListener("timeupdate", updatePosition);
      video.removeEventListener("playing", playing);
      video.removeEventListener("waiting", waiting);
      video.removeEventListener("canplay", canPlay);
      video.removeEventListener("pause", paused);
      video.removeEventListener("seeked", seeked);
      video.removeEventListener("volumechange", progress);
      video.removeEventListener("ended", ended);
      video.removeEventListener("error", fail);
      window.removeEventListener("pagehide", pageHide);
      hls?.destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
      track?.remove();
      subtitleCuesRef.current = [];
      if (trackUrl) URL.revokeObjectURL(trackUrl);
    };
  }, [item, session, audioIndex, subtitleIndex, forceTranscode, version]);

  const audio =
    active?.source.MediaStreams.filter((stream) => stream.Type === "Audio") ||
    [];
  const subtitles =
    active?.source.MediaStreams.filter(
      (stream) => stream.Type === "Subtitle",
    ) || [];
  function seek(seconds: number) {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    video.currentTime = Math.max(
      0,
      Math.min(video.duration, video.currentTime + seconds),
    );
  }
  return (
    <main
      ref={playerRef}
      className={`player-page${fullscreen ? " is-fullscreen" : ""}${!controlsVisible ? " controls-hidden" : ""}`}
      onPointerMove={(event) => {
        if (
          !(event.target as HTMLElement).closest(
            ".player-toolbar, .player-header",
          ) &&
          playerRef.current?.querySelector(
            ".player-toolbar :focus, .player-header :focus",
          )
        )
          videoRef.current?.focus({ preventScroll: true });
        showControls();
      }}
      onPointerDown={() => {
        showControls();
      }}
      onKeyDownCapture={(event) => {
        showControls();
        if (
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          (event.target as HTMLElement).closest(
            "input, select, textarea, [contenteditable=true]",
          )
        )
          return;
        if (
          (fullscreen || event.target === videoRef.current) &&
          (event.key === "ArrowLeft" || event.key === "ArrowRight")
        ) {
          event.preventDefault();
          event.stopPropagation();
          seek(event.key === "ArrowLeft" ? -10 : 10);
        } else if (
          event.code === "Space" &&
          event.target === videoRef.current
        ) {
          event.preventDefault();
          const video = videoRef.current!;
          if (video.paused) void video.play().catch(() => {});
          else video.pause();
        }
      }}
      onFocusCapture={() => {
        showControls();
      }}
    >
      <header className="player-header">
        <button
          className="icon-button"
          onClick={onClose}
          aria-label="작품으로 돌아가기"
        >
          <ArrowLeft size={23} />
        </button>
        <div>
          <p>
            {item.SeriesName || "STELLAR"}
            {item.Type === "Episode" && ` · ${episodeLabel(item)}`}
          </p>
          <h1>{item.Name}</h1>
        </div>
        <img
          className="player-brand"
          src="/brand/stellar-symbol.svg"
          width="32"
          height="32"
          alt="STELLAR"
        />
      </header>
      <div className="player-stage">
        <video
          ref={videoRef}
          controls={
            controlsVisible ||
            !!(videoRef.current as SafariVideo | null)
              ?.webkitDisplayingFullscreen
          }
          tabIndex={0}
          controlsList="nofullscreen"
          autoPlay
          playsInline
          disableRemotePlayback
          aria-label={`${item.Name} 재생기`}
        />
        {buffering && !error && (
          <div className="player-loading" role="status">
            <span />
            {active ? "영상을 불러오는 중…" : "재생을 준비하는 중…"}
          </div>
        )}
        {error && (
          <div className="player-error" role="alert">
            <p>{error}</p>
            <button
              className="button primary"
              onClick={() => setVersion((value) => value + 1)}
            >
              <RotateCcw size={16} />
              다시 시도
            </button>
            <button className="button glass" onClick={onClose}>
              작품으로 돌아가기
            </button>
          </div>
        )}
      </div>
      <div
        className="player-toolbar"
        onPointerEnter={showControls}
        onPointerLeave={showControls}
        onBlurCapture={showControls}
      >
        <div className="player-playback-controls">
          <button
            className="icon-button player-seek"
            aria-label="30초 뒤로"
            title="30초 뒤로"
            onClick={() => seek(-30)}
            disabled={!active || !!error}
          >
            <RotateCcw size={22} aria-hidden="true" />
            <span aria-hidden="true">30</span>
          </button>
          <button
            className="icon-button player-seek"
            aria-label="30초 앞으로"
            title="30초 앞으로"
            onClick={() => seek(30)}
            disabled={!active || !!error}
          >
            <RotateCw size={22} aria-hidden="true" />
            <span aria-hidden="true">30</span>
          </button>
          <span className="player-method">
            {active
              ? active.method === "DirectPlay"
                ? "원본 재생"
                : "호환 스트리밍"
              : "연결 중"}
          </span>
          <button
            className="icon-button player-fullscreen"
            aria-label={fullscreen ? "전체화면 종료" : "전체화면"}
            title={fullscreen ? "전체화면 종료" : "전체화면"}
            onClick={() => void toggleFullscreen()}
          >
            {fullscreen ? <Minimize size={22} /> : <Maximize size={22} />}
          </button>
          {pipSupported && (
            <button
              className="icon-button"
              aria-label={pictureInPicture ? "PiP 종료" : "PiP 모드"}
              title={pictureInPicture ? "PiP 종료" : "PiP 모드"}
              aria-pressed={pictureInPicture}
              disabled={!active || !!error}
              onClick={() => void togglePictureInPicture()}
            >
              <PictureInPicture2 size={22} />
            </button>
          )}
        </div>
        <div className="player-track-controls">
          {audio.length > 0 && (
            <label>
              오디오
              <select
                aria-label="오디오 트랙"
                disabled={!active || !!error}
                value={active?.audioIndex ?? audio[0]?.Index}
                onChange={(event) => setAudioIndex(Number(event.target.value))}
              >
                {audio.map((stream) => (
                  <option key={stream.Index} value={stream.Index}>
                    {stream.DisplayTitle ||
                      stream.Language ||
                      `오디오 ${stream.Index + 1}`}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            자막
            <select
              aria-label="자막 트랙"
              disabled={!active || !!error}
              value={active?.subtitleIndex ?? -1}
              onChange={(event) => setSubtitleIndex(Number(event.target.value))}
            >
              <option value={-1}>끄기</option>
              {subtitles.map((stream) => (
                <option key={stream.Index} value={stream.Index}>
                  {stream.DisplayTitle ||
                    stream.Language ||
                    `자막 ${stream.Index}`}
                </option>
              ))}
            </select>
          </label>
        </div>
        {active &&
          active.subtitleIndex >= 0 &&
          active.source.MediaStreams.some(
            (stream) =>
              stream.Type === "Subtitle" &&
              stream.Index === active.subtitleIndex &&
              stream.DeliveryMethod !== "Encode" &&
              (stream.IsTextSubtitleStream ||
                stream.DeliveryMethod === "External"),
          ) && (
            <div
              className="player-subtitle-sync"
              role="group"
              aria-label="자막 싱크"
            >
              <span>자막 싱크</span>
              <button
                className="icon-button"
                aria-label="자막 0.5초 앞당기기"
                title="자막이 늦으면 앞당기세요"
                disabled={!subtitleSettingsLoaded || subtitleOffset <= -600}
                onClick={() =>
                  setSubtitleOffset((value) => Math.max(-600, value - 0.5))
                }
              >
                −
              </button>
              <output aria-label="자막 시간 보정" aria-live="polite">
                {subtitleOffset > 0 ? "+" : ""}
                {subtitleOffset.toFixed(1)}초
              </output>
              <button
                className="icon-button"
                aria-label="자막 0.5초 늦추기"
                disabled={!subtitleSettingsLoaded || subtitleOffset >= 600}
                onClick={() =>
                  setSubtitleOffset((value) => Math.min(600, value + 0.5))
                }
              >
                +
              </button>
              <button
                className="button glass"
                onClick={() => setSubtitleOffset(0)}
                disabled={!subtitleSettingsLoaded}
                aria-label="자막 싱크 초기화"
              >
                초기화
              </button>
              <button
                className="button glass player-subtitle-save"
                disabled={
                  !subtitleSettingsLoaded ||
                  savingSubtitleOffset ||
                  savedSubtitleOffset === subtitleOffset
                }
                onClick={() => void saveSubtitleOffset()}
              >
                {savingSubtitleOffset ? "저장 중…" : "모두에게 저장"}
              </button>
              <span
                className="player-subtitle-status"
                role="status"
                aria-label="공통 싱크 저장 상태"
              >
                {!subtitleSettingsLoaded
                  ? subtitleSettingsError
                    ? "공통 설정 연결 실패"
                    : "공통 설정 확인 중"
                  : savedSubtitleOffset === subtitleOffset
                    ? "공통 저장됨"
                    : "조절 후 저장하면 모두에게 적용"}
              </span>
              {subtitleSettingsError && (
                <span className="player-subtitle-sync-error" role="alert">
                  {subtitleSettingsError}
                  {!subtitleSettingsLoaded && (
                    <button
                      className="button glass"
                      onClick={() =>
                        setSubtitleSettingsVersion((value) => value + 1)
                      }
                    >
                      다시 불러오기
                    </button>
                  )}
                </span>
              )}
            </div>
          )}
      </div>
      {(trackError || syncError || fullscreenError || pipError) && (
        <p className="player-warning" role="alert">
          {trackError || syncError || fullscreenError || pipError}
        </p>
      )}
    </main>
  );
}
