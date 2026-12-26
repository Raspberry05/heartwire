import '@fontsource/fredoka/600.css';
import '@fontsource/fredoka/700.css';
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/700.css';
import '@fontsource/nunito/800.css';
import './styles.css';
import { Game } from './game/game';

const game = new Game();
(window as unknown as { __heartwire?: Game }).__heartwire = game;
