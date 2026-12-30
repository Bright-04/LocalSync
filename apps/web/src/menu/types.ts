import type { Clip } from '../lib/clipboard.ts';
import type { SavedEntry } from '../lib/history.ts';
import type { TrustedDevice } from '../lib/trust.ts';
import type { SilverName } from './icons.tsx';

export type CategoryId = 'devices' | 'send' | 'activity' | 'share' | 'settings';

export interface MenuItem {
  id: string;
  title: string;
  detail: string;
  icon: SilverName;
  /** Background of the icon, for files. */
  tint?: string;
  /** A tick on the icon. */
  ticked?: boolean;
  /** From 0 to 1, while something is on its way. */
  progress?: number;
  /** A connected device. Files can be dropped on it. */
  peerId?: string;
  onOpen: () => void;
}

export interface Category {
  id: CategoryId;
  title: string;
  icon: SilverName;
  /** How many items are waiting or on their way. */
  badge?: number;
  /** Shows the details of every item, not only of the selected one. */
  detailed?: boolean;
  items: MenuItem[];
}

export type PanelState =
  | { kind: 'device' | 'verify'; peerId: string }
  /** A saved device that has not come to the common room yet. */
  | { kind: 'waiting'; device: TrustedDevice }
  | { kind: 'compose'; clip: Clip; peerId?: string | undefined }
  | { kind: 'item'; id: string }
  | { kind: 'entry'; entry: SavedEntry }
  /** `consequence` says what stops when the person leaves. */
  | { kind: 'leave'; consequence: string; onLeave: () => void }
  | {
      kind:
        | 'add'
        | 'code'
        | 'no-device'
        | 'share'
        | 'link'
        | 'name'
        | 'colour'
        | 'trophies'
        | 'update'
        | 'save-to'
        | 'clear-history';
    };
