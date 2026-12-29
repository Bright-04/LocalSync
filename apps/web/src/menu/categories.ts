import { isPairCode, MAX_PEERS } from '@localsync/protocol';
import { canChooseFolder } from '../lib/folder.ts';
import type { SavedEntry } from '../lib/history.ts';
import { type ItemView, isFinished, titleOf } from '../lib/items.ts';
import { canPickFolders } from '../lib/picking.ts';
import type { PeerView } from '../lib/session.ts';
import type { RoomStatus } from '../lib/signaling.ts';
import type { TrustedDevice } from '../lib/trust.ts';
import {
  aboutEntry,
  aboutItem,
  describeItem,
  ENTRY_RESULT,
  isMoving,
  type Message,
  PEER_STATUS,
  percentOf,
} from './describe.ts';
import { deviceIcon, kindOf, kindOfName } from './icons.tsx';
import type { Settings } from './settings.ts';
import { trophyIds } from './trophies.ts';
import type { Category, MenuItem, PanelState } from './types.ts';

/** What is in the menu. Everything here follows from the arguments. */

type Open = (panel: PanelState) => void;

interface Devices {
  /** The room this device is in, unless it shares a link. */
  code: string | null;
  room: RoomStatus;
  peers: readonly PeerView[];
  saved: readonly TrustedDevice[];
  open: Open;
  onAdd: () => void;
  onConnect: (device: TrustedDevice) => void;
}

export function devicesCategory(props: Devices): Category {
  const { code, room, peers, saved, open, onAdd, onConnect } = props;
  const isPair = code !== null && isPairCode(code);
  const here: MenuItem[] = peers.map((peer) => ({
    id: peer.id,
    title: peer.name,
    detail: describePeer(peer),
    icon: deviceIcon(peer.name),
    ticked: peer.state === 'connected',
    peerId: peer.id,
    onOpen: () => open({ kind: 'device', peerId: peer.id }),
  }));

  const known = new Set(peers.map(({ trusted }) => trusted?.key));
  const elsewhere: MenuItem[] = saved
    // Only the two devices of a pair can be in its room.
    .filter((device) => !known.has(device.key) && !(device.room === code && peers.length > 0))
    .map((device) => {
      const waiting = device.room === code;
      return {
        id: device.key,
        title: device.name,
        detail: waiting ? 'Waiting. Choose this device there too.' : 'Saved. Open to connect.',
        icon: deviceIcon(device.name),
        onOpen: () => (waiting ? open({ kind: 'waiting', device }) : onConnect(device)),
      };
    });

  return {
    id: 'devices',
    title: 'Devices',
    icon: 'monitor-smartphone',
    items: [
      ...here,
      ...elsewhere,
      {
        id: 'add',
        title: 'Add a device',
        detail: code && !isPair ? describeRoom(code, room, peers) : 'Show a QR code to scan',
        icon: 'qr-code',
        onOpen: onAdd,
      },
      {
        id: 'code',
        title: 'Enter a room code',
        detail: 'The code on the other device',
        icon: 'keyboard',
        onOpen: () => open({ kind: 'code' }),
      },
    ],
  };
}

function describePeer({ state, trusted, code }: PeerView): string {
  if (state !== 'connected' || !code) return PEER_STATUS[state];
  return `${PEER_STATUS[state]}, ${trusted ? 'verified' : 'not verified yet'}`;
}

function describeRoom(code: string, room: RoomStatus, peers: readonly PeerView[]): string {
  if (room === 'connecting') return 'Connecting to the room…';
  if (peers.length > 0) return `Room ${code}. Show its QR code.`;
  return `Room ${code}. Waiting for another device to join.`;
}

interface Send {
  devices: number;
  onFiles: () => void;
  onFolder: () => void;
  onText: () => void;
}

export function sendCategory({ devices, onFiles, onFolder, onText }: Send): Category {
  const where =
    devices === 0
      ? 'Connect a device first'
      : devices === 1
        ? 'To the connected device'
        : `To any of ${devices} devices`;
  return {
    id: 'send',
    title: 'Send',
    icon: 'send',
    items: [
      { id: 'files', title: 'Files', detail: where, icon: 'file-text', onOpen: onFiles },
      ...(canPickFolders
        ? [
            {
              id: 'folder',
              title: 'Folder',
              detail: where,
              icon: 'folder' as const,
              onOpen: onFolder,
            },
          ]
        : []),
      { id: 'text', title: 'Text or code', detail: where, icon: 'type', onOpen: onText },
    ],
  };
}

interface Activity {
  title: string;
  items: readonly ItemView[];
  history: readonly SavedEntry[];
  /** Shown while there is nothing in the list. */
  empty: Message;
  open: Open;
}

export function activityCategory({ title, items, history, empty, open }: Activity): Category {
  const current = items.filter(({ state }) => !isFinished(state));
  const finished = items.filter(({ state }) => isFinished(state));
  const live = new Set(items.map(({ id }) => id));
  const rows: MenuItem[] = [
    ...[...current, ...finished].map((item) => {
      const [icon, tint] = kindOf(item);
      return {
        id: item.id,
        title: titleOf(item),
        detail: isFinished(item.state)
          ? `${describeItem(item)} · ${aboutItem(item)}`
          : describeItem(item),
        icon,
        tint,
        ticked: item.state === 'done',
        ...(isMoving(item) ? { progress: percentOf(item) / 100 } : {}),
        onOpen: () => open({ kind: 'item', id: item.id }),
      };
    }),
    ...history
      .filter(({ item }) => !item || !live.has(item))
      .map((entry) => {
        const [icon, tint] = entry.files > 1 ? kindOf({ files: [] }) : kindOfName(entry.title);
        const result = ENTRY_RESULT[entry.state];
        return {
          id: entry.item ?? `entry ${entry.key}`,
          title: entry.title,
          detail: result ? `${result} · ${aboutEntry(entry)}` : aboutEntry(entry),
          icon,
          tint,
          onOpen: () => open({ kind: 'entry', entry }),
        };
      }),
  ];
  const [emptyTitle, emptyDetail] = empty;
  return {
    id: 'activity',
    title,
    icon: 'arrow-down-up',
    badge: current.length,
    detailed: true,
    items:
      rows.length > 0
        ? rows
        : [
            {
              id: 'empty',
              title: emptyTitle,
              detail: emptyDetail,
              icon: 'clock',
              onOpen: () => {},
            },
          ],
  };
}

interface Share {
  /** Null while there is no link. */
  guests: number | null;
  ask: boolean;
  onAsk: () => void;
  open: Open;
}

export function shareCategory({ guests, ask, onAsk, open }: Share): Category {
  return {
    id: 'share',
    title: 'Share link',
    icon: 'link',
    items: [
      guests === null
        ? {
            id: 'link',
            title: 'Create a link',
            detail: 'For people without a saved device',
            icon: 'link',
            onOpen: () => open({ kind: 'share' }),
          }
        : {
            id: 'link',
            title: 'Your link is open',
            detail: `${guests} of ${MAX_PEERS - 1} places used`,
            icon: 'link',
            ticked: true,
            onOpen: () => open({ kind: 'link' }),
          },
      {
        id: 'ask',
        title: 'Ask before each download',
        detail: onOff(ask),
        icon: 'shield-check',
        onOpen: onAsk,
      },
    ],
  };
}

interface SettingsProps {
  settings: Settings;
  trophies: number;
  name: string;
  folder: string | null;
  keepsHistory: boolean;
  canClear: boolean;
  open: Open;
  onChange: (change: Partial<Settings>) => void;
  onKeepHistory: () => void;
  onRestart: () => void;
}

export function settingsCategory(props: SettingsProps): Category {
  const { settings, trophies, name, folder, keepsHistory, canClear, open, onChange } = props;
  const { sound, moving, colour } = settings;
  const panel = (kind: 'update' | 'trophies' | 'name' | 'colour' | 'save-to' | 'clear-history') =>
    ({ id: kind, onOpen: () => open({ kind }) }) as const;
  return {
    id: 'settings',
    title: 'Settings',
    icon: 'settings',
    items: [
      {
        ...panel('update'),
        title: 'System Update',
        detail: 'Not needed. Enjoy your evening.',
        icon: 'update',
      },
      {
        ...panel('trophies'),
        title: 'Trophies',
        detail: `${trophies} of ${trophyIds.length}`,
        icon: 'trophy',
      },
      {
        id: 'sound',
        title: 'Menu sounds',
        detail: onOff(sound),
        icon: 'sound',
        onOpen: () => onChange({ sound: !sound }),
      },
      { ...panel('name'), title: "This device's name", detail: name, icon: deviceIcon(name) },
      {
        ...panel('colour'),
        title: 'Colour',
        detail: colour === 'Month' ? 'Changes every month' : colour,
        icon: 'palette',
      },
      {
        id: 'restart',
        title: 'Turn off and on again',
        detail: 'Fixes most things',
        icon: 'power',
        onOpen: props.onRestart,
      },
      {
        id: 'moving',
        title: 'Moving background',
        detail: onOff(moving),
        icon: 'waves',
        onOpen: () => onChange({ moving: !moving }),
      },
      ...(canChooseFolder
        ? [
            {
              ...panel('save-to'),
              title: 'Save files to',
              detail: folder ? `The folder ${folder}` : 'Your downloads',
              icon: 'folder-down' as const,
            },
          ]
        : []),
      {
        id: 'history',
        title: 'Keep a history',
        detail: keepsHistory ? 'On. Names and sizes, in this browser only.' : 'Off',
        icon: 'clock',
        onOpen: props.onKeepHistory,
      },
      ...(canClear
        ? [
            {
              ...panel('clear-history'),
              title: 'Clear history',
              detail: 'Your files stay where you saved them',
              icon: 'bin' as const,
            },
          ]
        : []),
    ],
  };
}

const onOff = (on: boolean) => (on ? 'On' : 'Off');
