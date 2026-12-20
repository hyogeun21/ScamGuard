import React, { lazy, Suspense } from "react";
import Game from "./v2/App.jsx";

const legacy =
  import.meta.env.VITE_SCAMGUARD_MODE === "demo" ||
  import.meta.env.VITE_SCAMGUARD_MODE === "legacy-fixture";
const LegacyGame = legacy ? lazy(() => import("./LegacyGame.jsx")) : null;
export default function App() {
  return LegacyGame ? (
    <Suspense fallback={null}>
      <LegacyGame />
    </Suspense>
  ) : (
    <Game />
  );
}
