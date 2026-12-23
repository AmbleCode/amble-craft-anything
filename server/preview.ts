import { createServer } from 'node:http';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { ProjectFacts } from '../shared/actions';

const PICTURE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov']);

async function isFile(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isFile();
  } catch {
    return false;
  }
}

async function readManifest(root: string): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path.join(root, 'craft.json'), 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function packageDependencies(app: string): Promise<{ deps: string[]; pkg: Record<string, unknown> | null }> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path.join(app, 'package.json'), 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { deps: [], pkg: null };
    const pkg = parsed as Record<string, unknown>;
    const deps: string[] = [];
    for (const key of ['dependencies', 'devDependencies']) {
      const group = pkg[key];
      if (group && typeof group === 'object' && !Array.isArray(group)) deps.push(...Object.keys(group as Record<string, unknown>));
    }
    return { deps, pkg };
  } catch {
    return { deps: [], pkg: null };
  }
}

/** The project's app folder: the folder itself when the manifest edits it in place, else app/. */
export async function projectAppDir(root: string): Promise<string> {
  const manifest = await readManifest(root);
  return manifest?.app_in_root === true ? root : path.join(root, 'app');
}

/** Where a built website lives in app, mirroring upstream outputs::site_dir. */
export async function builtSiteDir(app: string): Promise<string | null> {
  const { deps } = await packageDependencies(app);
  if (deps.includes('electron')) return null;
  for (const name of ['dist', 'build', 'out']) {
    const candidate = path.join(app, name);
    if (await isFile(path.join(candidate, 'index.html'))) return candidate;
  }
  if ((await isFile(path.join(app, 'index.html'))) && !(await isFile(path.join(app, 'package.json')))) return app;
  return null;
}

async function executable(pathname: string): Promise<boolean> {
  try {
    const info = await stat(pathname);
    if (!info.isFile()) return false;
    if (process.platform === 'win32') return path.extname(pathname).toLowerCase() === '.exe';
    const ext = path.extname(pathname).toLowerCase();
    return ext === '' || ext === '.x86_64' ? (info.mode & 0o111) !== 0 : false;
  } catch {
    return false;
  }
}

async function newestProgramIn(dirs: string[]): Promise<boolean> {
  for (const dir of dirs) {
    let names: string[] = [];
    try {
      names = await readdir(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (await executable(path.join(dir, name))) return true;
    }
  }
  return false;
}

async function packagedProgram(dir: string): Promise<boolean> {
  const skip = ['crashreport', 'crashhandler', 'crashpad', '-cmd', 'unrealpak', 'shadercompile'];
  const stack: Array<{ dir: string; depth: number }> = [{ dir, depth: 0 }];
  while (stack.length > 0) {
    const item = stack.pop()!;
    let entries;
    try {
      entries = await readdir(item.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(item.dir, entry.name);
      if (entry.isDirectory()) {
        if (item.depth < 4) stack.push({ dir: full, depth: item.depth + 1 });
        continue;
      }
      const lower = entry.name.toLowerCase();
      if (skip.some((part) => lower.includes(part))) continue;
      if (await executable(full)) return true;
    }
  }
  return false;
}

/** A rough but real check that the app holds something Play can start. */
export async function hasBuiltProgram(app: string): Promise<boolean> {
  if (await isFile(path.join(app, 'project.godot'))) return true;
  const { deps } = await packageDependencies(app);
  if (deps.includes('electron')) {
    const dist = path.join(app, 'node_modules', 'electron', 'dist');
    const program =
      process.platform === 'win32'
        ? path.join(dist, 'electron.exe')
        : process.platform === 'darwin'
          ? path.join(dist, 'Electron.app', 'Contents', 'MacOS', 'Electron')
          : path.join(dist, 'electron');
    return executable(program);
  }
  if (await isFile(path.join(app, 'Cargo.toml'))) {
    if (await newestProgramIn([path.join(app, 'target', 'release'), path.join(app, 'target', 'debug')])) return true;
  }
  if (await packagedProgram(path.join(app, 'Build'))) return true;
  return false;
}

async function countPictures(dir: string): Promise<number> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.filter((entry) => entry.isFile() && PICTURE_EXTENSIONS.has(path.extname(entry.name).slice(1).toLowerCase())).length;
  } catch {
    return 0;
  }
}

async function countAttachments(dir: string): Promise<number> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.filter((entry) => {
      if (!entry.isFile()) return false;
      const ext = path.extname(entry.name).slice(1).toLowerCase();
      return PICTURE_EXTENSIONS.has(ext) || VIDEO_EXTENSIONS.has(ext);
    }).length;
  } catch {
    return 0;
  }
}

export async function projectFacts(root: string): Promise<ProjectFacts> {
  const app = await projectAppDir(root);
  const site = (await builtSiteDir(app)) !== null;
  const program = await hasBuiltProgram(app);
  const references = await countPictures(path.join(root, 'reference'));
  const attachments = await countAttachments(path.join(root, 'attachments'));
  return { site, program, references, attachments };
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};

export interface ServedSite {
  url: string;
  close: () => Promise<void>;
}

/** Serve one folder on loopback: GET/HEAD only, paths confined, extensionless routes fall back to index.html. */
export async function serveDir(root: string): Promise<ServedSite> {
  const canonical = await realpath(root);
  const server = createServer(async (req, res) => {
    const method = (req.method ?? 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method not allowed');
      return;
    }
    let pathname = '/';
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad request');
      return;
    }
    const relative = pathname.split(String.fromCharCode(92)).join('/').split('/').filter(Boolean).join('/');
    const target = path.resolve(canonical, relative);
    const rel = path.relative(canonical, target);
    if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not allowed');
      return;
    }
    let file = target;
    try {
      let info = await stat(file);
      if (info.isDirectory()) {
        file = path.join(file, 'index.html');
        info = await stat(file);
      }
      if (!info.isFile()) throw new Error('not a file');
    } catch {
      if (path.extname(relative) === '') {
        const fallback = path.join(canonical, 'index.html');
        try {
          const info = await stat(fallback);
          if (info.isFile()) {
            file = fallback;
          } else throw new Error('no fallback');
        } catch {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
          return;
        }
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
    }
    try {
      const resolved = await realpath(file);
      const inside = path.relative(canonical, resolved);
      if (inside === '..' || inside.startsWith('..' + path.sep) || path.isAbsolute(inside)) throw new Error('outside');
      const body = await readFile(resolved);
      const type = MIME[path.extname(resolved).toLowerCase()] ?? 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': String(body.length),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(method === 'HEAD' ? undefined : body);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('Could not serve that folder.');
  }
  return {
    url: 'http://127.0.0.1:' + String(address.port) + '/',
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      }),
  };
}

/** Loopback static servers kept per folder for the life of the add-on. */
export class StaticSiteManager {
  private readonly sites = new Map<string, Promise<ServedSite>>();

  async open(folder: string): Promise<ServedSite> {
    const key = path.resolve(folder);
    const existing = this.sites.get(key);
    if (existing) return existing;
    const pending = serveDir(key);
    this.sites.set(key, pending);
    try {
      return await pending;
    } catch (error) {
      this.sites.delete(key);
      throw error;
    }
  }

  async stop(folder: string): Promise<boolean> {
    const key = path.resolve(folder);
    const pending = this.sites.get(key);
    if (!pending) return false;
    this.sites.delete(key);
    try {
      await (await pending).close();
    } catch {
      // never started
    }
    return true;
  }

  urlOf(folder: string): string | null {
    const pending = this.sites.get(path.resolve(folder));
    return pending ? this.urls.get(path.resolve(folder)) ?? null : null;
  }

  private readonly urls = new Map<string, string>();

  async openUrl(folder: string): Promise<string> {
    const key = path.resolve(folder);
    const site = await this.open(folder);
    this.urls.set(key, site.url);
    return site.url;
  }

  dispose(): void {
    for (const pending of this.sites.values()) {
      void pending
        .then((site) => site.close())
        .catch(() => undefined);
    }
    this.sites.clear();
    this.urls.clear();
  }
}
