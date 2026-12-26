// A PE file, and all that's in it. Only the headers and the sections' table
// are read at once; the rest when it's asked for, and once. So what's broken
// in one place doesn't keep anybody from what's in another.
import { readCertificates } from "./certificates.js";
import { readClr } from "./clr.js";
import { FileFlags, ResourceType } from "./constants.js";
import type { Directory, Machine, Subsystem } from "./constants.js";
import { Data } from "./data.js";
import { readDebug } from "./debug.js";
import type { DebugEntry } from "./debug.js";
import type { Certificate } from "./certificates.js";
import type { ClrHeader } from "./clr.js";
import { readExceptions } from "./exceptions.js";
import type { RuntimeFunction } from "./exceptions.js";
import { readExports } from "./exports.js";
import type { Exports } from "./exports.js";
import { readHeaders, readSections } from "./headers.js";
import type { DataDirectory, Headers, Section } from "./headers.js";
import { Image } from "./image.js";
import { readDelayImports, readImports } from "./imports.js";
import type { ImportedModule } from "./imports.js";
import { readLoadConfig } from "./loadconfig.js";
import type { LoadConfig } from "./loadconfig.js";
import { mapImage } from "./map.js";
import { readRelocations } from "./relocations.js";
import type { Relocation } from "./relocations.js";
import { readManifest, readResources } from "./resources.js";
import type { Resource } from "./resources.js";
import { readRich } from "./rich.js";
import type { RichHeader } from "./rich.js";
import { readTls } from "./tls.js";
import type { Tls } from "./tls.js";
import { readVersion } from "./version.js";
import type { VersionInfo } from "./version.js";

/** Does it when it's first asked to, and has it from then on. */
function once<T>(read: () => T): () => T {
  let done: { value: T } | undefined;
  return () => (done ??= { value: read() }).value;
}

export class PE {
  /** The whole file. */
  readonly bytes: Uint8Array;
  readonly headers: Headers;
  readonly sections: readonly Section[];
  readonly #image: Image;

  readonly #imports = once(() => readImports(this.#image));
  readonly #delayImports = once(() => readDelayImports(this.#image));
  readonly #exports = once(() => readExports(this.#image));
  readonly #relocations = once(() => readRelocations(this.#image));
  readonly #resources = once(() => readResources(this.#image));
  readonly #tls = once(() => readTls(this.#image));
  readonly #loadConfig = once(() => readLoadConfig(this.#image));
  readonly #exceptions = once(() => readExceptions(this.#image));
  readonly #debug = once(() => readDebug(this.#image));
  readonly #certificates = once(() => readCertificates(this.#image));
  readonly #clr = once(() => readClr(this.#image));
  readonly #rich = once(() => readRich(this.#image));
  readonly #version = once(() => {
    const data = this.#resource(ResourceType.Version);
    return data && readVersion(data);
  });
  readonly #manifest = once(() => {
    const data = this.#resource(ResourceType.Manifest);
    return data && readManifest(data);
  });

  /** @internal */
  constructor(bytes: Uint8Array) {
    const file = new Data(bytes);
    this.bytes = bytes;
    this.headers = readHeaders(file);
    this.sections = readSections(file, this.headers);
    this.#image = new Image(file, this.headers, this.sections);
  }

  /** The first resource of a type: there's rarely more than one of those. */
  #resource(type: ResourceType): Uint8Array | undefined {
    return this.resources.find((r) => r.type === type)?.data;
  }

  // ------------------------------------------------------------ what it is

  get machine(): Machine {
    return this.headers.file.machine;
  }
  get subsystem(): Subsystem {
    return this.headers.optional.subsystem;
  }
  /** Whether it's PE32+, whose addresses have 64 bits. */
  get is64(): boolean {
    return this.#image.wide;
  }
  get isDll(): boolean {
    return (this.headers.file.characteristics & FileFlags.Dll) !== 0;
  }
  /** Where it would like to be loaded. */
  get imageBase(): bigint {
    return this.headers.optional.imageBase;
  }
  /** RVA of where it begins, or of `DllMain`; DLLs needn't have one. */
  get entryPoint(): number | undefined {
    return this.headers.optional.addressOfEntryPoint || undefined;
  }

  // ----------------------------------------------------------- what's in it

  /** What has to be there before it runs. */
  get imports(): readonly ImportedModule[] {
    return this.#imports();
  }
  /** What's only loaded once it's called. */
  get delayImports(): readonly ImportedModule[] {
    return this.#delayImports();
  }
  /** Undefined if it exports nothing; EXEs may, too. */
  get exports(): Exports | undefined {
    return this.#exports();
  }
  /** What's to be changed if it's loaded elsewhere: `map` does that. */
  get relocations(): readonly Relocation[] {
    return this.#relocations();
  }
  get resources(): readonly Resource[] {
    return this.#resources();
  }
  /** What its version resource says. */
  get version(): VersionInfo | undefined {
    return this.#version();
  }
  /** Its manifest, which is XML. */
  get manifest(): string | undefined {
    return this.#manifest();
  }
  get tls(): Tls | undefined {
    return this.#tls();
  }
  get loadConfig(): LoadConfig | undefined {
    return this.#loadConfig();
  }
  /** Its functions, as far as they can be unwound. */
  get exceptions(): readonly RuntimeFunction[] {
    return this.#exceptions();
  }
  get debug(): readonly DebugEntry[] {
    return this.#debug();
  }
  /** Its signatures; whether they're right is for others to say. */
  get certificates(): readonly Certificate[] {
    return this.#certificates();
  }
  /** Undefined if it isn't .NET's. */
  get clr(): ClrHeader | undefined {
    return this.#clr();
  }
  /** Undefined if it isn't from Microsoft's linker. */
  get rich(): RichHeader | undefined {
    return this.#rich();
  }

  // --------------------------------------------------------------- by RVAs

  /** A data directory as it is in the headers, if there is one. */
  directory(which: Directory): DataDirectory | undefined {
    return this.#image.directory(which);
  }
  /** The section an RVA is in. */
  sectionAt(rva: number): Section | undefined {
    return this.#image.section(rva);
  }
  /** Where in the file an RVA is; undefined if it's not in the file. */
  offsetOf(rva: number): number | undefined {
    return this.#image.offset(rva);
  }
  /** What's at an RVA once it's loaded: a view of the file, where that has all of it. */
  read(rva: number, size: number): Uint8Array {
    return this.#image.bytes(rva, size);
  }
  /** The string at an RVA, up to its 0. */
  readString(rva: number): string {
    return this.#image.string(rva);
  }

  /**
   * The image as it is in memory once it's loaded there: headers and sections
   * where they belong, addresses changed for that base. What it imports isn't
   * filled in: `imports` says where what goes.
   */
  map(base: bigint | number = this.imageBase): Uint8Array {
    return mapImage(this.#image, () => this.relocations, BigInt(base));
  }
}

/** Reads a PE file: an EXE, a DLL, a driver, one of UEFI's. Throws a `PEError` if it isn't one. */
export function readPE(buffer: ArrayBufferLike | ArrayBufferView): PE {
  return new PE(
    ArrayBuffer.isView(buffer)
      ? new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
      : new Uint8Array(buffer),
  );
}
