/**
 * - `closed`: the connection dropped. The transfer can resume.
 * - `cancelled`: a person or the other side stopped it.
 * - `corrupt`: a block did not match its checksum.
 * - `protocol`: the other side sent something invalid.
 */
export type TransferErrorCode = 'closed' | 'cancelled' | 'corrupt' | 'protocol';

export class TransferError extends Error {
  constructor(
    readonly code: TransferErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'TransferError';
  }
}
