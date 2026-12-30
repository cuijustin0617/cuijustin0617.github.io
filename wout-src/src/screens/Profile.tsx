import { useRef, useState } from 'react';
import { latestBodyweight, logBodyweight } from '../../shared/strength.ts';
import { useWout } from '../lib/store.tsx';
import { api } from '../lib/api.ts';
import { THEMES, setTheme, useTheme } from '../lib/theme.ts';
import { exportWorkouts, useImportWorkouts } from '../lib/importExport.ts';
import { ago } from '../lib/format.ts';
import { NumberInput } from '../components/ExerciseCard.tsx';
import { aiEnabled } from '../lib/ai.ts';
import { HISTORY_WINDOWS, setCoachDefaults, shortModelName, useCoachDefaults, windowLabel } from '../lib/coach-store.ts';
import { CoachModelList } from '../components/CoachSheets.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { Icon } from '../components/Icon.tsx';
import { WidgetSheet } from '../components/WidgetSheet.tsx';
import { UnitSwitch } from '../components/UnitSwitch.tsx';
import { bwFromDisplay, bwToDisplay, fmtBw, useBwUnit } from '../lib/units.ts';

const SYNC_LABEL = { saved: 'All changes synced', saving: 'Saving…', pending: 'Saving soon…', offline: 'Offline · saved on this device', conflict: 'Needs your choice', error: 'Sync paused' } as const;
const REST_OPTIONS = [60, 90, 120, 180, 240];
const restLabel = (s: number) => (s % 60 === 0 ? `${s / 60} min` : `${s} s`);
const initials = (name: string, email: string) => {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words.length > 1 ? words[0][0] + words[1][0] : words[0]?.slice(0, 1)) || email.slice(0, 1) || '?').toUpperCase();
};

type Picker = 'none' | 'weight' | 'rest' | 'model' | 'history' | 'widget';

/** A settings row that opens a picker: label, current value, chevron. */
function PickRow({ label, value, onClick, icon }: { label: string; value: string; onClick: () => void; icon?: Parameters<typeof Icon>[0]['name'] }) {
  return (
    <button className="tl-row" onClick={onClick} aria-haspopup="dialog">
      {icon && <span className="tl-row-icon"><Icon name={icon} size={20} /></span>}
      <span className="grow t">{label}</span>
      <span className="v">{value}</span>
      <Icon name="chevronRight" size={16} stroke={2.3} />
    </button>
  );
}

export function ProfileScreen() {
  const { user, state, update, sync, syncMessage, revision, lastSaved, signOut, toast, restDefault, setRestDefault } = useWout();
  const bw = latestBodyweight(state);
  const unit = useBwUnit();
  const coach = useCoachDefaults();
  const [weight, setWeight] = useState(bw ?? 0);
  const [picker, setPicker] = useState<Picker>('none');
  const theme = useTheme();
  const file = useRef<HTMLInputElement>(null);
  const closePicker = () => setPicker('none');

  const importWorkouts = useImportWorkouts();
  const exportData = () => exportWorkouts(state);
  const importData = (f: File) => importWorkouts(f);
  const syncText = sync === 'saved' && lastSaved ? `Synced ${ago(lastSaved)}` : SYNC_LABEL[sync];

  return (
    <div className="profile">
      <div className="topbar">
        <a href="#/workout" className="icon-btn round" aria-label="Back"><Icon name="chevronLeft" /></a>
        <h1 className="title grow">Profile</h1>
      </div>

      <section className="profile-account">
        <span className="profile-avatar" aria-hidden="true">{initials(user.name, user.email)}</span>
        <div className="grow">
          <div className="profile-name ellipsis">{user.name}</div>
          <div className="profile-email ellipsis">{user.email}</div>
          <div className={'profile-sync ' + sync} title={`Revision ${revision}`}><span className="dot" aria-hidden="true" /><span className="ellipsis">{syncText}</span></div>
          {syncMessage && <div className="profile-email">{syncMessage}</div>}
        </div>
      </section>

      <div className="tl-group-label">Body</div>
      <div className="tl-group">
        <PickRow label="Bodyweight" value={bw ? fmtBw(bw) : 'Not set'} onClick={() => { setWeight(bw ?? 0); setPicker('weight'); }} />
        <div className="tl-row">
          <span className="grow t">Strength standards</span>
          <div className="seg sm" role="radiogroup" aria-label="Reference group">
            {(['male', 'female'] as const).map(sex => (
              <button key={sex} role="radio" aria-checked={state.profile.sex === sex} aria-pressed={state.profile.sex === sex}
                onClick={() => update(s => ({ ...s, profile: { ...s.profile, sex } }))}>{sex === 'male' ? 'Men' : 'Women'}</button>
            ))}
          </div>
        </div>
        <div className="tl-row">
          <span className="grow t">Units</span>
          <UnitSwitch />
        </div>
      </div>
      <div className="tl-group-note">Bodyweight unit only; lifts stay in pounds. Percentiles use community strength standards without age adjustment.</div>

      <div className="tl-group-label">App</div>
      <div className="tl-group">
        <div className="tl-row tl-row-block">
          <span className="t">Theme</span>
          <div className="theme-picker" role="radiogroup" aria-label="Theme">
            {THEMES.map(t => (
              <button key={t.id} role="radio" aria-checked={theme === t.id} className={'theme-opt ' + t.id} onClick={() => setTheme(t.id)}>
                <span className="theme-swatch" aria-hidden="true"><i /><i /><i /></span>
                <span className="t">{t.name}</span><span className="s">{t.blurb}</span>
              </button>
            ))}
          </div>
          <div className="tiny muted">Saved on this device.</div>
        </div>
        <PickRow label="Rest timer" value={restLabel(restDefault)} onClick={() => setPicker('rest')} />
        {api.widget.available && <PickRow label="iPhone widget" value="Set up" onClick={() => setPicker('widget')} />}
      </div>

      <div className="tl-group-label">AI coach · defaults for new chats</div>
      <div className="tl-group">
        <PickRow label="Model" value={shortModelName(coach.model)} onClick={() => setPicker('model')} />
        <PickRow label="History it sees" value={windowLabel(coach.history)} onClick={() => setPicker('history')} />
        <div className="tl-row">
          <span className="grow t" id="profile-web">Web search</span>
          <button className="switch" role="switch" aria-checked={coach.search} aria-labelledby="profile-web" onClick={() => setCoachDefaults({ search: !coach.search })} />
        </div>
      </div>
      <div className="tl-group-note">{aiEnabled() ? 'Each chat can change these for itself. Saved on this device.' : 'In-app answers aren’t connected on this site yet; the coach copies your question with your data instead.'}</div>

      <div className="tl-group-label">Your data</div>
      <div className="tl-group">
        <button className="tl-row" onClick={exportData}>
          <span className="tl-row-icon"><Icon name="download" size={20} /></span><span className="grow t">Export workouts</span><span className="v sm">{state.history.length} workout{state.history.length === 1 ? '' : 's'}</span>
        </button>
        <button className="tl-row" onClick={() => file.current?.click()}>
          <span className="tl-row-icon"><Icon name="upload" size={20} /></span><span className="grow t">Import workouts</span><span className="v sm">Replace with a Wout export</span>
        </button>
        {api.canResetPassword && (
          <button className="tl-row" onClick={async () => { try { await api.resetPassword(user.email); toast(`Password reset link sent to ${user.email}`); } catch (e) { toast((e as Error).message); } }}>
            <span className="tl-row-icon"><Icon name="lock" size={20} /></span><span className="grow t">Change password</span><span className="v sm">Email a link</span>
          </button>
        )}
      </div>

      <div className="tl-group">
        <button className="tl-row danger" onClick={signOut}><span className="tl-row-icon"><Icon name="logout" size={20} /></span><span className="grow t">Sign out</span></button>
      </div>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void importData(f); e.target.value = ''; }} />
      <p className="tl-group-note">Exercise standards: Strength Level community data. Body diagrams: MuscleMap (MIT).</p>

      {picker === 'weight' && (
        <Sheet title="Bodyweight" onClose={closePicker}>
          <div className="profile-weight">
            <NumberInput key={unit} className="input" value={Math.round(bwToDisplay(weight) * 10) / 10} onCommit={n => setWeight(bwFromDisplay(n))} label={`Bodyweight in ${unit === 'kg' ? 'kilograms' : 'pounds'}`} max={unit === 'kg' ? 680 : 1500} />
            <UnitSwitch />
          </div>
          <div className="tiny muted">Current: {bw ? fmtBw(bw) : 'not set'}. Used for strength levels and bodyweight goals.</div>
          <div className="tl-sheet-foot">
            <a className="btn ghost" href="#/progress/weight" onClick={closePicker}>See weight trend</a>
            <button className="btn primary lg" disabled={!weight} onClick={() => { if (update(s => logBodyweight(s, weight))) { toast('Bodyweight logged'); closePicker(); } }}>Log bodyweight</button>
          </div>
        </Sheet>
      )}
      {picker === 'rest' && (
        <Sheet title="Rest timer" onClose={closePicker}>
          <div className="tl-list" role="radiogroup" aria-label="Rest timer">
            {REST_OPTIONS.map(s => (
              <button key={s} role="radio" aria-checked={restDefault === s} className="tl-opt" onClick={() => { setRestDefault(s); closePicker(); }}>
                <span className="grow t">{restLabel(s)}</span><span className="tl-radio" aria-hidden="true" />
              </button>
            ))}
          </div>
          <div className="tiny muted">Starts automatically when you complete a set.</div>
        </Sheet>
      )}
      {picker === 'widget' && <WidgetSheet onClose={closePicker} />}
      {picker === 'model' && (
        <Sheet title="Model for new chats" onClose={closePicker}>
          <CoachModelList label="AI coach model" value={coach.model} onPick={model => { setCoachDefaults({ model }); closePicker(); }} />
          <div className="tiny muted">Prices per million tokens (in / out). Also used to read imported notes.</div>
        </Sheet>
      )}
      {picker === 'history' && (
        <Sheet title="History it sees" onClose={closePicker}>
          <div className="tl-list" role="radiogroup" aria-label="History the coach sees">
            {HISTORY_WINDOWS.map(w => (
              <button key={w.id} role="radio" aria-checked={coach.history === w.id} className="tl-opt" onClick={() => { setCoachDefaults({ history: w.id }); closePicker(); }}>
                <span className="grow t">{w.label === 'All' ? 'All history' : `Last ${w.label}`}</span><span className="tl-radio" aria-hidden="true" />
              </button>
            ))}
          </div>
          <div className="tiny muted">Longer history gives fuller answers and costs a bit more per question.</div>
        </Sheet>
      )}
    </div>
  );
}
