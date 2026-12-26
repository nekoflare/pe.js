// The header of .NET's assemblies.
import { Directory } from "./constants.js";
import { PEError, text } from "./data.js";
import type { DataDirectory, Version } from "./headers.js";
import type { Image } from "./image.js";

export interface ClrHeader {
  runtimeVersion: Version;
  /** Which runtime it was made for: "v4.0.30319". */
  version: string;
  /** COMIMAGE_FLAGS_...: 1 is IL only. */
  flags: number;
  /** A token of the method, or, if `flags` has 0x10, an RVA. */
  entryPoint: number;
  metadata: DataDirectory;
  resources: DataDirectory;
  strongName: DataDirectory;
  /** Compiled code, if there is some (ReadyToRun). */
  nativeHeader: DataDirectory;
}

export function readClr(image: Image): ClrHeader | undefined {
  const directory = image.directory(Directory.ClrHeader);
  if (!directory) return undefined;
  const d = image.data(directory.rva, 72);
  const at = (offset: number): DataDirectory => ({
    rva: d.u32(offset),
    size: d.u32(offset + 4),
  });
  const metadata = at(8);
  const root = image.data(metadata.rva, 16);
  if (root.u32(0) !== 0x424a5342)
    throw new PEError(`.NET's metadata doesn't begin with "BSJB"`);
  const version = image.bytes(metadata.rva + 16, Math.min(root.u32(12), 256));
  const end = version.indexOf(0);
  return {
    runtimeVersion: { major: d.u16(4), minor: d.u16(6) },
    version: text(end < 0 ? version : version.subarray(0, end)),
    flags: d.u32(16),
    entryPoint: d.u32(20),
    metadata,
    resources: at(24),
    strongName: at(32),
    nativeHeader: at(64),
  };
}
