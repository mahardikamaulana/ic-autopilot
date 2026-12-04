import { boot } from './boot.js';
import { createKeepOnline } from '../features/keep-online.js';

boot('keep-online', createKeepOnline);
