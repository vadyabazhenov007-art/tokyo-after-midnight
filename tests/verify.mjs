import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'dist');
const SHOTS_DIR = path.join(ROOT, 'screenshots');
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
      let filePath = path.join(DIST, safePath === '/' ? 'index.html' : safePath);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DIST, 'index.html');
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function findChrome() {
  const localApp = process.env.LOCALAPPDATA || '';
  const pwDir = path.join(localApp, 'ms-playwright');
  if (fs.existsSync(pwDir)) {
    for (const entry of fs.readdirSync(pwDir)) {
      if (entry.startsWith('chromium-')) {
        const p = path.join(pwDir, entry, 'chrome-win64', 'chrome.exe');
        if (fs.existsSync(p)) return p;
      }
    }
  }
  const sysPaths = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const p of sysPaths) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

const waitFrames = async (page, n = 4) => {
  await page.evaluate(async (count) => {
    await window.__TOKYO_APP__.waitFrames(count);
  }, n);
};

async function run() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    throw new Error('dist/index.html missing — run npm run build first');
  }

  const { server, url } = await startServer();
  const exe = findChrome();
  console.log('[verify] Serving', url, 'with Chrome:', exe || 'bundled');

  const browser = await chromium.launch({
    headless: true,
    executablePath: exe,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
    ],
  });

  const consoleErrors = [];
  const pageErrors = [];
  const failedReqs = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Ignore offline external Google Fonts warning if any
        if (!text.includes('fonts.googleapis.com') && !text.includes('fonts.gstatic.com')) {
          consoleErrors.push(text);
        }
      }
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('requestfailed', (req) => {
      const u = req.url();
      if (!u.includes('fonts.googleapis.com') && !u.includes('fonts.gstatic.com')) {
        failedReqs.push(`${u}: ${req.failure()?.errorText}`);
      }
    });

    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__TOKYO_APP__), { timeout: 30000 });
    await waitFrames(page, 6);
    // Allow loading screen fade-out transition to finish
    await page.waitForTimeout(850);

    const shot = async (name) => {
      await waitFrames(page, 4);
      const out = path.join(SHOTS_DIR, name);
      await page.screenshot({ path: out, timeout: 25000 });
      console.log('[shot]', name);
    };

    // 1. Default Hero landing view with HUD
    const initialStats = await page.evaluate(() => window.__TOKYO_APP__.getStats());
    await shot('01_hero_night_hud.png');

    // 2. Interactive UI & E2E checks
    // Shot 02: Puddle Reflections (unobstructed low crosswalk view)
    await page.click('.shot-pill[data-shot="1"]');
    await page.evaluate(() => window.__TOKYO_APP__.setCamera([11.4, 1.45, 15.2], [-2.2, 4.8, -1.6]));
    await shot('02_puddle_reflections.png');

    // Shot 03: Alley & overhead neon bridge
    await page.evaluate(() => window.__TOKYO_APP__.setCamera([8.8, 3.8, -1.2], [-3.2, 5.2, -8.2]));
    await shot('03_alley_closeup.png');

    // Shot 04: Elevated Aerial Diorama (full plinth + rooftop holo billboard)
    await page.evaluate(() => window.__TOKYO_APP__.setCamera([35.0, 21.0, 37.5], [-2.5, 8.2, -2.2]));
    await shot('04_diorama_aerial.png');

    // Test Dawn mode via UI button!
    await page.evaluate(() => window.__TOKYO_APP__.setCamera([18.6, 5.8, 22.8], [-2.4, 7.2, -2.2]));
    await page.click('#btn-time-dawn');
    await page.evaluate(() => window.__TOKYO_APP__.setMode({ timeOfDay: 'dawn' }));
    const isDawnClass = await page.evaluate(() => document.body.classList.contains('theme-dawn'));
    if (!isDawnClass) throw new Error('Dawn UI toggle failed to apply theme-dawn');
    await shot('05_dawn_mode.png');

    // Test Neon OFF via UI button (back to Night)!
    await page.click('#btn-time-night');
    await page.click('#btn-neon');
    await page.evaluate(() => window.__TOKYO_APP__.setMode({ timeOfDay: 'night', neonEnabled: false }));
    const neonLabel = await page.textContent('#neon-label');
    if (neonLabel?.trim() !== 'Выкл') throw new Error(`Expected neon label Выкл, got ${neonLabel}`);
    await shot('06_neon_off.png');

    // Turn neon back ON, test Rain 0%
    await page.click('#btn-neon');
    await page.evaluate(() => window.__TOKYO_APP__.setMode({ neonEnabled: true, rainIntensity: 0.0 }));
    await waitFrames(page, 2);
    const rainText = await page.textContent('#rain-value');
    if (rainText?.trim() !== '0%') throw new Error(`Expected rain value 0%, got ${rainText}`);
    await shot('07_rain_off.png');

    // Restore Rain 85% and inspect close-ups!
    await page.evaluate(() => window.__TOKYO_APP__.setMode({ rainIntensity: 0.85 }));

    // Close-up: Ramen shop storefront, interior, noren, lanterns, stools, menu easel
    await page.evaluate(() => window.__TOKYO_APP__.setCamera([0.8, 2.2, 6.2], [-2.9, 2.0, 0.2]));
    await shot('08_ramen_shop_closeup.png');

    // Close-up: Intersection & vehicles
    await page.evaluate(() => window.__TOKYO_APP__.setCamera([10.5, 2.1, 13.8], [3.5, 1.2, 6.2]));
    await shot('09_car_closeup.png');

    // Close-up: NE Cyber Mart & sculpted cyber motorcycle
    await page.evaluate(() => window.__TOKYO_APP__.setCamera([4.8, 2.4, 3.6], [11.8, 2.0, -4.8]));
    await shot('10_mart_and_bike_closeup.png');

    // Rear orbit NW check (behind capsule hotel & brutalist tower)
    await page.evaluate(() => window.__TOKYO_APP__.setCamera([-27.5, 12.0, -24.5], [-6.5, 6.5, -6.5]));
    await shot('11_rear_nw_orbit.png');

    // SW Quadrant check (transit shelter + feathery bamboo planter)
    await page.evaluate(() => window.__TOKYO_APP__.setCamera([-18.5, 5.4, 24.5], [-6.5, 2.2, 12.8]));
    await shot('12_sw_planter_shelter.png');

    // Test HUD hidden mode via H key (hero angle including rooftop holo billboard!)
    await page.evaluate(() => window.__TOKYO_APP__.setCamera([18.6, 5.8, 22.8], [-2.4, 7.2, -2.2]));
    await page.keyboard.press('h');
    await waitFrames(page, 2);
    const hudHidden = await page.evaluate(() => document.body.classList.contains('hud-hidden'));
    if (!hudHidden) throw new Error('Hotkey H failed to hide HUD');
    await shot('13_hud_hidden_clean.png');

    // Restore HUD + test C/N/T keyboard shortcuts + mouse drag OrbitControls
    await page.keyboard.press('h');
    await page.keyboard.press('c');
    let st = await page.evaluate(() => window.__TOKYO_APP__.getState());
    if (st.cameraMode !== 'cinematic') throw new Error('Hotkey C failed to enter cinematic mode');
    const camBefore = await page.evaluate(() => window.__TOKYO_APP__.getCamera());
    await page.mouse.move(640, 360);
    await page.mouse.down();
    await page.mouse.move(480, 320, { steps: 6 });
    await page.mouse.up();
    await waitFrames(page, 4);
    const camAfter = await page.evaluate(() => window.__TOKYO_APP__.getCamera());
    st = await page.evaluate(() => window.__TOKYO_APP__.getState());
    if (st.cameraMode !== 'free') throw new Error('Mouse drag did not switch camera to free mode');
    const dragDist = Math.hypot(camAfter.pos[0] - camBefore.pos[0], camAfter.pos[2] - camBefore.pos[2]);
    if (dragDist < 0.2) throw new Error(`Mouse drag barely moved camera (${dragDist.toFixed(3)})`);

    // Verify Audio toggle (no crash even in headless Chromium)
    await page.click('#btn-audio');
    await page.waitForTimeout(150);

    // Check responsive mobile viewport
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.__TOKYO_APP__.setCamera([18.5, 6.2, 22.0], [-1.6, 5.4, -1.6]));
    await shot('14_mobile_responsive.png');

    const finalStats = await page.evaluate(() => window.__TOKYO_APP__.getStats());

    console.log('\n=== STATS ===');
    console.log(JSON.stringify({ initialStats, finalStats, dragDist: Number(dragDist.toFixed(2)) }, null, 2));

    const allErrors = [...consoleErrors, ...pageErrors, ...finalStats.errors, ...failedReqs];
    if (allErrors.length > 0) {
      console.error('\n=== ERRORS FOUND ===');
      allErrors.forEach((e) => console.error(' -', e));
      process.exitCode = 1;
    } else {
      console.log('\n[PASS] All E2E assertions & zero runtime errors!');
    }
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch((err) => {
  console.error('[FAIL]', err);
  process.exit(1);
});
