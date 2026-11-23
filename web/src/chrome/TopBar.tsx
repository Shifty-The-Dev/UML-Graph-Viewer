import { useLocation, useNavigate } from "react-router-dom";
import { useGraph } from "../app/GraphProvider";
import { SearchBar } from "./SearchBar";

type TopBarProps = {
  onResetView?: () => void;
};

export function TopBar({ onResetView }: TopBarProps) {
  const { payload, showNoise, setShowNoise } = useGraph();
  const navigate = useNavigate();
  const location = useLocation();
  const inspecting = location.pathname.startsWith("/n/");
  const count = payload ? Object.keys(payload.nodes).length : 0;

  return (
    <header className="topbar">
      <div className="topbar-brand">
        <strong>Graph Explorer</strong>
        <span>{payload ? `${count.toLocaleString()} nodes` : "Loading…"}</span>
      </div>
      {inspecting && (
        <div className="topbar-nav">
          <button type="button" className="icon-btn" onClick={() => navigate("/")}>
            Overview
          </button>
          <button type="button" className="icon-btn" onClick={() => navigate(-1)}>
            Back
          </button>
          <button type="button" className="icon-btn" onClick={() => navigate(1)}>
            Forward
          </button>
        </div>
      )}
      <SearchBar />
      <button
        type="button"
        className="chip-toggle"
        data-active={showNoise}
        onClick={() => setShowNoise(!showNoise)}
      >
        Show hidden
      </button>
      {!inspecting && (
        <button type="button" className="icon-btn" onClick={onResetView}>
          Reset view
        </button>
      )}
    </header>
  );
}
