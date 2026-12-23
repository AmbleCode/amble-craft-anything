import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { PictureInput } from '../shared/actions';

const MAX_PICTURE_BYTES = 20 * 1024 * 1024;
const PICTURE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);

function isPictureName(name: string): boolean {
  return PICTURE_EXTENSIONS.has(path.extname(name).slice(1).toLowerCase());
}

function pictureMagic(bytes: Buffer): boolean {
  if (bytes.length < 12) return false;
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return true;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true;
  const head = bytes.subarray(0, 6).toString('latin1');
  if (head === 'GIF87a' || head === 'GIF89a') return true;
  return bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP';
}

function decodeBase64(data: string): Buffer {
  const raw = data.startsWith('data:') ? data.slice(data.indexOf(',') + 1) : data;
  const cleaned = Array.from(raw).filter((ch) => ch.charCodeAt(0) > 32).join('');
  if (!cleaned || !/^[A-Za-z0-9+/]+={0,2}$/u.test(cleaned)) throw new Error('That picture data is not valid base64.');
  return Buffer.from(cleaned, 'base64');
}

interface ValidPicture {
  name: string;
  ext: string;
  bytes?: Buffer;
  path?: string;
}

async function validatePicture(input: PictureInput): Promise<ValidPicture> {
  if (input.path !== undefined) {
    const full = path.resolve(input.path);
    let info;
    try {
      info = await stat(full);
    } catch {
      throw new Error('That picture was not found: ' + full);
    }
    if (!info.isFile()) throw new Error('That picture is not a file: ' + full);
    if (!isPictureName(full)) throw new Error(path.basename(full) + ' is not a PNG, JPEG, WebP or GIF picture.');
    if (info.size > MAX_PICTURE_BYTES) throw new Error(path.basename(full) + ' is over 20 MB; attach a smaller picture or save it as a JPEG.');
    const head = (await readFile(full)).subarray(0, 16);
    if (!pictureMagic(head)) throw new Error(path.basename(full) + ' is not a readable picture.');
    return { name: input.name?.trim() || path.basename(full), ext: path.extname(full).slice(1).toLowerCase(), path: full };
  }
  const name = (input.name ?? '').trim();
  if (!name) throw new Error('Give the picture a name.');
  if (!isPictureName(name)) throw new Error(name + ' is not a PNG, JPEG, WebP or GIF picture.');
  const bytes = decodeBase64(input.data ?? '');
  if (bytes.length === 0) throw new Error(name + ' is empty.');
  if (bytes.length > MAX_PICTURE_BYTES) throw new Error(name + ' is over 20 MB; attach a smaller picture or save it as a JPEG.');
  if (!pictureMagic(bytes)) throw new Error(name + ' is not a PNG, JPEG, WebP or GIF picture.');
  return { name, ext: path.extname(name).slice(1).toLowerCase(), bytes };
}

/** Validate a group of pictures all-or-nothing before anything is written. */
async function validateAll(inputs: PictureInput[]): Promise<ValidPicture[]> {
  if (inputs.length === 0) throw new Error('Add at least one picture first.');
  if (inputs.length > 8) throw new Error('Add up to 8 pictures at a time.');
  const out: ValidPicture[] = [];
  for (const input of inputs) out.push(await validatePicture(input));
  return out;
}

/** Write picked bytes to a private staging folder and return real paths for the build CLI. */
export async function stagePictures(root: string, inputs: PictureInput[]): Promise<string[]> {
  const valid = await validateAll(inputs);
  const folder = path.join(root, 'staging', randomUUID());
  await mkdir(folder, { recursive: true });
  const out: string[] = [];
  for (let index = 0; index < valid.length; index += 1) {
    const picture = valid[index];
    if (picture.path) {
      out.push(picture.path);
      continue;
    }
    const target = path.join(folder, 'picture-' + String(index + 1) + '.' + picture.ext);
    await writeFile(target, picture.bytes ?? Buffer.alloc(0));
    out.push(target);
  }
  return out;
}

function pictureNumber(name: string): number {
  const match = /^picture-([0-9]+)[.][A-Za-z0-9]+$/u.exec(name);
  return match ? Number(match[1]) : 0;
}

async function nextPictureNumber(dir: string): Promise<number> {
  try {
    const names = await readdir(dir);
    return names.reduce((max, name) => Math.max(max, pictureNumber(name)), 0);
  } catch {
    return 0;
  }
}

async function withRollback<T>(written: string[], run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    await Promise.all(written.map((file) => rm(file, { force: true }).catch(() => undefined)));
    throw error;
  }
}

/** Copy pictures into reference/ as picture-N.ext, numbering on from what is there. */
export async function addReferences(root: string, inputs: PictureInput[]): Promise<{ added: number; total: number; files: string[] }> {
  const valid = await validateAll(inputs);
  const dir = path.join(root, 'reference');
  await mkdir(dir, { recursive: true });
  let next = await nextPictureNumber(dir);
  const written: string[] = [];
  const relative: string[] = [];
  await withRollback(written, async () => {
    for (const picture of valid) {
      next += 1;
      const name = 'picture-' + String(next) + '.' + picture.ext;
      const target = path.join(dir, name);
      if (picture.path) await copyFile(picture.path, target);
      else await writeFile(target, picture.bytes ?? Buffer.alloc(0));
      written.push(target);
      relative.push('reference/' + name);
    }
    return undefined;
  });
  const count = (await readdir(dir)).filter(isPictureName).length;
  return { added: written.length, total: count, files: relative };
}

/** Copy pictures or videos into attachments/ (pictures only through the native picture flow). */
export async function addAttachmentPictures(root: string, inputs: PictureInput[]): Promise<string[]> {
  const valid = await validateAll(inputs);
  const dir = path.join(root, 'attachments');
  await mkdir(dir, { recursive: true });
  let next = await nextPictureNumber(dir);
  const written: string[] = [];
  await withRollback(written, async () => {
    for (const picture of valid) {
      next += 1;
      const target = path.join(dir, 'picture-' + String(next) + '.' + picture.ext);
      if (picture.path) await copyFile(picture.path, target);
      else await writeFile(target, picture.bytes ?? Buffer.alloc(0));
      written.push(target);
    }
    return undefined;
  });
  return written;
}

/** What the builder is told after a message's text: where its pictures are. */
export function withAttachments(text: string, files: string[], root: string): string {
  const pictures = files
    .filter(isPictureName)
    .map((file) => path.relative(root, file).split(path.sep).join('/'))
    .join(', ');
  let out = text;
  if (pictures) out += String.fromCharCode(10, 10) + 'Attached pictures: ' + pictures + '. Open each one with the Read tool; they show what the person means.';
  return out;
}

function attachedLine(count: number): string {
  if (count <= 0) return '';
  return count === 1 ? '(1 picture attached)' : '(' + String(count) + ' pictures attached)';
}

/** A note for a running build, written where the CLI bridge picks it up at the next step. */
export async function addBuildNote(root: string, text: string, pictures: PictureInput[]): Promise<{ queued: true; id: string; files: string[] }> {
  const files = pictures.length > 0 ? await addAttachmentPictures(root, pictures) : [];
  const body = withAttachments(text, files, root);
  const shown = pictures.length > 0 ? text + String.fromCharCode(10) + attachedLine(pictures.length) : text;
  const dir = path.join(root, 'inbox', 'amble-notes');
  await mkdir(dir, { recursive: true });
  const id = String(Date.now()) + '-' + randomUUID().slice(0, 8);
  await writeFile(
    path.join(dir, id + '.json'),
    JSON.stringify({ text: body, shown, pictures: files }),
    'utf8',
  );
  return { queued: true, id, files };
}
