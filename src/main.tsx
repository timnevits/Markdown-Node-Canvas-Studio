import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { useAppStore } from "./state/store";
import "./styles/app.css";

if (typeof window !== "undefined") {
  (window as Window & { __MNC_STORE__?: typeof useAppStore }).__MNC_STORE__ = useAppStore;
}

const isTearOffWindow = new URLSearchParams(window.location.search).get("tearoff") === "body";
const app = <App />;

createRoot(document.getElementById("root") as HTMLElement).render(
  isTearOffWindow ? app : <React.StrictMode>{app}</React.StrictMode>
);
