import code from '../../widget/wout-widget.js?raw';
import type { WidgetSummary } from '../../shared/widget-summary.ts';

/**
 * Draws the real widget code in the browser. Scriptable's ListWidget / stacks are replaced by small
 * DOM stand-ins, so the preview and the iPhone share one design (fonts and spacing are close, not identical).
 */
export type WidgetStyle = 'next' | 'calendar' | 'strength' | 'minimal';
export type WidgetTheme = 'glacier' | 'violet' | 'expressive';
export type WidgetMode = 'auto' | 'light' | 'dark';
export type WidgetLook = { style: WidgetStyle; theme: WidgetTheme; mode: WidgetMode };
export type WidgetFamily = 'small' | 'medium' | 'large' | 'accessoryRectangular' | 'accessoryCircular' | 'accessoryInline';
type Dimensions = { width: number; height: number };
type Module = {
  build(summary: WidgetSummary, look: WidgetLook, family: WidgetFamily, opts: { api: unknown; size: Dimensions; now?: number }): Box;
  parseLook(...sources: (string | null | undefined)[]): WidgetLook;
  sizeFor(family: WidgetFamily, screenWidth: number): Dimensions;
  STYLES: WidgetStyle[]; THEMES: WidgetTheme[]; MODES: WidgetMode[];
};
let loaded: Module | null = null;
export const widgetModule = (): Module => (loaded ??= new Function(code + '\n;return WoutWidget;')() as Module);
export const lookText = (l: WidgetLook) => `${l.style} ${l.theme} ${l.mode}`;

class PColor {
  constructor(public hex: string, public alpha = 1, public dark: PColor | null = null) {}
  static dynamic(light: PColor, dark: PColor) { return new PColor(light.hex, light.alpha, dark); }
  css(dark: boolean): string { return dark && this.dark ? this.dark.css(false) : this.hex + Math.round(this.alpha * 255).toString(16).padStart(2, '0'); }
}
class PSize { constructor(public width: number, public height: number) {} }
type PFont = { size: number; weight: number; rounded: boolean };
const WEIGHTS = { regular: 400, medium: 500, semibold: 600, bold: 700, heavy: 800, black: 900 };
const PFonts = Object.fromEntries(Object.entries(WEIGHTS).flatMap(([name, weight]) => [
  [name + 'SystemFont', (size: number): PFont => ({ size, weight, rounded: false })],
  [name + 'RoundedSystemFont', (size: number): PFont => ({ size, weight, rounded: true })],
]));

class PText {
  font: PFont = { size: 17, weight: 400, rounded: false };
  textColor = new PColor('#000000'); lineLimit = 0; minimumScaleFactor = 1; align = 'left';
  constructor(public text: string) {}
  leftAlignText() { this.align = 'left'; } centerAlignText() { this.align = 'center'; } rightAlignText() { this.align = 'right'; }
}
class PSpacer { constructor(public length?: number) {} }
class Box {
  items: (PText | PSpacer | Box)[] = [];
  spacing = 0; size = new PSize(0, 0); cornerRadius = 0; borderWidth = 0; borderColor = new PColor('#000000');
  backgroundColor: PColor | null = null; padding = [0, 0, 0, 0]; vertical = false; align = 'center'; addAccessoryWidgetBackground = false; url = '';
  addText(t: string) { const x = new PText(t); this.items.push(x); return x; }
  addSpacer(n?: number) { const x = new PSpacer(n); this.items.push(x); return x; }
  addStack() { const x = new Box(); this.items.push(x); return x; }
  setPadding(...p: number[]) { this.padding = p; }
  layoutVertically() { this.vertical = true; } layoutHorizontally() { this.vertical = false; }
  topAlignContent() { this.align = 'flex-start'; } centerAlignContent() { this.align = 'center'; } bottomAlignContent() { this.align = 'flex-end'; }
  /** Like SwiftUI: a stack takes spare room along an axis only if a flexible spacer inside it does. */
  grows(vertical: boolean): boolean {
    if (vertical ? this.size.height : this.size.width) return false;
    return this.items.some(i => (i instanceof PSpacer ? i.length === undefined && this.vertical === vertical : i instanceof Box && i.grows(vertical)));
  }
}
class PWidget extends Box { constructor() { super(); this.vertical = true; this.align = 'flex-start'; } }
const api = { Color: PColor, Font: PFonts, Size: PSize, ListWidget: PWidget };

function draw(box: Box, dark: boolean): HTMLElement {
  const el = document.createElement('div'), s = el.style;
  s.display = 'flex'; s.boxSizing = 'border-box'; s.minWidth = '0'; s.flexShrink = '0';
  s.flexDirection = box.vertical ? 'column' : 'row';
  s.alignItems = box.vertical ? 'flex-start' : box.align;
  if (box.size.width) s.width = box.size.width + 'px';
  if (box.size.height) s.height = box.size.height + 'px';
  if (box.backgroundColor) s.background = box.backgroundColor.css(dark);
  if (box.cornerRadius) s.borderRadius = box.cornerRadius + 'px';
  if (box.borderWidth) s.boxShadow = `inset 0 0 0 ${box.borderWidth}px ${box.borderColor.css(dark)}`;
  s.padding = box.padding.map(p => p + 'px').join(' ');
  s.gap = box.spacing + 'px';
  if (box.size.width && !box.vertical && !box.items.some(i => i instanceof PSpacer)) s.justifyContent = 'center';
  for (const item of box.items) {
    let child: HTMLElement;
    if (item instanceof PSpacer) {
      child = document.createElement('div');
      child.style.flex = item.length === undefined ? '1 1 0' : `0 0 ${item.length}px`;
    } else if (item instanceof Box) {
      child = draw(item, dark);
      if (item.grows(box.vertical)) { child.style.flexGrow = '1'; child.style.flexBasis = '0'; child.style.flexShrink = '1'; }
      if (item.grows(!box.vertical)) child.style.alignSelf = 'stretch';
    } else {
      child = document.createElement('div');
      const t = child.style, f = item.font;
      child.textContent = item.text; child.className = 'wp-text';
      child.dataset.size = String(f.size); child.dataset.min = String(item.minimumScaleFactor); child.dataset.lines = String(item.lineLimit);
      t.fontSize = f.size + 'px'; t.lineHeight = '1.2'; t.fontWeight = String(f.weight); t.color = item.textColor.css(dark); t.textAlign = item.align;
      t.fontFamily = f.rounded ? "ui-rounded, 'SF Pro Rounded', 'Plus Jakarta Sans', system-ui, sans-serif" : "-apple-system, 'Roboto Flex', system-ui, sans-serif";
      t.minWidth = '0'; t.overflow = 'hidden'; t.flexShrink = '1';
      if (item.lineLimit === 1) t.whiteSpace = 'nowrap';
      else { t.display = '-webkit-box'; t.setProperty('-webkit-line-clamp', String(item.lineLimit || 9)); t.setProperty('-webkit-box-orient', 'vertical'); }
    }
    el.append(child);
  }
  return el;
}

/** Shrink text that doesn't fit, down to its minimum scale (what SwiftUI does). Needs the node in the page. */
function fitText(root: HTMLElement) {
  for (const el of root.querySelectorAll<HTMLElement>('.wp-text')) {
    const size = Number(el.dataset.size), min = Number(el.dataset.min);
    for (let k = 1; k >= min - 0.001; k -= 0.05) {
      el.style.fontSize = size * k + 'px';
      if (el.scrollWidth <= el.clientWidth + 0.5 && el.scrollHeight <= el.clientHeight + 1) break;
    }
  }
}

/** Draw one widget into `host`. `width` scales it to the room there is. */
export function renderWidget(host: HTMLElement, summary: WidgetSummary, look: WidgetLook, family: WidgetFamily, o: { screen?: number; maxWidth?: number; systemDark?: boolean; now?: number } = {}) {
  const size = widgetModule().sizeFor(family, o.screen ?? 390);
  const lock = family.startsWith('accessory');
  const dark = !lock && (look.mode === 'dark' || (look.mode === 'auto' && !!o.systemDark));
  const el = draw(widgetModule().build(summary, look, family, { api, size, now: o.now }), dark);
  const k = Math.min(1, (o.maxWidth ?? size.width) / size.width);
  Object.assign(el.style, { width: size.width + 'px', height: family === 'accessoryInline' ? 'auto' : size.height + 'px', overflow: 'hidden', transformOrigin: '0 0', transform: `scale(${k})`, borderRadius: family === 'accessoryCircular' ? '50%' : lock ? '0' : '24px' });
  if (family === 'accessoryCircular') Object.assign(el.style, { background: 'rgba(255,255,255,0.18)', justifyContent: 'center', padding: '8px' });
  if (family === 'accessoryRectangular') el.style.justifyContent = 'center';
  host.replaceChildren(el);
  Object.assign(host.style, { width: size.width * k + 'px', height: (family === 'accessoryInline' ? el.offsetHeight : size.height * k) + 'px' });
  fitText(el);
}
