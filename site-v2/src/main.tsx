import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./v2.css";
import { AppV2 } from "./AppV2";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppV2 />
  </StrictMode>
);
