import {
  type BatchEntry,
  type BatchHead,
  type Channel,
  crc32,
  encode,
  Inbox,
  type Offer,
  type PeerInfo,
  readBatch,
  readOpening,
  receiveFile,
  reportFailure,
  safeFileName,
  sendChoice,
  TransferError,
  uniquePath,
  zipFrame,
} from '@localsync/protocol';
import { chosenFolder, createFolderSink } from './folder.ts';
import { baseName, Item, messageOf } from './items.ts';
import { mediaType } from './photos.ts';
import { createMemorySink, createSink, type FileSink } from './storage.ts';

/** Files the person wants, by position, with the new name or null to keep it. */
export type Chosen = ReadonlyMap<number, string | null>;

/** Decides about a peer. Both may wait until it has proved who it is. */
export interface Policy {
  /** Whether this peer may send anything at all. */
  admit: () => Promise<boolean>;
  autoAccept: () => Promise<boolean>;
}

/** One text or file on its way in. Survives lost connections. */
interface Part {
  sink: FileSink | null;
  storedBlocks: number;
  crc32: number;
  channel: Channel | null;
  /** Ends when the latest attempt has. */
  running: Promise<void>;
  url?: string;
}

interface IncomingText {
  item: Item;
  offer: Offer;
  part: Part;
}

interface IncomingBatch {
  item: Item;
  entries: BatchEntry[];
  /** Where each chosen file is saved. Null until the person answers. */
  paths: Map<number, string> | null;
  answer: (accept: boolean) => void;
  answered: Promise<boolean>;
  parts: Map<number, Part>;
  channel: Channel | null;
  running: Promise<void>;
  zipUrl?: string;
  /** Where the files go. Null means the browser's downloads. */
  folder: FileSystemDirectoryHandle | null;
  /** Names already used in that folder by this batch. */
  taken: Set<string>;
}

const MAX_UNANSWERED = 50;
/** Text arrives without asking, so a peer must not be able to send it forever. */
const MAX_KEPT_TEXTS = 200;
/** Chromium silently drops more downloads than this when they start together. */
const MAX_LOOSE_FILES = 10;

export class Receiver {
  readonly #texts = new Map<string, IncomingText>();
  readonly #batches = new Map<string, IncomingBatch>();
  /** Removed from the list. A late repeat must not bring them back. */
  readonly #removed = new Set<string>();
  readonly #onItem: (item: Item) => void;
  readonly #onChange: () => void;

  constructor(onItem: (item: Item) => void, onChange: () => void) {
    this.#onItem = onItem;
    this.#onChange = onChange;
  }

  /** Takes a channel the peer opened. */
  receive(peer: PeerInfo, channel: Channel, { admit, autoAccept }: Policy): void {
    // Created before the first await, so no message can arrive unheard.
    const inbox = new Inbox(channel);
    void (async () => {
      const opening = await readOpening(inbox);
      if (!(await admit())) channel.send(encode({ type: 'decline' }));
      else if (opening.type === 'batch') await this.#onBatch(peer, inbox, opening, autoAccept);
      else if (opening.kind === 'text') this.#onText(peer, inbox, opening);
      else this.#onFile(peer, inbox, opening);
    })().catch((error) => {
      reportFailure(inbox, error);
      channel.close();
    });
  }

  /** Answers a batch. An empty choice declines it. */
  answer(id: string, chosen: Chosen): void {
    const batch = this.#batches.get(id);
    if (!batch || batch.paths || batch.item.finished) return;
    if (chosen.size > 0) {
      const taken = new Set<string>();
      batch.paths = new Map();
      for (const index of [...chosen.keys()].sort((a, b) => a - b)) {
        const entry = batch.entries[index];
        if (!entry) continue;
        const folder = entry.path.slice(0, entry.path.lastIndexOf('/') + 1);
        const name = chosen.get(index);
        const path = uniquePath(name ? folder + safeFileName(name) : entry.path, taken);
        batch.paths.set(index, path);
        batch.item.updateFile(index, { path });
      }
      batch.item.choose([...batch.paths.keys()], false);
      batch.folder = chosenFolder();
      if (batch.folder) batch.item.update({ savedTo: batch.folder.name });
    }
    batch.answer(chosen.size > 0);
  }

  /** Saves one received file again. */
  async saveFile(id: string, index: number): Promise<void> {
    const batch = this.#batches.get(id);
    const part = batch?.parts.get(index);
    if (!batch || !part?.sink) return;
    if (!part.url) {
      // A neutral type, so a received page can never run on this origin.
      const blob = (await part.sink.result()).slice(0, undefined, 'application/octet-stream');
      part.url = URL.createObjectURL(blob);
    }
    save(part.url, baseName(batch.item.file(index).path));
  }

  /** Saves everything received so far as one ZIP, which keeps folders. */
  async saveZip(id: string): Promise<void> {
    const batch = this.#batches.get(id);
    if (!batch) return;
    if (!batch.zipUrl) {
      const files: { path: string; crc32: number; blob: Blob }[] = [];
      for (const [index, path] of batch.paths ?? []) {
        const part = batch.parts.get(index);
        if (batch.item.file(index).state !== 'done' || !part?.sink) continue;
        files.push({ path, crc32: part.crc32, blob: await part.sink.result() });
      }
      const { headers, trailer } = zipFrame(
        files.map(({ path, crc32: crc, blob }) => ({ path, crc32: crc, size: blob.size })),
      );
      // The browser refers to the stored files, so this copies nothing.
      const pieces = files.flatMap(({ blob }, i) => [headers[i] ?? '', blob]);
      const zip = new Blob([...pieces, ...trailer], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(zip);
      if (batch.item.finished) batch.zipUrl = url;
      else setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
      save(url, zipName([...(batch.paths?.values() ?? [])]));
      return;
    }
    save(batch.zipUrl, zipName([...(batch.paths?.values() ?? [])]));
  }

  /** The received photos and videos, ready for the phone's share sheet. */
  async photos(id: string): Promise<File[]> {
    const files: File[] = [];
    for (const [index, part] of this.#batches.get(id)?.parts ?? []) {
      const { path, state } = this.#batches.get(id)?.item.file(index) ?? {};
      const type = mediaType(path ?? '');
      if (!path || !type || state !== 'done' || !part.sink) continue;
      files.push(new File([await part.sink.result()], baseName(path), { type }));
    }
    return files;
  }

  /** Frees the storage of a cancelled item, except for files that are complete. */
  stop(id: string): void {
    const text = this.#texts.get(id);
    if (text) void text.part.sink?.discard();
    const batch = this.#batches.get(id);
    if (!batch) return;
    batch.answer(false);
    for (const [index, part] of batch.parts) {
      if (batch.item.file(index).state !== 'done') void part.sink?.discard();
    }
  }

  /** Forgets an item and frees everything it stored. */
  remove(id: string): void {
    const batch = this.#batches.get(id);
    if (batch?.zipUrl) URL.revokeObjectURL(batch.zipUrl);
    const text = this.#texts.get(id);
    for (const part of [...(batch?.parts.values() ?? []), ...(text ? [text.part] : [])]) {
      if (part.url) URL.revokeObjectURL(part.url);
      void part.sink?.discard();
    }
    this.#batches.delete(id);
    this.#texts.delete(id);
    this.#removed.add(id);
  }

  removeAll(): void {
    for (const id of [...this.#batches.keys(), ...this.#texts.keys()]) this.remove(id);
  }

  // --- Batches ---------------------------------------------------------------

  async #onBatch(
    peer: PeerInfo,
    inbox: Inbox,
    head: BatchHead,
    autoAccept: () => Promise<boolean>,
  ): Promise<void> {
    const entries = await readBatch(inbox, head);
    const batch = this.#batches.get(head.id) ?? this.#newBatch(peer, head.id, entries);
    if (
      !batch ||
      batch.item.view.peerId !== peer.id ||
      batch.entries.length !== entries.length ||
      (batch.item.finished && batch.item.state !== 'done')
    ) {
      inbox.channel.send(encode({ type: 'decline' }));
      return;
    }
    batch.channel?.close();
    batch.channel = inbox.channel;
    batch.running = batch.running.then(() => this.#runBatch(batch, inbox));
    if (!batch.paths && (await autoAccept())) {
      this.answer(head.id, new Map(entries.map((_, index) => [index, null])));
    }
  }

  #newBatch(peer: PeerInfo, id: string, entries: BatchEntry[]): IncomingBatch | null {
    const unanswered = [...this.#batches.values()].filter((b) => b.item.state === 'offered');
    if (this.#removed.has(id) || this.#texts.has(id) || unanswered.length >= MAX_UNANSWERED) {
      return null;
    }
    let answer: (accept: boolean) => void = () => {};
    const answered = new Promise<boolean>((resolve) => {
      answer = resolve;
    });
    const item = new Item(
      { id, peerId: peer.id, peerName: peer.name, direction: 'receive' },
      entries,
      this.#onChange,
    );
    const batch: IncomingBatch = {
      item,
      entries,
      paths: null,
      answer,
      answered,
      parts: new Map(),
      channel: null,
      running: Promise.resolve(),
      folder: null,
      taken: new Set(),
    };
    this.#batches.set(id, batch);
    this.#onItem(item);
    return batch;
  }

  async #runBatch(batch: IncomingBatch, inbox: Inbox): Promise<void> {
    const { item } = batch;
    const { channel } = inbox;
    inbox.cancelOn(item.abort.signal);
    try {
      const resumed = batch.paths !== null;
      if (!resumed) {
        const accept = await Promise.race([batch.answered, inbox.arrival()]);
        if (accept === undefined) {
          // Before an answer, the only valid news is a cancel or a lost connection.
          await inbox.control();
          throw new TransferError('protocol', 'Protocol error: data before an answer.');
        }
        if (!accept) {
          channel.send(encode({ type: 'decline' }));
          if (!item.finished) item.update({ state: 'declined' });
          return;
        }
      }

      const indices = [...(batch.paths?.keys() ?? [])];
      sendChoice(channel, { indices, resumed });
      if (!item.finished) item.update({ state: 'active' });

      if ((await inbox.control()).type !== 'finish') {
        throw new TransferError('protocol', 'Protocol error: unexpected message.');
      }
      await Promise.all([...batch.parts.values()].map(({ running }) => running));
      this.#finishBatch(batch);
      channel.send(encode({ type: 'done' }));
    } catch (error) {
      if (item.finished) return;
      if (error instanceof TransferError && error.code === 'closed') {
        if (batch.paths) item.update({ state: 'interrupted' });
      } else if (error instanceof TransferError && error.code === 'cancelled') {
        item.update({ state: 'cancelled', error: error.message });
        item.abort.abort();
        this.stop(item.id);
      } else {
        this.#failBatch(batch, error);
      }
    }
  }

  /** The sender has nothing more to send, so files still missing will not come. */
  #finishBatch(batch: IncomingBatch): void {
    const { item } = batch;
    if (item.finished) return;
    let missing = 0;
    for (const index of batch.paths?.keys() ?? []) {
      if (item.file(index).state === 'done') continue;
      item.updateFile(index, { state: 'failed', bytes: 0 });
      missing += 1;
    }
    const total = batch.paths?.size ?? 0;
    if (missing === 0) item.update({ state: 'done' });
    else item.fail(new Error(`${missing} of ${total} files could not be sent.`));
    if (missing < total && savesAsZip(batch)) this.#autoSave(this.saveZip(item.id));
  }

  #failBatch(batch: IncomingBatch, error: unknown): void {
    if (batch.item.finished) return;
    batch.item.fail(error);
    try {
      batch.channel?.send(encode({ type: 'cancel', reason: messageOf(error).slice(0, 200) }));
    } catch {
      // Already closed.
    }
    batch.item.abort.abort();
    this.stop(batch.item.id);
  }

  #onFile(peer: PeerInfo, inbox: Inbox, offer: Offer): void {
    const batch = this.#batches.get(offer.id);
    if (
      !batch?.paths?.has(offer.index) ||
      batch.item.view.peerId !== peer.id ||
      batch.entries[offer.index]?.size !== offer.size ||
      (batch.item.finished && batch.item.state !== 'done')
    ) {
      inbox.channel.send(encode({ type: 'decline' }));
      return;
    }
    let part = batch.parts.get(offer.index);
    if (!part) {
      part = newPart();
      batch.parts.set(offer.index, part);
    }
    this.#run(part, inbox, (current) => this.#runFile(batch, current, inbox, offer));
  }

  async #runFile(batch: IncomingBatch, part: Part, inbox: Inbox, offer: Offer): Promise<void> {
    const { item } = batch;
    const { index } = offer;
    inbox.cancelOn(item.abort.signal);
    try {
      const again = item.file(index).state === 'done';
      if (!again) item.updateFile(index, { state: 'active' });
      part.sink ??= await openSink(batch, index, offer.size);
      await store(part, inbox, offer, item.abort.signal, (bytes) => {
        item.updateFile(index, { bytes });
      });
      if (again || item.finished) return;

      item.updateFile(index, { state: 'done' });
      const inFolder = batch.folder && !item.file(index).downloaded;
      if (!inFolder && !savesAsZip(batch)) this.#autoSave(this.saveFile(item.id, index));
      const chosen = [...(batch.paths?.keys() ?? [])];
      if (chosen.every((i) => item.file(i).state === 'done')) this.#finishBatch(batch);
    } catch (error) {
      if (item.finished) return;
      item.updateFile(index, { state: 'waiting' });
      // The batch channel tells whether this is a pause or the end.
      if (error instanceof TransferError && error.code !== 'corrupt' && error.code !== 'protocol') {
        return;
      }
      this.#failBatch(batch, error);
    }
  }

  #autoSave(saving: Promise<void>): void {
    saving.catch((error) => console.warn('Could not save automatically', error));
  }

  // --- Text ------------------------------------------------------------------

  #onText(peer: PeerInfo, inbox: Inbox, offer: Offer): void {
    const text = this.#texts.get(offer.id) ?? this.#newText(peer, offer);
    if (
      !text ||
      text.item.view.peerId !== peer.id ||
      text.offer.size !== offer.size ||
      text.offer.blockSize !== offer.blockSize ||
      (text.item.finished && text.item.state !== 'done')
    ) {
      inbox.channel.send(encode({ type: 'decline' }));
      return;
    }
    this.#run(text.part, inbox, () => this.#runText(text, inbox));
  }

  #newText(peer: PeerInfo, offer: Offer): IncomingText | null {
    const { id, size, language } = offer;
    if (this.#removed.has(id) || this.#batches.has(id) || this.#texts.size >= MAX_KEPT_TEXTS) {
      return null;
    }
    const item = new Item(
      {
        id,
        peerId: peer.id,
        peerName: peer.name,
        direction: 'receive',
        text: { language, content: null },
      },
      size,
      this.#onChange,
    );
    const text = { item, offer, part: newPart() };
    this.#texts.set(id, text);
    this.#onItem(item);
    return text;
  }

  async #runText({ item, offer, part }: IncomingText, inbox: Inbox): Promise<void> {
    inbox.cancelOn(item.abort.signal);
    try {
      part.sink ??= createMemorySink(offer.size);
      if (!item.finished) item.update({ state: 'active' });
      await store(part, inbox, offer, item.abort.signal, (bytes) => item.update({ bytes }));
      if (item.finished) return;
      const bytes = await (await part.sink.result()).arrayBuffer();
      // `Blob.text` would drop a leading byte order mark.
      const content = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
      item.update({ state: 'done', text: { language: offer.language, content } });
    } catch (error) {
      if (item.finished) return;
      if (error instanceof TransferError && error.code === 'closed') {
        item.update({ state: 'interrupted' });
      } else if (error instanceof TransferError && error.code === 'cancelled') {
        item.update({ state: 'cancelled', error: error.message });
      } else {
        item.fail(error);
      }
    }
  }

  /** One attempt at a time, or two could write the same file. */
  #run(part: Part, inbox: Inbox, attempt: (part: Part) => Promise<void>): void {
    part.channel?.close();
    part.channel = inbox.channel;
    part.running = part.running.then(() => attempt(part));
  }
}

function newPart(): Part {
  return { sink: null, storedBlocks: 0, crc32: 0, channel: null, running: Promise.resolve() };
}

/** Receives into the part's sink, and keeps what is needed to resume. */
async function store(
  part: Part,
  inbox: Inbox,
  offer: Offer,
  signal: AbortSignal,
  onBytes: (bytes: number) => void,
): Promise<void> {
  const { sink } = part;
  if (!sink) throw new Error('Storage is not open.');
  await receiveFile(
    inbox,
    offer,
    {
      write: async (position, data) => {
        // First, because writing hands the memory over to another thread.
        const next = crc32(data, part.crc32);
        await sink.write(position, data);
        part.crc32 = next;
      },
      finish: () => sink.finish(),
    },
    {
      fromBlock: part.storedBlocks,
      signal,
      onStored: (blocks) => {
        part.storedBlocks = blocks;
        onBytes(Math.min(blocks * offer.blockSize, offer.size));
      },
    },
  );
}

async function openSink(batch: IncomingBatch, index: number, size: number): Promise<FileSink> {
  const { item, folder, taken } = batch;
  if (folder) {
    try {
      const sink = await createFolderSink(folder, item.file(index).path, taken);
      item.updateFile(index, { path: sink.path });
      return sink;
    } catch (error) {
      // Some names are not allowed there, or the folder is gone.
      console.warn('Could not write to the folder, downloading instead', error);
      item.updateFile(index, { downloaded: true });
    }
  }
  return createSink(`${item.id}-${index}`, size);
}

function savesAsZip({ paths, folder }: IncomingBatch): boolean {
  if (!paths || folder) return false;
  return paths.size > MAX_LOOSE_FILES || [...paths.values()].some((path) => path.includes('/'));
}

/** Named after the folder when everything is in one. */
function zipName(paths: string[]): string {
  const folders = new Set(paths.map((path) => path.slice(0, path.indexOf('/') + 1)));
  const [folder] = folders;
  return folders.size === 1 && folder ? `${folder.slice(0, -1)}.zip` : 'LocalSync files.zip';
}

export function save(url: string, name: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
}
