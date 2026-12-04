import { boot } from './boot.js';
import { createAutoCourier } from '../features/auto-courier.js';

boot('Auto courier', createAutoCourier);
