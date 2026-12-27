export type ResumeToken = { s: string; t: string };
export type Claim = { id: string; stamp: string };

export type RetryDeps = {
  getOrderBySession: (sessionId: string) => Promise<Record<string, unknown> | null>;
  getOrderById: (id: string) => Promise<Record<string, unknown> | null>;
  getSession: (sessionId: string) => Promise<Record<string, unknown>>;
  getPaymentIntent?: (id: string) => Promise<Record<string, unknown>>;
  expireSession: (sessionId: string) => Promise<unknown>;
  releaseHold: (id: string, stamp: string) => Promise<boolean>;
  takeOverReplace: (id: string, prev: string, stamp: string) => Promise<boolean>;
  markReplaced: (id: string, newOrderId: string, stamp: string) => Promise<void>;
  clearOwnMarker?: (id: string, stamp: string) => Promise<void>;
};

export type SettleResult =
  | { kind: "continue"; claimed: Claim[]; drop_sessions?: string[] }
  | { kind: "fallback"; claimed: Claim[] }
  | { kind: "busy"; claimed: Claim[] }
  | { kind: "paid"; session_id: string | null; claimed: Claim[]; drop_sessions?: string[] }
  | { kind: "processing"; session_id: string | null; claimed: Claim[] }
  | { kind: "reuse"; client_secret: string; session_id: string; resume: string; order_id: string; claimed: Claim[]; drop_sessions?: string[] };

export const RESUME_PREFIX: string;
export const REPLACE_PREFIX: string;
export const REPLACING_PREFIX: string;
export const REPLACE_STALE_MS: number;
export const MAX_RESUME: number;
export const MAX_CHAIN: number;
export const SESSION_RE: RegExp;
export const ORDER_RE: RegExp;

export function paidMessage(): string;
export function processingMessage(): string;
export function busyMessage(): string;
export function parseResumeList(raw: unknown): ResumeToken[];
export function signResume(secret: string, orderId: string, sessionId: string): Promise<string | null>;
export function timingSafeEq(a: string, b: string): boolean;
export function verifyResume(secret: string, orderId: string, sessionId: string, token: string): Promise<boolean>;
export function sessionIsPaid(order: Record<string, unknown> | null, session: Record<string, unknown> | null): boolean;
export function sessionIsProcessing(order: Record<string, unknown> | null, session: Record<string, unknown> | null): boolean;
export function replacementId(order: Record<string, unknown> | null): string | null;
export function replacingAt(order: Record<string, unknown> | null): number | null;
export function replacingStamp(now?: number): string;
export function settleOwnedCheckouts(args: {
  tokens: unknown;
  eventId: string;
  secret: string;
  deps: RetryDeps;
  now?: number;
}): Promise<SettleResult>;
export function noteReplacements(claimed: Claim[], newOrderId: string, deps: RetryDeps): Promise<void>;
export function clearOwnClaims(claimed: Claim[], deps: RetryDeps): Promise<void>;
