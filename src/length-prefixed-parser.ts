import type {
  LengthPrefixedParserOptions,
  LengthPrefixedParserStats,
} from "./types";
import { InternalBuffer } from "./internal-buffer";

/**
 * Length-prefixed parser for protocols with [prefix][length][payload] frame format.
 * Supports asynchronous message verification and callbacks.
 */
export class PrefixLengthParser {
  private readonly options: LengthPrefixedParserOptions;
  private readonly buffer: InternalBuffer;
  private readonly stats: LengthPrefixedParserStats;
  private processing: boolean = false;

  constructor(options: LengthPrefixedParserOptions) {
    if (options.lengthFieldSize < 1) {
      throw new Error("lengthFieldSize must be >= 1");
    }
    if (options.lengthFieldSize > 6) {
      console.warn(
        "lengthFieldSize > 6 may cause precision issues with JavaScript numbers"
      );
    }

    this.options = {
      ...options,
      minPayloadLen: options.minPayloadLen ?? 0,
      maxPayloadLen: options.maxPayloadLen ?? Number.MAX_SAFE_INTEGER,
      maxBufferSize: options.maxBufferSize ?? 64 * 1024,
    };

    this.buffer = new InternalBuffer();
    this.stats = {
      messagesEmitted: 0,
      lenInvalidCount: 0,
      messageInvalidCount: 0,
      resyncCount: 0,
      bufferTruncations: 0,
    };
  }

  getStats(): LengthPrefixedParserStats {
    return { ...this.stats };
  }

  push(data: Uint8Array): void {
    if (data.length === 0) return;

    console.debug(
      `DEBUG: push: received ${data.length} bytes, buffer now ${
        this.buffer.length + data.length
      } bytes`
    );
    this.buffer.append(data);
    this.ensureBufferLimitIfNeeded();

    if (this.processing) {
      return;
    }
    this.processing = true;

    try {
      this.processLoop();
    } finally {
      this.processing = false;
    }
  }

  private processLoop(): void {
    console.debug(
      `DEBUG: processLoop: start with buffer ${this.buffer.length} bytes`
    );
    while (this.buffer.length > 0) {
      const pos = this.buffer.indexOfPrefix(this.options.prefix, 0);
      console.debug(`DEBUG: processLoop: prefix search result: pos=${pos}`);

      if (pos === -1) {
        console.debug(`DEBUG: processLoop: prefix not found, clearing buffer`);
        this.buffer.clearAndKeepTail(this.options.prefix.length - 1);
        return;
      }

      if (pos > 0) {
        console.debug(`DEBUG: processLoop: resync by ${pos} bytes`);
        this.scheduleCallback(this.options.onResync, pos);
        this.buffer.consume(pos);
        continue;
      }

      if (
        !this.buffer.hasNBytesAfter(
          this.options.prefix.length,
          this.options.lengthFieldSize
        )
      ) {
        return;
      }

      const lenFieldData = this.buffer.slice(
        this.options.prefix.length,
        this.options.lengthFieldSize + this.options.prefix.length
      );
      const payloadLen = this.options.parseLength
        ? this.options.parseLength(
            lenFieldData,
            0,
            this.options.lengthFieldSize
          )
        : this.parseLengthLE(lenFieldData, 0, this.options.lengthFieldSize);
      console.debug(`DEBUG: processLoop: parsed payload length ${payloadLen}`);

      if (!this.isValidLength(payloadLen)) {
        console.debug(
          `DEBUG: processLoop: invalid length ${payloadLen}, resyncing`
        );
        this.stats.lenInvalidCount++;

        if (!this.handleLenInvalid()) return;
        continue;
      }

      const totalLen =
        this.options.prefix.length + this.options.lengthFieldSize + payloadLen;

      if (!this.buffer.hasNBytesAfter(0, totalLen)) {
        return;
      }

      const messageData = new Uint8Array(totalLen);
      messageData.set(this.buffer.sliceView(0, totalLen));
      console.debug(
        `DEBUG: processLoop: checking message of ${totalLen} bytes`
      );
      const isValid = this.options.verifyMessage
        ? this.options.verifyMessage(messageData, 0, totalLen)
        : true;
      console.debug(
        `DEBUG: processLoop: message validation result: ${isValid}`
      );

      if (isValid) {
        console.debug(`DEBUG: processLoop: message valid, emitting`);
        this.scheduleCallback(this.options.onMessage, messageData, totalLen);
        this.buffer.consume(totalLen);
        this.stats.messagesEmitted++;
      } else {
        console.debug(`DEBUG: processLoop: message invalid, resyncing`);
        this.stats.messageInvalidCount++;

        if (!this.handleCheckFail()) return;
      }
    }
  }

  private parseLengthLE(buf: Uint8Array, start: number, size: number): number {
    let len = 0;
    for (let i = 0; i < size; i++) {
      const byteVal = buf[start + i];

      len |= byteVal << (8 * i);
    }

    return len;
  }

  private isValidLength(payloadLen: number): boolean {
    const minLen = this.options.minPayloadLen ?? 0;
    const maxLen = this.options.maxPayloadLen ?? Number.MAX_SAFE_INTEGER;
    const isValid = payloadLen >= minLen && payloadLen <= maxLen;

    return isValid;
  }

  private handleLenInvalid(): boolean {
    const nextPos = this.buffer.indexOfPrefix(this.options.prefix, 1);
    console.debug(`DEBUG: handleLenInvalid: next prefix at pos ${nextPos}`);

    if (nextPos === -1) {
      console.debug(
        `DEBUG: handleLenInvalid: no next prefix found, clearing buffer`
      );
      this.scheduleCallback(
        this.options.onError,
        new Error("Invalid length; resync: prefix not found")
      );
      this.buffer.clearAndKeepTail(this.options.prefix.length - 1);
      return false;
    }

    const skipped = 1 + nextPos;
    console.debug(`DEBUG: handleLenInvalid: resync by ${skipped} bytes`);

    this.stats.resyncCount++;

    this.scheduleCallback(this.options.onResync, skipped);
    this.buffer.consume(skipped);
    return true;
  }

  private handleCheckFail(): boolean {
    const nextPos = this.buffer.indexOfPrefix(this.options.prefix, 1);
    console.debug(`DEBUG: handleCheckFail: next prefix at pos ${nextPos}`);

    if (nextPos === -1) {
      console.debug(
        `DEBUG: handleCheckFail: no next prefix found, clearing buffer`
      );
      this.scheduleCallback(
        this.options.onError,
        new Error("Message verification failed")
      );
      this.buffer.clearAndKeepTail(this.options.prefix.length - 1);
      return false;
    }

    const skipped = 1 + nextPos;
    console.debug(`DEBUG: handleCheckFail: resync by ${skipped} bytes`);

    this.stats.resyncCount++;

    this.scheduleCallback(this.options.onResync, skipped);
    this.buffer.consume(skipped);
    return true;
  }

  private ensureBufferLimitIfNeeded(): void {
    const maxBufferSize = this.options.maxBufferSize ?? 64 * 1024;

    if (this.buffer.length > maxBufferSize) {
      const keepTail = Math.min(
        this.options.prefix.length - 1,
        this.buffer.length
      );
      console.debug(
        `DEBUG: ensureBufferLimitIfNeeded: buffer ${this.buffer.length} > ${maxBufferSize}, truncating to ${keepTail} bytes`
      );

      this.buffer.clearAndKeepTail(keepTail);
      this.stats.bufferTruncations++;

      this.scheduleCallback(
        this.options.onError,
        new Error("Buffer overflow: truncated to preserve tail")
      );
    }
  }

  private scheduleCallback<T extends any[]>(
    callback: ((...args: T) => void | Promise<void>) | undefined,
    ...args: T
  ): void {
    if (!callback) return;

    Promise.resolve()
      .then(() => {
        try {
          return callback(...args);
        } catch (error) {
          console.error("Callback execution failed:", error);
        }
      })
      .catch((error) => {
        console.error("Callback scheduling failed:", error);
      });
  }
}
