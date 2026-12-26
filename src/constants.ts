// The format's numbers, by the names winnt.h has for them.

/** The CPU a file is for. */
export enum Machine {
  Unknown = 0,
  I386 = 0x14c,
  R4000 = 0x166,
  Arm = 0x1c0,
  Thumb = 0x1c2,
  /** 32-bit ARM as Windows runs it: Thumb-2. */
  ArmNT = 0x1c4,
  PowerPC = 0x1f0,
  IA64 = 0x200,
  Ebc = 0xebc,
  RiscV32 = 0x5032,
  RiscV64 = 0x5064,
  LoongArch64 = 0x6264,
  Amd64 = 0x8664,
  Arm64EC = 0xa641,
  Arm64X = 0xa64e,
  Arm64 = 0xaa64,
}

/** What a file is to run in. */
export enum Subsystem {
  Unknown = 0,
  Native = 1,
  WindowsGui = 2,
  WindowsConsole = 3,
  Os2Console = 5,
  PosixConsole = 7,
  WindowsCe = 9,
  EfiApplication = 10,
  EfiBootServiceDriver = 11,
  EfiRuntimeDriver = 12,
  EfiRom = 13,
  Xbox = 14,
  WindowsBootApplication = 16,
}

/** Bits of `headers.file.characteristics`. */
export enum FileFlags {
  RelocationsStripped = 0x0001,
  Executable = 0x0002,
  LineNumbersStripped = 0x0004,
  SymbolsStripped = 0x0008,
  LargeAddressAware = 0x0020,
  Machine32Bit = 0x0100,
  DebugStripped = 0x0200,
  RemovableRunFromSwap = 0x0400,
  NetRunFromSwap = 0x0800,
  System = 0x1000,
  Dll = 0x2000,
  UniprocessorOnly = 0x4000,
}

/** Bits of `headers.optional.dllCharacteristics`; EXEs have them, too. */
export enum DllFlags {
  HighEntropyVa = 0x0020,
  DynamicBase = 0x0040,
  ForceIntegrity = 0x0080,
  NxCompatible = 0x0100,
  NoIsolation = 0x0200,
  NoSeh = 0x0400,
  NoBind = 0x0800,
  AppContainer = 0x1000,
  WdmDriver = 0x2000,
  GuardCf = 0x4000,
  TerminalServerAware = 0x8000,
}

/** Bits of a section's `characteristics`. */
export enum SectionFlags {
  Code = 0x00000020,
  InitializedData = 0x00000040,
  UninitializedData = 0x00000080,
  NotCached = 0x04000000,
  NotPaged = 0x08000000,
  Discardable = 0x02000000,
  Shared = 0x10000000,
  Execute = 0x20000000,
  Read = 0x40000000,
  Write = 0x80000000,
}

/** Which data directory is which. */
export enum Directory {
  Export = 0,
  Import = 1,
  Resource = 2,
  Exception = 3,
  /** Its `rva` is an offset in the file, unlike all others'. */
  Security = 4,
  BaseRelocation = 5,
  Debug = 6,
  Architecture = 7,
  GlobalPointer = 8,
  Tls = 9,
  LoadConfig = 10,
  BoundImport = 11,
  ImportAddressTable = 12,
  DelayImport = 13,
  ClrHeader = 14,
}

/** Kinds of relocations. What 5 and 7 to 9 are depends on the machine. */
export enum RelocationType {
  Absolute = 0,
  High = 1,
  Low = 2,
  /** 32 bits. */
  HighLow = 3,
  HighAdj = 4,
  ArmMov32 = 5,
  ThumbMov32 = 7,
  /** 64 bits. */
  Dir64 = 10,
}

/** What a resource is, where its type is a number. */
export enum ResourceType {
  Cursor = 1,
  Bitmap = 2,
  Icon = 3,
  Menu = 4,
  Dialog = 5,
  String = 6,
  FontDirectory = 7,
  Font = 8,
  Accelerator = 9,
  RawData = 10,
  MessageTable = 11,
  GroupCursor = 12,
  GroupIcon = 14,
  Version = 16,
  DialogInclude = 17,
  PlugPlay = 19,
  Vxd = 20,
  AnimatedCursor = 21,
  AnimatedIcon = 22,
  Html = 23,
  Manifest = 24,
}

/** What an entry of the debug directory is. */
export enum DebugType {
  Unknown = 0,
  Coff = 1,
  /** Where the PDB is. */
  CodeView = 2,
  Fpo = 3,
  Misc = 4,
  Exception = 5,
  Fixup = 6,
  Borland = 9,
  Clsid = 11,
  VcFeature = 12,
  Pogo = 13,
  Iltcg = 14,
  Mpx = 15,
  /** The file's build is reproducible: time stamps are hashes. */
  Repro = 16,
  EmbeddedPortablePdb = 17,
  PdbChecksum = 19,
  ExtendedDllCharacteristics = 20,
}
