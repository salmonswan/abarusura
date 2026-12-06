import { crc32, deflateSync } from 'node:zlib'

// Generated test images only. Album tests never use real photos.

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

/** A minimal big-endian EXIF block with an image description and a GPS latitude reference. */
export function exifWith(description: string): Buffer {
  const text = Buffer.from(`${description}\0`, 'latin1')
  const tiff = Buffer.alloc(68)
  tiff.write('MM', 0, 'latin1')
  tiff.writeUInt16BE(42, 2)
  tiff.writeUInt32BE(8, 4)
  // IFD0 at 8: ImageDescription (ASCII, at 68) and the GPS IFD pointer (at 38).
  tiff.writeUInt16BE(2, 8)
  tiff.writeUInt16BE(0x010e, 10); tiff.writeUInt16BE(2, 12); tiff.writeUInt32BE(text.length, 14); tiff.writeUInt32BE(68, 18)
  tiff.writeUInt16BE(0x8825, 22); tiff.writeUInt16BE(4, 24); tiff.writeUInt32BE(1, 26); tiff.writeUInt32BE(38, 30)
  tiff.writeUInt32BE(0, 34)
  // GPS IFD at 38: GPSVersionID 2.3.0.0 and GPSLatitudeRef "N".
  tiff.writeUInt16BE(2, 38)
  tiff.writeUInt16BE(0x0000, 40); tiff.writeUInt16BE(1, 42); tiff.writeUInt32BE(4, 44); Buffer.from([2, 3, 0, 0]).copy(tiff, 48)
  tiff.writeUInt16BE(0x0001, 52); tiff.writeUInt16BE(2, 54); tiff.writeUInt32BE(2, 56); tiff.write('N\0', 60, 'latin1')
  tiff.writeUInt32BE(0, 64)
  return Buffer.concat([tiff, text])
}

/** An RGB PNG of one colour derived from seed, with an optional eXIf chunk. */
export function png(width: number, height: number, { seed = 0, exif }: { seed?: number; exif?: Buffer } = {}): Buffer {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2
  const row = Buffer.alloc(1 + width * 3)
  for (let x = 0; x < width; x += 1) {
    row[1 + x * 3] = (seed * 37) % 256
    row[2 + x * 3] = (seed * 91 + x) % 256
    row[3 + x * 3] = (seed * 53) % 256
  }
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    ...(exif ? [chunk('eXIf', exif)] : []),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** The width of a WebP image, from its VP8, VP8L or VP8X header. */
export function webpWidth(image: Buffer): number {
  if (image.toString('latin1', 0, 4) !== 'RIFF' || image.toString('latin1', 8, 12) !== 'WEBP') throw new Error('Not a WebP image')
  const format = image.toString('latin1', 12, 16)
  if (format === 'VP8 ') return image.readUInt16LE(26) & 0x3fff
  if (format === 'VP8L') return 1 + (((image[22]! & 0x3f) << 8) | image[21]!)
  if (format === 'VP8X') return 1 + image.readUIntLE(24, 3)
  throw new Error(`Unknown WebP format ${format}`)
}
