/**
 * Internal buffer management for efficient parsing operations.
 * Uses a single Uint8Array with start/end pointers to minimize copying.
 */
export class InternalBuffer {
  private _buf: Uint8Array;
  private start: number = 0;
  private end: number = 0;

  constructor(initialCapacity: number = 1024) {
    this._buf = new Uint8Array(initialCapacity);
  }

  get length(): number {
    return this.end - this.start;
  }

  get buf(): Uint8Array {
    return this._buf;
  }

  append(data: Uint8Array): void {
    if (data.length === 0) return;

    if (this.start === 0 && this.end === 0) {
      this._buf = data.slice();
      this.end = data.length;
      return;
    }

    const requiredCapacity = this.end - this.start + data.length;
    if (requiredCapacity <= this._buf.length) {
      if (this.start > 0) {
        this._buf.copyWithin(0, this.start, this.end);
        this.end = this.end - this.start;
        this.start = 0;
      }
    } else {
      const newCapacity = Math.max(requiredCapacity, this._buf.length * 2);
      const newBuf = new Uint8Array(newCapacity);
      newBuf.set(this._buf.subarray(this.start, this.end));
      this._buf = newBuf;
      this.end = this.end - this.start;
      this.start = 0;
    }

    this._buf.set(data, this.end);
    this.end += data.length;
  }

  slice(start: number, end: number): Uint8Array {
    return this._buf.slice(start + this.start, end + this.start);
  }

  sliceView(offsetFromStart: number, length: number): Uint8Array {
    return this._buf.subarray(
      this.start + offsetFromStart,
      this.start + offsetFromStart + length,
    );
  }

  consume(n: number): void {
    this.start += n;
    if (this.start === this.end) {
      this.start = 0;
      this.end = 0;
    } else if (this.start > this._buf.length / 2) {
      this._buf.copyWithin(0, this.start, this.end);
      this.end = this.end - this.start;
      this.start = 0;
    }
  }

  clearAndKeepTail(k: number): void {
    const keepStart = Math.max(0, this.end - k);
    const newBuf = new Uint8Array(this._buf.subarray(keepStart, this.end));
    this._buf = newBuf;
    this.start = 0;
    this.end = newBuf.length;
  }

  indexOfPrefix(prefix: Uint8Array, fromOffset: number = 0): number {
    const searchStart = this.start + fromOffset;
    const searchEnd = this.end - prefix.length + 1;

    for (let i = searchStart; i < searchEnd; i++) {
      if (this._buf[i] === prefix[0]) {
        let match = true;
        for (let j = 1; j < prefix.length; j++) {
          if (this._buf[i + j] !== prefix[j]) {
            match = false;
            break;
          }
        }
        if (match) {
          return i - this.start;
        }
      }
    }
    return -1;
  }

  hasNBytesAfter(offset: number, n: number): boolean {
    return this.length - offset >= n;
  }
}
