import { ChevronLeft } from 'lucide-react';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { isStep, pushStep } from './navigate.ts';
import { calm } from './settings.ts';
import { play } from './sound.ts';
import type { PanelState } from './types.ts';

const LEAVE_MS = 130;
const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled):not([hidden]), textarea, select, a[href], summary';

const PanelContext = createContext({ leaving: false, close: () => {} });

interface Props {
  title: string;
  /** Asks one thing in the middle of the screen, instead of opening at the side. */
  question?: boolean;
  wide?: boolean;
  /** For questions that must be answered. */
  noBack?: boolean;
  children: ReactNode;
}

/** The first control gets the focus, or the one marked with `data-first`. */
export function Panel({ title, question, wide, noBack, children }: Props) {
  const { leaving, close } = useContext(PanelContext);
  const root = useRef<HTMLElement>(null);
  const id = useId();

  useEffect(() => {
    play('open');
    const element = root.current;
    const body = element?.querySelector('.panel-body');
    const first =
      body?.querySelector<HTMLElement>('[data-first]:not(:disabled)') ??
      body?.querySelector<HTMLElement>(FOCUSABLE) ??
      element?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (leaving) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement;
      const typing = target.matches('textarea, select, input:not([type=checkbox])');
      if (event.key === 'Escape' || (event.key === 'Backspace' && !typing)) {
        if (noBack) return;
        event.preventDefault();
        close();
        return;
      }
      const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
      if (!by || typing || target.closest('[data-scrolls]')) return;
      event.preventDefault();
      const controls = [...(root.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
      const at = controls.indexOf(document.activeElement as HTMLElement);
      controls.at((at + by) % controls.length)?.focus();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [leaving, noBack, close]);

  return (
    <section
      ref={root}
      role="dialog"
      aria-labelledby={id}
      className="panel"
      data-question={question ? '' : undefined}
      data-wide={wide ? '' : undefined}
      data-leaving={leaving ? '' : undefined}
      inert={leaving}
    >
      <header>
        {!noBack && (
          <button type="button" aria-label="Back" className="panel-back" onClick={close}>
            <ChevronLeft aria-hidden="true" className="size-6" />
          </button>
        )}
        <h2 id={id}>{title}</h2>
      </header>
      <div className="panel-body">
        <div className="stack">{children}</div>
      </div>
    </section>
  );
}

/** The open panel. It stays on the page for a moment while it slides away. */
export function usePanel() {
  const [state, setState] = useState<{ panel: PanelState; leaving: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const isOpen = state !== null && !state.leaving;

  const open = useCallback((panel: PanelState) => {
    clearTimeout(timer.current);
    setState({ panel, leaving: false });
  }, []);

  const close = useCallback(() => {
    setState((current) => {
      if (!current || current.leaving) return current;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setState(null), calm.matches ? 0 : LEAVE_MS);
      return { ...current, leaving: true };
    });
  }, []);

  useBackButton(isOpen, close);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { panel: state?.panel ?? null, leaving: state?.leaving ?? false, isOpen, open, close };
}

export function PanelProvider({
  leaving,
  close,
  children,
}: {
  leaving: boolean;
  close: () => void;
  children: ReactNode;
}) {
  const closeAloud = useCallback(() => {
    play('back');
    close();
  }, [close]);
  return <PanelContext value={{ leaving, close: closeAloud }}>{children}</PanelContext>;
}

/**
 * Lets the back button of the browser or phone close the panel.
 *
 * An open panel is one step in the browser's history. A panel that is closed in
 * another way leaves its step behind, which the next panel uses again, and
 * which is skipped when the person goes back.
 */
function useBackButton(isOpen: boolean, close: () => void): void {
  const latest = useRef({ isOpen, close });
  useEffect(() => {
    latest.current = { isOpen, close };
    if (isOpen && !isStep(history.state)) pushStep();
  }, [isOpen, close]);

  useEffect(() => {
    let onStep = isStep(history.state);
    let address = location.href;
    const onPop = () => {
      const wasOnStep = onStep || latest.current.isOpen;
      const samePlace = address === location.href;
      onStep = isStep(history.state);
      address = location.href;
      if (latest.current.isOpen) latest.current.close();
      else if (wasOnStep && !onStep && samePlace) history.back();
    };
    const onHash = () => {
      onStep = isStep(history.state);
      address = location.href;
    };
    addEventListener('popstate', onPop);
    addEventListener('hashchange', onHash);
    return () => {
      removeEventListener('popstate', onPop);
      removeEventListener('hashchange', onHash);
    };
  }, []);
}
