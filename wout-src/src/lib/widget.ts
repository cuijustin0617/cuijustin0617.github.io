import { useEffect, useRef } from 'react';
import loader from '../../widget/loader.js?raw';
import { widgetSummary, type WidgetSummary } from '../../shared/widget-summary.ts';
import type { WorkoutState } from '../../shared/workout.ts';
import { catalog } from '../../shared/catalog.ts';
import { api, WidgetsMissing } from './api.ts';
import { readFeatured } from './featured.ts';

export const SCRIPTABLE_URL = 'https://apps.apple.com/app/scriptable/id1405459188';
const appUrl = () => new URL(import.meta.env.BASE_URL, window.location.origin).href;

/** The text people paste into Scriptable: the loader plus their private link. */
export function widgetScript(link: string) {
  const app = appUrl();
  const { url, key } = api.widget.endpoint;
  return loader.replace('__WOUT__', () => JSON.stringify({ code: app + 'widget.min.js', api: url, key, link, url: app + '#/workout' }, null, 2));
}

export const summaryFor = (userId: string, state: WorkoutState): WidgetSummary => widgetSummary(state, catalog, readFeatured(userId) ?? []);

// Whether this account has a widget. A "no" is asked again after a while: it may be turned on from another device.
const RECHECK = 10 * 60_000;
const known = new Map<string, { on: boolean; at: number }>();
const sent = new Map<string, string>();
export const setWidgetOn = (userId: string, on: boolean) => { known.set(userId, { on, at: Date.now() }); if (!on) sent.delete(userId); };

/** Refresh the widget's summary if this account has one. Quiet: a failure is retried after the next save or visit. */
export async function pushWidget(userId: string, state: WorkoutState) {
  if (!api.widget.available) return;
  try {
    const k = known.get(userId);
    if (!k || (!k.on && Date.now() - k.at > RECHECK)) setWidgetOn(userId, !!(await api.widget.get(userId)));
    if (!known.get(userId)?.on) return;
    const summary = summaryFor(userId, state), text = JSON.stringify(summary);
    if (sent.get(userId) === text) return;
    await api.widget.update(userId, { summary });
    sent.set(userId, text);
  } catch (e) { if (e instanceof WidgetsMissing) setWidgetOn(userId, false); }
}

/** After every successful save, and once when the app opens. */
export function useWidgetSync(userId: string, state: WorkoutState, saved: boolean) {
  const latest = useRef(state);
  latest.current = state;
  useEffect(() => {
    if (!saved) return;
    const t = window.setTimeout(() => void pushWidget(userId, latest.current), 50);
    return () => window.clearTimeout(t);
  }, [userId, state, saved]);
}
