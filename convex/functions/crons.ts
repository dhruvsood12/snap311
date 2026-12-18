import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();

crons.daily('delete reports older than 90 days', { hourUTC: 11, minuteUTC: 0 }, internal.reports.expireOld, {});

export default crons;
