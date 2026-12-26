// What a file begins with: the DOS header, which says where the others are,
// the file header, the optional header (which isn't) and the sections' table.
import { SectionFlags } from "./constants.js";
import type { Machine, Subsystem } from "./constants.js";
import { Data, PEError, hex, text } from "./data.js";

/** IMAGE_FILE_HEADER */
export interface FileHeader {
  machine: Machine;
  numberOfSections: number;
  /** Seconds since 1970, or, in files whose build is reproducible, a hash. */
  timeDateStamp: number;
  pointerToSymbolTable: number;
  numberOfSymbols: number;
  sizeOfOptionalHeader: number;
  /** See `FileFlags`. */
  characteristics: number;
}

/** IMAGE_DATA_DIRECTORY */
export interface DataDirectory {
  rva: number;
  size: number;
}

export interface Version {
  major: number;
  minor: number;
}

/** IMAGE_OPTIONAL_HEADER, 32's or 64's: what's an address's size in it is a bigint in either. */
export interface OptionalHeader {
  /** 0x10b: PE32; 0x20b: PE32+, whose addresses have 64 bits. */
  magic: number;
  linkerVersion: Version;
  sizeOfCode: number;
  sizeOfInitializedData: number;
  sizeOfUninitializedData: number;
  addressOfEntryPoint: number;
  baseOfCode: number;
  /** Only in PE32. */
  baseOfData: number | undefined;
  imageBase: bigint;
  sectionAlignment: number;
  fileAlignment: number;
  operatingSystemVersion: Version;
  imageVersion: Version;
  subsystemVersion: Version;
  win32VersionValue: number;
  sizeOfImage: number;
  sizeOfHeaders: number;
  checkSum: number;
  subsystem: Subsystem;
  /** See `DllFlags`. */
  dllCharacteristics: number;
  sizeOfStackReserve: bigint;
  sizeOfStackCommit: bigint;
  sizeOfHeapReserve: bigint;
  sizeOfHeapCommit: bigint;
  loaderFlags: number;
  /** 16 at the most; see `Directory` for which is which. */
  dataDirectories: readonly DataDirectory[];
}

export interface Headers {
  /** Where they are: that of "PE\0\0" in the file. */
  offset: number;
  file: FileHeader;
  optional: OptionalHeader;
}

/** IMAGE_SECTION_HEADER */
export interface Section {
  name: string;
  rva: number;
  /** How much of the image's memory it takes; more than `fileSize`: the rest is zeros. */
  virtualSize: number;
  fileOffset: number;
  fileSize: number;
  /** See `SectionFlags`. */
  characteristics: number;
  readable: boolean;
  writable: boolean;
  executable: boolean;
  /** What the file has of it: a view, not a copy. */
  data: Uint8Array;
}

const PE32 = 0x10b;
export const PE32_PLUS = 0x20b;
/** Alignment of sections below which files aren't mapped by pages. */
const PAGE = 0x1000;

function readFileHeader(d: Data, at: number): FileHeader {
  return {
    machine: d.u16(at),
    numberOfSections: d.u16(at + 2),
    timeDateStamp: d.u32(at + 4),
    pointerToSymbolTable: d.u32(at + 8),
    numberOfSymbols: d.u32(at + 12),
    sizeOfOptionalHeader: d.u16(at + 16),
    characteristics: d.u16(at + 18),
  };
}

function readOptionalHeader(d: Data, at: number): OptionalHeader {
  const magic = d.u16(at);
  if (magic !== PE32 && magic !== PE32_PLUS)
    throw new PEError(`neither PE32 nor PE32+: its magic is ${hex(magic)}`);
  const wide = magic === PE32_PLUS;
  const word = wide ? 8 : 4;
  const version = (offset: number): Version => ({
    major: d.u16(at + offset),
    minor: d.u16(at + offset + 2),
  });
  // What comes after the first words that are as wide as an address.
  const rest = at + 72 + 4 * word;
  const count = Math.min(d.u32(rest + 4), 16);
  return {
    magic,
    linkerVersion: { major: d.u8(at + 2), minor: d.u8(at + 3) },
    sizeOfCode: d.u32(at + 4),
    sizeOfInitializedData: d.u32(at + 8),
    sizeOfUninitializedData: d.u32(at + 12),
    addressOfEntryPoint: d.u32(at + 16),
    baseOfCode: d.u32(at + 20),
    baseOfData: wide ? undefined : d.u32(at + 24),
    imageBase: d.word(at + (wide ? 24 : 28), wide),
    sectionAlignment: d.u32(at + 32),
    fileAlignment: d.u32(at + 36),
    operatingSystemVersion: version(40),
    imageVersion: version(44),
    subsystemVersion: version(48),
    win32VersionValue: d.u32(at + 52),
    sizeOfImage: d.u32(at + 56),
    sizeOfHeaders: d.u32(at + 60),
    checkSum: d.u32(at + 64),
    subsystem: d.u16(at + 68),
    dllCharacteristics: d.u16(at + 70),
    sizeOfStackReserve: d.word(at + 72, wide),
    sizeOfStackCommit: d.word(at + 72 + word, wide),
    sizeOfHeapReserve: d.word(at + 72 + 2 * word, wide),
    sizeOfHeapCommit: d.word(at + 72 + 3 * word, wide),
    loaderFlags: d.u32(rest),
    dataDirectories: Array.from({ length: count }, (_, n) => ({
      rva: d.u32(rest + 8 + 8 * n),
      size: d.u32(rest + 12 + 8 * n),
    })),
  };
}

export function readHeaders(d: Data): Headers {
  if (d.length < 64 || d.u16(0) !== 0x5a4d)
    throw new PEError(`not a PE file: it doesn't begin with "MZ"`);
  const offset = d.u32(60);
  if (offset + 4 > d.length || d.u32(offset) !== 0x4550)
    throw new PEError(`not a PE file: there's no "PE" at ${hex(offset)}`);
  return {
    offset,
    file: readFileHeader(d, offset + 4),
    optional: readOptionalHeader(d, offset + 24),
  };
}

/** Bytes up to the first 0. */
function name(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  return text(end < 0 ? bytes : bytes.subarray(0, end));
}

/** Where a section's data really is in the file, and how much of it is mapped: what the loader makes of it. */
function backing(
  { sectionAlignment }: OptionalHeader,
  virtualSize: number,
  fileOffset: number,
  fileSize: number,
): [offset: number, size: number] {
  if (fileOffset === 0) return [0, 0];
  const size = Math.min(
    fileSize,
    extent(sectionAlignment, virtualSize, fileSize),
  );
  // (Windows only knows sectors: what's below them it doesn't look at.)
  const below = sectionAlignment >= PAGE ? fileOffset % 512 : 0;
  return [fileOffset - below, size];
}

/** How much of the image a section takes: whole pages. */
export function extent(
  sectionAlignment: number,
  virtualSize: number,
  fileSize: number,
): number {
  const by = Math.max(sectionAlignment, 1);
  return Math.ceil((virtualSize || fileSize) / by) * by;
}

export function readSections(d: Data, headers: Headers): Section[] {
  const { file, optional } = headers;
  const table = headers.offset + 24 + file.sizeOfOptionalHeader;
  // Names of more than 8 bytes are after the symbols: "/123" says where.
  const strings = file.pointerToSymbolTable + 18 * file.numberOfSymbols;
  return Array.from({ length: file.numberOfSections }, (_, n) => {
    const at = table + 40 * n;
    let own = name(d.slice(at, 8));
    if (/^\/\d+$/.test(own) && file.pointerToSymbolTable !== 0) {
      const long = strings + Number(own.slice(1));
      if (long < d.length) own = name(d.bytes.subarray(long));
    }
    const virtualSize = d.u32(at + 8);
    const fileSize = d.u32(at + 16);
    const fileOffset = d.u32(at + 20);
    const characteristics = d.u32(at + 36);
    const [start, size] = backing(optional, virtualSize, fileOffset, fileSize);
    return {
      name: own,
      rva: d.u32(at + 12),
      virtualSize,
      fileOffset,
      fileSize,
      characteristics,
      readable: (characteristics & SectionFlags.Read) !== 0,
      writable: (characteristics & SectionFlags.Write) !== 0,
      executable: (characteristics & SectionFlags.Execute) !== 0,
      data: d.bytes.subarray(start, start + size),
    };
  });
}
