import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Link,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Github,
  Clapperboard,
  Film,
  Heart,
  LogOut,
  Pause,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Star,
} from "lucide-react";
import {
  ApiError,
  episodeLabel,
  fields,
  imagePath,
  items,
  loadImage,
  login,
  readSession,
  request,
  saveSession,
  type Item,
  type Session,
} from "./api";

const Player = lazy(() => import("./Player"));

const SessionContext = createContext<Session>(null!);
function useSession() {
  return useContext(SessionContext);
}
function useResource<T>(
  loader: (signal: AbortSignal) => Promise<T>,
  dependencies: unknown[],
) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setData(undefined);
    setError("");
    loader(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setData(value);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setError(
            error instanceof Error
              ? error.message
              : "데이터를 불러오지 못했습니다.",
          );
      });
    return () => controller.abort();
  }, [...dependencies, version]);
  return { data, error, retry: () => setVersion((v) => v + 1) };
}
function Art({
  item,
  kind = "Primary",
  className = "",
  priority = false,
}: {
  item: Item;
  kind?: "Primary" | "Backdrop" | "Logo";
  className?: string;
  priority?: boolean;
}) {
  const session = useSession();
  const path = imagePath(item, kind);
  const [source, setSource] = useState<{ path: string; url: string }>();
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(priority);
  useEffect(() => {
    if (priority || !ref.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "300px" },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [priority]);
  useEffect(() => {
    if (!path || !visible) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    loadImage(path, session, controller.signal)
      .then((url) => {
        objectUrl = url;
        if (controller.signal.aborted) URL.revokeObjectURL(url);
        else setSource({ path, url });
      })
      .catch(() => {});
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path, visible, session]);
  const src = source?.path === path ? source.url : undefined;
  return (
    <span ref={ref} className={`art ${className}`} aria-hidden="true">
      {src ? (
        <img src={src} alt="" />
      ) : kind === "Logo" ? (
        <span className="logo-fallback">{item.Name}</span>
      ) : (
        <span className="art-fallback">
          {item.Type === "Person" ? (
            <span className="person-initial">{item.Name.slice(0, 1)}</span>
          ) : (
            <>
              <Clapperboard size={32} />
              <span>{item.SeriesName || item.Name}</span>
            </>
          )}
        </span>
      )}
    </span>
  );
}
function Brand() {
  return (
    <Link className="brand" to="/" aria-label="STELLAR 홈">
      <img
        src="/brand/stellar-logo.svg"
        className="brand-logo"
        alt=""
        width="195"
        height="43"
      />
    </Link>
  );
}
function RepositoryLink() {
  return (
    <a
      className="repository-link"
      href="https://github.com/Gayang2902/stellar"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="STELLAR 공식 GitHub 저장소: Gayang2902 / stellar"
    >
      <Github size={15} aria-hidden="true" />
      Gayang2902 / stellar
    </a>
  );
}
function ErrorNotice({
  children,
  retry,
}: {
  children: ReactNode;
  retry?: () => void;
}) {
  return (
    <div role="alert" className="notice">
      <p>{children}</p>
      {retry && (
        <button className="button subtle" onClick={retry}>
          다시 시도
        </button>
      )}
    </div>
  );
}
function Loading() {
  return (
    <div className="loading" role="status">
      <span />
      라이브러리를 불러오는 중
    </div>
  );
}
function Empty({ text = "아직 표시할 작품이 없습니다." }: { text?: string }) {
  return (
    <div className="empty">
      <Film size={30} />
      <p>{text}</p>
    </div>
  );
}
function Login({
  onLogin,
  expired,
}: {
  onLogin: (session: Session) => void;
  expired: boolean;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = event.currentTarget;
    const values = new FormData(form);
    try {
      const session = await login(
        String(values.get("username")),
        String(values.get("password")),
      );
      form.reset();
      onLogin(session);
    } catch (error) {
      setError(
        error instanceof ApiError && error.status === 401
          ? "사용자 이름 또는 비밀번호를 확인해 주세요."
          : "젤리핀에 연결할 수 없습니다. NAS 연결을 확인해 주세요.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login-page">
      <div className="login-grain" />
      <header>
        <Brand />
        <span className="connection">
          <span /> PRIVATE LIBRARY
        </span>
      </header>
      <main className="login-layout">
        <div className="login-intro">
          <span className="eyebrow">YOUR OWN LITTLE CINEMA</span>
          <h1>
            오늘 밤,
            <br />
            어떤 세계로
            <br />
            <em>떠나볼까요.</em>
          </h1>
          <p>
            좋아하는 이야기들이 모인 곳.
            <br />
            나만의 영화관에 오신 것을 환영합니다.
          </p>
          <span className="login-caption">
            <Sparkles size={16} /> A space for the stories you love
          </span>
        </div>
        <form className="login-panel" onSubmit={submit}>
          <span className="eyebrow">WELCOME BACK</span>
          <h2>나의 라이브러리로</h2>
          <p>기존 젤리핀 계정으로 로그인하세요.</p>
          {expired && (
            <p className="form-message" role="status">
              세션이 만료되었습니다. 다시 로그인해 주세요.
            </p>
          )}
          <label>
            사용자 이름
            <input
              name="username"
              autoComplete="username"
              required
              autoFocus
              placeholder="젤리핀 사용자 이름"
            />
          </label>
          <label>
            비밀번호
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              placeholder="젤리핀 비밀번호"
            />
          </label>
          {error && (
            <p role="alert" className="form-message">
              {error}
            </p>
          )}
          <button className="button primary login-submit" disabled={busy}>
            {busy ? "연결하는 중…" : "라이브러리 입장"}
            <ArrowRight size={18} />
          </button>
          <p className="login-note">
            비밀번호는 저장하지 않습니다.
            <br />
            로그인은 현재 탭에서 유지됩니다.
          </p>
        </form>
      </main>
      <footer>
        <span>CURATED BY YOU. POWERED BY JELLYFIN.</span>
        <RepositoryLink />
      </footer>
    </div>
  );
}
function Header({ onLogout }: { onLogout: () => void }) {
  const session = useSession();
  const { pathname } = useLocation();
  const navRef = useRef<HTMLElement>(null);
  const [highlight, setHighlight] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  useLayoutEffect(() => {
    const nav = navRef.current!;
    const measure = () => {
      const active = nav.querySelector<HTMLElement>('a[aria-current="page"]');
      if (!active) {
        setHighlight(null);
        return;
      }
      const bounds = active.getBoundingClientRect();
      const parent = nav.getBoundingClientRect();
      const next = {
        left: bounds.left - parent.left + nav.scrollLeft - nav.clientLeft,
        top: bounds.top - parent.top + nav.scrollTop - nav.clientTop,
        width: bounds.width,
        height: bounds.height,
      };
      setHighlight(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
    nav.querySelectorAll("a").forEach((link) => observer.observe(link));
    return () => observer.disconnect();
  }, [pathname]);
  return (
    <header className="site-header">
      <Brand />
      <nav ref={navRef} aria-label="주 메뉴">
        {highlight && (
          <span
            className="nav-highlight"
            aria-hidden="true"
            style={{
              width: highlight.width,
              height: highlight.height,
              transform: `translate3d(${highlight.left}px, ${highlight.top}px, 0)`,
            }}
          />
        )}
        <NavLink to="/" end>
          홈
        </NavLink>
        <NavLink to="/movies">영화</NavLink>
        <NavLink to="/series">시리즈</NavLink>
        <NavLink to="/collections">컬렉션</NavLink>
        <NavLink to="/favorites" aria-label="내가 찜한 작품">
          <span className="nav-label-full">내가 찜한 작품</span>
          <span className="nav-label-short" aria-hidden="true">
            찜한 작품
          </span>
        </NavLink>
      </nav>
      <div className="header-tools">
        <Link className="icon-button" to="/search" aria-label="검색">
          <Search size={21} />
        </Link>
        <span className="avatar" title={session.name}>
          {session.name.slice(0, 1).toUpperCase()}
        </span>
        <button
          className="icon-button"
          aria-label="로그아웃"
          onClick={onLogout}
        >
          <LogOut size={18} />
        </button>
      </div>
    </header>
  );
}
function Meta({ item }: { item: Item }) {
  const minutes = item.RunTimeTicks
    ? Math.round(item.RunTimeTicks / 600000000)
    : undefined;
  return (
    <div className="meta">
      {item.CommunityRating != null && (
        <span className="rating">
          <Star size={13} fill="currentColor" />
          {item.CommunityRating.toFixed(1)}
        </span>
      )}
      {item.ProductionYear && <span>{item.ProductionYear}</span>}
      <span>
        {item.Type === "Series"
          ? "시리즈"
          : item.Type === "Episode"
            ? episodeLabel(item)
            : item.Type === "BoxSet"
              ? "컬렉션"
              : "영화"}
      </span>
      {item.OfficialRating && (
        <span className="age-rating">{item.OfficialRating}</span>
      )}
      {minutes && item.Type !== "Series" && <span>{minutes}분</span>}
    </div>
  );
}
function WatchLink({
  item,
  resumable = false,
}: {
  item: Item;
  resumable?: boolean;
}) {
  const location = useLocation();
  const state = location.pathname.startsWith("/item/")
    ? { returnTo: location.pathname + location.search }
    : undefined;
  const resume = resumable || !!item.UserData?.PlaybackPositionTicks;
  return (
    <>
      <Link className="button primary" to={`/watch/${item.Id}`} state={state}>
        <Play size={17} fill="currentColor" />
        {resume ? "이어보기" : "재생"}
      </Link>
      {resume && (
        <Link
          className="button glass"
          to={`/watch/${item.Id}?start=0`}
          state={state}
        >
          <RotateCcw size={17} />
          처음부터 보기
        </Link>
      )}
    </>
  );
}

function Card({ item, wide = false }: { item: Item; wide?: boolean }) {
  return (
    <Link
      to={`/item/${item.Id}`}
      className={`media-card ${wide ? "wide" : ""}`}
    >
      <div className="card-visual">
        <Art
          item={item}
          kind={wide && imagePath(item, "Backdrop") ? "Backdrop" : "Primary"}
        />
        <span className="card-play">
          <Play size={21} fill="currentColor" />
        </span>
        {item.UserData?.Played && (
          <span className="watched" aria-label="시청 완료">
            <Check size={14} />
          </span>
        )}
        {item.CommunityRating != null && (
          <span className="card-rating">
            <Star size={10} fill="currentColor" />
            {item.CommunityRating.toFixed(1)}
          </span>
        )}
        {wide && item.UserData?.PlayedPercentage != null && (
          <span className="progress">
            <span
              style={{
                width: `${Math.min(100, Math.max(0, item.UserData.PlayedPercentage))}%`,
              }}
            />
          </span>
        )}
      </div>
      <h3>{item.SeriesName || item.Name}</h3>
      <p>
        {item.Type === "Episode"
          ? episodeLabel(item)
          : item.Type === "Season"
            ? item.Name
            : (item.ProductionYear ?? "연도 미상")}
        {item.Type === "Episode" && <span> · {item.Name}</span>}
      </p>
    </Link>
  );
}
function Shelf({
  title,
  subtitle,
  list,
  wide = false,
  link,
}: {
  title: string;
  subtitle?: string;
  list: Item[];
  wide?: boolean;
  link?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  if (!list.length) return null;
  return (
    <section className="shelf">
      <div className="section-heading">
        <div>
          {subtitle && <span className="eyebrow">{subtitle}</span>}
          <h2>{title}</h2>
        </div>
        <div className="shelf-actions">
          {link && (
            <Link className="text-link" to={link}>
              모두 보기 <ArrowRight size={15} />
            </Link>
          )}
          <button
            className="icon-button shelf-arrow"
            aria-label={`${title} 이전 작품`}
            onClick={() =>
              ref.current?.scrollBy({
                left: -ref.current.clientWidth * 0.8,
                behavior: "smooth",
              })
            }
          >
            <ChevronLeft size={20} />
          </button>
          <button
            className="icon-button shelf-arrow"
            aria-label={`${title} 다음 작품`}
            onClick={() =>
              ref.current?.scrollBy({
                left: ref.current.clientWidth * 0.8,
                behavior: "smooth",
              })
            }
          >
            <ChevronRight size={20} />
          </button>
        </div>
      </div>
      <div ref={ref} className={`shelf-track ${wide ? "wide-track" : ""}`}>
        {list.map((item) => (
          <Card key={item.Id} item={item} wide={wide} />
        ))}
      </div>
    </section>
  );
}
function HeroCarousel({ list }: { list: Item[] }) {
  const [current, setCurrent] = useState(0);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const [autoplay, setAutoplay] = useState(
    () => !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [hovered, setHovered] = useState(false);
  const [visible, setVisible] = useState(!document.hidden);
  const index = current % list.length;
  const hero = list[index];
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  useEffect(() => {
    if (!autoplay || hovered || !visible || list.length < 2) return;
    const timer = window.setTimeout(
      () => setCurrent((value) => (value + 1) % list.length),
      8000,
    );
    return () => window.clearTimeout(timer);
  }, [autoplay, hovered, visible, list.length, index]);
  return (
    <section
      className="hero hero-carousel"
      aria-label="추천 작품"
      aria-roledescription="carousel"
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setHovered(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") setHovered(false);
      }}
      onPointerDown={(event) => {
        if (
          event.pointerType === "touch" &&
          event.isPrimary &&
          !(event.target as Element).closest("a,button,input,select")
        )
          swipeStart.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerCancel={() => {
        swipeStart.current = null;
      }}
      onPointerUp={(event) => {
        const start = swipeStart.current;
        swipeStart.current = null;
        if (!start || event.pointerType !== "touch" || !event.isPrimary) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          setAutoplay(false);
          setCurrent(
            (value) => (value + (dx < 0 ? 1 : -1) + list.length) % list.length,
          );
        }
      }}
      onFocusCapture={(event) => {
        if ((event.target as HTMLElement).dataset.rotationControl !== "true")
          setAutoplay(false);
      }}
    >
      {list.map((item, slide) => (
        <Art
          key={item.Id}
          item={item}
          kind="Backdrop"
          className={`hero-art ${slide === index ? "is-active" : ""}`}
          priority={slide === 0}
        />
      ))}
      <div className="hero-shade" />
      <div className="hero-content" aria-live={autoplay ? "off" : "polite"}>
        <span className="eyebrow hero-kicker">
          <span /> FROM YOUR COLLECTION
        </span>
        <h1 className={hero.ImageTags?.Logo ? "has-logo" : ""}>
          {hero.ImageTags?.Logo ? (
            <>
              <span className="sr-only">{hero.Name}</span>
              <Art item={hero} kind="Logo" priority />
            </>
          ) : (
            hero.Name
          )}
        </h1>
        <Meta item={hero} />
        <p className="hero-overview">
          {hero.Overview || "당신의 라이브러리에서 만나는 또 하나의 이야기."}
        </p>
        <div className="hero-buttons">
          <WatchLink item={hero} />
          <Link className="button glass" to={`/item/${hero.Id}`}>
            작품 살펴보기 <ArrowRight size={16} />
          </Link>
        </div>
      </div>
      <a href="#library" className="hero-scroll">
        나의 라이브러리 <ArrowDown size={14} />
      </a>
      <span className="hero-caption">THE NEXT STORY IS YOURS.</span>
      {list.length > 1 && (
        <div className="hero-controls">
          <span className="hero-count" aria-hidden="true">
            {String(index + 1).padStart(2, "0")}
            <span> / {String(list.length).padStart(2, "0")}</span>
          </span>
          <button
            className="icon-button"
            aria-label="이전 추천 작품"
            onClick={() =>
              setCurrent((value) => (value - 1 + list.length) % list.length)
            }
          >
            <ChevronLeft size={18} />
          </button>
          <div className="hero-dots">
            {list.map((item, slide) => (
              <button
                key={item.Id}
                aria-label={`${slide + 1}번째 추천 작품: ${item.Name}`}
                aria-current={slide === index ? "true" : undefined}
                onClick={() => setCurrent(slide)}
              >
                <span />
              </button>
            ))}
          </div>
          <button
            className="icon-button"
            aria-label="다음 추천 작품"
            onClick={() => setCurrent((value) => (value + 1) % list.length)}
          >
            <ChevronRight size={18} />
          </button>
          <button
            className="icon-button"
            data-rotation-control="true"
            aria-label={autoplay ? "자동 전환 멈추기" : "자동 전환 시작"}
            onClick={() => setAutoplay((value) => !value)}
          >
            {autoplay ? <Pause size={15} /> : <Play size={15} />}
          </button>
        </div>
      )}
    </section>
  );
}
function Home() {
  const session = useSession();
  const resource = useResource(
    async (signal) => {
      const responses = await Promise.allSettled([
        request<{ Items: Item[] }>(
          "/UserItems/Resume",
          session,
          { userId: session.userId, limit: 12, fields, enableUserData: true },
          { signal },
        ),
        request<{ Items: Item[] }>(
          "/Shows/NextUp",
          session,
          { userId: session.userId, limit: 12, fields, enableUserData: true },
          { signal },
        ),
        items(
          session,
          {
            includeItemTypes: "Movie",
            sortBy: "DateCreated",
            sortOrder: "Descending",
            limit: 18,
          },
          signal,
        ),
        items(
          session,
          {
            includeItemTypes: "Series",
            sortBy: "DateCreated",
            sortOrder: "Descending",
            limit: 18,
          },
          signal,
        ),
        items(
          session,
          { includeItemTypes: "BoxSet", limit: 12, sortBy: "SortName" },
          signal,
        ),
        items(
          session,
          {
            sortBy: "Random",
            imageTypes: "Backdrop",
            enableImageTypes: "Primary,Backdrop,Logo",
            limit: 5,
          },
          signal,
        ),
      ]);
      if (responses.every((result) => result.status === "rejected"))
        throw (responses[0] as PromiseRejectedResult).reason;
      const lists = responses.map((result) =>
        result.status === "fulfilled" ? result.value.Items : [],
      );
      const candidates = [
        ...new Map(
          (lists[5].length ? lists[5] : [...lists[2], ...lists[3]]).map(
            (item) => [item.Id, item],
          ),
        ).values(),
      ];
      if (!lists[5].length) {
        for (let index = candidates.length - 1; index > 0; index--) {
          const other = Math.floor(Math.random() * (index + 1));
          [candidates[index], candidates[other]] = [
            candidates[other],
            candidates[index],
          ];
        }
      }
      return {
        lists,
        featured: candidates.slice(0, 5),
        partial: responses.some((result) => result.status === "rejected"),
      };
    },
    [session],
  );
  if (resource.error)
    return (
      <main className="page">
        <ErrorNotice retry={resource.retry}>{resource.error}</ErrorNotice>
      </main>
    );
  if (!resource.data)
    return (
      <main className="page">
        <Loading />
      </main>
    );
  const [resume, next, movies, series, collections] = resource.data.lists;
  const featured = resource.data.featured;
  return (
    <main>
      {featured.length ? (
        <HeroCarousel list={featured} />
      ) : (
        <div className="page">
          <h1>나의 라이브러리</h1>
          <Empty text="등록된 영화나 시리즈가 없습니다. 젤리핀에서 라이브러리를 확인해 주세요." />
        </div>
      )}
      <div id="library" className="library-content">
        {resource.data.partial && (
          <ErrorNotice retry={resource.retry}>
            일부 목록을 불러오지 못했습니다.
          </ErrorNotice>
        )}
        <Shelf
          title="계속되는 이야기"
          subtitle="CONTINUE WATCHING"
          list={resume}
          wide
        />
        <Shelf title="다음 에피소드" list={next} wide />
        <Shelf
          title="새로 만나는 영화"
          subtitle="MOVIE NIGHT"
          list={movies}
          link="/movies"
        />
        <Shelf
          title="한 편 더 보고 싶은 시리즈"
          subtitle="JUST ONE MORE EPISODE"
          list={series}
          link="/series"
        />
        <Shelf
          title="함께 보면 더 좋은 이야기"
          subtitle="COLLECTIONS"
          list={collections}
          link="/collections"
        />
      </div>
    </main>
  );
}
const browseConfig = {
  movies: {
    title: "오늘의 영화 한 편",
    eyebrow: "THE BIG SCREEN, YOUR SPACE",
    type: "Movie",
    description: "불을 낮추고, 새로운 이야기를 만나보세요.",
  },
  series: {
    title: "끝나지 않았으면 하는 이야기",
    eyebrow: "STORIES WORTH STAYING FOR",
    type: "Series",
    description: "다음 화가 기다려지는 순간들을 모았습니다.",
  },
  collections: {
    title: "하나의 세계, 여러 이야기",
    eyebrow: "EXPLORE THE COLLECTIONS",
    type: "BoxSet",
    description: "좋아하는 세계를 처음부터 천천히.",
  },
  favorites: {
    title: "다시 만나고 싶은 작품",
    eyebrow: "SAVED FOR A GOOD NIGHT",
    type: "Movie,Series,Season,Episode,BoxSet",
    description: "마음에 담아둔 이야기들이 기다리고 있어요.",
  },
};
function Browse({ mode }: { mode: keyof typeof browseConfig | "search" }) {
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") || "";
  const sort = params.get("sort") || "DateCreated";
  const [draft, setDraft] = useState(q);
  const page = Math.max(0, Number(params.get("page")) || 0);
  const config =
    mode === "search"
      ? {
          title: "어떤 이야기를 찾으세요?",
          eyebrow: "FIND YOUR NEXT STORY",
          description: "제목으로 나의 라이브러리를 검색하세요.",
          type: "Movie,Series,BoxSet",
        }
      : browseConfig[mode];
  useEffect(() => {
    setDraft(q);
  }, [q]);
  const resource = useResource(
    async (signal) => {
      if (mode === "search" && !q.trim())
        return { Items: [], TotalRecordCount: 0 };
      return items(
        session,
        {
          includeItemTypes: config.type,
          isFavorite: mode === "favorites" ? true : undefined,
          searchTerm: mode === "search" ? q : undefined,
          sortBy: sort,
          sortOrder: sort === "SortName" ? "Ascending" : "Descending",
          limit: 36,
          startIndex: page * 36,
        },
        signal,
      );
    },
    [session, mode, q, sort, page],
  );
  function update(values: Record<string, string>) {
    setParams((previous) => {
      for (const [key, value] of Object.entries(values)) {
        if (value) previous.set(key, value);
        else previous.delete(key);
      }
      return previous;
    });
  }
  return (
    <main className="page browse-page">
      <div className="page-intro">
        <span className="eyebrow">{config.eyebrow}</span>
        <h1>{config.title}</h1>
        <p>{config.description}</p>
      </div>
      {mode === "search" && (
        <form
          className="search-form"
          onSubmit={(event) => {
            event.preventDefault();
            update({ q: draft.trim(), page: "" });
          }}
        >
          <Search size={22} />
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="작품 제목을 입력하세요"
            aria-label="작품 검색"
            autoFocus
          />
          <button className="button primary" type="submit">
            검색
          </button>
        </form>
      )}
      <div className="browse-toolbar">
        <span>
          {resource.data
            ? `${resource.data.TotalRecordCount}개의 작품`
            : "라이브러리"}
        </span>
        <label>
          정렬
          <select
            value={sort}
            onChange={(event) => update({ sort: event.target.value, page: "" })}
          >
            <option value="DateCreated">최근 추가순</option>
            <option value="SortName">제목순</option>
            <option value="PremiereDate">최신 공개순</option>
            <option value="CommunityRating">평점순</option>
          </select>
        </label>
      </div>
      {resource.error ? (
        <ErrorNotice retry={resource.retry}>{resource.error}</ErrorNotice>
      ) : !resource.data ? (
        <Loading />
      ) : resource.data.Items.length ? (
        <>
          <div className="poster-grid">
            {resource.data.Items.map((item) => (
              <Card key={item.Id} item={item} />
            ))}
          </div>
          <div className="pagination">
            <button
              className="button subtle"
              disabled={page === 0}
              onClick={() => update({ page: String(page - 1) })}
            >
              <ChevronLeft size={16} />
              이전
            </button>
            <span>
              {page + 1} /{" "}
              {Math.max(1, Math.ceil(resource.data.TotalRecordCount / 36))}
            </span>
            <button
              className="button subtle"
              disabled={(page + 1) * 36 >= resource.data.TotalRecordCount}
              onClick={() => update({ page: String(page + 1) })}
            >
              다음
              <ChevronRight size={16} />
            </button>
          </div>
        </>
      ) : (
        <Empty
          text={
            mode === "search"
              ? q
                ? `‘${q}’ 검색 결과가 없습니다.`
                : "찾고 싶은 작품의 제목을 입력해 주세요."
              : mode === "favorites"
                ? "작품 상세 화면에서 하트를 눌러 담아보세요."
                : mode === "collections"
                  ? "아직 컬렉션이 없습니다. 젤리핀에서 작품을 컬렉션으로 묶으면 여기에 표시됩니다."
                  : undefined
          }
        />
      )}
    </main>
  );
}
function DetailInformation({
  item,
  episodes,
}: {
  item: Item;
  episodes?: Item[];
}) {
  const people = item.People || [];
  const languageNames: Record<string, string> = {
    ja: "일본어",
    jpn: "일본어",
    ko: "한국어",
    kor: "한국어",
    en: "영어",
    eng: "영어",
    zh: "중국어",
    zho: "중국어",
    fr: "프랑스어",
    de: "독일어",
  };
  const statusNames: Record<string, string> = {
    Ended: "방영 종료",
    Continuing: "방영 중",
    "Returning Series": "방영 중",
    Canceled: "제작 중단",
  };
  const seasonCount =
    episodes &&
    new Set(
      episodes
        .filter((episode) => (episode.ParentIndexNumber ?? 0) > 0)
        .map((episode) => episode.ParentIndexNumber),
    ).size;
  const credits = [
    {
      label: "상태",
      value: item.Status && (statusNames[item.Status] || item.Status),
    },
    {
      label: "언어",
      value:
        item.OriginalLanguage &&
        (languageNames[item.OriginalLanguage] || item.OriginalLanguage),
    },
    {
      label: item.Type === "Series" ? "첫 방영일" : "공개일",
      value: item.PremiereDate?.slice(0, 10),
    },
    { label: "종영일", value: item.EndDate?.slice(0, 10) },
    {
      label: "보유 시즌",
      value:
        item.Type === "Series" && seasonCount !== undefined
          ? String(seasonCount)
          : undefined,
    },
    {
      label: "보유 에피소드",
      value:
        item.Type === "Series" && episodes
          ? String(episodes.length)
          : undefined,
    },
    {
      label: "원제",
      value: item.OriginalTitle !== item.Name ? item.OriginalTitle : undefined,
    },
    {
      label: "감독",
      value: people
        .filter((person) => person.Type === "Director")
        .map((person) => person.Name)
        .join(", "),
    },
    {
      label: "각본",
      value: people
        .filter((person) => person.Type === "Writer")
        .map((person) => person.Name)
        .join(", "),
    },
    {
      label: "제작사",
      value: item.Studios?.map((studio) => studio.Name).join(", "),
    },
    { label: "제작 국가", value: item.ProductionLocations?.join(", ") },
  ].filter((credit) => credit.value);
  if (!credits.length) return null;
  return (
    <aside aria-labelledby="information-heading" className="detail-facts">
      <h2 id="information-heading" className="sr-only">
        작품 정보
      </h2>
      <dl>
        {credits.map((credit) => (
          <div key={credit.label}>
            <dt>{credit.label}</dt>
            <dd>{credit.value}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}
function DetailCast({ item }: { item: Item }) {
  const people = item.People?.filter((person) => person.Name) || [];
  const roles: Record<string, string> = {
    Actor: "출연",
    GuestStar: "특별 출연",
    Director: "감독",
    Writer: "각본",
    Producer: "제작",
    Composer: "음악",
    Creator: "기획",
    Narrator: "내레이션",
  };
  return (
    <section
      aria-labelledby="cast-heading"
      className="cast-section library-content"
    >
      <div className="section-heading">
        <h2 id="cast-heading">출연진 · 제작진</h2>
      </div>
      {people.length ? (
        <ul className="cast-list">
          {people.map((person) => (
            <li
              className="person-card"
              key={`${person.Id}-${person.Type}-${person.Role}`}
            >
              <div className="person-portrait">
                <Art
                  item={{
                    Id: person.Id,
                    Name: person.Name,
                    Type: "Person",
                    ImageTags: person.PrimaryImageTag
                      ? { Primary: person.PrimaryImageTag }
                      : undefined,
                  }}
                />
              </div>
              <h3>{person.Name}</h3>
              <p>{person.Role || roles[person.Type || ""] || "참여"}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="credits-empty">등록된 출연진 정보가 없습니다.</p>
      )}
    </section>
  );
}
function DetailOverview({ item }: { item: Item }) {
  const [expanded, setExpanded] = useState(false);
  const canExpand = (item.Overview?.length || 0) > 180;
  return (
    <div className="overview-section">
      <h2 className="sr-only">작품 소개</h2>
      {item.Taglines?.[0] && (
        <p className="detail-tagline">{item.Taglines[0]}</p>
      )}
      <p
        id="detail-overview"
        className={`detail-overview ${canExpand && !expanded ? "is-collapsed" : ""}`}
      >
        {item.Overview || "등록된 작품 소개가 없습니다."}
      </p>
      {canExpand && (
        <button
          className="overview-toggle"
          aria-expanded={expanded}
          aria-controls="detail-overview"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "접기" : "더 읽기"}
        </button>
      )}
    </div>
  );
}
function EpisodeTile({ episode }: { episode: Item }) {
  const location = useLocation();
  const minutes = episode.RunTimeTicks
    ? Math.round(episode.RunTimeTicks / 600000000)
    : undefined;
  return (
    <article className="episode-tile">
      <div className="episode-visual">
        <Link
          to={`/watch/${episode.Id}`}
          state={{ returnTo: location.pathname + location.search }}
          aria-label={`${episode.Name} 재생`}
          className="episode-thumbnail"
        >
          <Art item={episode} />
          <span className="episode-play">
            <Play size={24} fill="currentColor" />
          </span>
        </Link>
        <span className="episode-badge">E{episode.IndexNumber ?? "?"}</span>
        {minutes && <span className="episode-duration">{minutes}분</span>}
        {episode.UserData?.PlayedPercentage != null && (
          <span className="progress">
            <span
              style={{
                width: `${Math.max(0, Math.min(100, episode.UserData.PlayedPercentage))}%`,
              }}
            />
          </span>
        )}
      </div>
      <Link to={`/item/${episode.Id}`}>
        <h3>{episode.Name}</h3>
      </Link>
      <p className="episode-synopsis">
        {episode.Overview || episodeLabel(episode)}
      </p>
    </article>
  );
}
function EpisodeBrowser({ episodes }: { episodes: Item[] }) {
  const seasons = [
    ...new Set(episodes.map((episode) => episode.ParentIndexNumber ?? 0)),
  ].sort((a, b) => a - b);
  const [season, setSeason] = useState(
    seasons.find((number) => number > 0) ?? seasons[0],
  );
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState("oldest");
  const filtered = episodes
    .filter(
      (episode) =>
        (episode.ParentIndexNumber ?? 0) === season &&
        `${episode.IndexNumber} ${episode.Name}`
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase()),
    )
    .sort(
      (a, b) =>
        ((a.IndexNumber ?? 0) - (b.IndexNumber ?? 0)) *
        (order === "oldest" ? 1 : -1),
    );
  return (
    <section aria-label="에피소드" className="episode-browser">
      <div className="episode-toolbar">
        <div className="season-control">
          <h2>에피소드</h2>
          <select
            aria-label="시즌 선택"
            value={season}
            onChange={(event) => {
              setSeason(Number(event.target.value));
              setQuery("");
            }}
          >
            {seasons.map((number) => (
              <option key={number} value={number}>
                {number === 0 ? "스페셜" : `시즌 ${number}`}
              </option>
            ))}
          </select>
        </div>
        <div className="episode-filters">
          <label className="episode-search">
            <Search size={16} />
            <input
              aria-label="에피소드 검색"
              placeholder="에피소드 검색"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <select
            aria-label="에피소드 정렬"
            value={order}
            onChange={(event) => setOrder(event.target.value)}
          >
            <option value="oldest">오래된 순</option>
            <option value="newest">최신 순</option>
          </select>
          <span className="muted">{filtered.length}개</span>
        </div>
      </div>
      {filtered.length ? (
        <div className="episode-grid">
          {filtered.map((episode) => (
            <EpisodeTile key={episode.Id} episode={episode} />
          ))}
        </div>
      ) : (
        <Empty text="검색한 에피소드가 없습니다." />
      )}
    </section>
  );
}
function SimilarTitles({ item }: { item: Item }) {
  const session = useSession();
  const resource = useResource(
    async (signal) => {
      const result = await request<{ Items: Item[] }>(
        `/Items/${item.Id}/Similar`,
        session,
        { userId: session.userId, limit: 12, fields },
        { signal },
      );
      return result.Items.filter((similar) => similar.Id !== item.Id);
    },
    [session, item.Id],
  );
  if (resource.error)
    return (
      <div className="library-content">
        <ErrorNotice retry={resource.retry}>
          비슷한 작품을 불러오지 못했습니다.
        </ErrorNotice>
      </div>
    );
  if (!resource.data?.length) return null;
  return (
    <div className="library-content">
      <Shelf title="비슷한 작품" list={resource.data} wide />
    </div>
  );
}
function Detail() {
  const { id } = useParams();
  const session = useSession();
  const navigate = useNavigate();
  const [favorite, setFavorite] = useState<boolean>();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const resource = useResource(
    (signal) =>
      request<Item>(
        `/Items/${encodeURIComponent(id!)}`,
        session,
        { userId: session.userId },
        { signal },
      ),
    [session, id],
  );
  const children = useResource(
    async (signal) => {
      if (!resource.data) return [];
      if (resource.data.Type === "Series")
        return (
          await request<{ Items: Item[] }>(
            `/Shows/${id}/Episodes`,
            session,
            { userId: session.userId, fields, enableUserData: true },
            { signal },
          )
        ).Items;
      if (resource.data.Type === "BoxSet")
        return (
          await items(
            session,
            {
              parentId: id,
              recursive: false,
              includeItemTypes: "Movie,Series",
              sortBy: "PremiereDate,SortName",
              sortOrder: "Ascending",
            },
            signal,
          )
        ).Items;
      return [];
    },
    [session, id, resource.data],
  );
  useEffect(() => {
    setFavorite(undefined);
    setSaveError("");
  }, [id]);
  if (resource.error)
    return (
      <main className="page">
        <Link className="back-link" to="/">
          <ArrowLeft size={16} />
          홈으로
        </Link>
        <ErrorNotice retry={resource.retry}>{resource.error}</ErrorNotice>
      </main>
    );
  if (!resource.data)
    return (
      <main className="page">
        <Loading />
      </main>
    );
  const item = resource.data;
  const isFavorite = favorite ?? item.UserData?.IsFavorite ?? false;
  async function toggleFavorite() {
    setSaving(true);
    setSaveError("");
    try {
      await request(
        `/UserFavoriteItems/${item.Id}`,
        session,
        { userId: session.userId },
        { method: isFavorite ? "DELETE" : "POST" },
      );
      setFavorite(!isFavorite);
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : "찜 목록을 변경하지 못했습니다.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <main className="detail-page">
      <Art item={item} kind="Backdrop" className="detail-backdrop" priority />
      <div className="detail-backdrop-shade" />
      <section className="detail-hero">
        <button
          className="back-link"
          onClick={() =>
            window.history.state?.idx > 0 ? navigate(-1) : navigate("/")
          }
        >
          <ArrowLeft size={16} />
          돌아가기
        </button>
        <div className="detail-layout">
          <div className="detail-info">
            <h1 className={item.ImageTags?.Logo ? "has-logo" : ""}>
              {item.ImageTags?.Logo ? (
                <>
                  <span className="sr-only">{item.Name}</span>
                  <Art item={item} kind="Logo" priority />
                </>
              ) : (
                item.Name
              )}
            </h1>
            {item.Genres?.length ? (
              <div className="genres">
                {item.Genres.map((genre) => (
                  <span key={genre}>{genre}</span>
                ))}
              </div>
            ) : null}
            <div className="hero-buttons">
              {item.Type !== "BoxSet" && (
                <WatchLink
                  item={item}
                  resumable={
                    item.Type === "Series" &&
                    children.data?.some(
                      (episode) => !!episode.UserData?.PlaybackPositionTicks,
                    )
                  }
                />
              )}
              <button
                className="button glass"
                onClick={toggleFavorite}
                disabled={saving}
                aria-pressed={isFavorite}
              >
                <Heart size={18} fill={isFavorite ? "currentColor" : "none"} />
                {isFavorite ? "찜한 작품" : "내 목록에 담기"}
              </button>
            </div>
            <Meta item={item} />
            <DetailOverview key={item.Id} item={item} />
            {saveError && (
              <p role="alert" className="form-message">
                {saveError}
              </p>
            )}
          </div>
          <DetailInformation
            item={item}
            episodes={item.Type === "Series" ? children.data : undefined}
          />
        </div>
      </section>
      {(item.Type === "Series" || item.Type === "BoxSet") && (
        <div className="detail-children library-content">
          {children.error ? (
            <ErrorNotice retry={children.retry}>{children.error}</ErrorNotice>
          ) : !children.data ? (
            <Loading />
          ) : !children.data.length ? (
            <Empty text="등록된 작품이 없습니다." />
          ) : item.Type === "BoxSet" ? (
            <section>
              <div className="section-heading">
                <div>
                  <span className="eyebrow">WATCH IN ORDER</span>
                  <h2>이야기가 이어지는 순서</h2>
                </div>
                <span className="muted">
                  공개일순 · {children.data.length}개 작품
                </span>
              </div>
              <div className="collection-grid">
                {children.data.map((child, index) => (
                  <div key={child.Id} className="collection-entry">
                    <span className="collection-number">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <Card item={child} />
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <EpisodeBrowser key={item.Id} episodes={children.data} />
          )}
        </div>
      )}
      <DetailCast item={item} />
      {(item.Type === "Movie" || item.Type === "Series") && (
        <SimilarTitles item={item} />
      )}
    </main>
  );
}
function PlaybackPage() {
  const { id } = useParams();
  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const startFromBeginning = params.get("start") === "0";
  const resource = useResource(
    async (signal) => {
      const item = await request<Item>(
        `/Items/${encodeURIComponent(id!)}`,
        session,
        { userId: session.userId },
        { signal },
      );
      if (item.Type !== "Series") return item;
      if (!startFromBeginning) {
        const resume = await request<{ Items: Item[] }>(
          "/UserItems/Resume",
          session,
          { userId: session.userId, parentId: item.Id, limit: 1, fields },
          { signal },
        );
        if (resume.Items.length) return resume.Items[0];
        const next = await request<{ Items: Item[] }>(
          "/Shows/NextUp",
          session,
          { userId: session.userId, seriesId: item.Id, limit: 1, fields },
          { signal },
        );
        if (next.Items.length) return next.Items[0];
      }
      const episodes = await request<{ Items: Item[] }>(
        `/Shows/${item.Id}/Episodes`,
        session,
        { userId: session.userId, fields },
        { signal },
      );
      const first =
        episodes.Items.filter(
          (episode) => (episode.ParentIndexNumber ?? 0) > 0,
        ).sort(
          (a, b) =>
            (a.ParentIndexNumber ?? 0) - (b.ParentIndexNumber ?? 0) ||
            (a.IndexNumber ?? 0) - (b.IndexNumber ?? 0),
        )[0] || episodes.Items[0];
      if (!first) throw new Error("재생할 에피소드가 없습니다.");
      return first;
    },
    [session, id, startFromBeginning],
  );
  const returnTo =
    location.state?.returnTo ||
    `/item/${resource.data?.Type === "Episode" && resource.data.SeriesId ? resource.data.SeriesId : id}`;
  function close() {
    if (location.state?.returnTo && window.history.state?.idx > 0) navigate(-1);
    else navigate(returnTo, { replace: true });
  }
  if (resource.error)
    return (
      <main className="page">
        <button onClick={close} className="back-link">
          <ArrowLeft size={16} />
          작품으로 돌아가기
        </button>
        <ErrorNotice retry={resource.retry}>{resource.error}</ErrorNotice>
      </main>
    );
  if (!resource.data) return <Loading />;
  return (
    <Suspense fallback={<Loading />}>
      <Player
        key={`${resource.data.Id}:${startFromBeginning}`}
        item={resource.data}
        session={session}
        startFromBeginning={startFromBeginning}
        onClose={close}
      />
    </Suspense>
  );
}
export default function App() {
  const [session, setSession] = useState<Session | null>(readSession);
  const [expired, setExpired] = useState(false);
  const watching = useLocation().pathname.startsWith("/watch/");
  useEffect(() => {
    function expire() {
      saveSession(null);
      setSession(null);
      setExpired(true);
    }
    window.addEventListener("cinema:unauthorized", expire);
    return () => window.removeEventListener("cinema:unauthorized", expire);
  }, []);
  async function logout() {
    try {
      await request("/Sessions/Logout", session, {}, { method: "POST" });
    } catch {
      /* Clear the local session even if the NAS is offline. */
    }
    saveSession(null);
    setSession(null);
    setExpired(false);
  }
  if (!session)
    return (
      <Login
        expired={expired}
        onLogin={(value) => {
          saveSession(value);
          setSession(value);
          setExpired(false);
        }}
      />
    );
  return (
    <SessionContext.Provider value={session}>
      {!watching && <Header onLogout={logout} />}
      <Routes>
        <Route path="/" element={<Home />} />
        {(
          ["movies", "series", "collections", "favorites", "search"] as const
        ).map((mode) => (
          <Route
            key={mode}
            path={`/${mode}`}
            element={<Browse key={mode} mode={mode} />}
          />
        ))}
        <Route path="/item/:id" element={<Detail />} />
        <Route path="/watch/:id" element={<PlaybackPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {!watching && (
        <footer className="site-footer">
          <Brand />
          <span>좋은 이야기는, 언제나 가까이에.</span>
          <RepositoryLink />
        </footer>
      )}
      <ScrollToTop />
    </SessionContext.Provider>
  );
}
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}
