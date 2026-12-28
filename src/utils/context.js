import { AsyncLocalStorage } from 'node:async_hooks';

/** Holds { requestId } for the current request, so jobs it queues can carry the ID. */
export const context = new AsyncLocalStorage();
