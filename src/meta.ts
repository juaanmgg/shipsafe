import { readFileSync } from 'node:fs';

interface PackageJson {
  name: string;
  version: string;
  bin: Record<string, string>;
  homepage?: string;
}

// package.json is the single source of truth for the tool's name and version,
// so renaming the package only requires editing package.json.
const pkg = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as PackageJson;

export const PACKAGE_NAME: string = pkg.name;
export const TOOL_NAME: string = Object.keys(pkg.bin)[0] ?? pkg.name;
export const VERSION: string = pkg.version;
/** Project page, used as SARIF tool.driver.informationUri. */
export const HOMEPAGE: string | undefined = pkg.homepage;
