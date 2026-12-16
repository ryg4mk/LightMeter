"""Build the original LightMeter app mark as antialiased PNG icons."""
from math import hypot
from pathlib import Path
from struct import pack
from zlib import compress, crc32

PUBLIC = Path(__file__).resolve().parent.parent / "public"

def chunk(kind, data):
    return pack(">I", len(data)) + kind + data + pack(">I", crc32(kind + data))

def color(x, y, maskable):
    distance = hypot(x, y)
    scale = 0.79 if maskable else 1.0
    inner_x, inner_y = abs(x) / scale, abs(y) / scale
    edge = max(inner_x, inner_y)
    corner = edge <= 0.64 and min(inner_x, inner_y) >= 0.44 and edge >= 0.593
    ring = abs(hypot(inner_x, inner_y) - 0.38) <= 0.023
    axis = min(inner_x, inner_y) <= 0.017 and edge <= 0.133
    if ring or axis:
        return (244, 200, 124)
    if corner:
        return (177, 157, 111)
    fade = max(0, 1 - distance)
    return (round(25 + 10 * fade), round(31 + 11 * fade), round(26 + 9 * fade))

def encode(name, size, maskable=False):
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            samples = [color(2 * (x + dx) / size - 1, 2 * (y + dy) / size - 1, maskable)
                       for dx, dy in [(0.2, 0.2), (0.2, 0.8), (0.8, 0.2), (0.8, 0.8)]]
            row.extend(round(sum(channel) / 4) for channel in zip(*samples))
        rows.append(row)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", compress(b"".join(rows), 9)) + chunk(b"IEND", b"")
    (PUBLIC / name).write_bytes(png)

for filename, width in [("icon-192.png", 192), ("icon-512.png", 512),
                        ("apple-touch-icon.png", 180), ("icon-maskable.png", 512)]:
    encode(filename, width, filename == "icon-maskable.png")

