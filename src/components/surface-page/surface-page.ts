import { BaseComponent } from '../../core/base-component.ts';
import '../surface-canvas/surface-canvas.ts';
import '../chat-dock/chat-dock.ts';
import template from './surface-page.html?raw';
import style from './surface-page.css?raw';

/** The app's one page: the full-viewport surface with the chat over it. */
export class SurfacePageComponent extends BaseComponent {
  static tagName = 'surface-page';

  constructor() {
    super(template, style);
  }
}

if (!customElements.get(SurfacePageComponent.tagName)) {
  customElements.define(SurfacePageComponent.tagName, SurfacePageComponent);
}
