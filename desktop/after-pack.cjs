const { cp, rm } = require('node:fs/promises');
const path = require('node:path');

module.exports = async function afterPack(context) {
  const resources =
    context.electronPlatformName === 'darwin'
      ? path.join(
          context.appOutDir,
          `${context.packager.appInfo.productFilename}.app`,
          'Contents',
          'Resources',
        )
      : path.join(context.appOutDir, 'resources');
  const target = path.join(resources, 'app');
  const source = path.resolve(__dirname, '../dist/desktop-app');
  // Builder deliberately excludes nested node_modules and .github directories. These are
  // runtime dependencies and installable kit content here, so copy them before code signing.
  for (const relative of ['defaults', 'resources', 'dist/navigation-runtime']) {
    await rm(path.join(target, relative), { recursive: true, force: true });
    await cp(path.join(source, relative), path.join(target, relative), {
      recursive: true,
      filter: (file) => !file.endsWith('.map'),
    });
  }
};
