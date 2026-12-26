import { fail } from "node:assert/strict";
import type { Explore, TicketFrom } from "./interface.ts";

const notImplemented = (): never => fail("not implemented");

export const explore: Explore = notImplemented;
export const ticketFrom: TicketFrom = notImplemented;
