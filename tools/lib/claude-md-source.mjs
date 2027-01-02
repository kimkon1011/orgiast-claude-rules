import { readClaudeMdParts } from '../claude-entry-build.mjs';

export { readClaudeMdParts };

// 元の末尾に改行がなくても、組織の見出しや境界が前の行と結合しないようにする。
export function readClaudeMdSource(file) {
  const { source, organization } = readClaudeMdParts(file);
  if (!organization) return source;
  return source + (source && !source.endsWith('\n') ? '\n' : '') + organization;
}
