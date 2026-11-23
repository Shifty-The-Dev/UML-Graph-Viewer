import { Navigate, Route, Routes, useLocation, useMatch } from "react-router-dom";
import { useGraph } from "./app/GraphProvider";
import { TopBar } from "./chrome/TopBar";
import { requestOverviewReset } from "./chrome/overviewReset";
import { DetailDock } from "./inspector/DetailDock";
import { Overview } from "./overview/Overview";

export function App() {
  const { payload, error } = useGraph();
  const location = useLocation();
  const focused = location.pathname.startsWith("/n/");

  return (
    <div className="app-shell">
      <TopBar onResetView={!focused ? requestOverviewReset : undefined} />
      <main className="app-main">
        {error && <div className="boot-state">{error}</div>}
        {!error && !payload && <div className="boot-state">Loading graph…</div>}
        {!error && payload && (
          <Routes>
            <Route path="*" element={<Explorer />} />
          </Routes>
        )}
      </main>
    </div>
  );
}

function Explorer() {
  const location = useLocation();
  const match = useMatch("/n/:id");
  const nodeId = match?.params.id ?? null;
  if (location.pathname !== "/" && !match) {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="explorer">
      <Overview />
      {nodeId && <DetailDock nodeId={nodeId} />}
    </div>
  );
}
