// The demo's front door (index.html loads this file, not main.jsx).
// Order matters: the calendar is pinned to the snapshot's date BEFORE the app
// — or anything it imports — gets a chance to read "today".
import './install-clock.js';
import '../main.jsx';
