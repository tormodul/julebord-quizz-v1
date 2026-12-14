// Hash router: #/ landing · #/play · #/master · #/screen (design.md §1)
import { useEffect, useState } from "react";
import { API_ENV, IS_LIVE } from "./api";
import Landing from "./pages/Landing";
import Play from "./pages/Play";
import Screen from "./pages/Screen";
import Master from "./pages/master/Master";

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

export default function App() {
  const route = useHashRoute();
  if (route === "/screen") {
    // full 16:9 stage; the TEST bar overlays it
    return (
      <>
        <TestBar />
        <Screen />
      </>
    );
  }
  const page = route === "/play" ? <Play /> : route === "/master" ? <Master /> : <Landing />;
  return (
    <>
      <TestBar />
      <div className={IS_LIVE ? "" : "pt-7"}>{page}</div>
    </>
  );
}
