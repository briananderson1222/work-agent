/**
 * Injectable seams for process side effects (git and arbitrary executables).
 *
 * Services that shell out accept these seams so unit tests can fake git/npm
 * without mocking `node:child_process` at the module level. The defaults
 * preserve the historical behavior: `windowsHide: true` on every call and
 * utf-8 output.
 */

import { execFile as execFileCb } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFileCb);

export interface ExecResult {
  stdout: string;
  stderr: string;
}

export interface ExecOptions {
  cwd?: string;
  timeout?: number;
  env?: NodeJS.ProcessEnv;
}

/** Run an executable and resolve with its output, rejecting on failure. */
export type ExecFn = (
  file: string,
  args: string[],
  options?: ExecOptions,
) => Promise<ExecResult>;

export const defaultExec: ExecFn = async (file, args, options = {}) => {
  const { stdout, stderr } = await execFileAsync(file, args, {
    encoding: 'utf-8',
    windowsHide: true,
    ...options,
  });
  return { stdout: String(stdout), stderr: String(stderr) };
};

/** Thin git seam: every git invocation goes through `run`. */
export interface GitClient {
  /** Run a git command, resolving with raw stdout. */
  run(args: string[], options?: ExecOptions): Promise<string>;
}

function createGitClient(exec: ExecFn = defaultExec): GitClient {
  return {
    async run(args, options) {
      const { stdout } = await exec('git', args, options);
      return stdout;
    },
  };
}

export const defaultGitClient: GitClient = createGitClient();
