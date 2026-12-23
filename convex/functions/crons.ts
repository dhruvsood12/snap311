import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();

crons.daily('delete reports older than 90 days', { hourUTC: 11, minuteUTC: 0 }, internal.reports.expireOld, {});
crons.hourly('delete write receipts older than a day', { minuteUTC: 10 }, internal.mapWrites.expireRequests, {});

export default crons;
