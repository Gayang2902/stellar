import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";

const session = {
  token: "player-test-token",
  userId: "viewer",
  name: "Viewer",
  serverId: "server",
};
const movie = {
  Id: "playable",
  Name: "재생 테스트 영상",
  Type: "Movie",
  RunTimeTicks: 120_000_000,
  UserData: { PlaybackPositionTicks: 10_000_000 },
};
async function setup(
  page: Page,
  mode: "direct" | "hls" | "retry" | "fallback" | "external" = "direct",
  sharedOffsets: { offset: number | null } = { offset: null },
  identity = session,
  longVideo = false,
) {
  await page.addInitScript(
    (value) =>
      sessionStorage.setItem("millet-cinema.session", JSON.stringify(value)),
    identity,
  );
  await page.route("**/api/subtitle-offsets/**", async (route) => {
    if (route.request().method() === "PUT")
      sharedOffsets.offset = route.request().postDataJSON().offset;
    return route.fulfill({ json: { offset: sharedOffsets.offset } });
  });
  let attempts = 0;
  let rejectPlayback = mode === "retry";
  await page.route("**/jellyfin/**", async (route) => {
    const url = new URL(route.request().url());
    const pathname = url.pathname.replace("/jellyfin", "");
    if (pathname === "/Items/playable")
      return route.fulfill({
        json: {
          ...movie,
          RunTimeTicks: longVideo ? 720_000_000 : movie.RunTimeTicks,
        },
      });
    if (pathname === "/Items/series-play")
      return route.fulfill({
        json: { Id: "series-play", Name: "시리즈", Type: "Series" },
      });
    if (pathname === "/UserItems/Resume")
      return route.fulfill({
        json: {
          Items: [
            {
              ...movie,
              Type: "Episode",
              SeriesName: "시리즈",
              ParentIndexNumber: 1,
              IndexNumber: 3,
            },
          ],
        },
      });
    if (pathname === "/Items/playable/PlaybackInfo") {
      attempts++;
      if (rejectPlayback)
        return route.fulfill({
          json: { ErrorCode: "NoCompatibleStream", MediaSources: [] },
        });
      const input = route.request().postDataJSON();
      return route.fulfill({
        json: {
          PlaySessionId: `play-session-${attempts}`,
          MediaSources: [
            {
              Id: "source",
              Container: "mp4",
              SupportsDirectPlay:
                mode !== "hls" && mode !== "external" && input.EnableDirectPlay,
              SupportsTranscoding: true,
              TranscodingUrl:
                mode === "external"
                  ? "https://untrusted.invalid/Videos/x/main.m3u8"
                  : "/Videos/playable/hls/main.m3u8?api_key=must-be-stripped",
              DefaultAudioStreamIndex: 1,
              DefaultSubtitleStreamIndex: -1,
              MediaStreams: [
                { Index: 0, Type: "Video", Codec: "h264" },
                {
                  Index: 1,
                  Type: "Audio",
                  Codec: "aac",
                  DisplayTitle: "한국어",
                },
                {
                  Index: 2,
                  Type: "Audio",
                  Codec: "aac",
                  DisplayTitle: "일본어",
                },
                {
                  Index: 3,
                  Type: "Subtitle",
                  Codec: "subrip",
                  DisplayTitle: "한국어 자막",
                  DeliveryMethod: "External",
                  IsTextSubtitleStream: true,
                  DeliveryUrl: "/Videos/playable/source/Subtitles/3/Stream.vtt",
                },
              ],
            },
          ],
        },
      });
    }
    if (pathname.startsWith("/Sessions/Playing"))
      return route.fulfill({ status: 204 });
    if (pathname === "/Videos/playable/stream") {
      if (mode === "fallback") return route.fulfill({ status: 415 });
      const data = await readFile(
        path.resolve(`tests/fixtures/${longVideo ? "seek" : "video"}.mp4`),
      );
      const range = route
        .request()
        .headers()
        .range?.match(/bytes=(\d+)-(\d*)/);
      if (range) {
        const start = Number(range[1]);
        const end = range[2]
          ? Math.min(Number(range[2]), data.length - 1)
          : data.length - 1;
        return route.fulfill({
          status: 206,
          contentType: "video/mp4",
          headers: {
            "Accept-Ranges": "bytes",
            "Content-Range": `bytes ${start}-${end}/${data.length}`,
          },
          body: data.subarray(start, end + 1),
        });
      }
      return route.fulfill({
        contentType: "video/mp4",
        headers: { "Accept-Ranges": "bytes" },
        body: data,
      });
    }
    if (pathname === "/Videos/playable/source/Subtitles/3/Stream.vtt")
      return route.fulfill({
        contentType: "text/vtt",
        body: "WEBVTT\n\n00:00:00.000 --> 00:00:10.000\n테스트 자막\n",
      });
    if (pathname.startsWith("/Videos/playable/hls/")) {
      const filename = pathname.split("/").pop()!;
      if (!/^(main\.m3u8|segment\d+\.ts)$/.test(filename))
        return route.fulfill({ status: 404 });
      return route.fulfill({
        contentType: filename.endsWith(".m3u8")
          ? "application/vnd.apple.mpegurl"
          : "video/mp2t",
        body: await readFile(
          path.resolve(
            `tests/fixtures/${longVideo ? "seek-hls" : "hls"}`,
            filename,
          ),
        ),
      });
    }
    return route.fulfill({ status: 404 });
  });
  return {
    allowPlayback: () => {
      rejectPlayback = false;
    },
  };
}
async function playVideo(page: Page) {
  const video = page.locator("video");
  await expect
    .poll(() => video.evaluate((element) => element.readyState), {
      timeout: 15_000,
    })
    .toBeGreaterThanOrEqual(2);
  await video.evaluate(async (element) => {
    element.muted = true;
    await element.play();
  });
  return video;
}

test("decodes actual MP4 in the app, resumes, reports progress and stops on exit", async ({
  page,
}) => {
  await setup(page);
  const start = page.waitForRequest("**/Sessions/Playing");
  await page.goto("/watch/playable");
  const video = await playVideo(page);
  await start;
  await expect(page).toHaveURL(/\/watch\/playable$/);
  await expect(page.getByText("원본 재생", { exact: true })).toBeVisible();
  expect(await video.evaluate((element) => element.videoWidth)).toBe(320);
  expect(
    await video.evaluate((element) => element.currentTime),
  ).toBeGreaterThanOrEqual(1);
  const progress = page.waitForRequest(
    (request) =>
      request.url().endsWith("/Sessions/Playing/Progress") &&
      request.postDataJSON().PositionTicks >= 40_000_000,
  );
  await video.evaluate((element) => {
    element.currentTime = 4;
    element.pause();
  });
  expect((await progress).postDataJSON().PlaySessionId).toContain(
    "play-session-",
  );
  const stopped = page.waitForRequest("**/Sessions/Playing/Stopped");
  await page
    .getByRole("button", { name: "작품으로 돌아가기", exact: true })
    .click();
  expect((await stopped).postDataJSON().PositionTicks).toBeGreaterThanOrEqual(
    40_000_000,
  );
  await expect(page).toHaveURL(/\/item\/playable$/);
});

test("HLS manifest and segments use headers and actual video decodes", async ({
  page,
}) => {
  await setup(page, "hls");
  const mediaRequests: { url: string; auth?: string }[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/hls/"))
      mediaRequests.push({
        url: request.url(),
        auth: request.headers().authorization,
      });
  });
  await page.goto("/watch/playable");
  const video = await playVideo(page);
  expect(await video.evaluate((element) => element.videoWidth)).toBe(320);
  await expect(page.getByText("호환 스트리밍")).toBeVisible();
  expect(mediaRequests.some((request) => request.url.includes(".ts"))).toBe(
    true,
  );
  for (const request of mediaRequests) {
    expect(request.auth).toContain(session.token);
    expect(request.url).not.toContain("api_key");
  }
});

test("failed native playback falls back to HLS once", async ({ page }) => {
  await setup(page, "fallback");
  const fallback = page.waitForRequest(
    (request) =>
      request.url().includes("/PlaybackInfo") &&
      request.postDataJSON().EnableDirectPlay === false,
  );
  await page.goto("/watch/playable");
  await fallback;
  await playVideo(page);
  await expect(page.getByText("호환 스트리밍")).toBeVisible();
});

test("audio and subtitle selection renegotiate, load WebVTT and support turning subtitles off", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/watch/playable");
  await playVideo(page);
  const audio = page.waitForRequest(
    (request) =>
      request.url().includes("/PlaybackInfo") &&
      request.postDataJSON().AudioStreamIndex === 2,
  );
  await page.getByRole("combobox", { name: "오디오 트랙" }).selectOption("2");
  await audio;
  await expect(page.getByText("호환 스트리밍")).toBeVisible();
  const subtitle = page.waitForRequest((request) =>
    request.url().includes("/Subtitles/3/Stream.vtt"),
  );
  await page.getByRole("combobox", { name: "자막 트랙" }).selectOption("3");
  expect((await subtitle).headers().authorization).toContain(session.token);
  await expect(page.locator("video track")).toHaveCount(1);
  const off = page.waitForRequest(
    (request) =>
      request.url().includes("/PlaybackInfo") &&
      request.postDataJSON().SubtitleStreamIndex === -1,
  );
  await page.getByRole("combobox", { name: "자막 트랙" }).selectOption("-1");
  await off;
  await expect(page.locator("video track")).toHaveCount(0);
});

test("series playback resolves the resumable episode instead of trying to stream a series", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/watch/series-play");
  await playVideo(page);
  await expect(page.getByRole("heading", { name: movie.Name })).toBeVisible();
  await expect(page.getByText("시리즈 · 시즌 1 · 3화")).toBeVisible();
});

test("negotiation errors can be retried and playback works on a mobile viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const control = await setup(page, "retry");
  await page.goto("/watch/playable");
  await expect(page.getByRole("alert")).toContainText(
    "영상 소스를 찾지 못했습니다",
  );
  control.allowPlayback();
  await page.getByRole("button", { name: "다시 시도", exact: true }).click();
  await playVideo(page);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("refuses a playback URL that would send credentials to another server", async ({
  page,
}) => {
  await setup(page, "external");
  let leaked = false;
  page.on("request", (request) => {
    if (request.url().includes("untrusted.invalid")) leaked = true;
  });
  await page.goto("/watch/playable");
  await expect(page.getByRole("alert")).toContainText(
    "허용되지 않은 재생 서버",
  );
  expect(leaked).toBe(false);
});

test("mobile landscape keeps video and track controls within the screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  await page.goto("/watch/playable");
  const video = await playVideo(page);
  await page.setViewportSize({ width: 740, height: 360 });
  await expect(
    page.getByRole("button", { name: "작품으로 돌아가기" }),
  ).toBeInViewport();
  for (const name of ["오디오 트랙", "자막 트랙"]) {
    const control = page.getByRole("combobox", { name });
    await expect(control).toBeInViewport();
    const box = await control.boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(360);
  }
  const box = await video.boundingBox();
  expect(box!.height).toBeGreaterThan(100);
  expect(box!.y + box!.height).toBeLessThanOrEqual(360);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: test.info().outputPath("mobile-player.png") });
});

async function episodeNavigation(page: Page) {
  await setup(page);
  const episode = {
    ...movie,
    Type: "Episode",
    SeriesId: "series-play",
    SeriesName: "시리즈",
    ParentIndexNumber: 1,
    IndexNumber: 3,
  };
  await page.route("**/jellyfin/Items/playable?*", (route) =>
    route.fulfill({ json: episode }),
  );
  await page.route("**/jellyfin/Shows/series-play/Episodes?*", (route) =>
    route.fulfill({ json: { Items: [episode] } }),
  );
}

test("episode list playback returns to the list without creating a playback-back loop", async ({
  page,
}) => {
  await episodeNavigation(page);
  await page.goto("/item/series-play");
  for (let attempt = 0; attempt < 2; attempt++) {
    await page
      .getByRole("link", { name: `${movie.Name} 재생`, exact: true })
      .click();
    await playVideo(page);
    await page
      .getByRole("button", { name: "작품으로 돌아가기", exact: true })
      .click();
    await expect(page).toHaveURL(/\/item\/series-play$/);
    await expect(
      page.getByRole("region", { name: "에피소드", exact: true }),
    ).toBeVisible();
  }
  await page.getByRole("button", { name: "돌아가기", exact: true }).click();
  await expect(page).toHaveURL("/");
});

test("episode detail playback returns to detail, then back to the episode list", async ({
  page,
}) => {
  await episodeNavigation(page);
  await page.goto("/item/series-play");
  await page.locator('.episode-tile a[href="/item/playable"]').click();
  await expect(page).toHaveURL(/\/item\/playable$/);
  await page.getByRole("link", { name: "이어보기", exact: true }).click();
  await playVideo(page);
  await page
    .getByRole("button", { name: "작품으로 돌아가기", exact: true })
    .click();
  await expect(page).toHaveURL(/\/item\/playable$/);
  await page.getByRole("button", { name: "돌아가기", exact: true }).click();
  await expect(page).toHaveURL(/\/item\/series-play$/);
});

test("a direct episode player link falls back to its series on exit", async ({
  page,
}) => {
  await episodeNavigation(page);
  await page.goto("/watch/playable");
  await playVideo(page);
  await page
    .getByRole("button", { name: "작품으로 돌아가기", exact: true })
    .click();
  await expect(page).toHaveURL(/\/item\/series-play$/);
});

for (const mode of ["direct", "hls"] as const) {
  test(`start from beginning ignores the saved position in ${mode} playback`, async ({
    page,
  }) => {
    await setup(page, mode);
    await page.route("**/jellyfin/Items/playable?*", (route) =>
      route.fulfill({
        json: { ...movie, UserData: { PlaybackPositionTicks: 90_000_000 } },
      }),
    );
    await page.goto("/item/playable");
    await expect(
      page.getByRole("link", { name: "이어보기", exact: true }),
    ).toHaveAttribute("href", "/watch/playable");
    const restart = page.getByRole("link", {
      name: "처음부터 보기",
      exact: true,
    });
    await expect(restart).toHaveAttribute("href", "/watch/playable?start=0");
    const started = page.waitForRequest("**/Sessions/Playing");
    await restart.click();
    const video = await playVideo(page);
    expect((await started).postDataJSON().PositionTicks).toBeLessThan(
      20_000_000,
    );
    expect(await video.evaluate((element) => element.currentTime)).toBeLessThan(
      3,
    );
    await video.evaluate((element) => {
      element.currentTime = 4;
      element.pause();
    });
    await expect
      .poll(() => video.evaluate((element) => element.currentTime))
      .toBeGreaterThanOrEqual(4);
    const audio = page.waitForRequest(
      (request) =>
        request.url().includes("/PlaybackInfo") &&
        request.postDataJSON().AudioStreamIndex === 2,
    );
    await page.getByRole("combobox", { name: "오디오 트랙" }).selectOption("2");
    await audio;
    await playVideo(page);
    expect(
      await video.evaluate((element) => element.currentTime),
    ).toBeGreaterThanOrEqual(4);
    expect(await video.evaluate((element) => element.currentTime)).toBeLessThan(
      8,
    );
    await page
      .getByRole("button", { name: "작품으로 돌아가기", exact: true })
      .click();
    await expect(page).toHaveURL(/\/item\/playable$/);
  });
}

test("series start from beginning selects the first episode instead of a resumable later episode", async ({
  page,
}) => {
  await setup(page);
  const first = {
    ...movie,
    Type: "Episode",
    SeriesId: "series-play",
    ParentIndexNumber: 1,
    IndexNumber: 1,
    UserData: { PlaybackPositionTicks: 0 },
  };
  const resumed = {
    ...first,
    Id: "later-episode",
    IndexNumber: 3,
    UserData: { PlaybackPositionTicks: 90_000_000 },
  };
  await page.route("**/jellyfin/Shows/series-play/Episodes?*", (route) =>
    route.fulfill({ json: { Items: [resumed, first] } }),
  );
  await page.route("**/jellyfin/UserItems/Resume?*", (route) =>
    route.fulfill({ json: { Items: [resumed] } }),
  );
  let resumeRequested = false;
  page.on("request", (request) => {
    if (request.url().includes("/UserItems/Resume")) resumeRequested = true;
  });
  await page.goto("/item/series-play");
  await page.getByRole("link", { name: "처음부터 보기", exact: true }).click();
  await playVideo(page);
  await expect(
    page.getByRole("heading", { name: movie.Name, exact: true }),
  ).toBeVisible();
  expect(resumeRequested).toBe(false);
  await page
    .getByRole("button", { name: "작품으로 돌아가기", exact: true })
    .click();
  await expect(page).toHaveURL(/\/item\/series-play$/);
});

for (const mode of ["direct", "hls"] as const) {
  test(`thirty-second buttons seek accurately and clamp to the media boundaries in ${mode}`, async ({
    page,
  }) => {
    await setup(page, mode, { offset: null }, session, true);
    await page.goto("/watch/playable");
    const video = await playVideo(page);
    await video.evaluate((element) => {
      element.pause();
      element.currentTime = 1.25;
    });
    await expect
      .poll(() => video.evaluate((element) => element.currentTime))
      .toBeCloseTo(1.25, 1);
    await page
      .getByRole("button", { name: "30초 앞으로", exact: true })
      .click();
    await expect
      .poll(() => video.evaluate((element) => element.currentTime))
      .toBeCloseTo(31.25, 1);
    await page.getByRole("button", { name: "30초 뒤로", exact: true }).click();
    await expect
      .poll(() => video.evaluate((element) => element.currentTime))
      .toBeCloseTo(1.25, 1);
    await video.evaluate((element) => {
      element.currentTime = 0.5;
    });
    await page.getByRole("button", { name: "30초 뒤로", exact: true }).click();
    await expect
      .poll(() => video.evaluate((element) => element.currentTime))
      .toBe(0);
    await video.evaluate((element) => {
      element.currentTime = 71;
    });
    await page
      .getByRole("button", { name: "30초 앞으로", exact: true })
      .click();
    expect(
      await video.evaluate((element) =>
        Math.abs(element.currentTime - element.duration),
      ),
    ).toBeLessThan(0.1);
  });
}

test("video arrow keys seek ten seconds without affecting other focused controls", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/watch/playable");
  const video = await playVideo(page);
  await video.evaluate((element) => {
    element.pause();
    element.currentTime = 1;
  });
  await video.focus();
  await video.press("ArrowRight");
  await expect
    .poll(() => video.evaluate((element) => element.currentTime))
    .toBeCloseTo(11, 1);
  await video.press("ArrowLeft");
  await expect
    .poll(() => video.evaluate((element) => element.currentTime))
    .toBeCloseTo(1, 1);
  await page
    .getByRole("button", { name: "작품으로 돌아가기", exact: true })
    .focus();
  await page.keyboard.press("ArrowRight");
  expect(await video.evaluate((element) => element.currentTime)).toBeCloseTo(
    1,
    1,
  );
});

for (const mode of ["direct", "hls"] as const) {
  test(`fullscreen includes working thirty-second controls in ${mode}`, async ({
    page,
  }) => {
    await setup(page, mode, { offset: null }, session, true);
    await page.goto("/watch/playable");
    const video = await playVideo(page);
    await video.evaluate((element) => {
      element.pause();
      element.currentTime = 1;
    });
    await page.getByRole("button", { name: "전체화면", exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.fullscreenElement?.classList.contains("player-page"),
        ),
      )
      .toBe(true);
    for (const name of ["30초 뒤로", "30초 앞으로", "전체화면 종료"]) {
      await expect(
        page.getByRole("button", { name, exact: true }),
      ).toBeInViewport();
    }
    await expect(
      page.getByRole("combobox", { name: "자막 트랙" }),
    ).toBeInViewport();
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => video.evaluate((element) => element.currentTime))
      .toBeCloseTo(11, 1);
    await page.keyboard.press("ArrowLeft");
    await expect
      .poll(() => video.evaluate((element) => element.currentTime))
      .toBeCloseTo(1, 1);
    await page
      .getByRole("button", { name: "30초 앞으로", exact: true })
      .click();
    await expect
      .poll(() => video.evaluate((element) => element.currentTime))
      .toBeCloseTo(31, 1);
    await page.getByRole("button", { name: "30초 뒤로", exact: true }).click();
    await expect
      .poll(() => video.evaluate((element) => element.currentTime))
      .toBeCloseTo(1, 1);
    await page.screenshot({
      path: test.info().outputPath("fullscreen-player.png"),
    });
    await page
      .getByRole("button", { name: "전체화면 종료", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => document.fullscreenElement))
      .toBeNull();
    await expect(
      page.getByRole("button", { name: "전체화면", exact: true }),
    ).toBeVisible();
    await expect(video).toHaveJSProperty("currentTime", 1);
  });
}

for (const mode of ["direct", "hls"] as const) {
  test(`subtitle sync adjusts loaded cues without restarting ${mode} playback and survives reload`, async ({
    page,
  }) => {
    await setup(page, mode);
    await page.route(
      "**/Videos/playable/source/Subtitles/3/Stream.vtt",
      (route) =>
        route.fulfill({
          contentType: "text/vtt",
          body: "WEBVTT\n\n00:00:02.000 --> 00:00:10.000\n테스트 자막\n",
        }),
    );
    await page.goto("/watch/playable");
    const video = await playVideo(page);
    await page.getByRole("combobox", { name: "자막 트랙" }).selectOption("3");
    await expect
      .poll(() => video.evaluate((el) => el.textTracks[0]?.cues?.length))
      .toBe(1);
    await playVideo(page);
    await video.evaluate((el) => {
      el.pause();
      el.currentTime = 5;
    });
    let negotiations = 0;
    page.on("request", (request) => {
      if (request.url().includes("/PlaybackInfo")) negotiations++;
    });
    const earlier = page.getByRole("button", { name: "자막 0.5초 앞당기기" });
    await earlier.click();
    await earlier.click();
    await expect(page.getByLabel("자막 시간 보정")).toHaveText("-1.0초");
    await expect
      .poll(() => video.evaluate((el) => el.textTracks[0].cues![0].startTime))
      .toBe(1);
    await expect
      .poll(() => video.evaluate((el) => el.textTracks[0].cues![0].endTime))
      .toBe(9);
    await expect(video).toHaveJSProperty("currentTime", 5);
    expect(negotiations).toBe(0);
    await page.getByRole("button", { name: "자막 0.5초 늦추기" }).click();
    await expect
      .poll(() => video.evaluate((el) => el.textTracks[0].cues![0].endTime))
      .toBe(9.5);
    await page.reload();
    await playVideo(page);
    await page.getByRole("combobox", { name: "자막 트랙" }).selectOption("3");
    await expect(page.getByLabel("자막 시간 보정")).toHaveText("-0.5초");
    await expect
      .poll(() => video.evaluate((el) => el.textTracks[0]?.cues?.[0]?.endTime))
      .toBe(9.5);
    await page.getByRole("button", { name: "전체화면", exact: true }).click();
    await expect(earlier).toBeInViewport();
    await page.getByRole("button", { name: "자막 싱크 초기화" }).click();
    await expect
      .poll(() => video.evaluate((el) => el.textTracks[0].cues![0].endTime))
      .toBe(10);
    await page.getByRole("button", { name: "전체화면 종료" }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(earlier).toBeInViewport();
    await page.getByRole("button", { name: "전체화면", exact: true }).click();
    await expect(earlier).toBeInViewport();
    await page.setViewportSize({ width: 740, height: 360 });
    await expect(earlier).toBeInViewport();
    await page.getByRole("button", { name: "자막 0.5초 늦추기" }).click();
    await expect
      .poll(() => video.evaluate((el) => el.textTracks[0].cues![0].startTime))
      .toBe(2.5);
    await page.screenshot({
      path: test.info().outputPath("subtitle-sync.png"),
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

test("a saved subtitle offset is shared with another account in a fresh browser and zero resets it", async ({
  page,
  browser,
}) => {
  const sharedOffsets = { offset: null as number | null };
  await setup(page, "direct", sharedOffsets);
  await page.goto("/watch/playable");
  await playVideo(page);
  await page.getByRole("combobox", { name: "자막 트랙" }).selectOption("3");
  const earlier = page.getByRole("button", { name: "자막 0.5초 앞당기기" });
  await expect(earlier).toBeEnabled();
  await earlier.click();
  await earlier.click();
  expect(sharedOffsets.offset).toBeNull();
  const save = page.waitForRequest(
    (request) =>
      request.url().includes("/api/subtitle-offsets/") &&
      request.method() === "PUT",
  );
  await page.getByRole("button", { name: "모두에게 저장" }).click();
  expect((await save).headers().authorization).toContain(session.token);
  await expect(
    page
      .getByRole("group", { name: "자막 싱크" })
      .getByRole("status", { name: "공통 싱크 저장 상태" }),
  ).toHaveText("공통 저장됨");
  expect(sharedOffsets.offset).toBe(-1);
  const context = await browser.newContext();
  try {
    const second = await context.newPage();
    await setup(second, "direct", sharedOffsets, {
      ...session,
      userId: "another-viewer",
      token: "another-viewer-token",
    });
    await second.goto("/watch/playable");
    const video = await playVideo(second);
    await second.getByRole("combobox", { name: "자막 트랙" }).selectOption("3");
    await expect(second.getByLabel("자막 시간 보정")).toHaveText("-1.0초");
    await expect
      .poll(() => video.evaluate((el) => el.textTracks[0]?.cues?.[0]?.endTime))
      .toBe(9);
    await second.getByRole("button", { name: "자막 싱크 초기화" }).click();
    await second.getByRole("button", { name: "모두에게 저장" }).click();
    await expect(
      second
        .getByRole("group", { name: "자막 싱크" })
        .getByRole("status", { name: "공통 싱크 저장 상태" }),
    ).toHaveText("공통 저장됨");
    expect(sharedOffsets.offset).toBe(0);
    await page.reload();
    await playVideo(page);
    await page.getByRole("combobox", { name: "자막 트랙" }).selectOption("3");
    await expect(page.getByLabel("자막 시간 보정")).toHaveText("0.0초");
  } finally {
    await context.close();
  }
});

test("failed shared saves keep the preview and show an error until retry succeeds", async ({
  page,
}) => {
  await setup(page);
  let rejectSave = true;
  await page.route("**/api/subtitle-offsets/**", (route) =>
    rejectSave && route.request().method() === "PUT"
      ? route.fulfill({ status: 503, json: {} })
      : route.fallback(),
  );
  await page.goto("/watch/playable");
  await playVideo(page);
  await page.getByRole("combobox", { name: "자막 트랙" }).selectOption("3");
  await page.getByRole("button", { name: "자막 0.5초 앞당기기" }).click();
  await page.getByRole("button", { name: "모두에게 저장" }).click();
  await expect(page.getByRole("alert")).toContainText("저장하지 못했습니다");
  await expect(page.getByLabel("자막 시간 보정")).toHaveText("-0.5초");
  rejectSave = false;
  await page.getByRole("button", { name: "모두에게 저장" }).click();
  await expect(
    page
      .getByRole("group", { name: "자막 싱크" })
      .getByRole("status", { name: "공통 싱크 저장 상태" }),
  ).toHaveText("공통 저장됨");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("shared settings load failures can be retried without interrupting the video", async ({
  page,
}) => {
  await setup(page);
  let unavailable = true;
  await page.route("**/api/subtitle-offsets/**", (route) =>
    unavailable ? route.fulfill({ status: 503, json: {} }) : route.fallback(),
  );
  await page.goto("/watch/playable");
  const video = await playVideo(page);
  await page.getByRole("combobox", { name: "자막 트랙" }).selectOption("3");
  await expect(page.getByRole("alert")).toContainText("불러오지 못했습니다");
  await expect(
    page.getByRole("button", { name: "모두에게 저장" }),
  ).toBeDisabled();
  unavailable = false;
  await page.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(
    page.getByRole("button", { name: "모두에게 저장" }),
  ).toBeEnabled();
  await expect(video).toHaveJSProperty("paused", false);
});

for (const fullscreen of [false, true]) {
  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 390, height: 844 },
    { width: 740, height: 360 },
  ]) {
    test(`subtitle save states keep controls stationary at ${viewport.width}x${viewport.height} fullscreen=${fullscreen}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await setup(page);
      let finishSave: () => void = () => {};
      const saving = new Promise<void>((resolve) => {
        finishSave = resolve;
      });
      await page.route("**/api/subtitle-offsets/**", async (route) => {
        if (route.request().method() === "PUT") await saving;
        return route.fallback();
      });
      await page.goto("/watch/playable");
      await playVideo(page);
      await page.getByRole("combobox", { name: "자막 트랙" }).selectOption("3");
      if (fullscreen)
        await page
          .getByRole("button", { name: "전체화면", exact: true })
          .click();
      const earlier = page.getByRole("button", { name: "자막 0.5초 앞당기기" });
      await expect(earlier).toBeEnabled();
      await earlier.click();
      const group = page.getByRole("group", { name: "자막 싱크" });
      const status = group.getByRole("status", { name: "공통 싱크 저장 상태" });
      await expect(status).toHaveText("조절 후 저장하면 모두에게 적용");
      const measure = () =>
        group.evaluate((element) =>
          [
            element,
            ...element.querySelectorAll("button, output, [role=status]"),
          ].map((node) => {
            const control = node as HTMLElement;
            return {
              x: control.offsetLeft,
              y: control.offsetTop,
              width: control.offsetWidth,
              height: control.offsetHeight,
            };
          }),
        );
      await page
        .getByRole("button", { name: "모두에게 저장" })
        .scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const before = await measure();
      await page.getByRole("button", { name: "모두에게 저장" }).click();
      await expect(
        page.getByRole("button", { name: "저장 중…" }),
      ).toBeVisible();
      expect(await measure()).toEqual(before);
      finishSave();
      await expect(status).toHaveText("공통 저장됨");
      expect(await measure()).toEqual(before);
      await earlier.click();
      await expect(status).toHaveText("조절 후 저장하면 모두에게 적용");
      expect(await measure()).toEqual(before);
      expect(
        await status.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    });
  }
}

for (const mode of ["direct", "hls"] as const) {
  test(`PiP enters from fullscreen, exits, and tracks window closure in ${mode}`, async ({
    page,
  }) => {
    await setup(page, mode, { offset: null }, session, true);
    await page.goto("/watch/playable");
    const video = await playVideo(page);
    await page.getByRole("button", { name: "전체화면", exact: true }).click();
    await page.getByRole("button", { name: "PiP 모드", exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(() => document.pictureInPictureElement === document.querySelector("video")),
      )
      .toBe(true);
    expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(false);
    await expect(video).toHaveJSProperty("paused", false);
    await expect(
      page.getByRole("button", { name: "PiP 종료", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "PiP 종료", exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => !!document.pictureInPictureElement))
      .toBe(false);
    await page.getByRole("button", { name: "PiP 모드", exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => !!document.pictureInPictureElement))
      .toBe(true);
    await page.evaluate(() => document.exitPictureInPicture());
    await expect(
      page.getByRole("button", { name: "PiP 모드", exact: true }),
    ).toHaveAttribute("aria-pressed", "false");
  });
}

test("PiP is hidden when unavailable", async ({ page }) => {
  await setup(page);
  await page.addInitScript(() => {
    Object.defineProperty(document, "pictureInPictureEnabled", { value: false });
  });
  await page.goto("/watch/playable");
  await playVideo(page);
  await expect(
    page.getByRole("button", { name: "PiP 모드", exact: true }),
  ).toHaveCount(0);
});

test("PiP rejection keeps the player usable", async ({ page }) => {
  await setup(page);
  await page.addInitScript(() => {
    HTMLVideoElement.prototype.requestPictureInPicture = () =>
      Promise.reject(new Error("Denied"));
  });
  await page.goto("/watch/playable");
  const video = await playVideo(page);
  await page.getByRole("button", { name: "PiP 모드", exact: true }).click();
  await expect(
    page.getByText("PiP 모드를 전환하지 못했습니다.", { exact: false }),
  ).toBeVisible();
  await expect(video).toHaveJSProperty("paused", false);
});

for (const actualFullscreen of [false, true]) {
  test(`video fills the display and overlays hide when idle, reappear on movement, and stay while paused fullscreen=${actualFullscreen}`, async ({
    page,
  }) => {
    await setup(page, "direct", { offset: null }, session, true);
    await page.goto("/watch/playable");
    const video = await playVideo(page);
    if (actualFullscreen) {
      await page.getByRole("button", { name: "전체화면", exact: true }).click();
      await expect(page.locator(".player-page")).toHaveClass(/is-fullscreen/);
    } else {
      expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();
    }
    const toolbar = page.locator(".player-toolbar");
    const viewport = page.viewportSize()!;
    const box = await video.boundingBox();
    expect(box).toEqual({
      x: 0,
      y: 0,
      width: viewport.width,
      height: viewport.height,
    });
    await page.mouse.move(viewport.width / 2, viewport.height / 2);
    await expect(toolbar).toBeHidden();
    await expect(video).not.toHaveAttribute("controls");
    await page.screenshot({
      path: test.info().outputPath("fullscreen-idle.png"),
    });
    await page.mouse.move(viewport.width / 2 + 20, viewport.height / 2);
    await expect(toolbar).toBeVisible();
    await expect(toolbar).toHaveCSS("opacity", "1");
    await expect(video).toHaveAttribute("controls");
    const toolbarBox = (await toolbar.boundingBox())!;
    expect(toolbarBox.y + toolbarBox.height).toBeLessThanOrEqual(viewport.height - 80);
    await page.screenshot({
      path: test.info().outputPath("fullscreen-controls.png"),
    });
    await page
      .getByRole("button", { name: "30초 앞으로", exact: true })
      .hover();
    await page.waitForTimeout(2800);
    await expect(toolbar).toBeVisible();
    await page.mouse.move(viewport.width / 2, viewport.height / 2);
    await expect(toolbar).toBeHidden();
    await video.press("Space");
    await expect(video).toHaveJSProperty("paused", true);
    await expect(toolbar).toBeVisible();
    await page.waitForTimeout(2800);
    await expect(toolbar).toBeVisible();
    await expect(page.locator(".player-page")).not.toHaveClass(
      /controls-hidden/,
    );
  });
}

test("mouse-selected subtitle focus does not pin the controls after returning to video", async ({ page }) => {
  await setup(page, "direct", { offset: null }, session, true);
  await page.goto("/watch/playable");
  const video = await playVideo(page);
  const subtitles = page.getByRole("combobox", { name: "자막 트랙" });
  await subtitles.selectOption("-1");
  await subtitles.focus();
  await page.mouse.move(500, 200);
  await expect(page.locator(".player-toolbar")).toBeHidden();
  await expect(video).not.toHaveAttribute("controls");
});

test("keyboard focus keeps fullscreen controls visible and touch reveals idle controls", async ({
  page,
}) => {
  await setup(page, "direct", { offset: null }, session, true);
  await page.goto("/watch/playable");
  const video = await playVideo(page);
  await page.getByRole("button", { name: "전체화면", exact: true }).click();
  await page.mouse.move(500, 200);
  const subtitle = page.getByRole("combobox", { name: "자막 트랙" });
  await subtitle.focus();
  await page.waitForTimeout(2800);
  await expect(subtitle).toBeVisible();
  await subtitle.blur();
  await expect(page.locator(".player-toolbar")).toBeHidden();
  await video.dispatchEvent("pointerdown", { pointerType: "touch" });
  await expect(page.locator(".player-toolbar")).toBeVisible();
});

test("unsupported fullscreen reports the failure instead of pretending to enter fullscreen", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/watch/playable");
  await playVideo(page);
  await page.evaluate(() => {
    Object.defineProperty(Element.prototype, "requestFullscreen", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(HTMLElement.prototype, "webkitRequestFullscreen", {
      writable: true,
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(HTMLVideoElement.prototype, "webkitEnterFullscreen", {
      configurable: true,
      value: undefined,
    });
  });
  await page.getByRole("button", { name: "전체화면", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "전체화면을 시작하지 못했습니다",
  );
  await expect(page.locator(".player-page")).not.toHaveClass(/is-fullscreen/);
  expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();
});

test("a rejected fullscreen request leaves the player inline", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/watch/playable");
  await playVideo(page);
  await page.evaluate(() => {
    Element.prototype.requestFullscreen = () =>
      Promise.reject(new Error("Not allowed"));
  });
  await page.getByRole("button", { name: "전체화면", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "전체화면을 시작하지 못했습니다",
  );
  await expect(page.locator(".player-page")).not.toHaveClass(/is-fullscreen/);
});

test("prefixed WebKit fullscreen enter and exit events track the browser state", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/watch/playable");
  await playVideo(page);
  await page.evaluate(() => {
    Object.defineProperty(Element.prototype, "requestFullscreen", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(HTMLElement.prototype, "webkitRequestFullscreen", {
      writable: true,
      configurable: true,
      value: undefined,
    });
    const player = document.querySelector(".player-page") as HTMLElement & {
      webkitRequestFullscreen?: () => void;
    };
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => void;
    };
    Object.defineProperty(doc, "webkitFullscreenElement", {
      configurable: true,
      writable: true,
      value: null,
    });
    player.webkitRequestFullscreen = () => {
      doc.webkitFullscreenElement = player;
      document.dispatchEvent(new Event("webkitfullscreenchange"));
    };
    doc.webkitExitFullscreen = () => {
      doc.webkitFullscreenElement = null;
      document.dispatchEvent(new Event("webkitfullscreenchange"));
    };
  });
  await page.getByRole("button", { name: "전체화면", exact: true }).click();
  await expect(page.locator(".player-page")).toHaveClass(/is-fullscreen/);
  await page
    .getByRole("button", { name: "전체화면 종료", exact: true })
    .click();
  await expect(page.locator(".player-page")).not.toHaveClass(/is-fullscreen/);
});

test("iPhone-style native video fullscreen is invoked and its exit event restores inline layout", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/watch/playable");
  const video = await playVideo(page);
  await page.evaluate(() => {
    Object.defineProperty(Element.prototype, "requestFullscreen", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(HTMLElement.prototype, "webkitRequestFullscreen", {
      writable: true,
      configurable: true,
      value: undefined,
    });
    const element = document.querySelector("video") as HTMLVideoElement & {
      webkitEnterFullscreen?: () => void;
      webkitDisplayingFullscreen?: boolean;
    };
    Object.defineProperty(element, "webkitDisplayingFullscreen", {
      configurable: true,
      writable: true,
      value: false,
    });
    element.webkitEnterFullscreen = () => {
      element.webkitDisplayingFullscreen = true;
      element.dataset.nativeFullscreenCalled = "true";
      element.dispatchEvent(new Event("webkitbeginfullscreen"));
    };
  });
  await page.getByRole("button", { name: "전체화면", exact: true }).click();
  await expect(video).toHaveAttribute("data-native-fullscreen-called", "true");
  await expect(page.locator(".player-page")).toHaveClass(/is-fullscreen/);
  await video.evaluate((element) => {
    (
      element as HTMLVideoElement & { webkitDisplayingFullscreen?: boolean }
    ).webkitDisplayingFullscreen = false;
    element.dispatchEvent(new Event("webkitendfullscreen"));
  });
  await expect(page.locator(".player-page")).not.toHaveClass(/is-fullscreen/);
});
