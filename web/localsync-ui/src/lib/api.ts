export interface Peer {
  id: string;
  alias: string;
  displayId: string;
  mnemonic: string;
  address: string;
  port: number;
  deviceType: string;
  /** "LocalSync" or "LocalSendCompat" — drives the trust badge. */
  protocol: string;
  lastSeen: string;
}

export type TransferState =
  | 'Pending'
  | 'Active'
  | 'Paused'
  | 'Verifying'
  | 'Completed'
  | 'Failed'
  | 'Cancelled';

export interface Transfer {
  id: string;
  fileName: string;
  totalSize: number;
  transferredSize: number;
  /** A name, never an ordinal: adding a state must not silently shift meaning. */
  state: TransferState;
  targetDeviceId: string | null;
  createdAt: string;
  completedAt: string | null;
  errorMessage: string | null;
}

export interface DaemonInfo {
  deviceId: string;
  displayId: string;
  mnemonic: string;
  alias: string;
  version: string;
  receiveDirectory: string;
}

const BASE = '/api/localsync/v1';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** The daemon's own explanation of a failure, when it sent one. */
async function errorText(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { message?: string | null; detail?: string | null };
    return body.message || body.detail || null;
  } catch {
    return null;
  }
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE}${path}`, init);
  if (!response.ok) {
    const reason = await errorText(response);
    throw new ApiError(reason ?? `${init?.method ?? 'GET'} ${path} failed`, response.status);
  }
  return (await response.json()) as T;
}

export const api = {
  peers: () => json<Peer[]>('/peers'),
  transfers: () => json<Transfer[]>('/transfers'),
  info: () => json<DaemonInfo>('/info'),
};

/**
 * Sends a file to a peer through the local daemon.
 *
 * The daemon relays the body to the peer and answers only once the peer has the
 * whole file, so a resolved promise means delivered, not merely uploaded.
 */
export async function uploadFile(peerId: string, file: File, signal?: AbortSignal): Promise<void> {
  const url = `${BASE}/peers/${encodeURIComponent(peerId)}/files?name=${encodeURIComponent(file.name)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: file,
    ...(signal ? { signal } : {}),
  });

  if (!response.ok) {
    const reason = await errorText(response);
    throw new ApiError(reason ?? `Sending ${file.name} failed`, response.status);
  }
}
