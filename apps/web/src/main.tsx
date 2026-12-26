import "@fontsource/barlow-condensed/500.css";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/big-shoulders-stencil/800.css";
import "@fontsource/big-shoulders/800.css";
import { CODE_RE, GAME_NAME } from "@ripcore/game";
import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import "./base.css";

// Phones never download the 3D code, and the big screen never downloads the controller.
const Host = lazy(() => import("./host/Host.tsx"));
const Pad = lazy(() => import("./pad/Pad.tsx"));
const Enter = lazy(() => import("./pad/Enter.tsx"));

const joining = location.pathname.startsWith("/j/");
const code = joining ? (location.pathname.split("/")[2] ?? "").toUpperCase() : "";
const phone = matchMedia("(pointer: coarse) and (max-width: 900px)").matches && !new URLSearchParams(location.search).has("screen");
document.title = GAME_NAME;

const root = document.getElementById("root")!;
// The opening belongs to the big screen. It plays while the 3D loads behind it.
if (!joining && !phone) void import("./host/intro.ts").then((m) => m.playIntro(root));

createRoot(root).render(
  <StrictMode>
    <Suspense>{CODE_RE.test(code) ? <Pad code={code} /> : joining || phone ? <Enter /> : <Host />}</Suspense>
  </StrictMode>,
);
