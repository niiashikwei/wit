/**
 * The endpoints-node detector's caps, router ids and module names (CODE-16), shared by the reader's
 * modules and the resolver: a route template, resolved path or import specifier is at most `MAX_PATH`
 * characters, a name at most `MAX_NAME`, and every router id is built here, so a long name is cut the same
 * way wherever it is written or referred to.
 */

/** The most characters a route template, a resolved path or an import specifier may have. */
export const MAX_PATH = 256;
/** The most characters of a name kept (a handler, a router, an export). */
export const MAX_NAME = 128;
/** The most tokens looked back for a declaration's name or forward for a class, body or handler. */
export const REACH = 32;

/** A name cut to `MAX_NAME` characters. */
export const nameOf = (name: string): string => name.slice(0, MAX_NAME);

/** A router's id: `<path>#<name>`, the name cut to `MAX_NAME` characters. */
export const routerId = (path: string, name: string): string => `${path}#${nameOf(name)}`;

const EXT = /\.(?:[cm]?[jt]s|[jt]sx)$/;
/** A file's module: its path without a JavaScript or TypeScript extension. */
export const moduleOf = (path: string): string => path.replace(EXT, "");
