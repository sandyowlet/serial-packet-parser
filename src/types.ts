/**
 * Configuration options for the length-prefixed parser.
 */
export interface LengthPrefixedParserOptions {
  /** The prefix bytes that mark the start of each frame. */
  prefix: Uint8Array;

  /** Size of the length field in bytes. Must be >= 1. */
  lengthFieldSize: number;

  /**
   * Optional custom length parsing function. If not provided, uses default little-endian parsing.
   * @param buf - Buffer containing the length field
   * @param start - Start offset in the buffer
   * @param size - Size of the length field in bytes
   * @returns Parsed length value
   */
  parseLength?: (buf: Uint8Array, start: number, size: number) => number;

  /** Minimum allowed payload length. Defaults to 0. */
  minPayloadLen?: number;

  /** Maximum allowed payload length. Defaults to Number.MAX_SAFE_INTEGER. */
  maxPayloadLen?: number;

  /** Maximum buffer size in bytes. Defaults to 64KB. */
  maxBufferSize?: number;

  /**
   * Optional message verification function. Receives a contiguous copy of the entire frame.
   * @param buf - The complete message buffer
   * @param start - Start offset (usually 0)
   * @param totalLen - Total length of the message
   * @returns true if message is valid, false otherwise.
   */
  verifyMessage?: (buf: Uint8Array, start: number, totalLen: number) => boolean;

  /**
   * Callback fired when a valid message is parsed.
   * @param message - Complete message buffer (safe to retain)
   * @param totalLen - Total length of the message
   */
  onMessage?: (message: Uint8Array, totalLen: number) => void | Promise<void>;

  /**
   * Callback fired when an error occurs.
   * @param err - The error that occurred
   */
  onError?: (err: Error) => void | Promise<void>;

  /**
   * Callback fired when parser resyncs after an error.
   * @param skippedBytes - Number of bytes skipped during resync
   */
  onResync?: (skippedBytes: number) => void | Promise<void>;
}

/**
 * Statistics tracking for length-prefixed parser operations.
 */
export interface LengthPrefixedParserStats {
  /** Number of messages successfully emitted. */
  messagesEmitted: number;

  /** Number of times invalid length was encountered. */
  lenInvalidCount: number;

  /** Number of times message verification failed. */
  messageInvalidCount: number;

  /** Number of resync operations performed. */
  resyncCount: number;

  /** Number of buffer truncation operations due to overflow. */
  bufferTruncations: number;
}
