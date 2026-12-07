"""Extract the pinned runtime and pack and verify the Windows application."""

import json
import shutil
import stat
import struct
import sys
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


def extract_runtime(archive, directory):
    with ZipFile(archive) as source:
        for info in source.infolist():
            path = PurePosixPath(info.filename)
            if (path.is_absolute() or '..' in path.parts or '\\' in info.filename
                    or ':' in info.filename or stat.S_ISLNK(info.external_attr >> 16)):
                raise ValueError(f'Unsupported runtime entry {info.filename!r}')
        source.extractall(directory)


def verify_pe_x64(path):
    with path.open('rb') as binary:
        header = binary.read(64)
        if len(header) != 64 or header[:2] != b'MZ':
            raise ValueError(f'Expected a Windows executable: {path.name}')
        binary.seek(struct.unpack_from('<I', header, 60)[0])
        if binary.read(6) != b'PE\x00\x00\x64\x86':
            raise ValueError(f'Expected an x64 Windows executable: {path.name}')


def verify_layout(directory):
    launcher = directory / 'PicsViewer.exe'
    verify_pe_x64(launcher)
    app = directory / 'resources' / 'app'
    libraries = app / 'node_modules'
    manifest = json.loads((app / 'package.json').read_text(encoding='utf-8'))
    if not (app / manifest['main']).is_file():
        raise ValueError('Missing application entry point')
    for package in manifest['dependencies']:
        if not (libraries / package / 'package.json').is_file():
            raise ValueError(f'Missing application dependency: {package}')

    expected_bindings = ('@img/sharp-win32-x64', '@napi-rs/canvas-win32-x64-msvc')
    for binding in expected_bindings:
        if not list((libraries / binding).rglob('*.node')):
            raise ValueError(f'Missing x64 Windows native package: {binding}')
    for path in libraries.rglob('*.node'):
        verify_pe_x64(path)


def write_zip(directory, archive, epoch):
    verify_layout(directory)
    # ZIP records times from 1980 to 2107 without a timezone.
    date = datetime.fromtimestamp(max(315532800, min(epoch, 4354819198)), timezone.utc)
    date_time = date.timetuple()[:6]
    files = sorted(path for path in directory.rglob('*') if path.is_file())
    with ZipFile(archive, 'w', compression=ZIP_DEFLATED) as output:
        for path in files:
            name = path.relative_to(directory.parent).as_posix()
            info = ZipInfo(name, date_time)
            info.create_system = 3
            info.compress_type = ZIP_DEFLATED
            info.file_size = path.stat().st_size
            mode = 0o755 if path.suffix.lower() == '.exe' else 0o644
            info.external_attr = (stat.S_IFREG | mode) << 16
            with path.open('rb') as source, output.open(info, 'w') as destination:
                shutil.copyfileobj(source, destination, length=1024 * 1024)
    with ZipFile(archive) as output:
        corrupt = output.testzip()
        if corrupt:
            raise ValueError(f'Archive verification failed at {corrupt!r}')


if __name__ == '__main__':
    action, source, target, *other = sys.argv[1:]
    if action == 'extract':
        extract_runtime(Path(source), Path(target))
    elif action == 'pack':
        write_zip(Path(source), Path(target), float(other[0]))
    else:
        raise ValueError(f'Unsupported archive command {action!r}')
