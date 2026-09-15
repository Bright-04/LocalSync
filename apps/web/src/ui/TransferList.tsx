import { formatBytes } from '../lib/format.ts';
import { labelOf } from '../lib/languages.ts';
import { isFinished, type TransferView } from '../lib/session.ts';
import { quietButton } from './styles.ts';
import { TextContent } from './TextContent.tsx';

interface Props {
  transfers: TransferView[];
  onAnswer: (id: string, accept: boolean) => void;
  onCancel: (id: string) => void;
  onDismiss: (id: string) => void;
  onClear: () => void;
}

export function TransferList({ transfers, onAnswer, onCancel, onDismiss, onClear }: Props) {
  const waiting = transfers.filter((t) => t.direction === 'receive' && t.state === 'offered');

  return (
    <section aria-labelledby="files">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="files" className="font-semibold text-white">
          Shared items
        </h2>
        <div className="flex gap-2">
          {waiting.length > 1 && (
            <button
              type="button"
              className={quietButton}
              onClick={() => {
                for (const { id } of waiting) onAnswer(id, true);
              }}
            >
              Accept all {waiting.length}
            </button>
          )}
          {transfers.some(({ state }) => isFinished(state)) && (
            <button type="button" className={quietButton} onClick={onClear}>
              Clear finished
            </button>
          )}
        </div>
      </div>

      <ul className="space-y-3">
        {transfers.map((transfer) => (
          <TransferRow
            key={transfer.id}
            transfer={transfer}
            onAnswer={onAnswer}
            onCancel={onCancel}
            onDismiss={onDismiss}
          />
        ))}
      </ul>
    </section>
  );
}

function TransferRow({
  transfer: t,
  onAnswer,
  onCancel,
  onDismiss,
}: { transfer: TransferView } & Pick<Props, 'onAnswer' | 'onCancel' | 'onDismiss'>) {
  const percent = t.size > 0 ? Math.floor((t.bytes / t.size) * 100) : t.state === 'done' ? 100 : 0;
  const asking = t.direction === 'receive' && t.state === 'offered';

  return (
    <li className="rounded-2xl border border-white/10 bg-white/5 p-5" data-state={t.state}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1 basis-48">
          <p className="truncate font-medium text-white" title={t.name}>
            {t.text ? (labelOf(t.text.language) ?? 'Text') : t.name}
          </p>
          <p className="mt-1 text-sm text-slate-400">
            {t.direction === 'send' ? 'To' : 'From'} {t.peerName} · {formatBytes(t.size)}
          </p>
          <p
            className={`mt-1 text-sm ${t.state === 'failed' ? 'text-rose-400' : 'text-slate-300'}`}
          >
            {describe(t, percent)}
          </p>
        </div>

        <div className="flex gap-2">
          {asking ? (
            <>
              <button type="button" className={quietButton} onClick={() => onAnswer(t.id, true)}>
                Accept
              </button>
              <button type="button" className={quietButton} onClick={() => onAnswer(t.id, false)}>
                Decline
              </button>
            </>
          ) : isFinished(t.state) ? (
            <>
              {t.url && (
                <a href={t.url} download={t.name} className={quietButton}>
                  Save again
                </a>
              )}
              <button type="button" className={quietButton} onClick={() => onDismiss(t.id)}>
                Remove
              </button>
            </>
          ) : (
            <button type="button" className={quietButton} onClick={() => onCancel(t.id)}>
              Cancel
            </button>
          )}
        </div>
      </div>

      {t.text?.content != null && (
        <TextContent content={t.text.content} language={t.text.language} name={t.name} />
      )}

      {(t.state === 'active' || t.state === 'interrupted') && (
        <div
          className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10"
          role="progressbar"
          aria-label={`${t.name} progress`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <div
            className={`h-full ${t.state === 'active' ? 'bg-indigo-500' : 'bg-amber-400'}`}
            style={{ width: `${percent}%` }}
          />
        </div>
      )}
    </li>
  );
}

function describe(t: TransferView, percent: number): string {
  switch (t.state) {
    case 'offered':
      if (t.text) return 'Sending…';
      return t.direction === 'send' ? 'Waiting for them to accept' : 'Wants to send you this file';
    case 'active': {
      const speed = t.bytesPerSecond > 0 ? ` · ${formatBytes(t.bytesPerSecond)}/s` : '';
      return `${percent}%${speed}`;
    }
    case 'interrupted':
      return `Paused at ${percent}%. Continues when the device reconnects.`;
    case 'done':
      if (t.text) return t.direction === 'send' ? 'Delivered' : 'Received';
      return t.direction === 'send' ? 'Delivered and verified' : 'Received and verified';
    case 'declined':
      return 'Declined';
    case 'cancelled':
      return t.error ?? 'Cancelled';
    case 'failed':
      return t.error ?? 'Failed';
  }
}
