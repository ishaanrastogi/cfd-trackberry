import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { build, type InlineConfig, type Plugin } from 'vite';
import { deriveKey, encrypt, normalizePasscode } from '../src/lock/crypto.ts';

const ID = 'virtual:locked-app';

const sha256 = (code: string) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`;

/**
 * Tells the browser to run only this site's own scripts, so text that sneaks into the page can't run as code.
 * The page's inline scripts and the decrypted app are allowed by their exact fingerprint.
 * Connections and pictures stay open to any https address: people can enter their own traffic proxy.
 */
export function contentSecurityPolicy(inlineScripts: string[]): string {
  return [
    "default-src 'self'",
    `script-src 'self' ${inlineScripts.map(sha256).join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https:",
    "media-src 'self' data: blob:",
    "connect-src 'self' data: blob: https:",
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ');
}

/**
 * Publishes the app as one encrypted file that only the passcode opens.
 * Builds src/main.tsx into a single script + stylesheet in memory, encrypts them, and gives the lock screen
 * the file's address. The readable code is never written to dist.
 */
export function lockedApp(opts: { passcode: string; base: string; appConfig: InlineConfig }): Plugin {
  let isBuild = false;
  let appScript = '';
  return {
    name: 'trackberry:locked-app',
    config(_c, { command }) { isBuild = command === 'build'; },
    buildStart() {
      // Stop rather than publish an app anyone can open.
      if (isBuild && !normalizePasscode(opts.passcode)) {
        this.error('APP_PASSCODE is not set. See README, "App lock".');
      }
    },
    resolveId(id) { return id === ID ? `\0${ID}` : undefined; },
    async load(id) {
      if (id !== `\0${ID}`) return undefined;
      if (!isBuild) return `export const payloadUrl = ''; export const startUnlocked = () => import('/src/main.tsx');`;

      const result = await build(opts.appConfig);
      if (!('output' in result)) this.error('Expected one app bundle');
      let js = '';
      let css = '';
      for (const f of result.output) {
        if (f.type === 'chunk') {
          if (js) this.error(`The app must be one script, but got an extra one: ${f.fileName}`);
          js = f.code;
        } else if (f.fileName.endsWith('.css')) {
          css += String(f.source);
        } else {
          // MapLibre's stock worker and media: needed by address, and contain none of the app's code.
          this.emitFile({ type: 'asset', fileName: f.fileName, source: f.source });
        }
      }
      if (!js || !css) this.error('App bundle is incomplete');
      appScript = js;

      const plain = new Uint8Array(gzipSync(JSON.stringify({ js, css }), { level: 9 }));
      const file = await encrypt(await deriveKey(opts.passcode), plain);
      const hash = createHash('sha256').update(file).digest('hex').slice(0, 10);
      const fileName = `assets/app-${hash}.bin`;
      this.emitFile({ type: 'asset', fileName, source: file });
      return `export const payloadUrl = ${JSON.stringify(opts.base + fileName)}; export const startUnlocked = null;`;
    },
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (!isBuild) return html;
        if (!appScript) throw new Error('The app must be built before the page that loads it');
        const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
        const policy = contentSecurityPolicy([...inline, appScript]);
        // Straight after the charset, so it is in force before any script.
        return html.replace(/<meta charset="UTF-8" \/>/, (tag) => `${tag}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
      },
    },
  };
}
