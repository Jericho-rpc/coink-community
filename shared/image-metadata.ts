export const IMAGE_MAX_DIMENSION = 8192;
export const IMAGE_MAX_PIXELS = 16_000_000;
export type ImageMetadata = { width: number; height: number; format: 'png' | 'jpeg' | 'gif' | 'webp' };

/** Bounded container/header validation only; never decompress untrusted pixels. */
export function readImageMetadata(bytes: Uint8Array, format: ImageMetadata['format']): ImageMetadata {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const requireBytes = (offset: number, length: number) => { if (offset < 0 || offset + length > bytes.length) throw Error('图片结构不完整，请重新选择原始文件'); };
  const ascii = (offset: number, length: number) => { requireBytes(offset, length); return String.fromCharCode(...bytes.subarray(offset, offset + length)); };
  const u16 = (offset: number, le = false) => { requireBytes(offset, 2); return view.getUint16(offset, le); };
  const u32 = (offset: number, le = false) => { requireBytes(offset, 4); return view.getUint32(offset, le); };
  let width = 0, height = 0;
  if (format === 'png') {
    if (ascii(0, 8) !== '\x89PNG\r\n\x1a\n' || u32(8) !== 13 || ascii(12, 4) !== 'IHDR') throw Error('PNG图片头无效');
    width = u32(16); height = u32(20);
    let end = false, image = false;
    for (let offset = 8, chunks = 0; offset < bytes.length && chunks < 100_000; chunks++) {
      const size = u32(offset), kind = ascii(offset + 4, 4); requireBytes(offset + 8, size + 4);
      if (kind === 'acTL') throw Error('暂不支持动画图片，请上传静态截图');
      if (kind === 'IDAT') image = true;
      offset += size + 12;
      if (kind === 'IEND') { if (size !== 0 || offset !== bytes.length) throw Error('PNG文件结束位置无效'); end = true; break; }
    }
    if (!end || !image) throw Error('PNG图片缺少完整图像数据');
  } else if (format === 'jpeg') {
    if (u16(0) !== 0xffd8 || u16(bytes.length - 2) !== 0xffd9) throw Error('JPEG图片结构不完整');
    let found = false;
    for (let offset = 2, segments = 0; offset < bytes.length && segments < 10_000; segments++) {
      if (bytes[offset++] !== 0xff) throw Error('JPEG标记无效');
      while (bytes[offset] === 0xff) offset++;
      requireBytes(offset, 1); const marker = bytes[offset++];
      if (marker === 0xda || marker === 0xd9) break;
      if (marker === 0x01 || marker >= 0xd0 && marker <= 0xd7) continue;
      const length = u16(offset); if (length < 2) throw Error('JPEG片段长度无效'); requireBytes(offset, length);
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        if (length < 8) throw Error('JPEG尺寸字段无效');
        height = u16(offset + 3); width = u16(offset + 5); found = true;
      }
      offset += length;
    }
    if (!found) throw Error('JPEG图片缺少可读取的尺寸');
  } else if (format === 'gif') {
    if (!['GIF87a', 'GIF89a'].includes(ascii(0, 6))) throw Error('GIF图片头无效');
    width = u16(6, true); height = u16(8, true); requireBytes(10, 3);
    let offset = 13 + (bytes[10] & 0x80 ? 3 * 2 ** ((bytes[10] & 7) + 1) : 0), frames = 0, end = false;
    const skipBlocks = () => { for (let count = 0; count < bytes.length; count++) { requireBytes(offset, 1); const length = bytes[offset++]; if (!length) return; requireBytes(offset, length); offset += length; } throw Error('GIF子块无效'); };
    while (offset < bytes.length) {
      const marker = bytes[offset++];
      if (marker === 0x3b) { end = offset === bytes.length; break; }
      if (marker === 0x21) { requireBytes(offset++, 1); skipBlocks(); continue; }
      if (marker !== 0x2c) throw Error('GIF图像块无效');
      if (++frames > 1) throw Error('暂不支持动画图片，请上传静态截图');
      requireBytes(offset, 9);
      const left = u16(offset, true), top = u16(offset + 2, true), frameWidth = u16(offset + 4, true), frameHeight = u16(offset + 6, true), packed = bytes[offset + 8];
      if (!frameWidth || !frameHeight || left + frameWidth > width || top + frameHeight > height) throw Error('GIF帧尺寸超出画布');
      offset += 9 + (packed & 0x80 ? 3 * 2 ** ((packed & 7) + 1) : 0); requireBytes(offset++, 1); skipBlocks();
    }
    if (!end || frames !== 1) throw Error('GIF图片缺少完整静态图像');
  } else {
    if (ascii(0, 4) !== 'RIFF' || ascii(8, 4) !== 'WEBP' || u32(4, true) + 8 !== bytes.length) throw Error('WEBP图片结构不完整');
    let image = false;
    for (let offset = 12, chunks = 0; offset < bytes.length && chunks < 100_000; chunks++) {
      const kind = ascii(offset, 4), size = u32(offset + 4, true), data = offset + 8; requireBytes(data, size);
      if (kind === 'ANIM' || kind === 'ANMF') throw Error('暂不支持动画图片，请上传静态截图');
      if (kind === 'VP8X') {
        if (size !== 10 || bytes[data] & 2) throw Error('WEBP动画或扩展头不受支持');
        width = 1 + bytes[data + 4] + (bytes[data + 5] << 8) + (bytes[data + 6] << 16);
        height = 1 + bytes[data + 7] + (bytes[data + 8] << 8) + (bytes[data + 9] << 16);
      } else if (kind === 'VP8L') {
        if (size < 5 || bytes[data] !== 0x2f) throw Error('WEBP无损头无效');
        const bits = u32(data + 1, true), w = (bits & 0x3fff) + 1, h = ((bits >>> 14) & 0x3fff) + 1;
        if (width && (width !== w || height !== h)) throw Error('WEBP尺寸不一致'); width = w; height = h; image = true;
      } else if (kind === 'VP8 ') {
        if (size < 10 || ascii(data + 3, 3) !== '\x9d\x01\x2a') throw Error('WEBP图像头无效');
        const w = u16(data + 6, true) & 0x3fff, h = u16(data + 8, true) & 0x3fff;
        if (width && (width !== w || height !== h)) throw Error('WEBP尺寸不一致'); width = w; height = h; image = true;
      }
      offset = data + size + (size & 1); requireBytes(offset, 0);
    }
    if (!image) throw Error('WEBP图片缺少静态图像');
  }
  if (!width || !height || width > IMAGE_MAX_DIMENSION || height > IMAGE_MAX_DIMENSION || width * height > IMAGE_MAX_PIXELS)
    throw Error('图片尺寸超限：单边最多8192像素，总像素最多1600万；请缩小后上传');
  return { width, height, format };
}
