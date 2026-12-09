const path = require('node:path');
const pkg = require('../package.json');
// Actions represents an unset optional secret as an empty string. Builder otherwise
// resolves an empty certificate path to the working directory and aborts even unsigned builds.
for (const name of [
  'CSC_LINK',
  'CSC_KEY_PASSWORD',
  'WIN_CSC_LINK',
  'WIN_CSC_KEY_PASSWORD',
  'APPLE_ID',
  'APPLE_APP_SPECIFIC_PASSWORD',
  'APPLE_TEAM_ID',
]) {
  if (process.env[name] === '') delete process.env[name];
}
const signed = process.env.KERAI_SIGNED_RELEASE === '1';
const updateUrl = process.env.KERAI_UPDATE_URL;
if (updateUrl && new URL(updateUrl).protocol !== 'https:')
  throw new Error('KERAI_UPDATE_URL must use HTTPS.');

module.exports = {
  appId: 'fr.mattdevbzh.kerai',
  productName: 'KerAI',
  electronVersion: pkg.devDependencies.electron,
  directories: {
    app: path.resolve(__dirname, '../dist/desktop-app'),
    output: path.resolve(__dirname, '../releases/desktop'),
    buildResources: path.resolve(__dirname, '../resources'),
  },
  // Node/CLI workers and Playwright's runtime must be executable as real files.
  asar: false,
  npmRebuild: false,
  afterPack: require('./after-pack.cjs'),
  files: ['**/*', '!**/*.map', '!node_modules/**'],
  artifactName: 'KerAI-${version}-${os}-${arch}.${ext}',
  forceCodeSigning: signed,
  publish: updateUrl
    ? { provider: 'generic', url: updateUrl, channel: 'latest' }
    : { provider: 'github', owner: 'MattDevBzh', repo: 'KerAI', releaseType: 'release' },
  mac: {
    target: ['dmg', 'zip'],
    category: 'public.app-category.developer-tools',
    icon: path.resolve(__dirname, '../resources/icon.png'),
    ...(signed ? {} : { identity: '-' }),
    notarize: signed,
    hardenedRuntime: signed,
    entitlements: path.resolve(__dirname, 'entitlements.mac.plist'),
    entitlementsInherit: path.resolve(__dirname, 'entitlements.mac.plist'),
  },
  dmg: { sign: signed },
  win: {
    target: ['nsis', 'zip'],
    verifyUpdateCodeSignature: signed,
    icon: path.resolve(__dirname, '../resources/feature-studio.ico'),
    // Cross-builds from macOS need Wine for editing PE resources. Native CI edits them normally.
    signAndEditExecutable: process.platform === 'win32' || signed,
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    shortcutName: 'KerAI',
    deleteAppDataOnUninstall: false,
  },
};
