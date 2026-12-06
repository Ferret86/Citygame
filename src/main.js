import '@fontsource/nunito/latin-500.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/latin-800.css';
import '@fontsource/nunito/latin-900.css';
import './style.css';
import { Game } from './game.js';

const canvas = document.getElementById('c');
try {
  window.game = new Game(canvas);
} catch (e) {
  console.error(e);
  document.body.insertAdjacentHTML('beforeend', `<div class="fatal">Could not start the game: ${e.message}<br/>A browser with WebGL2 support is required.</div>`);
}
