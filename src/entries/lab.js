import { boot } from './boot.js';
import { createLabRunner } from '../features/lab/index.js';

boot('Lab runner', createLabRunner);
