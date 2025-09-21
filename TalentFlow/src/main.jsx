// src/main.jsx
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { worker } from "./mock/browser";
import { seedIfNeeded } from "./db";

// Main bootstrap
async function prepare() {
  // 1. Seed DB if first time
  await seedIfNeeded();

  // 2. Start MSW worker in development mode
  if (import.meta.env.MODE === "development") {
    await worker.start({
      serviceWorker: {
        url: "/mockServiceWorker.js", // served from public/
      },
      onUnhandledRequest: "bypass", // ignore unhandled requests instead of erroring
    });
  }
}

// Kick off bootstrap, then render
prepare().then(() => {
  ReactDOM.createRoot(document.getElementById("root")).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
});
