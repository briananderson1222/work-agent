/**
 * Path containment checks shared by plugin install (routes) and plugin
 * loading (providers/runtime) paths. Guards against manifest-driven path
 * traversal such as `module: "../../other/exfil.js"`.
 */
import { resolve, sep } from 'node:path';

/** True when `candidate` resolves to `root` itself or a path inside it. */
export function isPathInside(root: string, candidate: string): boolean {
  const rootPath = resolve(root);
  const candidatePath = resolve(candidate);
  return (
    candidatePath === rootPath || candidatePath.startsWith(`${rootPath}${sep}`)
  );
}
