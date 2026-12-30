import './styles.css';
import { createTokyoScene } from './scene/createScene';
import { bindHud } from './ui';
import type { SceneState } from './types';

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
  const loadingScreen = document.getElementById('loading-screen') as HTMLDivElement;
  const loadingBar = document.getElementById('loading-bar') as HTMLDivElement;
  const loadingStatus = document.getElementById('loading-status') as HTMLDivElement;
  const errorBox = document.getElementById('webgl-error') as HTMLDivElement;
  const errorMsg = document.getElementById('webgl-error-msg') as HTMLParagraphElement;

  const showError = (msg: string) => {
    errorMsg.textContent = msg;
    errorBox.hidden = false;
    loadingScreen.classList.add('hidden');
  };

  if (!hasWebGL()) {
    showError('В этом браузере отсутствует поддержка WebGL. Включите аппаратное ускорение или откройте сцену в современном браузере.');
    return;
  }

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    showError('Потерян контекст WebGL. Обновите страницу, чтобы восстановить сцену.');
  });

  let syncHud: ((s: SceneState) => void) | null = null;

  try {
    const controller = await createTokyoScene(
      canvas,
      (pct, label) => {
        loadingBar.style.width = `${pct}%`;
        loadingStatus.textContent = label;
      },
      (state) => {
        syncHud?.(state);
      }
    );

    syncHud = bindHud(controller);

    // Smooth curtain reveal
    requestAnimationFrame(() => {
      loadingScreen.classList.add('hidden');
    });
  } catch (err) {
    console.error('[TOKYO] Init failed:', err);
    showError(err instanceof Error ? err.message : 'Неизвестная ошибка при создании 3D-сцены.');
  }
}

void boot();
