// VS_VERSIONINFO: what Windows shows as a file's details.
import { Data, PEError } from "./data.js";

export interface VersionStrings {
  /** A LANGID. */
  language: number;
  codePage: number;
  strings: { readonly [name: string]: string | undefined };
}

export interface VersionInfo {
  /** "10.0.19041.1": that of the numbers, which the strings may differ from. */
  fileVersion: string;
  productVersion: string;
  /** VS_FF_...: 1 is a debug build, 2 a prerelease. */
  flags: number;
  /** VOS_... */
  os: number;
  /** VFT_...: 1 is an application, 2 a DLL, 3 a driver. */
  type: number;
  subtype: number;
  /** CompanyName, FileDescription, ProductName and the like, in the first language there is. */
  strings: VersionStrings["strings"];
  /** The same in all languages there are. */
  tables: VersionStrings[];
}

/** What all of it is made of: a key, a value, and more of the same. */
interface Block {
  key: string;
  /** Where the value begins, and where the block ends. */
  value: number;
  end: number;
  /** How long it says the value is: bytes, or characters if it's text. */
  length: number;
}

const align = (n: number): number => (n + 3) & ~3;

function block(d: Data, at: number): Block {
  const end = at + d.u16(at);
  let zero = at + 6;
  while (d.u16(zero) !== 0) zero += 2;
  if (end < zero + 2 || end > d.length)
    throw new PEError("the version's blocks don't fit in each other");
  return {
    key: d.utf16(at + 6, (zero - at - 6) / 2),
    value: align(zero + 2),
    end,
    length: d.u16(at + 2),
  };
}

/** The blocks from there on. */
function* blocks(d: Data, at: number, end: number): Generator<Block> {
  while (at + 6 <= end && d.u16(at) !== 0) {
    const b = block(d, at);
    yield b;
    at = align(b.end);
  }
}

/** A string's value: up to a 0 or the block's end, as its length is counted in different ways. */
function value(d: Data, b: Block): string {
  let end = b.value;
  while (end + 2 <= b.end && d.u16(end) !== 0) end += 2;
  return d.utf16(b.value, (end - b.value) / 2);
}

export function readVersion(bytes: Uint8Array): VersionInfo {
  const d = new Data(bytes);
  const root = block(d, 0);
  const fixed = root.value;
  if (root.length < 52 || d.u32(fixed) !== 0xfeef04bd)
    throw new PEError("the version has no numbers");
  const version = (at: number): string =>
    [at + 2, at, at + 6, at + 4].map((n) => d.u16(fixed + n)).join(".");
  const tables: VersionStrings[] = [];
  for (const info of blocks(d, align(fixed + root.length), root.end)) {
    if (info.key !== "StringFileInfo") continue;
    for (const table of blocks(d, info.value, info.end)) {
      const id = parseInt(table.key, 16);
      tables.push({
        language: id >>> 16,
        codePage: id & 0xffff,
        strings: Object.fromEntries(
          Array.from(blocks(d, table.value, table.end), (s) => [
            s.key,
            s.length === 0 ? "" : value(d, s),
          ]),
        ),
      });
    }
  }
  return {
    fileVersion: version(8),
    productVersion: version(16),
    flags: d.u32(fixed + 24) & d.u32(fixed + 28),
    os: d.u32(fixed + 32),
    type: d.u32(fixed + 36),
    subtype: d.u32(fixed + 40),
    strings: tables[0]?.strings ?? {},
    tables,
  };
}
