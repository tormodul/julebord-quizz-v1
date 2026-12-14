// Hash router: #/ landing · #/play · #/master · #/screen (design.md §1)
import { useEffect, useState } from "react";
import { API_ENV, API_URL, IS_LIVE, api } from "./api";
import Landing from "./pages/Landing";
import Play from "./pages/Play";
import Master from "./pages/master/Master";
import hero from "../../images/main-image.jpeg";

function useHashRoute() {
  const read = () => location.hash.replace(/^#/, "").split("?")[0] || "/";
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => setRoute(read());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return route;
}

/** Yellow bar on every page outside LIVE [T-2]. */
function TestBar() {
  if (IS_LIVE) return null;
  return (
    <div className="fixed inset-x-0 top-0 z-50 bg-yellow-300 py-1 text-center text-sm font-bold text-black">
      🧪 {API_ENV.toUpperCase()} · <a className="underline" href="?api=live">bytt til LIVE</a>
    </div>
  );
}

function Placeholder({ title }: { title: string }) {
  const [health, setHealth] = useState<string>("…");
  useEffect(() => {
    api<{ env: string }>("GET", "/")
      .then((h) => setHealth(`✓ API (${h.env})`))
      .catch(() => setHealth(`✗ API unreachable (${API_URL})`));
  }, []);
  return (
    <main className="relative min-h-dvh">
      <img src={hero} alt="Gutta i julepysj med bamser" className="absolute inset-0 h-full w-full object-cover object-[50%_30%]" />
      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#0E1424]/40 to-[#0E1424]" />
      <div className="relative flex min-h-dvh flex-col items-center justify-end gap-3 p-8 pb-16 text-center">
        <h1 className="text-5xl font-black tracking-tight">Julebordquiz 2026 🎄</h1>
        <p className="text-xl opacity-80">{title}: kommer snart</p>
        <p className="text-sm opacity-60">{health}</p>
      </div>
    </main>
  );
}

export default function App() {
  const route = useHashRoute();
  const page =
    route === "/play" ? <Play /> : route === "/master" ? <Master /> : route === "/screen" ? <Placeholder title="Storskjerm" /> : <Landing />;
  return (
    <>
      <TestBar />
      <div className={IS_LIVE ? "" : "pt-7"}>{page}</div>
    </>
  );
}
