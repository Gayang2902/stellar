import { expect, test, type Page } from "@playwright/test";

const session = {
  token: "test-token",
  userId: "test-user",
  name: "Millet",
  serverId: "test-server",
};
const movie = {
  Id: "movie-1",
  Name: "테스트 영화",
  Type: "Movie",
  Overview: "영화 소개입니다.\n두 번째 줄의 줄거리입니다.",
  OriginalTitle: "The Test Movie",
  Taglines: ["새로운 모험이 시작됩니다."],
  PremiereDate: "2025-03-21T00:00:00Z",
  ProductionLocations: ["일본"],
  Studios: [{ Id: "studio-1", Name: "테스트 스튜디오" }],
  People: [
    {
      Id: "person-1",
      Name: "테스트 성우",
      Type: "Actor",
      Role: "주인공 (voice)",
      PrimaryImageTag: "person-image",
    },
    { Id: "person-2", Name: "테스트 감독", Type: "Director" },
  ],
  ProductionYear: 2025,
  CommunityRating: 8.4,
  Genres: ["모험"],
  ImageTags: { Primary: "p1" },
  BackdropImageTags: ["b1"],
  UserData: { IsFavorite: false },
};
const series = {
  Id: "series-1",
  Name: "테스트 시리즈",
  Type: "Series",
  ProductionYear: 2024,
  ImageTags: { Primary: "p2" },
};
const episode = {
  Id: "episode-1",
  Name: "첫 번째 이야기",
  Type: "Episode",
  SeriesName: series.Name,
  SeriesId: series.Id,
  ParentIndexNumber: 1,
  IndexNumber: 1,
  UserData: { PlaybackPositionTicks: 3000000000, PlayedPercentage: 25 },
};
const collection = {
  Id: "collection-1",
  Name: "테스트 컬렉션",
  Type: "BoxSet",
};
async function mockApi(page: Page) {
  await page.route("**/jellyfin/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/jellyfin", "");
    if (path.includes("/Images/"))
      return route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><defs><linearGradient id="g"><stop stop-color="#33514c"/><stop offset="1" stop-color="#182535"/></linearGradient></defs><path fill="url(#g)" d="M0 0h1200v800H0z"/></svg>',
      });
    if (path === "/Users/AuthenticateByName")
      return route.fulfill({
        json: {
          AccessToken: session.token,
          ServerId: session.serverId,
          User: { Id: session.userId, Name: session.name },
        },
      });
    if (path === "/Sessions/Logout") return route.fulfill({ status: 204 });
    if (path === "/Items/movie-1") return route.fulfill({ json: movie });
    if (path === "/Items/series-1") return route.fulfill({ json: series });
    if (path === "/Items/episode-1") return route.fulfill({ json: episode });
    if (path === "/Items/collection-1")
      return route.fulfill({ json: collection });
    if (path === "/Shows/series-1/Episodes")
      return route.fulfill({
        json: {
          Items: [
            episode,
            {
              ...episode,
              Id: "episode-2",
              Name: "두 번째 이야기",
              IndexNumber: 2,
            },
            {
              ...episode,
              Id: "episode-3",
              Name: "세 번째 이야기",
              IndexNumber: 3,
            },
            {
              ...episode,
              Id: "episode-4",
              Name: "네 번째 이야기",
              IndexNumber: 4,
            },
            {
              ...episode,
              Id: "episode-s2",
              Name: "새 시즌의 시작",
              ParentIndexNumber: 2,
            },
            {
              ...episode,
              Id: "episode-special",
              Name: "특별 이야기",
              ParentIndexNumber: 0,
            },
          ],
        },
      });
    if (path.endsWith("/Similar"))
      return route.fulfill({
        json: { Items: [{ ...movie, Id: "similar-1", Name: "비슷한 영화" }] },
      });
    if (path.startsWith("/UserPlayedItems/"))
      return route.fulfill({ status: 204 });
    if (path === "/UserItems/Resume" || path === "/Shows/NextUp")
      return route.fulfill({ json: { Items: [episode] } });
    if (path === "/UserFavoriteItems/movie-1")
      return route.fulfill({ status: 204 });
    if (path === "/Items") {
      let list =
        url.searchParams.get("includeItemTypes") === "Series"
          ? [series]
          : url.searchParams.get("includeItemTypes") === "BoxSet"
            ? [collection]
            : [movie];
      if (url.searchParams.get("searchTerm") === "없는작품") list = [];
      return route.fulfill({
        json: { Items: list, TotalRecordCount: list.length },
      });
    }
    return route.fulfill({ status: 404 });
  });
}
async function signedIn(page: Page) {
  await page.addInitScript(
    (value) =>
      sessionStorage.setItem("millet-cinema.session", JSON.stringify(value)),
    session,
  );
  await mockApi(page);
}

test("login uses Jellyfin authentication and never stores the password", async ({
  page,
}) => {
  await mockApi(page);
  await page.goto("/");
  await page.getByLabel("사용자 이름").fill("Millet");
  await page.getByLabel("비밀번호", { exact: true }).fill("test-password");
  const authRequest = page.waitForRequest("**/Users/AuthenticateByName");
  await page.getByRole("button", { name: "라이브러리 입장" }).click();
  expect((await authRequest).postDataJSON()).toEqual({
    Username: "Millet",
    Pw: "test-password",
  });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(movie.Name);
  expect(
    await page.evaluate(() =>
      JSON.stringify({ ...localStorage, ...sessionStorage }),
    ),
  ).not.toContain("test-password");
  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(
    page.getByRole("heading", { name: "나의 라이브러리로" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => sessionStorage.getItem("millet-cinema.session")),
  ).toBeNull();
});

test("home uses user data and links to the built-in player without a token", async ({
  page,
}) => {
  await signedIn(page);
  const imageRequested = page.waitForRequest(
    (request) =>
      request.url().includes("/Images/") &&
      request.headers().authorization?.includes("test-token"),
  );
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "계속되는 이야기" }),
  ).toBeVisible();
  const watch = page.getByRole("link", {
    name: "재생",
    exact: true,
  });
  await expect(watch).toHaveAttribute("href", "/watch/movie-1");
  await expect(watch).not.toHaveAttribute("target", "_blank");
  const imageRequest = await imageRequested;
  expect(imageRequest.url()).not.toContain("test-token");
});

test("search submits query and shows an empty result", async ({ page }) => {
  await signedIn(page);
  await page.goto("/search");
  await page.getByRole("textbox", { name: "작품 검색" }).fill("없는작품");
  await page.getByRole("button", { name: "검색", exact: true }).click();
  await expect(page).toHaveURL(/q=/);
  await expect(
    page.getByText("‘없는작품’ 검색 결과가 없습니다."),
  ).toBeVisible();
});

test("favorite is changed through Jellyfin and reports failure without claiming success", async ({
  page,
}) => {
  await signedIn(page);
  await page.goto("/item/movie-1");
  const favorite = page.getByRole("button", { name: "내 목록에 담기" });
  await favorite.click();
  await expect(page.getByRole("button", { name: "찜한 작품" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.route("**/jellyfin/UserFavoriteItems/movie-1*", (route) =>
    route.fulfill({ status: 500 }),
  );
  await page.getByRole("button", { name: "찜한 작품" }).click();
  await expect(page.getByRole("alert")).toContainText("500");
  await expect(page.getByRole("button", { name: "찜한 작품" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("saved seasons, episodes and collections survive favorites navigation and reload for the same user", async ({
  page,
}) => {
  await signedIn(page);
  const season = {
    Id: "season-1",
    Name: "시즌 1",
    Type: "Season",
    SeriesName: series.Name,
    SeriesId: series.Id,
  };
  const library = [movie, series, season, episode, collection];
  const saved = new Set([season.Id]);
  await page.route("**/jellyfin/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/jellyfin", "");
    if (path.startsWith("/UserFavoriteItems/")) {
      expect(url.searchParams.get("userId")).toBe(session.userId);
      const id = path.split("/").pop()!;
      if (request.method() === "POST") saved.add(id);
      if (request.method() === "DELETE") saved.delete(id);
      return route.fulfill({ json: { IsFavorite: saved.has(id) } });
    }
    const item = library.find((item) => path === `/Items/${item.Id}`);
    if (item && request.method() === "GET") {
      expect(url.searchParams.get("userId")).toBe(session.userId);
      return route.fulfill({
        json: {
          ...item,
          UserData: {
            ...("UserData" in item ? item.UserData : {}),
            IsFavorite: saved.has(item.Id),
          },
        },
      });
    }
    if (path === "/Items" && url.searchParams.get("isFavorite") === "true") {
      expect(url.searchParams.get("userId")).toBe(session.userId);
      const types = url.searchParams.get("includeItemTypes")!.split(",");
      const list = library.filter(
        (item) => saved.has(item.Id) && types.includes(item.Type),
      );
      return route.fulfill({
        json: { Items: list, TotalRecordCount: list.length },
      });
    }
    return route.fallback();
  });
  for (const item of [movie, series, episode, collection]) {
    await page.goto(`/item/${item.Id}`);
    await page
      .getByRole("button", { name: "내 목록에 담기", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "찜한 작품", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
  }
  await page
    .getByRole("navigation", { name: "주 메뉴" })
    .getByRole("link", { name: "내가 찜한 작품", exact: true })
    .click();
  for (const item of library) {
    await expect(
      page.locator(`.poster-grid a[href="/item/${item.Id}"]`),
    ).toBeVisible();
  }
  await expect(
    page.locator(`.poster-grid a[href="/item/${season.Id}"]`),
  ).toContainText(season.Name);
  await page.reload();
  await expect(page.locator(".poster-grid .media-card")).toHaveCount(5);
  await page.locator(`.poster-grid a[href="/item/${episode.Id}"]`).click();
  await page.getByRole("button", { name: "찜한 작품", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "내 목록에 담기", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
  await page
    .getByRole("navigation", { name: "주 메뉴" })
    .getByRole("link", { name: "내가 찜한 작품", exact: true })
    .click();
  await expect(page.locator(".poster-grid .media-card")).toHaveCount(4);
  await expect(
    page.locator(`.poster-grid a[href="/item/${episode.Id}"]`),
  ).toHaveCount(0);
});

test("series displays seasons and episode links", async ({ page }) => {
  await signedIn(page);
  await page.goto("/item/series-1");
  await expect(page.getByRole("combobox", { name: "시즌 선택" })).toBeVisible();
  await expect(page.getByRole("heading", { name: episode.Name })).toBeVisible();
  await expect(
    page.getByRole("link", { name: `${episode.Name} 재생` }),
  ).toHaveAttribute("href", /watch\/episode-1/);
});

test("collection requests chronological order and renders children", async ({
  page,
}) => {
  await signedIn(page);
  const request = page.waitForRequest(
    (request) =>
      request.url().includes("/Items?") &&
      new URL(request.url()).searchParams.get("parentId") === collection.Id,
  );
  await page.goto("/item/collection-1");
  const query = new URL((await request).url()).searchParams;
  expect(query.get("sortBy")).toBe("PremiereDate,SortName");
  expect(query.get("recursive")).toBe("false");
  await expect(
    page.getByRole("heading", { name: "이야기가 이어지는 순서" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: movie.Name })).toBeVisible();
});

test("expired session returns to login", async ({ page }) => {
  await signedIn(page);
  await page.route("**/jellyfin/Items?**", (route) =>
    route.fulfill({ status: 401 }),
  );
  await page.goto("/movies");
  await expect(
    page.getByRole("heading", { name: "나의 라이브러리로" }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toContainText("세션이 만료되었습니다");
});

test("server failure can be retried", async ({ page }) => {
  await signedIn(page);
  let failing = true;
  await page.route("**/jellyfin/Items?**", async (route) =>
    failing ? route.fulfill({ status: 503 }) : route.fallback(),
  );
  await page.goto("/movies");
  await expect(page.getByRole("alert")).toContainText("503");
  failing = false;
  await page.getByRole("button", { name: "다시 시도" }).click();
  await expect(page.getByRole("heading", { name: movie.Name })).toBeVisible();
});

test("mobile home and detail fit the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signedIn(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(movie.Name);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("link", { name: "작품 살펴보기" }).click();
  await expect(
    page.getByRole("button", { name: "내 목록에 담기" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("detail shows synopsis, cast photos and roles, and production information", async ({
  page,
}) => {
  await signedIn(page);
  const portraitRequested = page.waitForRequest((request) =>
    request.url().includes("/Items/person-1/Images/Primary"),
  );
  await page.goto("/item/movie-1");
  await expect(
    page.getByRole("heading", { name: "작품 소개", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".detail-overview")).toHaveText(movie.Overview);
  await expect(page.getByText(movie.Taglines[0])).toBeVisible();
  const cast = page.getByRole("region", { name: "출연진 · 제작진" });
  await expect(
    cast.getByRole("heading", { name: "테스트 성우" }),
  ).toBeVisible();
  await expect(cast.getByText("주인공 (voice)", { exact: true })).toBeVisible();
  expect((await portraitRequested).headers().authorization).toContain(
    "test-token",
  );
  const information = page.getByRole("complementary", {
    name: "작품 정보",
    exact: true,
  });
  await expect(information.getByText("The Test Movie")).toBeVisible();
  await expect(information.getByText("2025-03-21")).toBeVisible();
  await expect(information.getByText("테스트 스튜디오")).toBeVisible();
  await expect(information.getByText("테스트 감독")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("missing credits and failed portrait keep details usable", async ({
  page,
}) => {
  await signedIn(page);
  await page.route("**/jellyfin/Items/person-1/Images/**", (route) =>
    route.fulfill({ status: 404 }),
  );
  await page.goto("/item/movie-1");
  await expect(
    page.getByRole("heading", { name: "테스트 성우" }),
  ).toBeVisible();
  await expect(page.locator(".person-initial").first()).toHaveText("테");
  await page.goto("/item/episode-1");
  await expect(page.getByText("등록된 출연진 정보가 없습니다.")).toBeVisible();
  await expect(page.getByText("등록된 작품 소개가 없습니다.")).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: "작품 정보", exact: true }),
  ).toHaveCount(0);
});

test("series follows the reference layout and filters episodes by season, title and order", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signedIn(page);
  await page.goto("/item/series-1");
  const episodes = page.getByRole("region", { name: "에피소드", exact: true });
  await expect(episodes.locator(".episode-tile")).toHaveCount(4);
  await page.screenshot({
    path: "/tmp/millet-detail-desktop.png",
    fullPage: true,
  });
  await expect(page.getByRole("combobox", { name: "시즌 선택" })).toHaveValue(
    "1",
  );
  expect(
    await episodes
      .locator(".episode-grid")
      .evaluate(
        (element) =>
          getComputedStyle(element).gridTemplateColumns.split(" ").length,
      ),
  ).toBe(4);
  const episodePosition = await episodes.boundingBox();
  const castPosition = await page
    .getByRole("region", { name: "출연진 · 제작진" })
    .boundingBox();
  expect(episodePosition!.y).toBeLessThan(castPosition!.y);
  await page
    .getByRole("combobox", { name: "에피소드 정렬" })
    .selectOption("newest");
  await expect(episodes.locator("h3").first()).toHaveText("네 번째 이야기");
  await page.getByRole("textbox", { name: "에피소드 검색" }).fill("두 번째");
  await expect(episodes.locator(".episode-tile")).toHaveCount(1);
  await page.getByRole("combobox", { name: "시즌 선택" }).selectOption("2");
  await expect(episodes.locator("h3")).toHaveText("새 시즌의 시작");
  await expect(
    page.getByRole("textbox", { name: "에피소드 검색" }),
  ).toHaveValue("");
  await page.getByRole("combobox", { name: "시즌 선택" }).selectOption("0");
  await expect(episodes.locator("h3")).toHaveText("특별 이야기");
  await page.getByRole("combobox", { name: "시즌 선택" }).selectOption("1");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "/tmp/millet-detail-mobile.png",
    fullPage: true,
  });
  await expect(
    page.getByRole("heading", { name: "비슷한 작품", exact: true }),
  ).toBeVisible();
});

test("episode watched state writes to Jellyfin and can be undone", async ({
  page,
}) => {
  await signedIn(page);
  await page.goto("/item/series-1");
  const markRequest = page.waitForRequest(
    (request) =>
      request.url().includes("/UserPlayedItems/episode-1") &&
      request.method() === "POST",
  );
  await page
    .getByRole("button", {
      name: "첫 번째 이야기 시청 완료로 표시",
      exact: true,
    })
    .click();
  expect(new URL((await markRequest).url()).searchParams.get("userId")).toBe(
    session.userId,
  );
  const undo = page.getByRole("button", {
    name: "첫 번째 이야기 시청 완료 취소",
    exact: true,
  });
  await expect(undo).toHaveAttribute("aria-pressed", "true");
  const undoRequest = page.waitForRequest(
    (request) =>
      request.url().includes("/UserPlayedItems/episode-1") &&
      request.method() === "DELETE",
  );
  await undo.click();
  await undoRequest;
  await expect(
    page.getByRole("button", {
      name: "첫 번째 이야기 시청 완료로 표시",
      exact: true,
    }),
  ).toHaveAttribute("aria-pressed", "false");
});

test("long synopsis expands and a missing logo falls back to the title", async ({
  page,
}) => {
  await signedIn(page);
  const overview = "이어지는 작품 소개입니다. ".repeat(30);
  await page.route("**/jellyfin/Items/series-1?*", (route) =>
    route.fulfill({
      json: {
        ...series,
        Overview: overview,
        ImageTags: { ...series.ImageTags, Logo: "logo-tag" },
      },
    }),
  );
  await page.route("**/jellyfin/Items/series-1/Images/Logo?*", (route) =>
    route.fulfill({ status: 404 }),
  );
  await page.goto("/item/series-1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName(
    series.Name,
  );
  await expect(page.locator(".logo-fallback")).toHaveText(series.Name);
  await page.getByRole("button", { name: "더 읽기", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "접기", exact: true }),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".detail-overview")).not.toHaveClass(
    /is-collapsed/,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

const featuredMovies = Array.from({ length: 7 }, (_, index) => ({
  ...movie,
  Id: `featured-${index + 1}`,
  Name: `추천 작품 ${index + 1}`,
}));
async function featuredResponse(
  page: Page,
  list = featuredMovies,
  status = 200,
) {
  await signedIn(page);
  await page.route("**/jellyfin/Items?**", (route) => {
    if (new URL(route.request().url()).searchParams.get("sortBy") !== "Random")
      return route.fallback();
    return route.fulfill({
      status,
      json: { Items: list, TotalRecordCount: list.length },
    });
  });
}

test("home requests random library items and cycles five distinct banners with matching links", async ({
  page,
}) => {
  await page.clock.install();
  await featuredResponse(page, [featuredMovies[0], ...featuredMovies]);
  const selection = page.waitForRequest(
    (request) => new URL(request.url()).searchParams.get("sortBy") === "Random",
  );
  await page.goto("/");
  const query = new URL((await selection).url()).searchParams;
  expect(query.get("limit")).toBe("5");
  expect(query.get("includeItemTypes")).toBe("Movie,Series");
  expect(query.get("imageTypes")).toBe("Backdrop");
  const carousel = page.getByRole("region", { name: "추천 작품", exact: true });
  await expect(carousel.locator(".hero-dots button")).toHaveCount(5);
  await expect(carousel.getByRole("heading", { level: 1 })).toHaveText(
    "추천 작품 1",
  );
  for (let index = 1; index <= 5; index++) {
    await page.clock.fastForward(8001);
    const number = (index % 5) + 1;
    await expect(carousel.getByRole("heading", { level: 1 })).toHaveText(
      `추천 작품 ${number}`,
    );
    await expect(
      carousel.getByRole("link", { name: "재생", exact: true }),
    ).toHaveAttribute("href", `/watch/featured-${number}`);
    await expect(
      carousel.getByRole("link", { name: "작품 살펴보기" }),
    ).toHaveAttribute("href", `/item/featured-${number}`);
  }
});

test("banner pauses while hovered, supports manual selection, and stops rotation for keyboard focus", async ({
  page,
}) => {
  await page.clock.install();
  await featuredResponse(page);
  await page.goto("/");
  const carousel = page.getByRole("region", { name: "추천 작품", exact: true });
  await carousel.hover();
  await page.clock.fastForward(16001);
  await expect(carousel.getByRole("heading", { level: 1 })).toHaveText(
    "추천 작품 1",
  );
  await page.locator(".site-header").hover();
  await page.clock.fastForward(8001);
  await expect(carousel.getByRole("heading", { level: 1 })).toHaveText(
    "추천 작품 2",
  );
  await carousel
    .getByRole("button", { name: "4번째 추천 작품: 추천 작품 4", exact: true })
    .click();
  await page.clock.fastForward(16001);
  await expect(carousel.getByRole("heading", { level: 1 })).toHaveText(
    "추천 작품 4",
  );
  await carousel
    .getByRole("button", { name: "자동 전환 시작", exact: true })
    .click();
  await page.locator(".site-header").hover();
  await page.clock.fastForward(8001);
  await expect(carousel.getByRole("heading", { level: 1 })).toHaveText(
    "추천 작품 5",
  );
  await carousel.getByRole("link", { name: "작품 살펴보기" }).focus();
  await expect(
    carousel.getByRole("button", { name: "자동 전환 시작", exact: true }),
  ).toBeVisible();
  await page.clock.fastForward(8001);
  await expect(carousel.getByRole("heading", { level: 1 })).toHaveText(
    "추천 작품 5",
  );
});

test("reduced-motion banner stays still and manual controls fit mobile", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install();
  await featuredResponse(page);
  await page.goto("/");
  const carousel = page.getByRole("region", { name: "추천 작품", exact: true });
  await expect(
    carousel.getByRole("button", { name: "자동 전환 시작", exact: true }),
  ).toBeVisible();
  await page.clock.fastForward(16001);
  await expect(carousel.getByRole("heading", { level: 1 })).toHaveText(
    "추천 작품 1",
  );
  await carousel
    .getByRole("button", { name: "다음 추천 작품", exact: true })
    .click();
  await expect(carousel.getByRole("heading", { level: 1 })).toHaveText(
    "추천 작품 2",
  );
  await carousel
    .getByRole("button", { name: "이전 추천 작품", exact: true })
    .click();
  await expect(carousel.getByRole("heading", { level: 1 })).toHaveText(
    "추천 작품 1",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("failed random selection falls back to available library items", async ({
  page,
}) => {
  await featuredResponse(page, [], 503);
  await page.goto("/");
  const carousel = page.getByRole("region", { name: "추천 작품", exact: true });
  await expect(carousel.locator(".hero-dots button")).toHaveCount(2);
  await expect(carousel.getByRole("heading", { level: 1 })).toHaveText(
    /테스트 영화|테스트 시리즈/,
  );
  await expect(page.getByRole("alert")).toContainText(
    "일부 목록을 불러오지 못했습니다",
  );
});

test("a single featured item has no rotation controls", async ({ page }) => {
  await page.clock.install();
  await featuredResponse(page, [featuredMovies[0]]);
  await page.goto("/");
  const carousel = page.getByRole("region", { name: "추천 작품", exact: true });
  await expect(carousel.getByRole("heading", { level: 1 })).toHaveText(
    "추천 작품 1",
  );
  await expect(carousel.locator(".hero-controls")).toHaveCount(0);
  await page.clock.fastForward(16001);
  await expect(carousel.getByRole("heading", { level: 1 })).toHaveText(
    "추천 작품 1",
  );
});

test("banner uses title artwork and falls back without carrying a previous logo to another slide", async ({
  page,
}) => {
  const list = featuredMovies
    .slice(0, 3)
    .map((item, index) => ({
      ...item,
      ImageTags:
        index < 2
          ? { ...item.ImageTags, Logo: `logo-${index}` }
          : item.ImageTags,
    }));
  await featuredResponse(page, list);
  await page.route("**/jellyfin/Items/featured-2/Images/Logo?*", (route) =>
    route.fulfill({ status: 404 }),
  );
  const logo = page.waitForRequest((request) =>
    request.url().includes("/Items/featured-1/Images/Logo?"),
  );
  await page.goto("/");
  const carousel = page.getByRole("region", { name: "추천 작품", exact: true });
  const title = carousel.getByRole("heading", { level: 1 });
  await expect(title).toHaveAccessibleName(list[0].Name);
  await expect(title.locator("img")).toBeVisible();
  expect((await logo).headers().authorization).toContain(session.token);
  await carousel
    .getByRole("button", { name: "다음 추천 작품", exact: true })
    .click();
  await expect(title).toHaveAccessibleName(list[1].Name);
  await expect(title.locator(".logo-fallback")).toHaveText(list[1].Name);
  await expect(title.locator("img")).toHaveCount(0);
  await carousel
    .getByRole("button", { name: "다음 추천 작품", exact: true })
    .click();
  await expect(title).toHaveText(list[2].Name);
  await expect(title).not.toHaveClass("has-logo");
  await page.setViewportSize({ width: 390, height: 844 });
  await carousel
    .getByRole("button", { name: "다음 추천 작품", exact: true })
    .click();
  await expect(title.locator("img")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("navigation highlight follows selection and viewport changes", async ({
  page,
}) => {
  await signedIn(page);
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "주 메뉴" });
  const highlight = nav.locator(".nav-highlight");
  const original = await highlight.elementHandle();
  for (const name of ["영화", "시리즈", "컬렉션", "내가 찜한 작품", "홈"]) {
    await nav.getByRole("link", { name, exact: true }).click();
    await expect
      .poll(async () => {
        const active = await nav.locator('[aria-current="page"]').boundingBox();
        const pill = await highlight.boundingBox();
        return (
          Math.abs(active!.x - pill!.x) + Math.abs(active!.width - pill!.width)
        );
      })
      .toBeLessThan(1);
    expect(
      await highlight.evaluate(
        (element, previous) => element === previous,
        original,
      ),
    ).toBe(true);
  }
  await page.setViewportSize({ width: 320, height: 740 });
  await nav.getByRole("link", { name: "내가 찜한 작품", exact: true }).click();
  await expect
    .poll(async () => {
      const active = await nav.locator('[aria-current="page"]').boundingBox();
      const pill = await highlight.boundingBox();
      return Math.abs(active!.x - pill!.x);
    })
    .toBeLessThan(1);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(
    await highlight.evaluate(
      (element) => getComputedStyle(element).transitionDuration,
    ),
  ).toBe("0s");
});

test.describe("mobile touch browsing", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 320, height: 740 },
  });

  test("login fits a narrow phone without zooming its inputs", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await expect(page.getByLabel("사용자 이름")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    for (const input of await page.locator("input").all()) {
      expect(await input.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
    }
  });

  test("mobile navigation stays at the bottom while scrolling and leaves the footer accessible", async ({ page }) => {
    await signedIn(page);
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "주 메뉴" });
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const before = await nav.boundingBox();
      expect(before!.y).toBeGreaterThan(760);
      expect(before!.y + before!.height).toBeLessThanOrEqual(844);
      await page.locator(".site-footer").scrollIntoViewIfNeeded();
      const after = await nav.boundingBox();
      expect(after!.y).toBe(before!.y);
      const repository = await page.locator(".site-footer .repository-link").boundingBox();
      expect(repository!.y + repository!.height).toBeLessThan(after!.y);
      await nav.getByRole("link", { name: "영화", exact: true }).tap();
      await expect(page).toHaveURL(/\/movies$/);
      await nav.getByRole("link", { name: "홈", exact: true }).tap();
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    expect((await nav.boundingBox())!.y).toBeLessThan(100);
  });

  test("small-screen routes fit and touch swipes change the banner", async ({
    page,
    context,
  }) => {
    await featuredResponse(page);
    await page.goto("/");
    const title = page
      .getByRole("region", { name: "추천 작품", exact: true })
      .getByRole("heading", { level: 1 });
    await expect(title).toHaveText("추천 작품 1");
    const touch = await context.newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: 285, y: 220 }],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: 200, y: 220 }],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: 70, y: 220 }],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(title).toHaveText("추천 작품 2");
    await page.screenshot({
      path: test.info().outputPath("mobile-home.png"),
      fullPage: true,
    });
    for (const path of [
      "/movies",
      "/series",
      "/collections",
      "/favorites",
      "/search",
      "/item/movie-1",
      "/item/series-1",
    ]) {
      await page.goto(path);
      await expect(page.locator(".loading")).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      for (const target of await page
        .locator(".site-header nav a, .header-tools > .icon-button")
        .all()) {
        const box = await target.boundingBox();
        expect(box!.height).toBeGreaterThanOrEqual(44);
        expect(box!.width).toBeGreaterThanOrEqual(44);
      }
      for (const input of await page.locator("input").all()) {
        expect(
          await input.evaluate((element) =>
            parseFloat(getComputedStyle(element).fontSize),
          ),
        ).toBeGreaterThanOrEqual(16);
      }
    }
    await page.screenshot({
      path: test.info().outputPath("mobile-detail.png"),
      fullPage: true,
    });
    await page
      .getByRole("navigation", { name: "주 메뉴" })
      .getByRole("link", { name: "영화", exact: true })
      .tap();
    await expect(page).toHaveURL(/\/movies$/);
  });
});
