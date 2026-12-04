// The slice of pixi.js the level scene needs, and nothing else. The three
// side-effect imports register only the app plugins, Graphics and the particle
// container; the scene initialises with `skipExtensionImports: true`, so pixi
// does not pull in the rest (text, filters, events, accessibility, ...).
// Loaded only through `await import('./pixi-kit')` inside createLevelScene.
import 'pixi.js/app';
import 'pixi.js/graphics';
import 'pixi.js/particle-container';

export { Application, Container, Graphics, Particle, ParticleContainer, Texture } from 'pixi.js';
