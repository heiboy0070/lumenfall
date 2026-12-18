import '@fontsource/chakra-petch/400.css';
import '@fontsource/chakra-petch/500.css';
import '@fontsource/chakra-petch/600.css';
import '@fontsource/chakra-petch/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './styles.css';
import { Game } from './game/game';

declare global {
  interface Window {
    __LUMENFALL__?: {
      game: Game;
      debug: Record<string, (...args: never[]) => unknown>;
      snapshot: () => Record<string, unknown>;
    };
  }
}

const canvas = document.getElementById('game');
if (!(canvas instanceof HTMLCanvasElement)) {
  throw new Error('缺少游戏画布 #game');
}

const game = new Game(canvas);
window.__LUMENFALL__ = {
  game,
  debug: game.getDebugApi(),
  snapshot: () => game.getSnapshot(),
};
game.start();
