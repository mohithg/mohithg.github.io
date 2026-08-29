/**
 * The virtual filesystem.
 *
 * Content modules build a plain FsNode tree with no paths set; buildFs walks it
 * once, assigns absolute paths, and sorts. Everything downstream addresses nodes
 * by path, so the tree shape can change without touching the engine.
 */

import type { FsNode } from './types';

/** Assign absolute paths, sort children, and return the same root. */
export function buildFs(root: FsNode): FsNode {
  const visit = (node: FsNode, parentPath: string): void => {
    node.path = parentPath === '/' ? `/${node.name}` : `${parentPath}/${node.name}`;
    if (node.name === '') node.path = '/';
    if (!node.children) return;
    node.children.sort((a, b) => {
      const oa = a.order ?? 0;
      const ob = b.order ?? 0;
      if (oa !== ob) return oa - ob;
      // Directories before files at the same order, then alphabetical.
      if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const child of node.children) visit(child, node.path);
  };
  root.name = '';
  root.path = '/';
  if (root.children) {
    root.children.sort((a, b) => {
      const oa = a.order ?? 0;
      const ob = b.order ?? 0;
      if (oa !== ob) return oa - ob;
      if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const child of root.children) visit(child, '/');
  }
  return root;
}

/** Collapse ".", "..", "~" and relative segments into an absolute path. */
export function normalizePath(cwd: string, arg: string): string {
  const raw = arg.trim();
  let base: string[];

  if (raw === '' || raw === '~') {
    return '/';
  }
  if (raw.startsWith('/')) {
    base = [];
  } else if (raw.startsWith('~/')) {
    base = [];
  } else {
    base = cwd.split('/').filter(Boolean);
  }

  const segments = raw.replace(/^~\//, '').split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg === '.') continue;
    if (seg === '..') {
      base.pop();
      continue;
    }
    base.push(seg);
  }
  return `/${base.join('/')}`.replace(/\/+$/, '') || '/';
}

/** Look up an absolute path. Returns null when nothing is there. */
export function resolvePath(root: FsNode, path: string): FsNode | null {
  if (path === '/' || path === '') return root;
  const segments = path.split('/').filter(Boolean);
  let node: FsNode = root;
  for (const seg of segments) {
    const next = node.children?.find((c) => c.name === seg);
    if (!next) return null;
    node = next;
  }
  return node;
}

/** Resolve a user-typed argument relative to the current directory. */
export function resolveArg(root: FsNode, cwd: string, arg: string): FsNode | null {
  return resolvePath(root, normalizePath(cwd, arg));
}

export function parentPath(path: string): string {
  const segments = path.split('/').filter(Boolean);
  segments.pop();
  return `/${segments.join('/')}`.replace(/\/+$/, '') || '/';
}

/** Children of a node, minus dotfiles unless `all` is set. */
export function listDir(node: FsNode | null, all = false): FsNode[] {
  if (!node?.children) return [];
  return all ? node.children : node.children.filter((c) => !c.name.startsWith('.'));
}

/** Depth-first flat list of every node under root, root excluded. */
export function walk(root: FsNode): FsNode[] {
  const out: FsNode[] = [];
  const visit = (node: FsNode): void => {
    for (const child of node.children ?? []) {
      out.push(child);
      visit(child);
    }
  };
  visit(root);
  return out;
}

/** Case-insensitive substring search over name, title and summary. */
export function search(root: FsNode, needle: string): FsNode[] {
  const q = needle.toLowerCase().trim();
  if (!q) return [];
  return walk(root).filter((n) =>
    [n.name, n.title ?? '', n.summary ?? ''].some((f) => f.toLowerCase().includes(q)),
  );
}

/** The directory a path lives in: itself if it is a directory, else its parent. */
export function dirOf(root: FsNode, path: string): string {
  const node = resolvePath(root, path);
  if (node && node.kind === 'dir') return path;
  return parentPath(path);
}

/** Prompt-friendly path: "/" stays "~", everything else gets a "~" prefix. */
export function displayPath(path: string): string {
  return path === '/' ? '~' : `~${path}`;
}
