import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import "./index.css";
import "./theme.css";
import "./table-headers.css";
import "./workspace-toolbar.css";
import "./public-theme.css";
import "./landing-motion.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
