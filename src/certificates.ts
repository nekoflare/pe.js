// Signatures. They're after everything else in the file, and aren't loaded.
import { Directory } from "./constants.js";
import { PEError } from "./data.js";
import type { Image } from "./image.js";

export interface Certificate {
  /** 0x200, but for very old ones. */
  revision: number;
  /** WIN_CERT_TYPE_...: 2 is PKCS #7's SignedData, which Authenticode's are. */
  type: number;
  data: Uint8Array;
}

export function readCertificates(image: Image): Certificate[] {
  const directory = image.directory(Directory.Security);
  if (!directory) return [];
  const { file } = image;
  const certificates: Certificate[] = [];
  const end = directory.rva + directory.size;
  for (let at = directory.rva; at + 8 <= end;) {
    const length = file.u32(at);
    if (length < 8) throw new PEError(`a certificate of ${length} bytes`);
    certificates.push({
      revision: file.u16(at + 4),
      type: file.u16(at + 6),
      data: file.slice(at + 8, length - 8),
    });
    at += Math.ceil(length / 8) * 8;
  }
  return certificates;
}
