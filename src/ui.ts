import type { SceneController } from './scene/createScene';
import type { SceneState } from './types';

export function bindHud(controller: SceneController): (state: SceneState) => void {
  const btnCamCine = document.getElementById('btn-cam-cine') as HTMLButtonElement;
  const btnCamFree = document.getElementById('btn-cam-free') as HTMLButtonElement;
  const sliderRain = document.getElementById('slider-rain') as HTMLInputElement;
  const rainValue = document.getElementById('rain-value') as HTMLSpanElement;
  const btnNeon = document.getElementById('btn-neon') as HTMLButtonElement;
  const neonLabel = document.getElementById('neon-label') as HTMLSpanElement;
  const btnTimeNight = document.getElementById('btn-time-night') as HTMLButtonElement;
  const btnTimeDawn = document.getElementById('btn-time-dawn') as HTMLButtonElement;
  const btnAudio = document.getElementById('btn-audio') as HTMLButtonElement;
  const btnHudToggle = document.getElementById('btn-hud-toggle') as HTMLButtonElement;
  const btnHudRestore = document.getElementById('btn-hud-restore') as HTMLButtonElement;
  const hudTimeLabel = document.getElementById('hud-time-label') as HTMLSpanElement;
  const shotPills = Array.from(document.querySelectorAll<HTMLButtonElement>('.shot-pill'));

  const sync = (state: SceneState) => {
    const isCine = state.cameraMode === 'cinematic';
    btnCamCine.classList.toggle('active', isCine);
    btnCamCine.setAttribute('aria-pressed', String(isCine));
    btnCamFree.classList.toggle('active', !isCine);
    btnCamFree.setAttribute('aria-pressed', String(!isCine));

    const pct = Math.round(state.rainIntensity * 100);
    sliderRain.value = String(pct);
    sliderRain.style.setProperty('--pct', `${pct}%`);
    rainValue.textContent = `${pct}%`;

    btnNeon.classList.toggle('active', state.neonEnabled);
    btnNeon.setAttribute('aria-pressed', String(state.neonEnabled));
    neonLabel.textContent = state.neonEnabled ? 'Вкл' : 'Выкл';

    const isDawn = state.timeOfDay === 'dawn';
    btnTimeNight.classList.toggle('active', !isDawn);
    btnTimeNight.setAttribute('aria-pressed', String(!isDawn));
    btnTimeDawn.classList.toggle('active', isDawn);
    btnTimeDawn.setAttribute('aria-pressed', String(isDawn));
    hudTimeLabel.textContent = isDawn ? '05:38' : '02:14';

    btnAudio.classList.toggle('active', state.audioEnabled);
    btnAudio.setAttribute('aria-pressed', String(state.audioEnabled));

    btnHudToggle.setAttribute('aria-pressed', String(state.hudHidden));

    shotPills.forEach((pill, i) => {
      pill.classList.toggle('active', isCine && i === state.shotIndex);
    });
  };

  btnCamCine.addEventListener('click', () => {
    controller.playUiClick(680);
    controller.setCameraMode('cinematic');
  });

  btnCamFree.addEventListener('click', () => {
    controller.playUiClick(540);
    controller.setCameraMode('free');
  });

  sliderRain.addEventListener('input', () => {
    const val = Number(sliderRain.value) / 100;
    controller.setRainIntensity(val);
  });

  btnNeon.addEventListener('click', () => {
    const next = !controller.getState().neonEnabled;
    controller.playUiClick(next ? 780 : 380);
    controller.setNeonEnabled(next);
  });

  btnTimeNight.addEventListener('click', () => {
    controller.playUiClick(460);
    controller.setTimeOfDay('night');
  });

  btnTimeDawn.addEventListener('click', () => {
    controller.playUiClick(690);
    controller.setTimeOfDay('dawn');
  });

  btnAudio.addEventListener('click', () => {
    void controller.toggleAudio();
  });

  btnHudToggle.addEventListener('click', () => {
    controller.playUiClick(520);
    controller.setHudHidden(true);
  });

  btnHudRestore.addEventListener('click', () => {
    controller.playUiClick(640);
    controller.setHudHidden(false);
  });

  shotPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      const idx = Number(pill.dataset.shot ?? '0');
      controller.playUiClick(600 + idx * 45);
      controller.setShotIndex(idx);
    });
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const key = e.key.toLowerCase();
    const st = controller.getState();

    if (key === 'c') {
      controller.playUiClick(620);
      controller.setCameraMode(st.cameraMode === 'cinematic' ? 'free' : 'cinematic');
    } else if (key === 'n') {
      controller.playUiClick(!st.neonEnabled ? 780 : 380);
      controller.setNeonEnabled(!st.neonEnabled);
    } else if (key === 't') {
      controller.playUiClick(st.timeOfDay === 'night' ? 690 : 460);
      controller.setTimeOfDay(st.timeOfDay === 'night' ? 'dawn' : 'night');
    } else if (key === 'm') {
      void controller.toggleAudio();
    } else if (key === 'h') {
      controller.playUiClick(560);
      controller.setHudHidden(!st.hudHidden);
    } else if (key >= '1' && key <= '4') {
      const idx = Number(key) - 1;
      controller.playUiClick(600 + idx * 45);
      controller.setShotIndex(idx);
    }
  });

  sync(controller.getState());
  return sync;
}
