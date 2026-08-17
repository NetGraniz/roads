import './style.css';
import { Game } from './game/Game';
import { vegetationAssetManager } from './world/VegetationAssetManager';

const root = document.getElementById('app');
if (!root) throw new Error('Application root not found');
root.innerHTML = '<div class="asset-loading" role="status">Подготавливаем дорогу и лес…</div>';

try {
  await vegetationAssetManager.load();
  const game = new Game(root);
  Object.defineProperty(window, '__quietMileDiagnostics', { value: () => game.getDiagnostics() });
} catch (error) {
  console.error(error);
  root.innerHTML = '<div class="asset-loading asset-loading--error">Не удалось загрузить локальные модели растительности. Обновите страницу.</div>';
}

declare global { interface Window { __quietMileDiagnostics?: () => { chunks: number; sceneObjects: number; seed: number } } }
