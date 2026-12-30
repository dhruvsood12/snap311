/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as areaName from "../areaName.js";
import type * as backfill from "../backfill.js";
import type * as crons from "../crons.js";
import type * as http from "../http.js";
import type * as mapWrites from "../mapWrites.js";
import type * as reports from "../reports.js";
import type * as seed from "../seed.js";
import type * as writeLimits from "../writeLimits.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  areaName: typeof areaName;
  backfill: typeof backfill;
  crons: typeof crons;
  http: typeof http;
  mapWrites: typeof mapWrites;
  reports: typeof reports;
  seed: typeof seed;
  writeLimits: typeof writeLimits;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
