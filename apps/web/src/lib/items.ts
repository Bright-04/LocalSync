import { TransferError } from '@localsync/protocol';

export type ItemState =
  /** Sending: the other person has not answered. Receiving: this person has not. */
  | 'offered'
  | 'active'
  /** The connection dropped. Continues by itself when the device returns. */
  | 'interrupted'
  | 'done'
  | 'declined'
  | 'cancelled'
  | 'failed';

export interface FileView {
  /** Relative, with `/` between folders. */
  path: string;
  size: number;
  bytes: number;
  /** `skipped` files were not chosen by the receiver. */
  state: 'waiting' | 'active' | 'done' | 'skipped' | 'failed';
}

/** One thing in the list: a text, or a batch of files sent together. */
export interface ItemView {
  id: string;
  peerId: string;
  peerName: string;
  direction: 'send' | 'receive';
  state: ItemState;
  error?: string;
  /** Total of the chosen files. */
  size: number;
  bytes: number;
  bytesPerSecond: number;
  /** Empty for text. */
  files: readonly FileView[];
  /** Incoming text has no content until it is complete. */
  text?: { language: string; content: string | null };
}

export const isFinished = (state: ItemState): boolean =>
  state === 'done' || state === 'declined' || state === 'cancelled' || state === 'failed';

export class Item {
  readonly abort = new AbortController();
  readonly #onChange: () => void;
  readonly #files: FileView[];
  #view: ItemView;
  #filesChanged = false;
  #rate = { at: performance.now(), bytes: 0 };

  constructor(
    view: Omit<ItemView, 'state' | 'size' | 'bytes' | 'bytesPerSecond' | 'files'>,
    content: number | readonly { path: string; size: number }[],
    onChange: () => void,
  ) {
    this.#onChange = onChange;
    this.#files =
      typeof content === 'number'
        ? []
        : content.map(({ path, size }) => ({ path, size, bytes: 0, state: 'waiting' }));
    this.#view = {
      ...view,
      state: 'offered',
      size:
        typeof content === 'number' ? content : content.reduce((sum, { size }) => sum + size, 0),
      bytes: 0,
      bytesPerSecond: 0,
      files: this.#files,
    };
  }

  get id(): string {
    return this.#view.id;
  }

  get state(): ItemState {
    return this.#view.state;
  }

  get finished(): boolean {
    return isFinished(this.#view.state);
  }

  /** Without `files`, because the list in here is only as new as the last snapshot. */
  get view(): Omit<ItemView, 'files'> {
    return this.#view;
  }

  /** Always current, so it must not reach React. Use `snapshot` there. */
  get files(): readonly FileView[] {
    return this.#files;
  }

  /** The same object until something changes. */
  snapshot(): ItemView {
    if (this.#filesChanged) {
      this.#filesChanged = false;
      this.#view = { ...this.#view, files: [...this.#files] };
    }
    return this.#view;
  }

  file(index: number): FileView {
    const file = this.#files[index];
    if (!file) throw new RangeError(`No file ${index}`);
    return file;
  }

  update(change: Partial<Omit<ItemView, 'files'>>): void {
    this.#view = { ...this.#view, ...change };
    this.#onChange();
  }

  updateFile(index: number, change: Partial<FileView>): void {
    const before = this.file(index);
    const after = { ...before, ...change };
    this.#files[index] = after;
    this.#filesChanged = true;
    if (after.bytes !== before.bytes) this.#progress(this.#view.bytes + after.bytes - before.bytes);
    else this.#onChange();
  }

  /** Marks what the receiver wants. Finished files stay finished unless `restart` is set. */
  choose(indices: readonly number[], restart: boolean): void {
    const chosen = new Set(indices);
    let size = 0;
    for (const [index, file] of this.#files.entries()) {
      if (!chosen.has(index)) this.updateFile(index, { state: 'skipped', bytes: 0 });
      else {
        size += file.size;
        if (restart || file.state === 'skipped') {
          this.updateFile(index, { state: 'waiting', bytes: 0 });
        }
      }
    }
    this.update({ size, state: 'active' });
  }

  fail(error: unknown): void {
    this.update({ state: 'failed', error: messageOf(error) });
  }

  #progress(bytes: number): void {
    const now = performance.now();
    const elapsed = now - this.#rate.at;
    let { bytesPerSecond } = this.#view;
    if (elapsed > 400) {
      const current = Math.max(0, ((bytes - this.#rate.bytes) * 1000) / elapsed);
      // The first sample after a pause says nothing about speed.
      if (elapsed < 3000) {
        bytesPerSecond = bytesPerSecond ? bytesPerSecond * 0.6 + current * 0.4 : current;
      }
      this.#rate = { at: now, bytes };
    }
    this.update({ bytes, bytesPerSecond });
  }
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function cancelled(): TransferError {
  return new TransferError('cancelled', 'Cancelled.');
}
