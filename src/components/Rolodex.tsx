import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';

export interface RolodexCard {
  slug: string;
  name: string;
  subtitle: string; // "Role, Affiliation"
  initials: string;
  topics: string[]; // display titles
  workingOn?: { summary: string; asOf: string };
  bio: string;
  photo?: { src: string; srcSet: string };
}

interface Props {
  cards: RolodexCard[];
  /** id of the static grid this island replaces while the Rolodex view is active. */
  gridId: string;
}

const VIEW_KEY = 'people-view';
const ANGLE = 8; // degrees between neighbouring cards
const RADIUS = 320; // px from the card face to the rolodex spindle
const VISIBLE_BEHIND = 3;
const DRAG_PX_PER_CARD = 110;
const WHEEL_THRESHOLD = 60;

function readView(): 'rolodex' | 'grid' {
  try {
    return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'rolodex';
  } catch {
    return 'rolodex';
  }
}

function saveView(view: 'rolodex' | 'grid') {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    /* storage unavailable; the choice just isn't remembered */
  }
}

function usePrefersReducedMotion(): boolean {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

export default function Rolodex({ cards, gridId }: Props) {
  const reducedMotion = usePrefersReducedMotion();
  const [view, setView] = useState<'rolodex' | 'grid'>(readView);
  const [visibleSlugs, setVisibleSlugs] = useState<string[] | null>(
    () => (window as { __peopleFilter?: string[] }).__peopleFilter ?? null,
  );
  const [index, setIndex] = useState(0);
  const [drag, setDrag] = useState(0); // fractional card offset while dragging
  const dragging = useRef<{ startY: number; startX: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const wheelAccum = useRef(0);
  const stageRef = useRef<HTMLDivElement>(null);

  const active = !reducedMotion && view === 'rolodex';
  const shown = visibleSlugs ? cards.filter((c) => visibleSlugs.includes(c.slug)) : cards;
  const count = shown.length;
  const current = Math.min(index, Math.max(count - 1, 0));

  // Mounted: drop the pre-paint placeholder set by the page (see people/index.astro).
  useEffect(() => {
    document.documentElement.classList.remove('rolodex-pending');
  }, []);

  // Show or hide the static grid this island replaces.
  useEffect(() => {
    const grid = document.getElementById(gridId);
    if (grid) grid.hidden = active;
    return () => {
      if (grid) grid.hidden = false;
    };
  }, [active, gridId]);

  // Stay in sync with the page's search and topic filters.
  useEffect(() => {
    const onFilter = (e: Event) => {
      setVisibleSlugs((e as CustomEvent<string[]>).detail);
      setIndex(0);
    };
    window.addEventListener('people:filter', onFilter);
    return () => window.removeEventListener('people:filter', onFilter);
  }, []);

  const go = useCallback(
    (next: number) => setIndex(() => Math.max(0, Math.min(count - 1, next))),
    [count],
  );

  // Wheel needs a non-passive listener so we can stop the page from scrolling.
  useEffect(() => {
    const el = stageRef.current;
    if (!el || !active) return;
    const onWheel = (e: WheelEvent) => {
      const delta = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      const atStart = current === 0 && delta < 0;
      const atEnd = current === count - 1 && delta > 0;
      if (atStart || atEnd) return; // let the page scroll past the ends
      e.preventDefault();
      wheelAccum.current += delta;
      if (Math.abs(wheelAccum.current) >= WHEEL_THRESHOLD) {
        go(current + Math.sign(wheelAccum.current));
        wheelAccum.current = 0;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [active, current, count, go]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const keys: Record<string, number> = {
      ArrowDown: current + 1,
      ArrowRight: current + 1,
      PageDown: current + 3,
      ArrowUp: current - 1,
      ArrowLeft: current - 1,
      PageUp: current - 3,
      Home: 0,
      End: count - 1,
    };
    if (e.key in keys) {
      e.preventDefault();
      go(keys[e.key]);
    }
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragging.current = { startY: e.clientY, startX: e.clientX, moved: false };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = dragging.current;
    if (!d) return;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.abs(dy) < 6) return;
    if (!d.moved) {
      d.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    setDrag(-dy / DRAG_PX_PER_CARD);
  };
  const endDrag = () => {
    const d = dragging.current;
    dragging.current = null;
    if (d?.moved) {
      go(Math.round(current + drag));
      suppressClick.current = true; // the click event fires right after pointerup
      setTimeout(() => (suppressClick.current = false), 0);
    }
    setDrag(0);
  };
  // Swallow the click that ends a drag so it doesn't follow a link.
  const onClickCapture = (e: MouseEvent) => {
    if (suppressClick.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const switchView = (v: 'rolodex' | 'grid') => {
    setView(v);
    saveView(v);
  };

  if (reducedMotion) return null; // the static grid stays visible

  const currentCard = shown[current];

  return (
    <div className="mb-8">
      <div className="mb-4 flex items-center justify-end gap-1 text-sm" role="group" aria-label="View">
        {(['rolodex', 'grid'] as const).map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            onClick={() => switchView(v)}
            className={`rounded-md border px-3 py-1.5 capitalize ${
              view === v ? 'border-accent bg-green-50 font-medium text-accent-strong' : 'border-line bg-white hover:border-accent'
            }`}
          >
            {v}
          </button>
        ))}
      </div>

      {active && count === 0 && <p className="py-12 text-center text-muted">No people match these filters.</p>}

      {active && count > 0 && (
        <div className="flex flex-col items-center gap-4">
          <div
            ref={stageRef}
            tabIndex={0}
            role="group"
            aria-roledescription="rolodex"
            aria-label={`People, card ${current + 1} of ${count}. Use the arrow keys to flip.`}
            onKeyDown={onKeyDown}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onClickCapture={onClickCapture}
            className="relative h-[30rem] w-full max-w-md overflow-hidden touch-none select-none rounded-xl outline-offset-4 [perspective:1400px]"
          >
            {shown.map((card, i) => {
              const delta = i - current - drag;
              if (delta < -1.5 || delta > VISIBLE_BEHIND) return null;
              const isCurrent = i === current;
              // Cards behind stay opaque (shaded, not see-through) so text never ghosts through;
              // the outgoing card flips toward the viewer on top and fades out.
              const opacity = delta < 0 ? Math.max(0, 1 + delta * 2.2) : delta > VISIBLE_BEHIND - 0.5 ? 0 : 1;
              const shade = delta > 0 ? 1 - Math.min(delta, 3) * 0.05 : 1;
              return (
                <article
                  key={card.slug}
                  inert={!isCurrent}
                  aria-hidden={!isCurrent}
                  onClick={() => !isCurrent && go(i)}
                  style={{
                    transform: `translateZ(${-RADIUS}px) rotateX(${(delta < 0 ? 6 : 1) * delta * ANGLE}deg) translateZ(${RADIUS}px)`,
                    opacity,
                    zIndex: delta < 0 ? 200 : 100 - Math.round(delta * 10),
                    filter: shade < 1 ? `brightness(${shade})` : undefined,
                    transition: drag !== 0 ? 'none' : 'transform 450ms cubic-bezier(.2,.7,.2,1), opacity 450ms, filter 450ms',
                  }}
                  className="absolute inset-x-0 top-36 mx-auto flex h-80 w-[min(100%,24rem)] origin-center flex-col rounded-xl border border-line bg-white p-6 shadow-lg [backface-visibility:hidden]"
                >
                  {/* Rolodex card notch */}
                  <div aria-hidden="true" className="absolute -bottom-3 left-1/2 h-6 w-16 -translate-x-1/2 rounded-b-full border border-t-0 border-line bg-paper" />
                  <div className="flex items-center gap-4">
                    {card.photo ? (
                      <img
                        src={card.photo.src}
                        srcSet={card.photo.srcSet}
                        alt=""
                        width={80}
                        height={80}
                        draggable={false}
                        className="size-20 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <div aria-hidden="true" className="flex size-20 shrink-0 items-center justify-center rounded-full bg-stone-200 font-serif text-2xl text-stone-600">
                        {card.initials}
                      </div>
                    )}
                    <div className="min-w-0">
                      <h2 className="font-serif text-2xl font-semibold leading-tight text-ink">{card.name}</h2>
                      <p className="mt-1 text-sm text-muted">{card.subtitle}</p>
                    </div>
                  </div>
                  {card.workingOn ? (
                    <p className="mt-5 line-clamp-3 text-sm">
                      <span className="font-medium">Working on:</span> {card.workingOn.summary}{' '}
                      <span className="text-muted">({card.workingOn.asOf})</span>
                    </p>
                  ) : (
                    <p className="mt-5 line-clamp-3 text-sm text-muted">{card.bio}</p>
                  )}
                  {card.topics.length > 0 && (
                    <ul className="mt-4 flex flex-wrap gap-1.5 text-xs" aria-label="Topics">
                      {card.topics.map((t) => (
                        <li key={t} className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-700">
                          {t}
                        </li>
                      ))}
                    </ul>
                  )}
                  <a
                    href={`/people/${card.slug}/`}
                    draggable={false}
                    className="mt-auto self-start font-medium text-accent-strong underline"
                  >
                    View profile<span className="sr-only"> of {card.name}</span> →
                  </a>
                </article>
              );
            })}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => go(current - 1)}
              disabled={current === 0}
              className="rounded-full border border-line bg-white px-4 py-2 hover:border-accent disabled:opacity-40"
            >
              <span aria-hidden="true">↑ </span>Previous<span className="sr-only"> person</span>
            </button>
            <span data-rolodex-counter className="min-w-16 text-center text-sm text-muted tabular-nums">
              {current + 1} / {count}
            </span>
            <button
              type="button"
              onClick={() => go(current + 1)}
              disabled={current === count - 1}
              className="rounded-full border border-line bg-white px-4 py-2 hover:border-accent disabled:opacity-40"
            >
              Next<span className="sr-only"> person</span>
              <span aria-hidden="true"> ↓</span>
            </button>
          </div>
          <p className="sr-only" aria-live="polite">
            {currentCard ? `${currentCard.name}, ${currentCard.subtitle}` : ''}
          </p>
          <p className="text-xs text-muted">Scroll, drag, or use the arrow keys to flip through cards.</p>
        </div>
      )}
    </div>
  );
}
