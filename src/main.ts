import './style.css';
import { Game } from './game/Game';

const root = document.getElementById('app');
if (!root) throw new Error('Application root not found');
const game = new Game(root);
Object.defineProperty(window, '__quietMileDiagnostics', { value: () => game.getDiagnostics() });

declare global { interface Window { __quietMileDiagnostics?: () => { chunks: number; sceneObjects: number; seed: number } } }
