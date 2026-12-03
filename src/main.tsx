import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/index.css';
import { requestPersistence } from './db/persist';

// Ask the browser not to evict the learner's progress. Fire-and-forget on
// purpose: the answer is reported in Settings, and a storage query that hangs
// or throws must never delay the first paint.
void requestPersistence();

const container = document.getElementById('root');
if (!container) throw new Error('#root is missing from index.html');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
