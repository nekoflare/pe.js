// The file by relative virtual addresses (RVAs): offsets in the image that's
// in memory once it's loaded. Everything but the headers is found by those.
import type { Directory } from "./constants.js";
import { Data, PEError, hex, text } from "./data.js";
import { PE32_PLUS, extent } from "./headers.js";
import type { DataDirectory, Headers, Section } from "./headers.js";

/** Names longer than this aren't names. */
const LONGEST = 0x10000;

/** A part of the image, and what the file has of it: from where on, and how much. */
interface Region {
  /** Undefined: it's the headers. */
  section: Section | undefined;
  rva: number;
  size: number;
  offset: number;
  backed: number;
}

export class Image {
  /** Whether addresses have 64 bits. */
  readonly wide: boolean;
  /** How many bytes those are. */
  readonly word: 4 | 8;
  readonly #regions: Region[];

  constructor(
    readonly file: Data,
    readonly headers: Headers,
    readonly sections: readonly Section[],
  ) {
    const { magic, sizeOfHeaders, sectionAlignment } = headers.optional;
    this.wide = magic === PE32_PLUS;
    this.word = this.wide ? 8 : 4;
    this.#regions = sections.map((s) => ({
      section: s,
      rva: s.rva,
      size: extent(sectionAlignment, s.virtualSize, s.fileSize),
      offset: s.data.byteOffset - file.bytes.byteOffset,
      // (Not `data`'s length: that's less if the file was cut off.)
      backed: s.fileOffset === 0 ? 0 : s.fileSize,
    }));
    this.#regions.push({
      section: undefined,
      rva: 0,
      size: sizeOfHeaders,
      offset: 0,
      backed: sizeOfHeaders,
    });
  }

  #find(rva: number): Region | undefined {
    return this.#regions.find((r) => rva >= r.rva && rva < r.rva + r.size);
  }
  #region(rva: number): Region {
    const found = this.#find(rva);
    if (!found) throw new PEError(`there's nothing at RVA ${hex(rva)}`);
    return found;
  }

  section(rva: number): Section | undefined {
    return this.#find(rva)?.section;
  }

  /** A data directory, if there is one. */
  directory(which: Directory): DataDirectory | undefined {
    const found = this.headers.optional.dataDirectories[which];
    return found && found.rva !== 0 ? found : undefined;
  }

  /** Where in the file that is, if it's in the file. */
  offset(rva: number): number | undefined {
    const r = this.#find(rva);
    if (!r || rva - r.rva >= r.backed) return undefined;
    const offset = r.offset + rva - r.rva;
    return offset < this.file.length ? offset : undefined;
  }

  /** What's there once it's loaded: a view of the file, unless there are zeros the file doesn't have. */
  bytes(rva: number, size: number): Uint8Array {
    if (size === 0) return new Uint8Array(0);
    const r = this.#region(rva);
    const from = rva - r.rva;
    if (from + size > r.size)
      throw new PEError(
        `${size} bytes at RVA ${hex(rva)} are past their section's end`,
      );
    const there = Math.min(Math.max(r.backed - from, 0), size);
    const found = there ? this.file.slice(r.offset + from, there) : undefined;
    if (found && there === size) return found;
    const bytes = new Uint8Array(size);
    if (found) bytes.set(found);
    return bytes;
  }

  /** The same, to read numbers from: tables that are larger than the file are made up. */
  data(rva: number, size: number): Data {
    if (size > this.file.length)
      throw new PEError(`${size} bytes at RVA ${hex(rva)} aren't in the file`);
    return new Data(this.bytes(rva, size));
  }

  /** Bytes up to the first 0. */
  string(rva: number): string {
    const r = this.#region(rva);
    const from = rva - r.rva;
    if (from >= r.backed) return "";
    const start = r.offset + from;
    const end = Math.min(
      r.offset + Math.min(r.backed, r.size),
      start + LONGEST,
      this.file.length,
    );
    const bytes = this.file.bytes.subarray(start, end);
    const length = bytes.indexOf(0);
    if (length >= 0) return text(bytes.subarray(0, length));
    // (The zeros after what the file has of a section end it, too.)
    if (end === r.offset + r.backed && r.backed < r.size) return text(bytes);
    throw new PEError(`the string at RVA ${hex(rva)} has no end`);
  }

  /** The RVA of an address, as the file has it: for an image at its preferred base. 0 stays 0. */
  rva(address: bigint): number {
    if (address === 0n) return 0;
    const rva = address - this.headers.optional.imageBase;
    if (rva < 0n || rva > 0xffffffffn)
      throw new PEError(`the address ${hex(address)} isn't in the image`);
    return Number(rva);
  }
}
