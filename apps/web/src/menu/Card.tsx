import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { type ItemView, titleOf } from '../lib/items.ts';
import type { PeerView } from '../lib/session.ts';
import { CopyButton } from '../ui/CopyButton.tsx';
import { primaryButton, quietButton } from '../ui/styles.ts';
import { aboutItem } from './describe.ts';

interface FrameProps {
  title: string;
  /** How many other cards come after this one. */
  more: number;
  onClose?: () => void;
  detail?: ReactNode;
  children: ReactNode;
}

/** Comes in at the top. It never takes the focus away from what the person is doing. */
function Card({ title, more, onClose, detail, children }: FrameProps) {
  return (
    <aside className="card" data-testid="card" aria-label={title}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-bold [overflow-wrap:anywhere]">{title}</p>
          {detail}
          {more > 0 && <p className="text-sm">{more.toLocaleString()} more waiting</p>}
        </div>
        {onClose && (
          <button
            type="button"
            aria-label="Close"
            className="-mt-2 -mr-3 grid size-11 shrink-0 place-items-center"
            onClick={onClose}
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-2 *:flex-auto">{children}</div>
    </aside>
  );
}

interface OfferProps {
  item: ItemView;
  more: number;
  onAccept: () => void;
  onDecline: () => void;
  onChoose: () => void;
}

export function OfferCard({ item, more, onAccept, onDecline, onChoose }: OfferProps) {
  return (
    <Card title={titleOf(item)} more={more} detail={<p>{aboutItem(item)}</p>}>
      <button type="button" className={primaryButton} onClick={onAccept}>
        Accept
      </button>
      <button type="button" className={quietButton} onClick={onDecline}>
        Decline
      </button>
      <button type="button" className={quietButton} onClick={onChoose}>
        {item.files.length > 1 ? 'Choose or rename' : 'Rename'}
      </button>
    </Card>
  );
}

interface TextProps {
  item: ItemView;
  content: string;
  more: number;
  onOpen: () => void;
  onClose: () => void;
}

/** A glance at the start is enough here. The whole text is one press away. */
const PREVIEW = 300;

export function TextCard({ item, content, more, onOpen, onClose }: TextProps) {
  return (
    <Card
      title={`${titleOf(item)} from ${item.peerName}`}
      more={more}
      onClose={onClose}
      detail={
        <p className="line-clamp-3 whitespace-pre-wrap [overflow-wrap:anywhere]">
          {content.slice(0, PREVIEW)}
        </p>
      }
    >
      <CopyButton text={content} label="Copy" />
      <button type="button" className={primaryButton} onClick={onOpen}>
        Open
      </button>
    </Card>
  );
}

interface RequestProps {
  guest: PeerView;
  more: number;
  onAnswer: (allow: boolean) => void;
}

export function RequestCard({ guest, more, onAnswer }: RequestProps) {
  return (
    <Card title={`${guest.name} opened your link`} more={more}>
      <button
        type="button"
        aria-label={`Allow ${guest.name}`}
        className={primaryButton}
        onClick={() => onAnswer(true)}
      >
        Allow
      </button>
      <button
        type="button"
        aria-label={`Refuse ${guest.name}`}
        className={quietButton}
        onClick={() => onAnswer(false)}
      >
        Refuse
      </button>
    </Card>
  );
}
