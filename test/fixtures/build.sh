#!/bin/sh
# Makes the DLLs and the EXE the tests read. They're in the repository, so this
# is only for when their sources change. Needs LLVM: clang, lld, llvm-rc and
# llvm-dlltool.
set -e
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

build() {
  name=$1 triple=$2 machine=$3 kind=$4
  out=$work/$name
  mkdir "$out"
  for c in library program; do
    clang --target="$triple" -O2 -ffreestanding -fno-builtin -fno-vectorize \
      -fno-slp-vectorize -funwind-tables -gcodeview -ffile-prefix-map="$PWD"=. \
      -c $c.c -o "$out/$c.obj"
  done
  for def in host late library; do
    llvm-dlltool -m "$kind" -d $def.def -l "$out/$def.lib"
  done
  llvm-rc /C 65001 /FO "$out/library.res" library.rc
  lld-link /nologo /dll /machine:"$machine" /entry:DllMain /nodefaultlib \
    /brepro /debug /pdb:"$out/library.pdb" /pdbaltpath:library.pdb \
    /def:library.def /delayload:LATE.dll /safeseh:no /implib:"$out/unused.lib" \
    /out:"$out/library.dll" "$out/library.obj" "$out/library.res" \
    "$out/host.lib" "$out/late.lib"
  cp "$out/library.dll" "$name.dll"
  [ "$kind" != i386:x86-64 ] || lld-link /nologo /machine:"$machine" \
    /entry:start /subsystem:console /nodefaultlib /brepro /fixed \
    /out:program.exe "$out/program.obj" "$out/library.lib"
}

build x64 x86_64-windows-msvc x64 i386:x86-64
build x86 i686-windows-msvc x86 i386
build arm64 aarch64-windows-msvc arm64 arm64
chmod 644 *.dll *.exe
