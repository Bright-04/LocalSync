import { formatBytes, formatDuration } from '../lib/format.ts';
import type { HistoryEntry } from '../lib/history.ts';
import { type FileView, type ItemView, isFinished } from '../lib/items.ts';
import type { PeerView } from '../lib/session.ts';
import type { RoomStatus } from '../lib/signaling.ts';

/** What the menu says about devices, rooms and transfers. */

export type Message = readonly [title: string, detail: string];

export const PEER_STATUS: Record<PeerView['state'], string> = {
  connected: 'Connected directly',
  connecting: 'Connecting…',
  rejected: 'The numbers did not match. Someone may be in between, so nothing is sent.',
  blocked: 'This network blocks direct connections. Put both devices on the same Wi-Fi.',
};

export const ROOM_ENDED: Partial<Record<RoomStatus, Message>> = {
  'not-found': ['This room does not exist', 'Codes stop working 10 minutes after a room empties.'],
  full: ['This room is full', 'A room holds 8 devices. Create another one.'],
  replaced: ['This room is open in another tab', 'Continue there, or reload this page.'],
};

export const PIN_PROBLEM: Partial<Record<RoomStatus, string>> = {
  'pin-needed': 'Ask the person who created the room.',
  'pin-wrong': 'That PIN is wrong. Try again.',
  'pin-locked': 'Too many wrong tries. Wait a minute, then try again.',
};

export const INCOMPLETE_LINK: Message = [
  'This link is not complete',
  'Copy the whole link, or ask for it again.',
];

const LINK_ENDED: Partial<Record<RoomStatus, Message>> = {
  'not-found': ['This link has ended', 'The page that shared it was closed. Ask for a new link.'],
  full: [
    'Too many people are using this link',
    'Wait until someone is finished, then reload this page.',
  ],
  replaced: ['This link is open in another tab', 'Continue there.'],
};

/** Why a share link gives nothing, when waiting does not help. */
export function linkProblem(room: RoomStatus, host: PeerView | undefined): Message | undefined {
  if (host?.refused === 'proof') return INCOMPLETE_LINK;
  if (host?.refused === 'person') return ['Not shared with you', `${host.name} refused.`];
  return LINK_ENDED[room];
}

/** What happens until the files of a share link arrive. */
export function linkProgress(room: RoomStatus, host: PeerView | undefined): Message {
  if (room !== 'open') return ['Opening the link…', 'This takes a moment.'];
  if (!host) return ['The sender is away', 'Their page must be open. This one keeps trying.'];
  if (host.state === 'blocked') {
    return [
      'The devices cannot reach each other',
      'This network may block direct connections. Try the same Wi-Fi, without a guest network or VPN.',
    ];
  }
  if (host.state !== 'connected' || !host.code) return ['Connecting…', 'Looking for the sender.'];
  return [`Waiting for ${host.name}`, 'They may have to allow the download first.'];
}

export const isAsking = ({ direction, state, text }: ItemView): boolean =>
  direction === 'receive' && state === 'offered' && !text;

export const isMoving = ({ state }: ItemView): boolean =>
  state === 'active' || state === 'interrupted';

export function percentOf({ size, bytes, state }: ItemView): number {
  if (size > 0) return Math.floor((bytes / size) * 100);
  return state === 'done' ? 100 : 0;
}

/** The other device, how many files, and their size. */
export function aboutItem({ direction, peerName, files, size }: ItemView): string {
  return about(direction, peerName, files.length, size);
}

export function aboutEntry({ direction, peerName, files, size, at }: HistoryEntry): string {
  return `${about(direction, peerName, files, size)} · ${whenOf(at)}`;
}

function about(
  direction: ItemView['direction'],
  peerName: string,
  files: number,
  size: number,
): string {
  const parts = [`${direction === 'send' ? 'To' : 'From'} ${peerName}`];
  if (files > 1) parts.push(`${files.toLocaleString()} files`);
  return [...parts, formatBytes(size)].join(' · ');
}

const whenOf = (at: number) =>
  new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

export const ENTRY_RESULT: Record<HistoryEntry['state'], string> = {
  done: '',
  failed: 'Failed',
  cancelled: 'Stopped early',
};

export function describeItem(item: ItemView): string {
  const percent = percentOf(item);
  const sending = item.direction === 'send';
  switch (item.state) {
    case 'offered':
      if (item.text) return 'Sending…';
      if (sending) return 'Waiting for them to accept';
      return item.files.length > 1
        ? 'Wants to send you these files'
        : 'Wants to send you this file';
    case 'active': {
      const parts = [`${percent}%`];
      const chosen = item.files.filter(({ state }) => state !== 'skipped');
      if (chosen.length > 1) {
        const done = chosen.filter(({ state }) => state === 'done').length;
        parts.unshift(`${done.toLocaleString()} of ${chosen.length.toLocaleString()} files`);
      }
      if (item.bytesPerSecond > 0) {
        parts.push(`${formatBytes(item.bytesPerSecond)}/s`);
        const seconds = (item.size - item.bytes) / item.bytesPerSecond;
        if (seconds >= 1) parts.push(`${formatDuration(seconds)} left`);
      }
      return parts.join(' · ');
    }
    case 'interrupted':
      return `Paused at ${percent}%. Continues when the device reconnects.`;
    case 'done': {
      if (item.text) return sending ? 'Delivered' : 'Received';
      const skipped = item.files.filter(({ state }) => state === 'skipped').length;
      const note = skipped > 0 ? `, ${skipped.toLocaleString()} not wanted` : '';
      if (item.savedTo) {
        const elsewhere = item.files.filter(({ downloaded }) => downloaded).length;
        const rest = elsewhere > 0 ? `, ${elsewhere.toLocaleString()} in your downloads` : '';
        return `Verified and saved to ${item.savedTo}${rest}${note}`;
      }
      return `${sending ? 'Delivered' : 'Received'} and verified${note}`;
    }
    case 'declined':
      return 'Declined';
    case 'cancelled':
      return item.error ?? 'Cancelled';
    case 'failed':
      return item.error ?? 'Failed';
  }
}

export function describeFile(file: FileView, item: ItemView['state']): string {
  switch (file.state) {
    case 'done':
      return 'Done';
    case 'skipped':
      return 'Not wanted';
    case 'failed':
      return 'Failed';
    case 'active':
    case 'waiting':
      if (isFinished(item)) return 'Not sent';
      return file.bytes > 0 && file.size > 0
        ? `${Math.floor((file.bytes / file.size) * 100)}%`
        : formatBytes(file.size);
  }
}
