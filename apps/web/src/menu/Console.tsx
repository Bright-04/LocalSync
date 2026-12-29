import { isPairCode, MAX_PEERS, parseCode } from '@localsync/protocol';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clipFrom } from '../lib/clipboard.ts';
import { loadName, loadPin, savePin } from '../lib/device.ts';
import { chosenFolder } from '../lib/folder.ts';
import { clearHistory, forgetEntry, isHistoryOn, setHistoryOn } from '../lib/history.ts';
import { type ItemView, isFinished } from '../lib/items.ts';
import { type Picked, pickedFrom } from '../lib/picking.ts';
import type { Chosen } from '../lib/receiving.ts';
import { createRoom, createSecret, parseShareLink, shareUrl } from '../lib/rooms.ts';
import type { TrustedDevice } from '../lib/trust.ts';
import { useFileDrop } from '../ui/useFileDrop.ts';
import { type Joining, useLeaveWarning, useSession } from '../ui/useSession.ts';
import { OfferCard, RequestCard, TextCard } from './Card.tsx';
import { Cross } from './Cross.tsx';
import {
  activityCategory,
  devicesCategory,
  sendCategory,
  settingsCategory,
  shareCategory,
} from './categories.ts';
import {
  INCOMPLETE_LINK,
  isAsking,
  isMoving,
  linkProblem,
  linkProgress,
  PIN_PROBLEM,
  ROOM_ENDED,
} from './describe.ts';
import { Clock, Hint, TrophyToast } from './edges.tsx';
import { SilverPaint } from './icons.tsx';
import { goTo } from './navigate.ts';
import { PanelProvider, usePanel } from './Panel.tsx';
import { Entry, Transfer } from './panels/activity.tsx';
import { Compose } from './panels/Compose.tsx';
import { AddDevice, EnterCode, EnterPin, WaitingForDevice } from './panels/connect.tsx';
import { Device, Verify } from './panels/device.tsx';
import { Question } from './panels/Question.tsx';
import { Colour, DeviceName, SaveTo, SystemUpdate, Trophies } from './panels/settings.tsx';
import { CreateLink, OpenLink, type ShareDraft } from './panels/share.tsx';
import { changeSettings, darkSystem, shadesOf, useSettings } from './settings.ts';
import { Boot, Logo, RISE_DELAY_MS } from './shows.tsx';
import { useHistory, useMedia, useSavedDevices } from './stores.ts';
import type { Category, CategoryId, PanelState } from './types.ts';
import { useSharing } from './useSharing.ts';
import { useTrophies } from './useTrophies.ts';
import { Waves } from './Waves.tsx';

const NO_DRAFT: ShareDraft = { files: [], text: '' };

/** Nobody wants to see it again because a page was reloaded. */
const wasReloaded = () =>
  performance.getEntriesByType('navigation').some((entry) => {
    return (entry as PerformanceNavigationTiming).type !== 'navigate';
  });

const homeOf = (place: string): CategoryId =>
  place === 'history' ? 'activity' : place === 'share' ? 'share' : 'devices';

/** The whole app. `place` is the part of the address after `#`. */
export function Console({ place }: { place: string }) {
  const settings = useSettings();
  const { panel, leaving, isOpen, open, close } = usePanel();

  // --- What is connected -----------------------------------------------------

  const link = useMemo(() => parseShareLink(place), [place]);
  const isGuest = place.startsWith('get-');
  const code = isGuest ? null : parseCode(place);
  /** The open share link. It ends when the address changes. */
  const [hosted, setHosted] = useState<{ joining: Joining; content: ShareDraft } | null>(null);
  if (hosted && place !== 'share') setHosted(null);
  const [pinTries, setPinTries] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: another PIN means joining again
  const joining = useMemo<Joining | null>(() => {
    if (link) {
      return { code: link.code, role: { secret: link.secret, hostId: link.hostId } };
    }
    return code ? { code, pin: loadPin(code) } : (hosted?.joining ?? null);
  }, [link, code, hosted, pinTries]);

  const { me, room, peers, items, session } = useSession(joining);
  const connected = code ? peers.filter(({ state }) => state === 'connected') : [];
  const [ask, setAsk] = useState(false);
  const { requests, answer } = useSharing(hosted?.content ?? null, ask, session, peers, items);
  useLeaveWarning(hosted !== null || items.some(isMoving));

  const { devices: saved, forget } = useSavedDevices(
    peers.map(({ trusted }) => trusted?.key).join(),
  );
  const history = useHistory();

  // --- Menu ------------------------------------------------------------------

  const [category, setCategory] = useState<CategoryId>(() => homeOf(place));
  const [selected, setSelected] = useState<Partial<Record<CategoryId, string>>>({});
  const [learned, setLearned] = useState(false);
  const goToCategory = useCallback((id: CategoryId) => {
    setCategory(id);
    setLearned(true);
  }, []);
  const select = useCallback((id: CategoryId, item: string) => {
    setSelected((current) => (current[id] === item ? current : { ...current, [id]: item }));
  }, []);
  const [arrived, setArrived] = useState(place);
  if (arrived !== place) {
    setArrived(place);
    if (place === 'history' || place === 'share') setCategory(homeOf(place));
  }

  // --- Leaving and joining ---------------------------------------------------

  const moving = items.some(isMoving);
  const busy = items.some(({ state }) => state === 'active');
  const consequence = (() => {
    const stops = [];
    if (hosted) stops.push('Your link will stop working.');
    if (connected.length === 1) stops.push(`${connected[0]?.name} will be disconnected.`);
    if (connected.length > 1) stops.push(`${connected.length} devices will be disconnected.`);
    if (stops.length > 0 && moving) stops.push('Files on their way will stop.');
    return stops.length > 0 ? stops.join(' ') : null;
  })();

  /** Leaving a room or link that is in use is asked first, because only one can be open. */
  const leaveFirst = (onLeave: () => void) => {
    if (consequence) open({ kind: 'leave', consequence, onLeave });
    else onLeave();
  };

  /** Connections that the person asked for are celebrated, not those after a reload. */
  const askedToConnect = useRef(!wasReloaded());

  const [creating, setCreating] = useState<{ error: string | null } | null>(null);
  const creation = useRef(0);
  const createNewRoom = async (pin: string | null) => {
    creation.current += 1;
    const mine = creation.current;
    setCreating({ error: null });
    try {
      const next = await createRoom(pin);
      // Meanwhile the person may have gone back, or asked for another room.
      if (mine !== creation.current) return;
      if (pin) savePin(next, pin);
      setCreating(null);
      goTo(next);
    } catch (cause) {
      if (mine === creation.current) setCreating({ error: (cause as Error).message });
    }
  };
  const adding = isOpen && panel?.kind === 'add';
  useEffect(() => {
    if (adding) return;
    creation.current += 1;
    setCreating(null);
  }, [adding]);

  const inOrdinaryRoom = code !== null && !isPairCode(code) && !ROOM_ENDED[room];
  const addDevice = () => {
    askedToConnect.current = true;
    if (inOrdinaryRoom) {
      open({ kind: 'add' });
      return;
    }
    leaveFirst(() => {
      open({ kind: 'add' });
      void createNewRoom(null);
    });
  };

  const join = (next: string) => {
    if (next === code) {
      close();
      return;
    }
    leaveFirst(() => {
      askedToConnect.current = true;
      goTo(next);
      setCategory('devices');
      close();
    });
  };

  const connectTo = (device: TrustedDevice) =>
    leaveFirst(() => {
      askedToConnect.current = true;
      goTo(device.room);
      open({ kind: 'waiting', device });
    });

  const leave = () => {
    goTo('home');
    close();
  };

  const createLink = async () => {
    const next = await createRoom(null);
    goTo('share');
    setHosted({
      joining: { code: next, role: { secret: createSecret(), hostId: null } },
      content: shareDraft,
    });
    open({ kind: 'link' });
  };

  // --- Sending ---------------------------------------------------------------

  const [shareDraft, setShareDraft] = useState(NO_DRAFT);
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  /** The device that the files being picked are for. */
  const pickingFor = useRef<string | undefined>(undefined);

  const compose = (clip: Extract<PanelState, { kind: 'compose' }>['clip'], peerId?: string) => {
    // In an empty room, the device to send to may still come.
    if (code && !ROOM_ENDED[room]) open({ kind: 'compose', clip, peerId });
    else open({ kind: 'no-device' });
  };
  const pick = (input: HTMLInputElement | null, peerId?: string) => {
    if (connected.length === 0) {
      open({ kind: 'no-device' });
      return;
    }
    pickingFor.current = peerId;
    input?.click();
  };
  const onPicked = (input: HTMLInputElement) => {
    const files = pickedFrom(input.files ?? []);
    input.value = '';
    if (files.length > 0) compose({ files }, pickingFor.current);
  };

  const showInActivity = (id: string | undefined) => {
    setCategory('activity');
    if (id) select('activity', id);
  };
  const onSent = (ids: string[]) => {
    showInActivity(ids[0]);
    close();
  };

  // --- What needs an answer --------------------------------------------------

  const [dismissed, setDismissed] = useState<string | null>(null);
  const problem =
    isGuest && link
      ? items.length === 0 || room !== 'open'
        ? linkProblem(room, peers[0])
        : undefined
      : isGuest
        ? INCOMPLETE_LINK
        : hosted
          ? ROOM_ENDED[room] && (['This link has ended', 'Create another one.'] as const)
          : code
            ? ROOM_ENDED[room]
            : undefined;
  const pinProblem = code ? PIN_PROBLEM[room] : undefined;
  const asksQuestion = Boolean(pinProblem) || Boolean(problem && dismissed !== problem[0]);

  // Oldest first, so that a new one does not move the buttons under a finger.
  const offers = items
    .filter((item) => isAsking(item) && !(panel?.kind === 'item' && panel.id === item.id))
    .reverse();
  const [readTexts, setReadTexts] = useState<ReadonlySet<string>>(new Set());
  const texts = items
    .filter(
      ({ id, direction, text, state }) =>
        direction === 'receive' && state === 'done' && text?.content != null && !readTexts.has(id),
    )
    .reverse();
  const markRead = (id: string) => setReadTexts((current) => new Set([...current, id]));
  const cards = requests.length + offers.length + texts.length;

  // --- Shows -----------------------------------------------------------------

  const [boot, setBoot] = useState<number | null>(() => (wasReloaded() ? null : performance.now()));
  const [entrance, setEntrance] = useState(0);
  const endBoot = useCallback(() => {
    setBoot(null);
    setEntrance((count) => count + 1);
  }, []);
  const [logo, setLogo] = useState(false);
  const endLogo = useCallback(() => setLogo(false), []);

  const needsAnswer = asksQuestion || cards > 0;
  useEffect(() => {
    if (!needsAnswer) return;
    if (boot !== null) endBoot();
    setLogo(false);
  }, [needsAnswer, boot, endBoot]);
  // A question comes in the place of a panel, which may be about something that ended.
  useEffect(() => {
    if (asksQuestion) close();
  }, [asksQuestion, close]);

  /** Devices of this page load, so that a reconnection is not celebrated again. */
  const met = useRef(new Set<string>());
  const seen = useRef(new Set<string>());
  useEffect(() => {
    if (!code) return;
    for (const { id, state } of peers) {
      if (!seen.current.has(id)) {
        seen.current.add(id);
        select('devices', id);
        if (panel?.kind === 'add' || panel?.kind === 'waiting') close();
      }
      const name = isPairCode(code) ? code : id;
      if (state !== 'connected' || met.current.has(name)) continue;
      met.current.add(name);
      if (askedToConnect.current && !isOpen && !needsAnswer && boot === null) setLogo(true);
    }
  }, [code, peers, panel, isOpen, needsAnswer, boot, select, close]);

  const { won, toast } = useTrophies(
    {
      connect: connected.length > 0,
      verify: peers.some(({ trusted }) => trusted),
      send: items.some(({ direction, state }) => direction === 'send' && state === 'done'),
      receive: items.some(({ direction, state }) => direction === 'receive' && state === 'done'),
    },
    boot === null && !logo && !needsAnswer && !isOpen,
  );

  // --- Paste and drop --------------------------------------------------------

  const canPaste = !isOpen && !isGuest && !asksQuestion;
  const latestCompose = useRef(compose);
  useEffect(() => {
    latestCompose.current = compose;
  });
  useEffect(() => {
    if (!canPaste) return;
    const onPaste = (event: ClipboardEvent) => {
      const clip = clipFrom(event.clipboardData);
      if (!clip) return;
      event.preventDefault();
      // Always shown before sending: a clipboard often holds a password.
      latestCompose.current(clip);
    };
    addEventListener('paste', onPaste);
    return () => removeEventListener('paste', onPaste);
  }, [canPaste]);

  const takesDrop = canPaste || (isOpen && panel?.kind === 'share');
  const addToShare = (files: Picked[]) =>
    setShareDraft((draft) => ({ ...draft, files: [...draft.files, ...files] }));
  const isDropping = useFileDrop((files, target) => {
    if (!takesDrop) return;
    if (isOpen) addToShare(files);
    else compose({ files }, target?.closest<HTMLElement>('[data-peer]')?.dataset.peer);
  });

  // --- Settings --------------------------------------------------------------

  const [name, setName] = useState(loadName);
  const [folder, setFolder] = useState(() => chosenFolder()?.name ?? null);
  const [keepsHistory, setKeepsHistory] = useState(isHistoryOn);
  const dark = useMedia(darkSystem);
  const { colour } = settings;
  useEffect(() => {
    const [top = '', middle = '', corner = ''] = shadesOf(colour, dark);
    const { style } = document.documentElement;
    style.setProperty('--sky-top', top);
    style.setProperty('--sky-middle', middle);
    style.setProperty('--sky-corner', corner);
  }, [colour, dark]);
  useKeyboardSpace();

  // --- Categories ------------------------------------------------------------

  const activity = activityCategory({
    title: isGuest ? 'Downloads' : 'Activity',
    items,
    history: isGuest ? [] : history,
    empty: isGuest ? linkProgress(room, peers[0]) : ['Nothing here yet', 'Transfers appear here'],
    open,
  });
  const settingsList = settingsCategory({
    settings,
    trophies: won.length,
    name,
    folder,
    keepsHistory,
    canClear: history.length > 0 || items.some(({ state }) => isFinished(state)),
    open,
    onChange: changeSettings,
    onKeepHistory: () => {
      setHistoryOn(!keepsHistory);
      setKeepsHistory(!keepsHistory);
    },
    onRestart: () => setBoot(performance.now()),
  });
  const categories: Category[] = isGuest
    ? [activity, settingsList]
    : [
        devicesCategory({
          code,
          room,
          peers: code ? peers : [],
          saved,
          open,
          onAdd: addDevice,
          onConnect: connectTo,
        }),
        sendCategory({
          devices: connected.length,
          onFiles: () => pick(filesInput.current),
          onFolder: () => pick(folderInput.current),
          onText: () =>
            connected.length > 0 ? compose({ text: '' }) : open({ kind: 'no-device' }),
        }),
        activity,
        shareCategory({
          guests: hosted ? Math.min(peers.length, MAX_PEERS - 1) : null,
          ask,
          onAsk: () => setAsk(!ask),
          open,
        }),
        settingsList,
      ];

  // --- Panels ----------------------------------------------------------------

  const accept = (item: ItemView, chosen: Chosen) => {
    session?.answer(item.id, chosen);
    if (chosen.size > 0) showInActivity(item.id);
    if (panel?.kind === 'item' && panel.id === item.id) close();
  };

  const renderPanel = (state: PanelState) => {
    switch (state.kind) {
      case 'add':
        return (
          <AddDevice
            code={inOrdinaryRoom && !creating ? code : null}
            pin={joining?.pin ?? null}
            error={creating?.error ?? null}
            occupied={peers.length > 0}
            onCreate={(pin) => void createNewRoom(pin)}
          />
        );
      case 'code':
        return <EnterCode onJoin={join} />;
      case 'waiting': {
        const { device } = state;
        return (
          <WaitingForDevice
            device={device}
            onStop={leave}
            onForget={() => {
              void forget(device.key);
              leave();
            }}
          />
        );
      }
      case 'device': {
        const peer = peers.find(({ id }) => id === state.peerId);
        return (
          <Device
            peer={peer}
            alone={peers.length === 1}
            onFiles={() => pick(filesInput.current, state.peerId)}
            onFolder={() => pick(folderInput.current, state.peerId)}
            onText={() => compose({ text: '' }, state.peerId)}
            onVerify={() => open({ kind: 'verify', peerId: state.peerId })}
            onAutoAccept={(on) => void session?.setAutoAccept(state.peerId, on)}
            onForget={() => void session?.forgetDevice(state.peerId)}
            onLeave={() => leaveFirst(leave)}
          />
        );
      }
      case 'verify':
        return (
          <Verify
            peer={peers.find(({ id }) => id === state.peerId)}
            onResult={(code, matches) => {
              void session?.setMatch(state.peerId, code, matches);
              close();
            }}
            onCancel={close}
          />
        );
      case 'leave':
        return (
          <Question
            title="Leave this connection?"
            answers={[
              ['Leave', state.onLeave],
              ['Stay', close],
            ]}
          >
            {state.consequence}
          </Question>
        );
      case 'no-device':
        return (
          <Question
            title="No device connected"
            answers={[
              ['Add a device', addDevice],
              ['Enter a room code', () => open({ kind: 'code' })],
            ]}
          >
            Connect a device first, then send.
          </Question>
        );
      case 'compose':
        return (
          <Compose
            initial={state.clip}
            initialPeerId={state.peerId}
            peers={connected}
            onSendText={(peerIds, text, language) => {
              const ids = session?.sendText(peerIds, text, language) ?? null;
              if (ids) onSent(ids);
              return ids !== null;
            }}
            onSendFiles={(peerIds, files) => onSent(session?.sendFiles(peerIds, files) ?? [])}
            onCancel={close}
          />
        );
      case 'item': {
        const item = items.find(({ id }) => id === state.id);
        if (!item || !session) {
          return (
            <Question title="Not in the list any more" answers={[['Close', close]]}>
              The room was left, or the transfer was removed.
            </Question>
          );
        }
        return (
          <Transfer
            item={item}
            session={session}
            onAnswer={(chosen) => accept(item, chosen)}
            onRemove={() => {
              session.remove(item.id);
              // Otherwise it would come back as a part of the history.
              for (const entry of history) {
                if (entry.item === item.id) void forgetEntry(entry.key);
              }
              close();
            }}
          />
        );
      }
      case 'entry':
        return (
          <Entry
            entry={state.entry}
            onRemove={() => {
              void forgetEntry(state.entry.key);
              close();
            }}
          />
        );
      case 'share':
        return (
          <CreateLink
            draft={shareDraft}
            onDraft={(change) => setShareDraft((draft) => ({ ...draft, ...change }))}
            ask={ask}
            onAsk={setAsk}
            consequence={consequence}
            onCreate={createLink}
          />
        );
      case 'link':
        return (
          <OpenLink
            url={
              hosted?.joining.role && me
                ? shareUrl({
                    code: hosted.joining.code,
                    hostId: me,
                    secret: hosted.joining.role.secret,
                  })
                : null
            }
            onStop={leave}
          />
        );
      case 'name':
        return (
          <DeviceName
            connected={joining !== null}
            onDone={() => {
              setName(loadName());
              close();
            }}
          />
        );
      case 'colour':
        return <Colour />;
      case 'trophies':
        return <Trophies won={won} />;
      case 'update':
        return <SystemUpdate onDone={close} />;
      case 'save-to':
        return <SaveTo folder={folder} onChange={() => setFolder(chosenFolder()?.name ?? null)} />;
      case 'clear-history':
        return (
          <Question
            title="Clear the history?"
            answers={[
              [
                'Clear',
                () => {
                  for (const { id, state } of items) if (isFinished(state)) session?.remove(id);
                  void clearHistory();
                  close();
                },
              ],
              ['Keep it', close],
            ]}
          >
            This removes the list of finished transfers. Your files stay where you saved them.
          </Question>
        );
    }
  };

  const [offer] = offers;
  const [text] = texts;
  const [request] = requests;
  const isQuestion =
    panel !== null &&
    ['verify', 'leave', 'no-device', 'update', 'clear-history'].includes(panel.kind);
  const view =
    boot !== null
      ? 'boot'
      : asksQuestion || (isOpen && isQuestion)
        ? 'question'
        : isOpen
          ? 'panel'
          : 'menu';

  return (
    <div className="console" data-view={view} data-busy={busy || undefined}>
      <h1 className="sr-only">LocalSync</h1>
      <SilverPaint />
      <Waves
        riseAt={boot === null ? null : boot + RISE_DELAY_MS}
        moving={settings.moving}
        busy={busy}
      />
      <Cross
        categories={categories}
        category={isGuest && category !== 'settings' ? 'activity' : category}
        selected={selected}
        active={view === 'menu' && !logo}
        entrance={entrance}
        onCategory={goToCategory}
        onSelect={select}
      />
      <Clock />
      <Hint learned={learned} />

      <p role="status" className="sr-only">
        {offers.length + requests.length > 0 &&
          `${offers.length + requests.length} waiting for your answer`}
      </p>
      {panel && !asksQuestion && (
        // A new key for each panel, so that nothing typed in one stays for the next.
        <PanelProvider key={panelKey(panel)} leaving={leaving} close={close}>
          {renderPanel(panel)}
        </PanelProvider>
      )}
      {pinProblem && code && (
        <EnterPin
          key={pinTries}
          problem={pinProblem}
          onSubmit={(pin) => {
            savePin(code, pin);
            setPinTries((count) => count + 1);
          }}
          onCancel={leave}
        />
      )}
      {problem && !pinProblem && asksQuestion && (
        <Question
          title={problem[0]}
          noBack
          answers={[
            items.length > 0 ? ['Close', () => setDismissed(problem[0])] : ['Back to start', leave],
          ]}
        >
          {problem[1]}
        </Question>
      )}

      {logo && <Logo onEnd={endLogo} />}
      {request ? (
        <RequestCard
          guest={request}
          more={cards - 1}
          onAnswer={(allow) => answer([request], allow)}
        />
      ) : offer ? (
        <OfferCard
          item={offer}
          more={cards - 1}
          onAccept={() => accept(offer, new Map(offer.files.map((_, index) => [index, null])))}
          onDecline={() => accept(offer, new Map())}
          onChoose={() => open({ kind: 'item', id: offer.id })}
        />
      ) : text ? (
        <TextCard
          item={text}
          content={text.text?.content ?? ''}
          more={cards - 1}
          onOpen={() => {
            markRead(text.id);
            open({ kind: 'item', id: text.id });
          }}
          onClose={() => markRead(text.id)}
        />
      ) : null}
      {toast && <TrophyToast id={toast} />}
      {boot !== null && <Boot key={boot} onEnd={endBoot} />}
      {isDropping && takesDrop && (
        <div className="drop" aria-hidden="true">
          Drop to {isOpen ? 'share' : 'send'}
        </div>
      )}

      <input
        ref={filesInput}
        type="file"
        multiple
        hidden
        aria-label="Files to send"
        onChange={(event) => onPicked(event.target)}
      />
      <input
        ref={(input) => {
          folderInput.current = input;
          if (input) input.webkitdirectory = true;
        }}
        type="file"
        hidden
        aria-label="Folder to send"
        onChange={(event) => onPicked(event.target)}
      />
    </div>
  );
}

function panelKey(panel: PanelState): string {
  if ('peerId' in panel) return `${panel.kind} ${panel.peerId}`;
  return 'id' in panel ? `${panel.kind} ${panel.id}` : panel.kind;
}

/** Keeps panels above the keyboard of a phone that draws it over the page. */
function useKeyboardSpace(): void {
  useEffect(() => {
    const viewport = visualViewport;
    if (!viewport) return;
    const update = () => {
      const covered = viewport.scale > 1.01 ? 0 : innerHeight - viewport.height;
      document.documentElement.style.setProperty(
        '--keyboard',
        `${covered > 80 ? Math.round(covered) : 0}px`,
      );
    };
    viewport.addEventListener('resize', update);
    return () => viewport.removeEventListener('resize', update);
  }, []);
}
