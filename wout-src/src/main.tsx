import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles.css';
import { startUpdateChecks } from './lib/update.ts';
import { applyTheme } from './lib/theme.ts';
import './styles/workout.css';
import './styles/history.css';
import './styles/progress.css';
import './styles/tools.css';

applyTheme();

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
startUpdateChecks();
