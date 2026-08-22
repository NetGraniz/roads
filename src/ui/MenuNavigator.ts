import type { GameAction } from '../input/InputManager';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Native-control menu navigation shared by keyboard and gamepad actions. */
export class MenuNavigator {
  constructor(private readonly getActiveRoot: () => HTMLElement | null) {}

  handle(action: GameAction): void {
    const root = this.getActiveRoot(); if (!root) return;
    const elements = this.elements(root); if (elements.length === 0) return;
    const current = document.activeElement instanceof HTMLElement && root.contains(document.activeElement) ? document.activeElement : null;
    if (current?.matches('[data-vehicle-color]') && this.moveWithinColorPalette(root, current, action)) return;
    if (action === 'menuUp' || action === 'menuDown') {
      const index = current ? elements.indexOf(current) : -1; const delta = action === 'menuUp' ? -1 : 1;
      this.focus(elements[(index + delta + elements.length) % elements.length]); return;
    }
    if (action === 'menuLeft' || action === 'menuRight') {
      const target = current ?? elements[0]; const direction = action === 'menuLeft' ? -1 : 1;
      if (target instanceof HTMLInputElement && target.type === 'range') {
        direction < 0 ? target.stepDown() : target.stepUp();
        target.dispatchEvent(new Event('input', { bubbles: true })); target.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (target instanceof HTMLSelectElement) {
        target.selectedIndex = Math.max(0, Math.min(target.options.length - 1, target.selectedIndex + direction));
        target.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (target instanceof HTMLInputElement && target.type === 'checkbox') {
        target.checked = direction > 0; target.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }
    if (action === 'menuConfirm') { const target = current ?? elements[0]; this.focus(target); target.click(); }
  }

  focusFirst(): void {
    const root = this.getActiveRoot(); const elements = root ? this.elements(root) : [];
    const first = elements.find((element) => !element.hasAttribute('data-close')) ?? elements[0];
    if (first) this.focus(first);
  }
  getFocusedLabel(): string {
    const element = document.activeElement;
    return element instanceof HTMLElement
      ? element.getAttribute('aria-label') || element.textContent?.trim().slice(0, 48) || element.tagName.toLowerCase() : 'none';
  }
  private elements(root: HTMLElement): HTMLElement[] {
    return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((element) => !element.hidden && element.offsetParent !== null);
  }
  private moveWithinColorPalette(root: HTMLElement, current: HTMLElement, action: GameAction): boolean {
    if (action !== 'menuUp' && action !== 'menuDown' && action !== 'menuLeft' && action !== 'menuRight') return false;
    const swatches = [...root.querySelectorAll<HTMLElement>('[data-vehicle-color]')];
    const index = swatches.indexOf(current); if (index < 0) return false;
    const columns = 4; let next = index;
    if (action === 'menuLeft') next = index % columns > 0 ? index - 1 : index;
    else if (action === 'menuRight') next = index % columns < columns - 1 && index + 1 < swatches.length ? index + 1 : index;
    else if (action === 'menuUp' && index >= columns) next = index - columns;
    else if (action === 'menuDown' && index + columns < swatches.length) next = index + columns;
    else return false;
    this.focus(swatches[next]); return true;
  }
  private focus(element: HTMLElement): void {
    document.querySelectorAll('.gamepad-focus').forEach((item) => item.classList.remove('gamepad-focus'));
    element.focus({ preventScroll: false }); element.classList.add('gamepad-focus'); element.scrollIntoView({ block: 'nearest' });
  }
}
