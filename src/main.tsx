import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/index.css';
import { requestPersistence } from './db/persist';
import { installSink } from './db/backup';
import { startAutoBackup } from './db/backupAuto';
import { nativeSink } from './db/sinkNative';
import { folderSink } from './db/sinkFolder';

// Ask the browser not to evict the learner's progress. Fire-and-forget on
// purpose: the answer is reported in Settings, and a storage query that hangs
// or throws must never delay the first paint.
void requestPersistence();

// Pick the one way this host can write a file to a folder the learner owns.
// The native bridge exists only inside the macOS wrapper and the File System
// Access API only in Chromium, so at most one of these is ever non-null; where
// neither is, there is no sink and the UI offers manual export instead.
installSink(nativeSink() ?? folderSink());
startAutoBackup();

const container = document.getElementById('root');
if (!container) throw new Error('#root is missing from index.html');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
