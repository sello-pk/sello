import { configureStore } from '@reduxjs/toolkit'
import { setupListeners } from '@reduxjs/toolkit/query';
import { api } from './services/api';
import { adminApi } from './services/adminApi';
import { analyticsMiddleware } from '../utils/analyticsEvents';


export const store = configureStore({
    reducer: {
        [api.reducerPath]: api.reducer,
        [adminApi.reducerPath]: adminApi.reducer,
    },
    middleware: (getDefaultMiddleware) => {
        return getDefaultMiddleware().concat(api.middleware, adminApi.middleware, analyticsMiddleware);
    }
});

// Lets queries stop refreshing while the browser tab is hidden.
if (typeof window !== "undefined") setupListeners(store.dispatch);

// SSR / hydration store factory: a fresh store per request on the server, and a
// store seeded with the dehydrated server state on the client.
export function makeStore(preloadedState) {
  const s = configureStore({
    reducer: { [api.reducerPath]: api.reducer, [adminApi.reducerPath]: adminApi.reducer },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware().concat(api.middleware, adminApi.middleware, analyticsMiddleware),
    preloadedState,
  });
  if (typeof window !== "undefined") setupListeners(s.dispatch);
  return s;
}
