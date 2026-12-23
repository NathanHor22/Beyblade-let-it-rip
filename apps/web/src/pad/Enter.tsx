import { CODE_RE, GAME_NAME } from "@ripcore/game";
import { useState } from "react";
import "./pad.css";

/** For people who typed the address instead of scanning. */
export default function Enter() {
  const [code, setCode] = useState("");
  const good = CODE_RE.test(code);
  return (
    <div className="shell">
      <main className="pad enter">
        <h1><img src="/assets/ui/sign.webp" width={1527} height={364} alt={GAME_NAME} /></h1>
        <form onSubmit={(e) => { e.preventDefault(); if (good) location.href = `/j/${code}`; }}>
          <label htmlFor="code">Type the four letters on the big screen</label>
          <input id="code" className="display painted" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))} autoComplete="off" autoCapitalize="characters" spellCheck={false} inputMode="text" />
          <button className="btn main" disabled={!good}>Join</button>
        </form>
        <p>Setting up the big screen? Open this page on a laptop or TV, or <a href="/?screen">use this device</a>.</p>
      </main>
    </div>
  );
}
