#!/usr/bin/env python3
"""Check the installed identity of the packaged desktop applications."""
from pathlib import Path
import plistlib
import struct
import subprocess
import sys
import zipfile

root, tag = Path(sys.argv[1]), sys.argv[2]
prefix = f"tokease-switch-{tag}"
for arch in ["", "-arm64"]:
    with zipfile.ZipFile(root / f"{prefix}-Windows{arch}-Portable.zip") as archive:
        assert "tokease-switch.exe" in archive.namelist()
        assert b"portable=true" in archive.read("portable.ini")
        with archive.open("tokease-switch.exe") as executable:
            dos = executable.read(64)
            assert dos[:2] == b"MZ"
            executable.seek(struct.unpack_from("<I", dos, 60)[0])
            header = executable.read(6)
            assert header[:4] == b"PE\0\0"
            assert struct.unpack_from("<H", header, 4)[0] == (0xAA64 if arch else 0x8664)
with zipfile.ZipFile(root / f"{prefix}-macOS.zip") as archive:
    info = plistlib.loads(archive.read("tokease-switch.app/Contents/Info.plist"))
    assert info["CFBundleIdentifier"] == "com.tokease.switch"
    assert info["CFBundleShortVersionString"] == tag[1:]
    assert info["CFBundleExecutable"] == "tokease-switch"
    with archive.open("tokease-switch.app/Contents/MacOS/tokease-switch") as executable:
        magic, count = struct.unpack(">II", executable.read(8))
        assert magic in (0xCAFEBABE, 0xCAFEBABF) and count == 2
        entry_size = 32 if magic == 0xCAFEBABF else 20
        architectures = [struct.unpack_from(">I", executable.read(entry_size))[0] for _ in range(count)]
        assert set(architectures) == {0x01000007, 0x0100000C}
for arch, deb_arch in [("x86_64", "amd64"), ("arm64", "arm64")]:
    package = root / f"{prefix}-Linux-{arch}.deb"
    fields = subprocess.check_output(
        ["dpkg-deb", "--field", str(package), "Package", "Version", "Architecture"],
        text=True,
    )
    assert "Package: tokease-switch\n" in fields
    assert f"Version: {tag[1:]}\n" in fields
    assert f"Architecture: {deb_arch}\n" in fields
print("Verified macOS, Windows portable and Debian package identities.")
