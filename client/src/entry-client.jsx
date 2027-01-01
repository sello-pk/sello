import React from "react";
import { hydrateRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { Provider } from "react-redux";
import { makeStore } from "./redux/store.js";
import App from "./App.jsx";
import ErrorBoundary from "./components/common/ErrorBoundary.jsx";
import AppRoot from "./AppRoot.jsx";
import AuthSessionBoundary from "./components/shared/AuthSessionBoundary.jsx";
import { SocketProvider } from "./contexts/SocketContext.jsx";
import { SupportChatProvider } from "./contexts/SupportChatContext.jsx";
import "./index.css";

// Client hydration: rebuild the store from the server-dehydrated state so the
// RTK Query cache (prefetched listing data) matches the server HTML and React
// hydrates without a content mismatch. Tree must match entry-server exactly.
const store = makeStore(typeof window !== "undefined" ? window.__PRELOADED_STATE__ : undefined);

hydrateRoot(
  document.getElementById("root"),
  <AppRoot>
    <Provider store={store}>
      <BrowserRouter>
        <ErrorBoundary>
          <AuthSessionBoundary><SocketProvider><SupportChatProvider>
            <App />
          </SupportChatProvider></SocketProvider></AuthSessionBoundary>
        </ErrorBoundary>
      </BrowserRouter>
    </Provider>
  </AppRoot>
);
