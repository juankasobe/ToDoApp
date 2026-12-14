import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const DEFAULT_VERSION_PROPERTIES_PATH = 'android/version.properties';

export function parseVersionProperties(content) {
  const lines = content.split(/\r?\n/);
  let versionCodeRaw;
  let versionName;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const separatorIndex = trimmed.indexOf('=');
    if (separatorIndex === -1) {
      continue;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    const value = trimmed.slice(separatorIndex + 1).trim();

    if (key === 'VERSION_CODE') {
      versionCodeRaw = value;
    } else if (key === 'VERSION_NAME') {
      versionName = value;
    }
  }

  if (!versionCodeRaw || !/^[1-9]\d*$/.test(versionCodeRaw)) {
    throw new Error('Invalid or missing VERSION_CODE in android/version.properties.');
  }

  if (!versionName) {
    throw new Error('Invalid or missing VERSION_NAME in android/version.properties.');
  }

  return {
    versionCode: Number.parseInt(versionCodeRaw, 10),
    versionName,
  };
}

export function bumpVersionProperties(content, nextVersionName) {
  const current = parseVersionProperties(content);
  const nextVersionCode = current.versionCode + 1;
  const resolvedVersionName = nextVersionName === undefined ? current.versionName : nextVersionName.trim();

  if (!resolvedVersionName) {
    throw new Error('VERSION_NAME cannot be empty.');
  }

  return `VERSION_CODE=${nextVersionCode}\nVERSION_NAME=${resolvedVersionName}\n`;
}

function readNextVersionName(argv) {
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--name') {
      const candidate = argv[index + 1];
      if (!candidate) {
        throw new Error('Missing value for --name.');
      }
      return candidate;
    }
  }

  return undefined;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const nextVersionName = readNextVersionName(process.argv.slice(2));
  const currentContent = readFileSync(DEFAULT_VERSION_PROPERTIES_PATH, 'utf8');
  const updatedContent = bumpVersionProperties(currentContent, nextVersionName);
  const updated = parseVersionProperties(updatedContent);

  writeFileSync(DEFAULT_VERSION_PROPERTIES_PATH, updatedContent, 'utf8');
  console.log(`Updated ${DEFAULT_VERSION_PROPERTIES_PATH} -> VERSION_CODE=${updated.versionCode}, VERSION_NAME=${updated.versionName}`);
}
