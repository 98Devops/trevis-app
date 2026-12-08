import snapshot from './snapshot.json';
import { installDemoClock } from './clock.js';

installDemoClock(snapshot.meta.asOf);
