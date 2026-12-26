// Little-endian numbers and strings, read from bytes with their bounds checked.

/** What's thrown if a file isn't a PE file, or if what was asked for is broken in it. */
export class PEError extends Error {
  override name = "PEError";
}

export const hex = (n: number | bigint): string => "0x" + n.toString(16);

// (It's everywhere, but only the DOM's and Node.js's types have it.)
declare const TextDecoder: new (
  label: string,
  options?: { fatal: boolean },
) => { decode(bytes: Uint8Array): string };

/** One character for each byte, or for each two of them. */
function characters(codes: Uint8Array | Uint16Array): string {
  let s = "";
  for (let n = 0; n < codes.length; n += 4096)
    s += String.fromCharCode(...codes.subarray(n, n + 4096));
  return s;
}

/**
 * UTF-8, or, if it's not that, a character for each byte: names in old files
 * are in whichever code page their author had, and shouldn't become the same.
 */
export function text(bytes: Uint8Array): string {
  if (bytes.every((b) => b < 0x80)) return characters(bytes);
  try {
    // (A copy: decoders don't take shared memory.)
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes.slice());
  } catch {
    return characters(bytes);
  }
}

export class Data {
  readonly bytes: Uint8Array;
  readonly #view: DataView;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get length(): number {
    return this.bytes.length;
  }

  #check(offset: number, size: number): number {
    if (offset < 0 || offset + size > this.length)
      throw new PEError(
        `${size} bytes at ${hex(offset)} are past the end, at ${hex(this.length)}`,
      );
    return offset;
  }

  u8(offset: number): number {
    return this.#view.getUint8(this.#check(offset, 1));
  }
  u16(offset: number): number {
    return this.#view.getUint16(this.#check(offset, 2), true);
  }
  u32(offset: number): number {
    return this.#view.getUint32(this.#check(offset, 4), true);
  }
  u64(offset: number): bigint {
    return this.#view.getBigUint64(this.#check(offset, 8), true);
  }
  /** What's as wide as an address: 64 bits, or 32. */
  word(offset: number, wide: boolean): bigint {
    return wide ? this.u64(offset) : BigInt(this.u32(offset));
  }

  slice(offset: number, size: number): Uint8Array {
    this.#check(offset, size);
    return this.bytes.subarray(offset, offset + size);
  }

  /** UTF-16, that many units of it. */
  utf16(offset: number, length: number): string {
    this.#check(offset, 2 * length);
    const units = new Uint16Array(length);
    for (let n = 0; n < length; n++) units[n] = this.u16(offset + 2 * n);
    return characters(units);
  }
}
