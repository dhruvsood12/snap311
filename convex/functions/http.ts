import { FunctionArgs, httpRouter } from 'convex/server';
import { ConvexError } from 'convex/values';
import { internal } from './_generated/api';
import { httpAction } from './_generated/server';
import { cleanAreaName } from './areaName';
import { reportFields } from './schema';

declare const process: { env: Record<string, string | undefined> };

export const WRITE_KEY_MIN = 32;
export const WRITE_KEY_MAX = 256;
export const BODY_MAX = 16_384;
export const CLOSED = 'map_writes_closed';

const SAVE_KEYS = new Set(['request_id', ...Object.keys(reportFields)]);
const SAVE_REQUIRED = [
  'request_id',
  ...Object.entries(reportFields)
    .filter(([, validator]) => validator.isOptional !== 'optional')
    .map(([name]) => name),
];
const CONFIRM_KEYS = new Set(['id', 'request_id']);
const CONFIRM_REQUIRED = ['id', 'request_id'];

function shapeOk(body: Record<string, unknown>, allowed: Set<string>, required: string[]) {
  return Object.keys(body).every((name) => allowed.has(name)) && required.every((name) => name in body);
}

const REFUSALS: ReadonlyMap<string, [number, string]> = new Map([
  ['rate_limited', [429, 'rate_limited']],
  ['encampment_not_mapped', [422, 'encampment_not_mapped']],
  ['report not found', [404, 'not_found']],
  ['request_reused', [409, 'request_reused']],
]);

function answer(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

function sameKey(given: string, expected: string) {
  let diff = given.length ^ expected.length;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= expected.charCodeAt(i) ^ (given.charCodeAt(i) | 0);
  }
  return diff === 0;
}

export function keyAccepted(header: string | null) {
  const expected = process.env.MAP_WRITE_KEY ?? '';
  if (expected.length < WRITE_KEY_MIN || expected.length > WRITE_KEY_MAX) {
    return false;
  }
  const raw = header ?? '';
  const given = raw.startsWith('Bearer ') && raw.length <= 'Bearer '.length + WRITE_KEY_MAX ? raw.slice(7) : '';
  return sameKey(given, expected);
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  const text = await request.text();
  if (text.length > BODY_MAX) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function errorCode(error: unknown) {
  if (!(error instanceof ConvexError) || typeof error.data !== 'string') {
    return null;
  }
  if (error.data.startsWith('"')) {
    try {
      const decoded: unknown = JSON.parse(error.data);
      return typeof decoded === 'string' ? decoded : null;
    } catch {
      return null;
    }
  }
  return error.data;
}

function refusal(error: unknown) {
  if (!(error instanceof ConvexError)) {
    return answer(503, { error: 'map_unavailable' });
  }
  const code = errorCode(error);
  const known = code === null ? undefined : REFUSALS.get(code);
  if (known) {
    return answer(known[0], { error: known[1] });
  }
  return answer(422, { error: 'map_rejected' });
}

const mapSave = httpAction(async (ctx, request) => {
  if (!keyAccepted(request.headers.get('authorization'))) {
    return answer(403, { error: CLOSED });
  }
  const body = await readBody(request);
  if (!body || !shapeOk(body, SAVE_KEYS, SAVE_REQUIRED)) {
    return answer(400, { error: 'bad_request' });
  }
  const area = 'area' in body ? cleanAreaName(body.area) : undefined;
  if (area === null) {
    return answer(400, { error: 'bad_request' });
  }
  const args = area === undefined ? body : { ...body, area };
  try {
    const saved = await ctx.runMutation(internal.mapWrites.save, args as FunctionArgs<typeof internal.mapWrites.save>);
    return answer(200, { id: saved.id, repeated: saved.repeated });
  } catch (error) {
    return refusal(error);
  }
});

const mapConfirm = httpAction(async (ctx, request) => {
  if (!keyAccepted(request.headers.get('authorization'))) {
    return answer(403, { error: CLOSED });
  }
  const body = await readBody(request);
  if (!body || !shapeOk(body, CONFIRM_KEYS, CONFIRM_REQUIRED)) {
    return answer(400, { error: 'bad_request' });
  }
  try {
    const done = await ctx.runMutation(
      internal.mapWrites.confirm,
      body as FunctionArgs<typeof internal.mapWrites.confirm>,
    );
    return answer(200, { confirmations: done.confirmations, repeated: done.repeated });
  } catch (error) {
    return refusal(error);
  }
});

const http = httpRouter();

http.route({ path: '/map/save', method: 'POST', handler: mapSave });
http.route({ path: '/map/confirm', method: 'POST', handler: mapConfirm });

export default http;
