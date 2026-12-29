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
