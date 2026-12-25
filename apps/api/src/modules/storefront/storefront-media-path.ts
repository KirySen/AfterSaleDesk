import { existsSync } from 'node:fs';
import { basename, dirname, isAbsolute, resolve } from 'node:path';

export function resolveStorefrontMediaDirectory(configuredDirectory?: string) {
  if (configuredDirectory) {
    if (isAbsolute(configuredDirectory)) return resolve(configuredDirectory);
    const fromWorkingDirectory = resolve(process.cwd(), configuredDirectory);
    if (existsSync(fromWorkingDirectory)) return fromWorkingDirectory;
    const fromApiWorkspace = resolve(
      process.cwd(),
      'apps/api',
      configuredDirectory,
    );
    if (existsSync(fromApiWorkspace)) return fromApiWorkspace;
    return fromWorkingDirectory;
  }
  const repositoryRootPath = resolve(process.cwd(), 'imports/asuka-leaf/images');
  const apiWorkspacePath = resolve(
    process.cwd(),
    '../../imports/asuka-leaf/images',
  );
  if (existsSync(repositoryRootPath)) return repositoryRootPath;
  if (existsSync(apiWorkspacePath)) return apiWorkspacePath;
  return basename(process.cwd()) === 'api' &&
    basename(dirname(process.cwd())) === 'apps'
    ? apiWorkspacePath
    : repositoryRootPath;
}
