// The debug directory; most of all, where a file's PDB is.
import { DebugType, Directory } from "./constants.js";
import { Data, text } from "./data.js";
import type { Image } from "./image.js";

export interface Pdb {
  /** Often that on the machine it was built on. */
  path: string;
  /** What the PDB has to have, too: a GUID, or, before Visual C++ 7, 8 hexadecimal digits. */
  signature: string;
  age: number;
}

export interface DebugEntry {
  readonly type: DebugType;
  readonly timeDateStamp: number;
  readonly majorVersion: number;
  readonly minorVersion: number;
  /** 0 if it's in the file only. */
  readonly rva: number;
  readonly fileOffset: number;
  readonly size: number;
  readonly data: Uint8Array;
  /** What `CodeView`'s data says. */
  readonly pdb: Pdb | undefined;
}

const digits = (n: number, length: number): string =>
  n.toString(16).toUpperCase().padStart(length, "0");

function guid(d: Data, at: number): string {
  const bytes = Array.from(d.slice(at + 8, 8), (b) => digits(b, 2)).join("");
  return [
    digits(d.u32(at), 8),
    digits(d.u16(at + 4), 4),
    digits(d.u16(at + 6), 4),
    bytes.slice(0, 4),
    bytes.slice(4),
  ].join("-");
}

function readPdb(bytes: Uint8Array): Pdb | undefined {
  const d = new Data(bytes);
  const path = (at: number): string => {
    const end = bytes.indexOf(0, at);
    return text(bytes.subarray(at, end < 0 ? undefined : end));
  };
  switch (d.length >= 4 ? d.u32(0) : 0) {
    case 0x53445352: // "RSDS"
      return { path: path(24), signature: guid(d, 4), age: d.u32(20) };
    case 0x3031424e: // "NB10"
      return {
        path: path(16),
        signature: digits(d.u32(8), 8),
        age: d.u32(12),
      };
  }
  return undefined;
}

export function readDebug(image: Image): DebugEntry[] {
  const directory = image.directory(Directory.Debug);
  if (!directory) return [];
  const d = image.data(directory.rva, directory.size);
  return Array.from({ length: Math.floor(d.length / 28) }, (_, n) => {
    const at = 28 * n;
    return {
      type: d.u32(at + 12),
      timeDateStamp: d.u32(at + 4),
      majorVersion: d.u16(at + 8),
      minorVersion: d.u16(at + 10),
      rva: d.u32(at + 20),
      fileOffset: d.u32(at + 24),
      size: d.u32(at + 16),
      get data() {
        return image.file.slice(this.fileOffset, this.size);
      },
      get pdb() {
        return this.type === DebugType.CodeView
          ? readPdb(this.data)
          : undefined;
      },
    };
  });
}
