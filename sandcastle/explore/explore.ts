import { fail } from "node:assert/strict";
import type { Explore } from "./interface.ts";

const notImplemented = (): never => fail("not implemented");

export const explore: Explore = notImplemented;
