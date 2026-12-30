import { Check } from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Silver } from './icons.tsx';
import { itemCentre, keepSelected, type Layout, layoutFor } from './layout.ts';
import { calm } from './settings.ts';
import { play } from './sound.ts';
import type { Category, CategoryId, MenuItem } from './types.ts';

interface Props {
  categories: Category[];
  category: CategoryId;
  selected: Partial<Record<CategoryId, string>>;
  /** Listens to keys, and holds the focus. */
  active: boolean;
  /** A new value makes the menu slide in from the side. */
  entrance: number;
  onCategory: (id: CategoryId) => void;
  onSelect: (category: CategoryId, item: string) => void;
}

interface Drag {
  pointer: number;
  x: number;
  y: number;
  at: number;
  /** Where the menu was when the finger came down. */
  across: number;
  down: number;
  axis: 'x' | 'y' | null;
}

const clamp = (low: number, value: number, high: number) => Math.max(low, Math.min(value, high));
/** How far the ends give way under a finger. */
const GIVE = 0.35;
/** Speed at which the menu approaches its place, so that a step takes about 0.2 seconds. */
const SPEED = 16;

/**
 * The cross: categories slide sideways, and their items slide up and down.
 *
 * React decides what is in it. Where everything is changes on every frame, so
 * that is written to the elements directly.
 */
export function Cross(props: Props) {
  const { categories, category, selected, active, entrance, onCategory, onSelect } = props;
  const root = useRef<HTMLElement>(null);
  const [layout, setLayout] = useState<Layout>(() => layoutFor(innerWidth, innerHeight));
  /** The last known place of each selection, for when its item disappears. */
  const places = useRef<Partial<Record<CategoryId, number>>>({});

  const current = Math.max(
    0,
    categories.findIndex(({ id }) => id === category),
  );
  const indices = categories.map(({ id, items }) =>
    keepSelected(
      items.map((item) => item.id),
      selected[id],
      places.current[id] ?? 0,
    ),
  );
  /** Only items near the selected one are drawn. */
  const reach = Math.ceil(layout.height / layout.row) + 3;

  const now = useRef({ across: current, down: {} as Partial<Record<CategoryId, number>> });
  const drag = useRef<Drag | null>(null);
  const dragged = useRef(false);
  const wantsFocus = useRef(false);
  const givingFocus = useRef(false);
  const latest = useRef({ categories, current, indices, layout, active, reach });

  const put = useCallback(() => {
    const element = root.current;
    if (!element) return;
    const { categories, layout } = latest.current;
    const { across, down } = now.current;
    const bars = element.querySelectorAll<HTMLElement>(':scope > .category');
    const lanes = element.querySelectorAll<HTMLElement>(':scope > .lane');
    for (const [index, { id, detailed }] of categories.entries()) {
      const bar = bars[index];
      const lane = lanes[index];
      if (!bar || !lane) continue;
      const side = index - across;
      const near = Math.max(0, 1 - Math.abs(side));
      const x = layout.x + side * layout.pitch;
      bar.style.transform = `translate(${x}px, ${layout.y}px) scale(${0.66 + 0.34 * near})`;
      bar.style.opacity = `${0.6 + 0.4 * near}`;
      const name = bar.querySelector<HTMLElement>('.category-name');
      if (name) name.style.opacity = `${near}`;

      const shown = Math.max(0, 1 - Math.abs(side) * 2.2);
      lane.style.display = shown > 0 ? '' : 'none';
      lane.style.opacity = `${shown}`;
      lane.style.transform = `translateX(${side * layout.pitch}px)`;
      if (shown === 0) continue;
      for (const item of lane.children as HTMLCollectionOf<HTMLElement>) {
        place(item, Number(item.dataset.index) - (down[id] ?? 0), layout, detailed === true);
      }
    }
  }, []);

  const focusSelected = useCallback(() => {
    const { active, categories, current, indices } = latest.current;
    const id = categories[current]?.id;
    const button = root.current?.querySelector<HTMLElement>(
      `[data-lane="${id}"] > [data-index="${indices[current]}"] > button`,
    );
    if (!active || !button) return;
    givingFocus.current = true;
    button.focus({ preventScroll: true });
    givingFocus.current = false;
    // Fails while the item is still hidden, and is tried again after the slide.
    if (document.activeElement === button) wantsFocus.current = false;
  }, []);

  const frame = useRef(0);
  const previous = useRef(0);
  const move = useCallback(() => {
    const step = (time: number) => {
      frame.current = 0;
      const elapsed = Math.min(0.05, (time - previous.current) / 1000) || 0.016;
      previous.current = time;
      const { categories, current, indices, reach } = latest.current;
      const share = calm.matches ? 1 : 1 - Math.exp(-elapsed * SPEED);
      let busy = false;
      const approach = (from: number, to: number) => {
        const next = from + (to - from) * share;
        if (Math.abs(to - next) < 0.002) return to;
        busy = true;
        return next;
      };
      if (!drag.current?.axis) {
        now.current.across = approach(now.current.across, current);
        for (const [index, { id }] of categories.entries()) {
          const to = indices[index] ?? 0;
          // Items further away are not drawn, so a long way starts nearer.
          const from = clamp(to - reach + 3, now.current.down[id] ?? to, to + reach - 3);
          now.current.down[id] = approach(from, to);
        }
      }
      put();
      if (busy) move();
      if (wantsFocus.current) focusSelected();
    };
    frame.current ||= requestAnimationFrame((time) => {
      if (time - previous.current > 100) previous.current = time - 16;
      step(time);
    });
  }, [put, focusSelected]);

  useLayoutEffect(() => {
    latest.current = { categories, current, indices, layout, active, reach };
    for (const [index, { id }] of categories.entries()) places.current[id] = indices[index] ?? 0;
    put();
    move();
  });

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setLayout(layoutFor(element.clientWidth, element.clientHeight)),
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, []);

  useEffect(() => {
    if (entrance > 0 && !calm.matches) now.current.across = latest.current.current - 0.8;
    move();
  }, [entrance, move]);

  useEffect(() => {
    if (!active) return;
    wantsFocus.current = true;
    move();
  }, [active, move]);

  // Something else can become selected by itself. Enter must not open the item before.
  const selectedItem = categories[current]?.items[indices[current] ?? 0]?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the selection changes
  useEffect(() => {
    if (!root.current?.querySelector('.item > button:focus')) return;
    wantsFocus.current = true;
    move();
  }, [selectedItem, move]);

  const go = useCallback(
    (to: { category: number } | { item: number }, focus: boolean) => {
      const { categories, current, indices } = latest.current;
      if ('category' in to) {
        const next = categories[clamp(0, to.category, categories.length - 1)];
        if (next && next !== categories[current]) {
          play('slide');
          onCategory(next.id);
        }
      } else {
        const { id, items } = categories[current] as Category;
        const next = items[clamp(0, to.item, items.length - 1)];
        if (next && next !== items[indices[current] ?? 0]) {
          play('tick');
          onSelect(id, next.id);
        }
      }
      if (focus) wantsFocus.current = true;
      move();
    },
    [move, onCategory, onSelect],
  );

  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const { current, indices, categories } = latest.current;
      const at = indices[current] ?? 0;
      if (event.key === 'ArrowLeft') go({ category: current - 1 }, true);
      else if (event.key === 'ArrowRight') go({ category: current + 1 }, true);
      else if (event.key === 'ArrowUp') go({ item: at - 1 }, true);
      else if (event.key === 'ArrowDown') go({ item: at + 1 }, true);
      else if (event.key === 'Home') go({ item: 0 }, true);
      else if (event.key === 'End') go({ item: Number.MAX_SAFE_INTEGER }, true);
      // The focus follows the selection a moment later, so the focused item can be the one before.
      else if (event.key === 'Enter' && document.activeElement?.matches('body, .item > button')) {
        if (!event.repeat) categories[current]?.items[at]?.onOpen();
      } else return;
      event.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [active, go]);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let sum = 0;
    let last = 0;
    const onWheel = (event: WheelEvent) => {
      // Ctrl and the wheel is how people zoom.
      if (event.ctrlKey) return;
      event.preventDefault();
      const sideways = Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey;
      const delta = sideways ? event.deltaX || event.deltaY : event.deltaY;
      if (event.timeStamp - last > 250) sum = 0;
      last = event.timeStamp;
      sum += delta * (event.deltaMode ? 30 : 1);
      if (Math.abs(sum) < 60) return;
      const by = Math.sign(sum);
      sum = 0;
      const { current, indices } = latest.current;
      go(sideways ? { category: current + by } : { item: (indices[current] ?? 0) + by }, false);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [go]);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const here = () => {
      const { categories, current } = latest.current;
      return categories[current] as Category;
    };
    const onDown = (event: PointerEvent) => {
      if (event.button || drag.current) return;
      dragged.current = false;
      drag.current = {
        pointer: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        at: event.timeStamp,
        across: now.current.across,
        down: now.current.down[here().id] ?? 0,
        axis: null,
      };
    };
    const onMove = (event: PointerEvent) => {
      const start = drag.current;
      if (start?.pointer !== event.pointerId) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (!start.axis) {
        if (Math.hypot(dx, dy) < 9) return;
        start.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        dragged.current = true;
      }
      const { layout, categories } = latest.current;
      if (start.axis === 'x') {
        const across = start.across - dx / Math.max(layout.pitch, 90);
        now.current.across = clamp(-GIVE, across, categories.length - 1 + GIVE);
      } else {
        const { id, items } = here();
        const down = start.down - dy / layout.row;
        now.current.down[id] = clamp(-GIVE, down, Math.max(0, items.length - 1) + GIVE);
      }
      put();
    };
    const onUp = (event: PointerEvent) => {
      const start = drag.current;
      if (start?.pointer !== event.pointerId) return;
      drag.current = null;
      if (start.axis) {
        const { current, indices } = latest.current;
        const quick = event.timeStamp - start.at < 260;
        if (start.axis === 'x') {
          const dx = event.clientX - start.x;
          let next = Math.round(now.current.across);
          if (quick && next === current && Math.abs(dx) > 24) next -= Math.sign(dx);
          go({ category: next }, true);
        } else {
          const dy = event.clientY - start.y;
          const at = indices[current] ?? 0;
          let next = Math.round(now.current.down[here().id] ?? 0);
          // A flick goes on for a while, in a long list.
          if (quick) next -= Math.trunc((dy / Math.max(1, event.timeStamp - start.at)) * 2);
          if (quick && next === at && Math.abs(dy) > 18) next -= Math.sign(dy);
          go({ item: next }, true);
        }
        // The click that ends a swipe comes right after this.
        setTimeout(() => {
          dragged.current = false;
        });
      }
      move();
    };
    element.addEventListener('pointerdown', onDown);
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', onUp);
    addEventListener('pointercancel', onUp);
    return () => {
      element.removeEventListener('pointerdown', onDown);
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerup', onUp);
      removeEventListener('pointercancel', onUp);
    };
  }, [go, move, put]);

  const wasDragged = useCallback(() => dragged.current, []);
  /** The menu gives the focus to the selected item, but that item may be about to change. */
  const isOwnFocus = useCallback(() => drag.current !== null || givingFocus.current, []);
  const { x: _x, ...sizes } = layout;

  return (
    <main
      ref={root}
      aria-label="Menu"
      className="cross"
      inert={!active}
      style={
        {
          '--icon': `${sizes.icon}px`,
          '--tile': `${sizes.tile}px`,
          '--title': `${sizes.title}px`,
          '--detail': `${sizes.detail}px`,
          '--label': `${sizes.label}px`,
          '--space': `${sizes.space}px`,
          '--row-height': `${sizes.rowHeight}px`,
          '--row-width': `${sizes.rowWidth}px`,
        } as React.CSSProperties
      }
    >
      {categories.flatMap(({ id, title, icon, badge, items }, index) => {
        const at = indices[index] ?? 0;
        const first = Math.max(0, at - reach);
        return [
          <button
            key={id}
            type="button"
            className="category"
            aria-current={index === current ? 'true' : undefined}
            onClick={() => {
              if (!dragged.current) go({ category: index }, true);
            }}
            onFocus={() => {
              if (!drag.current && id !== category) onCategory(id);
            }}
          >
            <Silver name={icon} />
            <span className="category-name">{title}</span>
            {badge ? <span className="badge">{badge}</span> : null}
          </button>,
          <ul key={`${id} items`} data-lane={id} className="lane" aria-label={title}>
            {items.slice(first, at + reach + 1).map((item, offset) => (
              <Row
                key={item.id}
                item={item}
                index={first + offset}
                count={items.length}
                selected={index === current && first + offset === at}
                category={id}
                onSelect={onSelect}
                wasDragged={wasDragged}
                isOwnFocus={isOwnFocus}
              />
            ))}
          </ul>,
        ];
      })}
    </main>
  );
}

/** Puts one item `offset` places after the selected one. */
function place(item: HTMLElement, offset: number, layout: Layout, detailed: boolean): void {
  const near = Math.max(0, 1 - Math.abs(offset));
  const top = itemCentre(offset, layout) - layout.rowHeight / 2;
  const visible = top > -layout.rowHeight * 0.45 && top + layout.rowHeight * 0.4 < layout.height;
  item.style.transform = `translate(${layout.x - layout.tile / 2}px, ${top}px)`;
  item.style.visibility = visible ? 'visible' : 'hidden';
  const [tile, words] = (item.firstElementChild?.children ?? []) as HTMLCollectionOf<HTMLElement>;
  if (!tile || !words) return;
  const [title, line, detail] = words.children as HTMLCollectionOf<HTMLElement>;
  if (!title || !line || !detail) return;
  const words100 = 0.92 + 0.08 * near;
  tile.style.opacity = `${0.55 + 0.45 * near}`;
  title.style.opacity = `${words100}`;
  line.style.opacity = `${line.dataset.progress === undefined ? near : words100}`;
  detail.style.opacity = `${detailed ? words100 : near}`;
  // Without details, the title belongs in the middle.
  title.style.transform = detailed ? '' : `translateY(${(1 - near) * (layout.detail * 0.7 + 3)}px)`;
}

interface RowProps {
  item: MenuItem;
  index: number;
  count: number;
  selected: boolean;
  category: CategoryId;
  onSelect: (category: CategoryId, item: string) => void;
  wasDragged: () => boolean;
  isOwnFocus: () => boolean;
}

const Row = memo(function Row(props: RowProps) {
  const { item, index, count, selected, category, onSelect, wasDragged, isOwnFocus } = props;
  const { id, title, detail, icon, tint, ticked, progress, peerId, onOpen } = item;
  return (
    <li
      className="item"
      data-index={index}
      data-selected={selected || undefined}
      data-peer={peerId}
      aria-setsize={count}
      aria-posinset={index + 1}
    >
      <button
        type="button"
        onClick={() => {
          if (wasDragged()) return;
          onSelect(category, id);
          onOpen();
        }}
        onFocus={() => {
          if (!isOwnFocus()) onSelect(category, id);
        }}
      >
        <span
          className="tile"
          data-tinted={tint ? '' : undefined}
          style={tint ? { backgroundColor: tint } : undefined}
        >
          <Silver name={icon} />
          {ticked && (
            <span className="tick">
              <Check aria-hidden="true" className="size-3.5" strokeWidth={3.5} />
            </span>
          )}
        </span>
        <span className="words">
          <span className="item-title">{title}</span>
          <span className="line" data-progress={progress === undefined ? undefined : ''}>
            {progress !== undefined && <i style={{ transform: `scaleX(${progress})` }} />}
          </span>
          <span className="item-detail">{detail}</span>
        </span>
      </button>
    </li>
  );
});
